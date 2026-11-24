// W23a — orquestrador da bancada do Blender: gera o `montar_cena.py`, roda Cycles CPU e EEVEE
// sem interface, mede o tempo de parede, iguala a exposição e compara com a nossa imagem pelo
// `scripts/render-compare/`. Escreve `relatorio.json` + `relatorio.md`.
//
// Sem `--blender` é modo seco: só os arquivos preparados (e o relatório com estado "preparado").
//
// Uso: node scripts/render-benchmark/blender/rodar.mjs --cena <cena.json> --shot <id> --out <pasta>
//        [--settings render-settings.json] [--blender <binario>] [--nossa <png>]
//        [--shots shots.json] [--amostras 64] [--eevee-amostras 64] [--sem-denoise]
//        [--exposicao-ev -4] [--repeticoes 3] [--threads N] [--tempo-limite s] [--sem-curva]

import { spawnSync } from 'node:child_process';
import { accessSync, constants, copyFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { carregarCena } from '../cena-para-obj.mjs';
import { SHOTS_PADRAO, carregarShot } from '../camera-para-comandos.mjs';
import { ErroDeUso, comUso, garantirPasta, lerArgumentos, lerJson, slug, vetor3 } from '../comum.mjs';
import { gerarScriptPython, prepararCena } from './cena-para-python.mjs';
import { aplicarFator, fatorDeExposicao } from './exposicao.mjs';
import { mediana, escreverRelatorio } from './relatorio.mjs';
import { SOL_BANCADA, calcularSol, normalizarAtmosfera } from './sol.mjs';
import { AMOSTRAS_CURVA, AMOSTRAS_REFERENCIA } from './constantes.mjs';
import { decodePng, encodePng } from '../../render-compare/png.mjs';
import { deltaEStats, ssimY } from '../../render-compare/metrics.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CLI_COMPARE = path.resolve(AQUI, '../../render-compare/cli.mjs');

const USO =
  'uso: node scripts/render-benchmark/blender/rodar.mjs --cena <cena.json> --shot <id> --out <pasta> [--settings render-settings.json] [--blender <binario>] [--nossa <png>] [--shots shots.json] [--amostras 64] [--eevee-amostras 64] [--sem-denoise] [--exposicao-ev -4] [--repeticoes 3] [--threads N] [--tempo-limite s] [--sem-curva]';

/** Diferenças inevitáveis entre o Blender e o Hestia — vão para todo relatório. */
export const LIMITACOES = Object.freeze([
  'Céu: o Blender usa o modelo Nishita; o Hestia usa o céu físico próprio (Bruneton/4D). O gradiente e a cor do céu não são comparáveis ponto a ponto; julgue geometria, sombras, luz indireta e materiais.',
  'Tone map: o Cycles grava PNG com view transform "Standard" (só a OETF sRGB) e um EV fixo; o Hestia aplica ACES Hill e a exposição do projeto. A comparação só vale depois do fator global de exposição registrado no relatório.',
  'Sol: elevação/azimute vêm do painel (NOAA simplificado, sem equação do tempo) e `trueNorthOffset` gira o norte. O céu em GPU do Hestia ainda deriva o sol de um arco de F1 (`SkyParams::from_settings`); confira a posição antes de julgar sombras.',
  'Materiais: Principled BSDF do Blender × BRDF do Hestia. `roughness = max(1 − gloss, 2e-4)` e metalness direto, mas sem emissivo, alphaCutoff, mapas de normal/rugosidade/AO e sem os `overrides` do snapshot.',
  'Texturas: só o slot de cor entra, e só quando o arquivo existe (senão fica a cor do material). `uvSource: world` é aproximado por coordenadas de objeto (planar em metros); `mesh` usa os UVs com V invertido para a convenção de topo-esquerda.',
  'Normais: as normais por vértice do snapshot viram custom split normals; sem normais, o Blender sombreia por face.',
  'Luzes artificiais: `snapshot.lights` (contrato 1.3) não entram; a bancada reproduz só o sol e o céu, então interiores sem sol não são comparáveis.',
  'Terreno: o `terrain.planeFallback` não é materializado; a cena do Blender tem só as entidades visíveis do snapshot.',
  'EEVEE: só entra nos tempos, não na curva de qualidade. A iluminação do céu depende da sonda de mundo do EEVEE; o OpenImageDenoise não se aplica e o render headless depende de contexto gráfico (EGL).',
  'Câmera: mesmo FOV vertical e enquadramento, mas sem DOF, bloom, vinheta, lens flare, motion blur ou TAA do Hestia.',
  'Determinismo: Cycles em CPU com semente 42 e amostragem adaptativa desligada; os tempos de parede variam entre execuções e dependem da carga da máquina.',
]);

// ---------------------------------------------------------------------------
// Câmera e resolução do shot
// ---------------------------------------------------------------------------

function numero(valor, rotulo, { min = -Infinity, max = Infinity } = {}) {
  if (!Number.isFinite(valor) || valor < min || valor > max) {
    throw new ErroDeUso(`${rotulo} inválido: ${JSON.stringify(valor)} (esperava número entre ${min} e ${max})`);
  }
  return valor;
}

function cameraDoShot(shot, defaults, snapshot) {
  const camera = shot?.camera ?? null;
  if (camera) {
    const posicao = vetor3(camera.pos ?? camera.position, 'camera.posição do shot');
    const alvo = vetor3(camera.target, 'camera.alvo do shot');
    const cima = camera.up ? vetor3(camera.up, 'camera.up do shot') : [0, 0, 1];
    const fovYDeg = numero(camera.fovYDeg ?? defaults?.fovYDeg ?? 60, 'camera.fovYDeg', { min: 10, max: 120 });
    const near = numero(camera.near ?? defaults?.near ?? 0.1, 'camera.near', { min: 1e-6 });
    const far = numero(camera.far ?? defaults?.far ?? 1000, 'camera.far', { min: near });
    return { posicao, alvo, cima, fovYDeg, near, far, origem: 'shot' };
  }
  const c = snapshot?.camera;
  if (!c) throw new ErroDeUso('não há câmera no shot nem no snapshot');
  const posicao = vetor3(c.position, 'snapshot.camera.position');
  const alvo = vetor3(c.target, 'snapshot.camera.target');
  const cima = c.up ? vetor3(c.up, 'snapshot.camera.up') : [0, 0, 1];
  const fovYDeg = Number.isFinite(c.fovY) ? (c.fovY * 180) / Math.PI : 60;
  return {
    posicao,
    alvo,
    cima,
    fovYDeg,
    near: numero(c.near ?? 0.1, 'camera.near', { min: 1e-6 }),
    far: numero(c.far ?? 1000, 'camera.far', { min: c.near ?? 0.1 }),
    origem: 'snapshot',
  };
}

function resolucaoDoShot(shot, defaults) {
  const r = shot?.resolution ?? defaults?.resolution ?? { width: 1920, height: 1080 };
  return {
    width: Math.trunc(numero(r.width, 'resolução: largura', { min: 16, max: 8192 })),
    height: Math.trunc(numero(r.height, 'resolução: altura', { min: 16, max: 8192 })),
  };
}

// ---------------------------------------------------------------------------
// Blender
// ---------------------------------------------------------------------------

function validarBinario(caminho) {
  const binario = path.resolve(caminho);
  if (!existsSync(binario) || !statSync(binario).isFile()) {
    throw new ErroDeUso(`binário do Blender não encontrado: ${binario}`);
  }
  try {
    accessSync(binario, constants.X_OK);
  } catch {
    throw new ErroDeUso(`binário do Blender não é executável: ${binario}`);
  }
  return binario;
}

function versaoDoBlender(binario) {
  const resultado = spawnSync(binario, ['--version'], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  if (resultado.error) throw new ErroDeUso(`não consegui executar o Blender (${binario}): ${resultado.error.message}`);
  if (resultado.status !== 0) {
    const detalhe = `${resultado.stderr ?? ''}`.trim().split('\n').slice(-3).join(' ');
    throw new ErroDeUso(`"${binario} --version" saiu com código ${resultado.status}${detalhe ? `: ${detalhe}` : ''}`);
  }
  const linha = (resultado.stdout ?? '').split('\n').find((l) => l.trim().length > 0) ?? '';
  const achado = /Blender\s+([0-9][0-9A-Za-z.+-]*)/.exec(linha);
  return { versao: achado ? achado[1] : linha.trim() || 'desconhecida', linhaVersao: linha.trim() };
}

/**
 * Roda uma renderização. Devolve o tempo de parede do processo, o resumo do script
 * (`HESTIA_BENCH`) e se o PNG foi gravado.
 */
export function rodarBlender({
  binario,
  script,
  engine,
  amostras,
  denoise,
  ev,
  saida,
  threads = 0,
  tempoLimiteMs = 0,
}) {
  rmSync(saida, { force: true });
  const args = ['--background', '--factory-startup'];
  if (threads > 0) args.push('--threads', String(threads));
  args.push(
    '--python',
    script,
    '--',
    '--engine',
    engine,
    '--samples',
    String(amostras),
    '--denoise',
    denoise ? '1' : '0',
    '--ev',
    String(ev),
    '--out',
    saida,
  );
  const inicio = process.hrtime.bigint();
  const resultado = spawnSync(binario, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: tempoLimiteMs > 0 ? tempoLimiteMs : undefined,
  });
  const msTotal = Number(process.hrtime.bigint() - inicio) / 1e6;
  const stdout = resultado.stdout ?? '';
  const linha = stdout
    .split('\n')
    .reverse()
    .find((l) => l.startsWith('HESTIA_BENCH '));
  let resumo = null;
  if (linha) {
    try {
      resumo = JSON.parse(linha.slice('HESTIA_BENCH '.length));
    } catch {
      resumo = null;
    }
  }
  const gravou = existsSync(saida);
  return {
    ok: resultado.status === 0 && gravou,
    status: resultado.status,
    sinal: resultado.signal ?? null,
    erro: resultado.error?.message ?? null,
    msTotal,
    resumo,
    saida,
    stdout,
    stderr: resultado.stderr ?? '',
    gravou,
  };
}

function ultimoErro(resultado) {
  const detalhe = `${resultado.stderr ?? ''}\n${resultado.stdout ?? ''}`
    .trim()
    .split('\n')
    .filter((l) => /ERRO_BENCH|Error|Traceback|error/i.test(l))
    .slice(-3)
    .join(' | ');
  const motivo = resultado.erro ?? (resultado.status !== null ? `código ${resultado.status}` : `sinal ${resultado.sinal}`);
  return `${motivo}${detalhe ? `: ${detalhe}` : ''}`;
}

function medirMotor({ binario, script, engine, amostras, denoise, ev, dir, base, repeticoes, threads, tempoLimiteMs }) {
  const execucoes = [];
  for (let k = 0; k <= repeticoes; k++) {
    const saida = path.join(dir, `${base}-${engine}-r${k}.png`);
    const resultado = rodarBlender({ binario, script, engine, amostras, denoise, ev, saida, threads, tempoLimiteMs });
    execucoes.push(resultado);
    if (!resultado.ok) {
      return {
        motor: {
          amostras,
          denoise: engine === 'cycles' ? denoise : null,
          erro: `execução ${k + 1} falhou (${ultimoErro(resultado)})`,
          aquecimentoMs: null,
          temposMs: [],
          medianaMs: null,
          tempoRenderMedianoMs: null,
          imagem: null,
        },
        execucoes,
      };
    }
  }
  const medidas = execucoes.slice(1);
  const tempos = medidas.map((e) => e.msTotal);
  const render = medidas.map((e) => e.resumo?.renderMs).filter((v) => Number.isFinite(v));
  const oficial = path.join(dir, `${base}-${engine}.png`);
  copyFileSync(medidas[medidas.length - 1].saida, oficial);
  return {
    motor: {
      amostras,
      denoise: engine === 'cycles' ? denoise : null,
      erro: null,
      aquecimentoMs: execucoes[0].msTotal,
      temposMs: tempos,
      medianaMs: mediana(tempos),
      tempoRenderMedianoMs: mediana(render),
      imagem: oficial,
    },
    execucoes,
  };
}

// ---------------------------------------------------------------------------
// Comparação e curva
// ---------------------------------------------------------------------------

function compararComNossa(nossaPath, cyclesPath, dirComparacao, avisos) {
  const nossa = decodePng(readFileSync(nossaPath));
  const cycles = decodePng(readFileSync(cyclesPath));
  if (nossa.width !== cycles.width || nossa.height !== cycles.height) {
    avisos.push(
      `comparação ignorada: nossa imagem ${nossa.width}×${nossa.height} × Cycles ${cycles.width}×${cycles.height} (a comparação exige o mesmo enquadramento)`,
    );
    return null;
  }
  const ajuste = fatorDeExposicao(nossa, cycles);
  avisos.push(...ajuste.avisos);
  const ajustadaPath = path.join(dirComparacao, 'cycles-exposicao.png');
  writeFileSync(ajustadaPath, encodePng(aplicarFator(cycles, ajuste.fator)));
  const resultado = spawnSync(process.execPath, [CLI_COMPARE, ajustadaPath, nossaPath, '--out', dirComparacao], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (resultado.status !== 0) {
    const detalhe = `${resultado.stderr ?? ''}\n${resultado.stdout ?? ''}`.trim();
    avisos.push(`render-compare saiu com código ${resultado.status}${detalhe ? `: ${detalhe}` : ''}`);
    return null;
  }
  const metrics = lerJson(path.join(dirComparacao, 'metrics.json'), 'métricas');
  return {
    fatorExposicao: ajuste.fator,
    metodo: ajuste.metodo,
    pixelsUsados: ajuste.pixelsUsados,
    pixelsTotais: ajuste.pixelsTotais,
    razaoMediana: ajuste.razaoMediana,
    ssim: metrics.ssim,
    deltaE: { media: metrics.deltaE.mean, p95: metrics.deltaE.p95, max: metrics.deltaE.max },
    histograma: {
      bhattacharyya: metrics.histograma.bhattacharyya,
      diferencaStops: metrics.histograma.diferencaStops,
    },
    imagemNossa: nossaPath,
    imagemCycles: cyclesPath,
    imagemAjustada: ajustadaPath,
    metricsJson: path.join(dirComparacao, 'metrics.json'),
    reportHtml: path.join(dirComparacao, 'report.html'),
  };
}

function medirCurva({ binario, script, denoise, ev, dir, base, threads, tempoLimiteMs, avisos }) {
  const referenciaPath = path.join(dir, `${base}-ciclos-referencia-${AMOSTRAS_REFERENCIA}.png`);
  const referencia = rodarBlender({
    binario,
    script,
    engine: 'cycles',
    amostras: AMOSTRAS_REFERENCIA,
    denoise,
    ev,
    saida: referenciaPath,
    threads,
    tempoLimiteMs,
  });
  if (!referencia.ok) {
    avisos.push(`curva ignorada: a referência de ${AMOSTRAS_REFERENCIA} amostras falhou (${ultimoErro(referencia)})`);
    return null;
  }
  const imagemReferencia = decodePng(readFileSync(referenciaPath));
  const pontos = [];
  let falhou = false;
  for (const amostras of AMOSTRAS_CURVA) {
    const saida = path.join(dir, `${base}-ciclos-${amostras}.png`);
    const resultado = rodarBlender({ binario, script, engine: 'cycles', amostras, denoise, ev, saida, threads, tempoLimiteMs });
    if (!resultado.ok) {
      avisos.push(`curva: ${amostras} amostras falharam (${ultimoErro(resultado)})`);
      falhou = true;
      continue;
    }
    const imagem = decodePng(readFileSync(saida));
    if (imagem.width !== imagemReferencia.width || imagem.height !== imagemReferencia.height) {
      avisos.push(`curva: ${amostras} amostras com resolução diferente da referência; ponto descartado`);
      falhou = true;
      continue;
    }
    const deltaE = deltaEStats(imagemReferencia, imagem);
    pontos.push({
      amostras,
      tempoMs: resultado.msTotal,
      tempoRenderMs: resultado.resumo?.renderMs ?? null,
      deltaE: { media: deltaE.mean, p95: deltaE.p95, max: deltaE.max },
      ssim: ssimY(imagemReferencia, imagem),
      arquivo: saida,
    });
  }
  return {
    referenciaAmostras: AMOSTRAS_REFERENCIA,
    referenciaTempoMs: referencia.msTotal,
    referenciaArquivo: referenciaPath,
    pontos,
    falhou,
  };
}

// ---------------------------------------------------------------------------
// Bancada
// ---------------------------------------------------------------------------

/**
 * Executa a bancada. `codigo`: 0 = ok; 2 = o Blender falhou ou não gravou algum PNG
 * (o relatório fica escrito com o erro).
 */
export function executarBancada(opcoes = {}) {
  const {
    cena,
    shot: idShot,
    out,
    settings = null,
    blender = null,
    nossa = null,
    shots = null,
    amostras = 64,
    eeveeAmostras = 64,
    denoise = true,
    exposicaoEv = -4,
    repeticoes = 3,
    threads = 0,
    tempoLimiteMs = 0,
    curva = true,
  } = opcoes;
  if (!cena) throw new ErroDeUso(comUso('falta --cena <cena.json>', USO));
  if (!idShot) throw new ErroDeUso(comUso('falta --shot <id>', USO));
  if (!out) throw new ErroDeUso(comUso('falta --out <pasta>', USO));
  if (!Number.isInteger(amostras) || amostras < 1) throw new ErroDeUso(`--amostras inválido: ${amostras}`);
  if (!Number.isInteger(eeveeAmostras) || eeveeAmostras < 1) throw new ErroDeUso(`--eevee-amostras inválido: ${eeveeAmostras}`);
  if (!Number.isInteger(repeticoes) || repeticoes < 1) throw new ErroDeUso(`--repeticoes inválido: ${repeticoes} (mínimo 1 medido)`);
  if (!Number.isFinite(exposicaoEv)) throw new ErroDeUso(`--exposicao-ev inválido: ${exposicaoEv}`);

  const cenaPath = path.resolve(cena);
  if (!existsSync(cenaPath)) throw new ErroDeUso(`cena não encontrada: ${cenaPath}`);
  const { snapshot, nome: nomeDaCena } = carregarCena(cenaPath);
  const avisos = [];

  let achado = null;
  let shot = null;
  try {
    achado = carregarShot(path.resolve(shots ?? SHOTS_PADRAO), idShot);
    shot = achado.shot;
  } catch (err) {
    if (shots) throw err;
    avisos.push(`shot "${idShot}" não está em ${SHOTS_PADRAO}: usando a câmera do snapshot (${err.message})`);
  }
  if (!blender && nossa) {
    avisos.push('--nossa ignorado sem --blender: não há render do Cycles nesta rodada');
  }
  if (blender && nossa && !existsSync(path.resolve(nossa))) {
    throw new ErroDeUso(`nossa imagem não encontrada: ${path.resolve(nossa)}`);
  }
  const defaults = achado?.defaults ?? null;
  const camera = cameraDoShot(shot, defaults, snapshot);
  if (camera.origem !== 'shot') avisos.push('câmera veio do próprio snapshot, não do shots.json');
  const resolucao = resolucaoDoShot(shot, defaults);

  let atmosfera;
  if (settings) {
    atmosfera = normalizarAtmosfera(lerJson(path.resolve(settings), 'settings'));
  } else {
    avisos.push('--settings ausente: usando o sol do benchmark (21/mar 15:00, São Paulo, UTC−3)');
    atmosfera = normalizarAtmosfera({ ...SOL_BANCADA });
  }
  if (atmosfera.padroes.length > 0) {
    avisos.push(`atmosfera sem ${atmosfera.padroes.join(', ')}: herdado do sol do benchmark`);
  }
  const sol = calcularSol(atmosfera);
  avisos.push(...sol.avisos);
  if (nomeDaCena && achado?.cena?.nome && nomeDaCena !== achado.cena.nome) {
    avisos.push(`a cena "${nomeDaCena}" não é a do shot ("${achado.cena.nome}"): confirme a câmera de ${shot.id}`);
  }

  const outAbs = path.resolve(out);
  const preparadoDir = garantirPasta(path.join(outAbs, 'preparado'));
  const blenderDir = garantirPasta(path.join(outAbs, 'blender'));
  const comparacaoDir = garantirPasta(path.join(outAbs, 'comparacao'));
  const curvaDir = garantirPasta(path.join(outAbs, 'curva'));
  const base = slug(shot?.id ?? idShot);

  const preparado = prepararCena(snapshot, {
    camera,
    resolucao,
    sol,
    baseDir: path.dirname(cenaPath),
    nome: nomeDaCena ?? snapshot.projectName ?? base,
    shot: shot?.id ?? idShot,
  });
  avisos.push(...preparado.avisos);
  const scriptPath = path.join(preparadoDir, 'montar_cena.py');
  writeFileSync(scriptPath, gerarScriptPython(preparado.dados), 'utf8');

  const preparoPath = path.join(preparadoDir, 'preparo.json');
  writeFileSync(
    preparoPath,
    `${JSON.stringify(
      {
        t: 'render.benchmark.blender.preparo',
        version: 1,
        cena: { arquivo: cenaPath, nome: nomeDaCena ?? null, projectId: snapshot.projectId ?? null, revisao: snapshot.revision ?? null },
        shot: { id: shot?.id ?? idShot, caseId: shot?.caseId ?? null },
        resolucao,
        camera,
        atmosfera,
        sol,
        estatisticas: preparado.estatisticas,
        texturas: preparado.dados.materiais.filter((m) => m.textura).map((m) => ({ material: m.nome, caminho: m.textura.caminho })),
        script: scriptPath,
        saidas: {
          cycles: path.join(blenderDir, `${base}-cycles.png`),
          eevee: path.join(blenderDir, `${base}-eevee.png`),
          comparacao: comparacaoDir,
          curva: curvaDir,
        },
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  const relatorio = {
    t: 'render.benchmark.blender',
    version: 1,
    estado: 'preparado',
    cena: {
      arquivo: cenaPath,
      nome: nomeDaCena ?? null,
      projectId: snapshot.projectId ?? null,
      revisao: snapshot.revision ?? null,
    },
    shot: { id: shot?.id ?? idShot, caseId: shot?.caseId ?? null },
    resolucao,
    camera,
    sol: {
      ...atmosfera,
      elevacaoGraus: sol.elevacaoGraus,
      azimuteSolarGraus: sol.azimuteSolarGraus,
      azimuteProjetoGraus: sol.azimuteProjetoGraus,
      rotacaoNishitaGraus: sol.rotacaoNishitaGraus,
      direcao: sol.direcao,
    },
    configuracoes: {
      amostrasCiclos: amostras,
      denoise,
      eeveeAmostras,
      exposicaoEv,
      repeticoes,
      descartarPrimeira: 1,
      seed: 42,
      amostrasCurva: [...AMOSTRAS_CURVA],
      referenciaAmostras: AMOSTRAS_REFERENCIA,
    },
    blender: {
      binario: null,
      versao: null,
      linhaVersao: null,
      threads,
      tempoLimiteMs,
    },
    motores: { cycles: null, eevee: null },
    comparacao: null,
    curva: null,
    estatisticas: preparado.estatisticas,
    arquivos: { script: scriptPath, preparo: preparoPath, saidas: path.join(outAbs, 'blender'), comparacao: comparacaoDir, curva: curvaDir },
    limitacoes: [...LIMITACOES],
    avisos,
  };

  let codigo = 0;
  if (blender) {
    const binario = validarBinario(blender);
    const versao = versaoDoBlender(binario);
    relatorio.blender = { binario, ...versao, threads, tempoLimiteMs };
    const comuns = { binario, script: scriptPath, denoise, ev: exposicaoEv, threads, tempoLimiteMs };

    const ciclos = medirMotor({ ...comuns, engine: 'cycles', amostras, dir: blenderDir, base, repeticoes });
    relatorio.motores.cycles = ciclos.motor;
    if (ciclos.motor.erro) {
      avisos.push(`Cycles: ${ciclos.motor.erro}`);
      codigo = 2;
    }

    const eevee = medirMotor({ ...comuns, engine: 'eevee', amostras: eeveeAmostras, dir: blenderDir, base, repeticoes });
    relatorio.motores.eevee = eevee.motor;
    if (eevee.motor.erro) {
      avisos.push(`EEVEE: ${eevee.motor.erro}`);
      codigo = 2;
    }

    if (relatorio.motores.cycles.imagem) {
      if (nossa) {
        const nossaPath = path.resolve(nossa);
        if (!existsSync(nossaPath)) throw new ErroDeUso(`nossa imagem não encontrada: ${nossaPath}`);
        relatorio.comparacao = compararComNossa(nossaPath, relatorio.motores.cycles.imagem, comparacaoDir, avisos);
        if (relatorio.comparacao) {
          relatorio.estado = 'comparado';
        } else {
          relatorio.estado = 'renderizado';
        }
      } else {
        avisos.push('sem --nossa: SSIM/ΔE/histograma ficaram vazios');
        relatorio.estado = 'renderizado';
      }
      if (curva) {
        relatorio.curva = medirCurva({ ...comuns, dir: curvaDir, base, avisos });
        if (relatorio.curva?.falhou) codigo = 2;
      }
    } else {
      relatorio.estado = 'parcial';
    }
    if (codigo === 2) relatorio.estado = relatorio.estado === 'comparado' ? 'comparado' : 'parcial';
  }

  const caminhos = escreverRelatorio(relatorio, outAbs);
  return {
    relatorio,
    codigo,
    caminhos: {
      out: outAbs,
      script: scriptPath,
      preparo: preparoPath,
      relatorioJson: caminhos.jsonPath,
      relatorioMd: caminhos.mdPath,
      blender: blenderDir,
      comparacao: comparacaoDir,
      curva: curvaDir,
    },
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function principal(argv) {
  const args = lerArgumentos(argv, {
    comValor: [
      'cena',
      'shot',
      'out',
      'settings',
      'blender',
      'nossa',
      'shots',
      'amostras',
      'eevee-amostras',
      'exposicao-ev',
      'repeticoes',
      'threads',
      'tempo-limite',
    ],
    booleanas: ['sem-denoise', 'sem-curva'],
  });
  if (args.ajuda) {
    console.log(USO);
    return 0;
  }
  const inteiro = (valor, padrao, rotulo, min = 1) => {
    if (valor === undefined) return padrao;
    const n = Number(valor);
    if (!Number.isInteger(n) || n < min) throw new ErroDeUso(`${rotulo} inválido: ${valor}`);
    return n;
  };
  const real = (valor, padrao, rotulo) => {
    if (valor === undefined) return padrao;
    const n = Number(valor);
    if (!Number.isFinite(n)) throw new ErroDeUso(`${rotulo} inválido: ${valor}`);
    return n;
  };
  const tempoLimite = real(args['tempo-limite'], 0, '--tempo-limite');
  if (tempoLimite < 0) throw new ErroDeUso(`--tempo-limite inválido: ${args['tempo-limite']}`);

  const resultado = executarBancada({
    cena: args.cena,
    shot: args.shot,
    out: args.out,
    settings: args.settings ?? null,
    blender: args.blender ?? null,
    nossa: args.nossa ?? null,
    shots: args.shots ?? null,
    amostras: inteiro(args.amostras, 64, '--amostras'),
    eeveeAmostras: inteiro(args['eevee-amostras'], 64, '--eevee-amostras'),
    denoise: !args['sem-denoise'],
    exposicaoEv: real(args['exposicao-ev'], -4, '--exposicao-ev'),
    repeticoes: inteiro(args.repeticoes, 3, '--repeticoes'),
    threads: inteiro(args.threads, 0, '--threads', 0),
    tempoLimiteMs: tempoLimite * 1000,
    curva: !args['sem-curva'],
  });
  const r = resultado.relatorio;
  console.log(`bancada-blender: ${r.estado} — ${r.cena.nome ?? r.cena.arquivo}/${r.shot.id} (${r.resolucao.width}×${r.resolucao.height})`);
  for (const [nome, motor] of Object.entries(r.motores)) {
    if (!motor) continue;
    const tempo = Number.isFinite(motor.medianaMs) ? `${Math.round(motor.medianaMs)} ms` : motor.erro ?? 'não medido';
    console.log(`  ${nome}: ${motor.amostras} amostras, mediana ${tempo}`);
  }
  if (r.comparacao) {
    console.log(
      `  SSIM ${r.comparacao.ssim.toFixed(6)} | ΔE00 médio ${r.comparacao.deltaE.media.toFixed(4)} (fator de exposição ${r.comparacao.fatorExposicao.toFixed(6)})`,
    );
  }
  for (const aviso of r.avisos) console.error(`bancada-blender: aviso: ${aviso}`);
  console.log(`  script: ${resultado.caminhos.script}`);
  console.log(`  relatório: ${resultado.caminhos.relatorioJson}`);
  console.log(`  relatório (md): ${resultado.caminhos.relatorioMd}`);
  return resultado.codigo;
}

const executadoDiretamente = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (executadoDiretamente) {
  try {
    process.exitCode = principal(process.argv.slice(2));
  } catch (err) {
    console.error(`bancada-blender: ${err.message}`);
    process.exitCode = 1;
  }
}
