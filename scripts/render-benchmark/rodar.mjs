// W6 — orquestrador da bancada: converte a cena, prepara o roteiro do ConstructCraft,
// roda o render deles (quando pedido), mede o tempo de parede, chama a nossa ferramenta
// de comparação (scripts/render-compare/cli.mjs) e grava `placar.json` + `placar.md`.
//
// Sem `--constructcraft` nada externo roda: só os arquivos preparados e o placar vazio.
// O ConstructCraft (GPL-3.0-or-later) é usado SÓ como régua de imagem; nenhum código ou
// texto dele é copiado.
//
// Uso: node scripts/render-benchmark/rodar.mjs --cena <cena.json> --shot <id> --out <pasta>
//        [--constructcraft <binario>] [--nossa <png>] [--shots <shots.json>]
//        [--sol <sol.json>] [--tempo-limite <segundos>]

import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { carregarCena, escreverObj } from './cena-para-obj.mjs';
import { SHOTS_PADRAO, SOL_PADRAO, carregarShot, escreverComandos, normalizarSol } from './camera-para-comandos.mjs';
import { ErroDeUso, comUso, garantirPasta, lerArgumentos, lerJson, slug } from './comum.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CLI_COMPARE = path.resolve(AQUI, '../render-compare/cli.mjs');

const USO =
  'uso: node scripts/render-benchmark/rodar.mjs --cena <cena.json> --shot <id> --out <pasta> [--constructcraft <binario>] [--nossa <png>] [--shots <shots.json>] [--sol <sol.json>] [--tempo-limite <segundos>]';

/** Itens do checklist visual (nota 0–5), preenchidos depois pela dupla e pelo dono. */
export const CHECKLIST = Object.freeze([
  { id: 'sombras-suaves', rotulo: 'Sombras suaves' },
  { id: 'luz-indireta', rotulo: 'Luz indireta / cor que rebate' },
  { id: 'vidro', rotulo: 'Vidro' },
  { id: 'textura', rotulo: 'Textura' },
  { id: 'ruido-tempo-igual', rotulo: 'Ruído em tempo igual' },
  { id: 'exposicao-cor', rotulo: 'Exposição / cor' },
  { id: 'nitidez-bordas', rotulo: 'Nitidez de bordas' },
]);

function checklistVazio() {
  return CHECKLIST.map((item) => ({ id: item.id, rotulo: item.rotulo, nota: null, observacao: '' }));
}

function formatar(valor, casas) {
  return Number.isFinite(valor) ? valor.toFixed(casas) : '—';
}

function paragrafoLista(itens, vazio = 'Nenhum.') {
  if (!itens || itens.length === 0) return [vazio];
  return itens.map((item) => `- ${item}`);
}

function placarMarkdown(placar) {
  const linhas = [];
  linhas.push(`# Placar — ${placar.caseId ?? `${placar.cena ?? '?'}/${placar.shot}`}`);
  linhas.push('');
  linhas.push(`**Estado:** ${placar.estado}  `);
  linhas.push(`**Cena:** ${placar.cena ?? '—'} · **Shot:** ${placar.shot} · **Resolução:** ${placar.resolucao.width}×${placar.resolucao.height}`);
  linhas.push('');
  linhas.push('## Tempo e imagem');
  linhas.push('');
  linhas.push('| Item | Valor |');
  linhas.push('|---|---|');
  linhas.push(`| Tempo de parede do render deles | ${Number.isFinite(placar.tempoDoRenderDelesMs) ? `${Math.round(placar.tempoDoRenderDelesMs)} ms` : '—'} |`);
  linhas.push(`| SSIM (M1) | ${formatar(placar.ssim, 6)} |`);
  linhas.push(`| ΔE2000 médio (M2) | ${formatar(placar.deltaE.media, 4)} |`);
  linhas.push(`| ΔE2000 P95 (M2) | ${formatar(placar.deltaE.p95, 4)} |`);
  linhas.push(`| ΔE2000 máximo (M2) | ${formatar(placar.deltaE.max, 4)} |`);
  linhas.push(`| Bhattacharyya (M3) | ${formatar(placar.histograma.bhattacharyya, 6)} |`);
  linhas.push(
    `| Percentis em stops (B−A) | P1 ${formatar(placar.histograma.diferencaStops.p1, 3)} · P50 ${formatar(placar.histograma.diferencaStops.p50, 3)} · P99 ${formatar(placar.histograma.diferencaStops.p99, 3)} |`,
  );
  linhas.push('');
  linhas.push('## Checklist (nota 0–5, preencher depois)');
  linhas.push('');
  linhas.push('A dupla `revisar-imagem.sh` (deepseek-v4.1-flash + qwen3.8-flash) preenche nota e observação; a decisão final é do dono.');
  linhas.push('');
  linhas.push('| Item | Nota | Observação |');
  linhas.push('|---|---|---|');
  for (const item of placar.checklist) {
    linhas.push(`| ${item.rotulo} | ${item.nota ?? '—'} | ${item.observacao || ''} |`);
  }
  linhas.push('');
  linhas.push('## Diferenças inevitáveis');
  linhas.push('');
  for (const diferenca of paragrafoLista(placar.diferencas)) linhas.push(diferenca);
  linhas.push('');
  linhas.push('## Avisos');
  linhas.push('');
  for (const aviso of paragrafoLista(placar.avisos)) linhas.push(aviso);
  linhas.push('');
  linhas.push('## Arquivos');
  linhas.push('');
  linhas.push(`- OBJ: \`${placar.preparo.obj}\``);
  linhas.push(`- MTL: \`${placar.preparo.mtl}\``);
  linhas.push(`- Comandos: \`${placar.preparo.comandos}\``);
  linhas.push(`- Câmera (opcional): \`${placar.preparo.cameraArquivo}\``);
  linhas.push(`- Vista: \`${placar.preparo.vista}\``);
  linhas.push(`- Imagem deles: \`${placar.imagens.deles}\``);
  if (placar.imagens.nossa) linhas.push(`- Nossa imagem: \`${placar.imagens.nossa}\``);
  if (placar.comparacao) {
    linhas.push(`- Métricas: \`${placar.comparacao.metricsJson}\``);
    linhas.push(`- Relatório: \`${placar.comparacao.reportHtml}\``);
  }
  linhas.push('');
  return linhas.join('\n');
}

/**
 * Executa a bancada inteira e devolve `{ placar, caminhos, codigo }`.
 * `codigo`: 0 = ok; 2 = o ConstructCraft falhou ou não gravou o PNG (o placar fica com o erro).
 */
export function executarBenchmark(opcoes = {}) {
  const { cena, shot, out, constructcraft = null, nossa = null, shots = null, sol = null, tempoLimiteMs = 0 } = opcoes;
  if (!cena) throw new ErroDeUso(comUso('falta --cena <cena.json>', USO));
  if (!shot) throw new ErroDeUso(comUso('falta --shot <id>', USO));
  if (!out) throw new ErroDeUso(comUso('falta --out <pasta>', USO));

  const cenaPath = path.resolve(cena);
  if (!existsSync(cenaPath)) throw new ErroDeUso(`cena não encontrada: ${cenaPath}`);
  const { snapshot, nome: nomeDaCena } = carregarCena(cenaPath);
  const achado = carregarShot(path.resolve(shots ?? SHOTS_PADRAO), shot);
  const outAbs = path.resolve(out);
  const preparadoDir = garantirPasta(path.join(outAbs, 'preparado'));
  const dirDeles = garantirPasta(path.join(outAbs, 'constructcraft'));
  const baseShot = slug(achado.shot.id);
  const avisos = [];
  if (!constructcraft && nossa) {
    avisos.push('--nossa ignorado sem --constructcraft: não há render deles nesta rodada');
  }

  if (nomeDaCena && achado.cena.nome && nomeDaCena !== achado.cena.nome) {
    avisos.push(
      `a cena "${nomeDaCena}" não é a do shot ("${achado.cena.nome}"): confirme que a câmera de ${achado.shot.id} descreve esta cena`,
    );
  }

  const objeto = escreverObj(snapshot, preparadoDir, { nome: 'cena', baseDir: path.dirname(cenaPath) });
  avisos.push(...objeto.avisos);

  const pngPath = path.join(dirDeles, `${baseShot}.png`);
  const exrPath = path.join(dirDeles, `${baseShot}.exr`);
  const projetoPath = path.join(dirDeles, `${baseShot}.ccad`);
  const solNormalizado = normalizarSol(sol ?? SOL_PADRAO);
  const comandos = escreverComandos({
    shot: achado.shot,
    cena: achado.cena,
    out: preparadoDir,
    objPath: objeto.objPath,
    pngPath,
    exrPath,
    projetoPath,
    sol: solNormalizado,
    defaults: achado.defaults,
  });

  const preparo = {
    t: 'render.benchmark.preparo',
    version: 1,
    caseId: achado.shot.caseId ?? null,
    cena: nomeDaCena,
    shot: achado.shot.id,
    resolucao: comandos.vista.resolucao,
    camera: comandos.vista.camera,
    sol: comandos.vista.sol,
    obj: objeto.objPath,
    mtl: objeto.mtlPath,
    texturas: objeto.texturas.map((t) => ({ id: t.id, relativo: t.relativo, destino: t.destino })),
    estatisticas: objeto.estatisticas,
    comandos: comandos.comandosPath,
    cameraArquivo: comandos.cameraPath,
    vista: comandos.vistaPath,
    saidas: { png: pngPath, exr: exrPath, projeto: projetoPath },
    constructcraft: constructcraft ? path.resolve(constructcraft) : null,
  };
  const preparoPath = path.join(outAbs, 'preparo.json');
  writeFileSync(preparoPath, `${JSON.stringify(preparo, null, 2)}\n`, 'utf8');

  let tempoDoRenderDelesMs = null;
  let exitCode = null;
  let erroDoProcesso = null;
  if (constructcraft) {
    const binario = path.resolve(constructcraft);
    if (!existsSync(binario) || !statSync(binario).isFile()) {
      throw new ErroDeUso(`binário do ConstructCraft não encontrado: ${binario}`);
    }
    try {
      accessSync(binario, constants.X_OK);
    } catch {
      throw new ErroDeUso(`binário do ConstructCraft não é executável: ${binario}`);
    }
    // Um PNG/EXR de execução anterior na mesma pasta não pode ser confundido com o desta rodada.
    rmSync(pngPath, { force: true });
    rmSync(exrPath, { force: true });
    const inicio = process.hrtime.bigint();
    const resultado = spawnSync(binario, ['script', comandos.comandosPath], {
      cwd: outAbs,
      encoding: 'utf8',
      timeout: tempoLimiteMs > 0 ? tempoLimiteMs : undefined,
      maxBuffer: 64 * 1024 * 1024,
    });
    tempoDoRenderDelesMs = Number(process.hrtime.bigint() - inicio) / 1e6;
    exitCode = resultado.status;
    if (resultado.error) erroDoProcesso = resultado.error.message;
    if (resultado.status !== 0) {
      const detalhe = `${resultado.stderr ?? ''}\n${resultado.stdout ?? ''}`.trim().split('\n').slice(-8).join('\n');
      avisos.push(
        `ConstructCraft saiu com código ${resultado.status}${erroDoProcesso ? ` (${erroDoProcesso})` : ''}${detalhe ? `: ${detalhe}` : ''}`,
      );
    }
  }

  const pngExiste = existsSync(pngPath);
  const exrExiste = existsSync(exrPath);
  if (constructcraft && !pngExiste) avisos.push(`o ConstructCraft não gravou o PNG esperado: ${pngPath}`);

  let metrics = null;
  let comparacao = null;
  if (constructcraft && pngExiste) {
    if (!nossa) {
      avisos.push('sem --nossa: SSIM/ΔE/histograma ficaram vazios');
    } else {
      const nossaPath = path.resolve(nossa);
      if (!existsSync(nossaPath)) throw new ErroDeUso(`nossa imagem não encontrada: ${nossaPath}`);
      const dirComparacao = garantirPasta(path.join(outAbs, 'comparacao'));
      const resultado = spawnSync(process.execPath, [CLI_COMPARE, pngPath, nossaPath, '--out', dirComparacao], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      if (resultado.status === 0) {
        const metricsPath = path.join(dirComparacao, 'metrics.json');
        metrics = lerJson(metricsPath, 'métricas');
        comparacao = { metricsJson: metricsPath, reportHtml: path.join(dirComparacao, 'report.html') };
      } else {
        const detalhe = `${resultado.stderr ?? ''}\n${resultado.stdout ?? ''}`.trim();
        avisos.push(`render-compare saiu com código ${resultado.status}${detalhe ? `: ${detalhe}` : ''}`);
      }
    }
  }

  const deltaE = metrics
    ? { media: metrics.deltaE.mean, p95: metrics.deltaE.p95, max: metrics.deltaE.max }
    : { media: null, p95: null, max: null };
  const histograma = metrics
    ? { bhattacharyya: metrics.histograma.bhattacharyya, diferencaStops: metrics.histograma.diferencaStops }
    : { bhattacharyya: null, diferencaStops: { p1: null, p50: null, p99: null } };
  const estado = !constructcraft ? 'preparado' : metrics ? 'comparado' : 'renderizado';

  const placar = {
    t: 'render.benchmark.placar',
    version: 1,
    estado,
    caseId: achado.shot.caseId ?? null,
    cena: nomeDaCena,
    shot: achado.shot.id,
    resolucao: comandos.vista.resolucao,
    tempoDoRenderDelesMs,
    ssim: metrics ? metrics.ssim : null,
    deltaE,
    histograma,
    constructcraft: {
      binario: constructcraft ? path.resolve(constructcraft) : null,
      exitCode,
      erro: erroDoProcesso,
      png: pngPath,
      exr: exrPath,
      pngExiste,
      exrExiste,
    },
    imagens: { deles: pngPath, nossa: nossa ? path.resolve(nossa) : null },
    comparacao,
    checklist: checklistVazio(),
    notas: { dupla: null, dono: null, media: null },
    avisos,
    diferencas: comandos.diferencas,
    preparo: {
      obj: objeto.objPath,
      mtl: objeto.mtlPath,
      texturas: objeto.texturas.map((t) => t.relativo),
      estatisticas: objeto.estatisticas,
      comandos: comandos.comandosPath,
      cameraArquivo: comandos.cameraPath,
      vista: comandos.vistaPath,
      manifest: preparoPath,
      saidas: preparo.saidas,
    },
  };

  const placarJsonPath = path.join(outAbs, 'placar.json');
  const placarMdPath = path.join(outAbs, 'placar.md');
  writeFileSync(placarJsonPath, `${JSON.stringify(placar, null, 2)}\n`, 'utf8');
  writeFileSync(placarMdPath, placarMarkdown(placar), 'utf8');

  const codigo = constructcraft && (!pngExiste || exitCode !== 0) ? 2 : 0;
  return {
    placar,
    codigo,
    caminhos: {
      out: outAbs,
      preparo: preparoPath,
      placarJson: placarJsonPath,
      placarMd: placarMdPath,
      obj: objeto.objPath,
      mtl: objeto.mtlPath,
      comandos: comandos.comandosPath,
      camera: comandos.cameraPath,
      vista: comandos.vistaPath,
      png: pngPath,
      exr: exrPath,
    },
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function principal(argv) {
  const args = lerArgumentos(argv, {
    comValor: ['cena', 'shot', 'out', 'constructcraft', 'nossa', 'shots', 'sol', 'tempo-limite'],
  });
  if (args.ajuda) {
    console.log(USO);
    return 0;
  }
  const tempoLimiteSegundos = args['tempo-limite'] !== undefined ? Number(args['tempo-limite']) : 0;
  if (!Number.isFinite(tempoLimiteSegundos) || tempoLimiteSegundos < 0) {
    throw new ErroDeUso(`--tempo-limite inválido: ${args['tempo-limite']}`);
  }
  const sol = args.sol ? lerJson(path.resolve(args.sol), 'sol') : null;
  const resultado = executarBenchmark({
    cena: args.cena,
    shot: args.shot,
    out: args.out,
    constructcraft: args.constructcraft ?? null,
    nossa: args.nossa ?? null,
    shots: args.shots ?? null,
    sol,
    tempoLimiteMs: tempoLimiteSegundos * 1000,
  });
  const p = resultado.placar;
  const tempo = Number.isFinite(p.tempoDoRenderDelesMs) ? `${Math.round(p.tempoDoRenderDelesMs)} ms` : 'não medido';
  console.log(`rodar: ${p.estado} — ${p.caseId ?? `${p.cena}/${p.shot}`}; tempo deles: ${tempo}`);
  if (Number.isFinite(p.ssim)) {
    console.log(
      `  SSIM ${p.ssim.toFixed(6)} | ΔE médio ${p.deltaE.media.toFixed(4)} P95 ${p.deltaE.p95.toFixed(4)} | stops P1/P50/P99 ${p.histograma.diferencaStops.p1.toFixed(3)}/${p.histograma.diferencaStops.p50.toFixed(3)}/${p.histograma.diferencaStops.p99.toFixed(3)}`,
    );
  }
  for (const aviso of p.avisos) console.error(`rodar: aviso: ${aviso}`);
  console.log(`  placar: ${resultado.caminhos.placarJson}`);
  console.log(`  relatório: ${resultado.caminhos.placarMd}`);
  console.log(`  câmera (opcional): ${resultado.caminhos.camera}`);
  return resultado.codigo;
}

const executadoDiretamente = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (executadoDiretamente) {
  try {
    process.exitCode = principal(process.argv.slice(2));
  } catch (err) {
    console.error(`rodar: ${err.message}`);
    process.exitCode = 1;
  }
}
