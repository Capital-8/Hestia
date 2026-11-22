// W6 — gera o roteiro de comandos do ConstructCraft para um shot nosso: importa o OBJ,
// cria a vista 3D com a mesma câmera, o mesmo sol e a mesma resolução e renderiza PNG + EXR.
//
// O ConstructCraft (GPL-3.0-or-later, repositório de francisreboucas) é usado SÓ como régua
// de imagem: nenhum código nem texto dele é copiado para o nosso repositório.
//
// O arquivo gerado é JSONL (um `{"command": ..., "args": {...}}` por linha, rodado com
// `ccad script <arquivo>`) com comentários `//` no topo — o formato que o `ccad` aceita.
//
// Uso: node scripts/render-benchmark/camera-para-comandos.mjs --shot <id> --obj <cena.obj> --out <pasta>
//        [--shots shots.json] [--png x.png] [--exr x.exr] [--projeto x.ccad] [--nome-cena nome] [--sol sol.json]

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ErroDeUso,
  comUso,
  formatarNumero,
  garantirPasta,
  lerArgumentos,
  lerJson,
  slug,
  vetor3,
} from './comum.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const SHOTS_PADRAO = path.resolve(AQUI, '../../tests/render/reference/shots.json');

const USO =
  'uso: node scripts/render-benchmark/camera-para-comandos.mjs --shot <id> --obj <cena.obj> --out <pasta> [--shots shots.json] [--png x.png] [--exr x.exr] [--projeto x.ccad] [--nome-cena nome] [--sol sol.json]';

// Sol do benchmark (BENCHMARK §1.2 e case.example.json): 21/mar 15:00, São Paulo, UTC−3.
// O ConstructCraft deriva azimute/elevação destes campos (mesma hora/local = mesmo sol).
export const SOL_PADRAO = Object.freeze({
  date: '2026-03-21',
  time: '15:00',
  latitude: -23.55,
  longitude: -46.63,
  utcOffset: -3,
  trueNorthDeg: 0,
});

// ---------------------------------------------------------------------------
// Normalização de sol, câmera e resolução
// ---------------------------------------------------------------------------

function numero(valor, rotulo, { min = -Infinity, max = Infinity } = {}) {
  if (!Number.isFinite(valor) || valor < min || valor > max) {
    throw new ErroDeUso(`${rotulo} inválido: ${JSON.stringify(valor)} (esperava número entre ${min} e ${max})`);
  }
  return valor;
}

function horaParaTexto(valor) {
  if (typeof valor === 'string' && /^\d{1,2}:\d{2}$/.test(valor.trim())) {
    const [h, m] = valor.trim().split(':');
    const hh = Number.parseInt(h, 10);
    const mm = Number.parseInt(m, 10);
    if (hh < 0 || hh > 24 || mm < 0 || mm > 59) throw new ErroDeUso(`hora inválida: "${valor}"`);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  if (Number.isFinite(valor) && valor >= 0 && valor <= 24) {
    const total = Math.round(valor * 60);
    return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }
  throw new ErroDeUso(`hora inválida: ${JSON.stringify(valor)} (esperava "HH:MM" ou decimal 0–24)`);
}

/**
 * Aceita o sol no formato do nosso case.json (`date`, `hour`, `lat`, `lon`, `tz`,
 * `trueNorthDeg`) ou já normalizado, e devolve os campos que o ConstructCraft entende.
 */
export function normalizarSol(entrada = SOL_PADRAO) {
  const s = entrada && typeof entrada === 'object' ? entrada : {};
  const date = s.date ?? s.data ?? SOL_PADRAO.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new ErroDeUso(`sol: data inválida ${JSON.stringify(date)} (esperava YYYY-MM-DD)`);
  }
  const time = horaParaTexto(s.time ?? s.hora ?? s.hour ?? SOL_PADRAO.time);
  const latitude = numero(s.latitude ?? s.lat ?? SOL_PADRAO.latitude, 'sol: latitude', { min: -90, max: 90 });
  const longitude = numero(s.longitude ?? s.lon ?? SOL_PADRAO.longitude, 'sol: longitude', { min: -180, max: 180 });
  const utcOffset = numero(s.utcOffset ?? s.utc_offset ?? s.tz ?? SOL_PADRAO.utcOffset, 'sol: fuso', { min: -12, max: 14 });
  const trueNorthDeg = numero(s.trueNorthDeg ?? s.norteVerdadeiro ?? SOL_PADRAO.trueNorthDeg, 'sol: norte verdadeiro', {
    min: -180,
    max: 180,
  });
  return { date, time, latitude, longitude, utcOffset, trueNorthDeg };
}

function resolucaoDoShot(shot, defaults) {
  const r = shot.resolution ?? defaults?.resolution ?? { width: 1920, height: 1080 };
  const width = Math.trunc(numero(r.width, 'resolução: largura', { min: 16, max: 8192 }));
  const height = Math.trunc(numero(r.height, 'resolução: altura', { min: 16, max: 8192 }));
  return { width, height };
}

function cameraDoShot(shot, defaults) {
  const camera = shot.camera ?? {};
  const pos = vetor3(camera.pos ?? camera.position, `camera.posição do shot "${shot.id}"`);
  const target = vetor3(camera.target, `camera.alvo do shot "${shot.id}"`);
  const up = camera.up ? vetor3(camera.up, `camera.up do shot "${shot.id}"`) : [0, 0, 1];
  const fovYDeg = numero(camera.fovYDeg ?? defaults?.fovYDeg ?? 60, `camera.fovYDeg do shot "${shot.id}"`, {
    min: 10,
    max: 120,
  });
  const near = numero(camera.near ?? defaults?.near ?? 0.1, `camera.near do shot "${shot.id}"`, { min: 1e-6 });
  const far = numero(camera.far ?? defaults?.far ?? 1000, `camera.far do shot "${shot.id}"`, { min: near });
  return { pos, target, up, fovYDeg, near, far };
}

// ---------------------------------------------------------------------------
// shots.json
// ---------------------------------------------------------------------------

/** Acha um shot por `id` ou `caseId` e devolve `{ shot, cena, arquivo }`. */
export function carregarShot(arquivoShots, id) {
  const doc = lerJson(arquivoShots, 'shots');
  const cenas = Array.isArray(doc.scenes) ? doc.scenes : [];
  const disponiveis = [];
  for (const cena of cenas) {
    for (const shot of cena.shots ?? []) {
      if (typeof shot?.id === 'string') disponiveis.push(shot.id);
      if (shot?.id === id || shot?.caseId === id) {
        return {
          shot,
          cena: { nome: cena.scene ?? null, versao: cena.sceneVersion ?? null, arquivo: cena.file ?? null },
          defaults: doc.defaults ?? null,
          arquivo: arquivoShots,
        };
      }
    }
  }
  throw new ErroDeUso(
    `shot "${id}" não existe em "${arquivoShots}" (disponíveis: ${disponiveis.length > 0 ? disponiveis.join(', ') : 'nenhum'})`,
  );
}

// ---------------------------------------------------------------------------
// Roteiro
// ---------------------------------------------------------------------------

function listaDiferencas({ trueNorthDeg }) {
  const diferencas = [
    'Céu: o nosso é o céu físico 4D (SPEC-ATMOSFERA-V2); o do ConstructCraft é procedural, sem a mesma LUT, disco solar nem horizonte. Compare o modelo, não o gradiente do céu.',
    'Tonemap/exposição: o nosso usa ACES Hill com exposição manual (0 EV); o deles usa Filmic com exposição em stops (aqui 0 EV). A cor final não é comparável ponto a ponto: julgue estrutura, sombras, luz indireta, vidro, textura, ruído e bordas.',
    'Unidades/eixos: OBJ em metros e Z para cima, importado com units=m e z_up=true e merge=true (merge preserva as coordenadas; sem merge o ConstructCraft reposiciona pelo centro da planta).',
    'Câmera: a API documentada do ConstructCraft não expõe um setter da câmera da vista 3D — a vista guarda a pose e o view_render usa a que estiver nela. A pose exata está em "Câmera (JSON)" e no .vista.json; se o render sair enquadrado pelo modelo ("fitted"), aplique a pose no painel 3D antes do view_render, senão SSIM/ΔE não valem.',
    'Materiais: o MTL clássico não tem metalness/roughness; Ks/Ns aproximam gloss/metalness e o ConstructCraft pode tratar Kd como linear. Confira a cor nas primeiras imagens antes de tirar nota de exposição/cor.',
    'Normais: o obj_import do ConstructCraft ignora `vn` e calcula a normal por face — esferas e cilindros saem facetados; o nosso usa as normais suaves do snapshot. Não confunda facetas com falta de nitidez.',
    'Ruído: o path tracer deles é CPU e o nosso still é GPU/CPU; o placar anota o tempo de parede e a revisão deve comparar ruído em tempo equivalente, não em amostras iguais.',
  ];
  if (trueNorthDeg !== 0) {
    diferencas.push(
      `Norte verdadeiro: a nossa atmosfera gira o sol em ${formatarNumero(trueNorthDeg)}°; o view_set do ConstructCraft não tem esse campo, então o sol deles fica no norte do projeto — gire o OBJ ou o sol antes de comparar sombras.`,
    );
  }
  return diferencas;
}

/**
 * Gera o texto JSONL do roteiro, o `view_set` opcional de câmera e o `vista.json`
 * (fonte da verdade de câmera/sol/resolução). Todos os caminhos de saída vão absolutos.
 */
export function gerarComandos({
  shot,
  cena = null,
  objPath,
  pngPath,
  exrPath,
  projetoPath = null,
  sol = SOL_PADRAO,
  defaults = null,
} = {}) {
  if (!shot || typeof shot !== 'object' || typeof shot.id !== 'string') {
    throw new ErroDeUso('gerarComandos: falta o shot (com id)');
  }
  for (const [rotulo, valor] of [
    ['objPath', objPath],
    ['pngPath', pngPath],
    ['exrPath', exrPath],
  ]) {
    if (typeof valor !== 'string' || valor.length === 0) throw new ErroDeUso(`gerarComandos: falta ${rotulo}`);
  }
  if (projetoPath !== null && typeof projetoPath !== 'string') throw new ErroDeUso('gerarComandos: projetoPath inválido');

  const camera = cameraDoShot(shot, defaults);
  const resolucao = resolucaoDoShot(shot, defaults);
  const solNormalizado = normalizarSol(sol);
  const nomeVista = `bench-${slug(shot.id)}`;
  const diferencas = listaDiferencas(solNormalizado);
  const cameraJson = {
    position: camera.pos,
    target: camera.target,
    up: camera.up,
    fovYDeg: camera.fovYDeg,
    near: camera.near,
    far: camera.far,
    width: resolucao.width,
    height: resolucao.height,
  };

  const comentarios = [
    '// ConstructCraft (GPL-3.0-or-later) usado SÓ como régua de imagem: nenhum código ou texto dele é copiado.',
    `// Hestia -> ConstructCraft: shot ${shot.id}${shot.caseId ? ` (${shot.caseId})` : ''}.`,
    `// Câmera: posição (${camera.pos.map((v) => formatarNumero(v)).join(', ')}) m; alvo (${camera.target.map((v) => formatarNumero(v)).join(', ')}) m; up (${camera.up.map((v) => formatarNumero(v)).join(', ')}); FOV vertical ${formatarNumero(camera.fovYDeg)}°; ${resolucao.width}×${resolucao.height}; near ${formatarNumero(camera.near)}; far ${formatarNumero(camera.far)}.`,
    `// Câmera (JSON): ${JSON.stringify(cameraJson)}`,
    '// Câmera: o arquivo .camera.jsonl ao lado traz um view_set opcional com `params.camera` — campo NÃO documentado, confira com `ccad schema view_set` antes de rodar. Se recusar, aplique a pose no painel 3D do projeto salvo e repita o view_render.',
    `// Sol: ${solNormalizado.date} ${solNormalizado.time} (UTC${solNormalizado.utcOffset >= 0 ? '+' : ''}${solNormalizado.utcOffset}), lat ${formatarNumero(solNormalizado.latitude)}, lon ${formatarNumero(solNormalizado.longitude)}, norte verdadeiro ${formatarNumero(solNormalizado.trueNorthDeg)}° — o ConstructCraft deriva azimute/elevação; confira com \`ccad run sun_position\`.`,
    '// Diferenças inevitáveis para a análise:',
    ...diferencas.map((d) => `//  - ${d}`),
  ];

  const solConstructCraft = {
    date: solNormalizado.date,
    time: solNormalizado.time,
    latitude: solNormalizado.latitude,
    longitude: solNormalizado.longitude,
    utc_offset: solNormalizado.utcOffset,
  };
  const configuracoesDoRender = {
    width: resolucao.width,
    height: resolucao.height,
    fov_deg: camera.fovYDeg,
    exposure: 0,
    tone_map: 'Filmic',
    clamp: 0,
    clay: false,
  };

  const comandos = [
    { command: 'project_new', args: { template: 'metric' } },
    { command: 'obj_import', args: { path: objPath, merge: true, units: 'm', z_up: true, position: [0, 0], rotation: 0 } },
    { command: 'view_create', args: { kind: 'three_d', name: nomeVista } },
    {
      command: 'view_set',
      args: { view: nomeVista, sun: solConstructCraft, render: configuracoesDoRender },
    },
  ];
  if (projetoPath) comandos.push({ command: 'project_save', args: { path: projetoPath } });
  const settingsRender = { width: resolucao.width, height: resolucao.height, fov_deg: camera.fovYDeg };
  comandos.push({ command: 'view_render', args: { path: pngPath, view: nomeVista, settings: settingsRender } });
  comandos.push({ command: 'view_render', args: { path: exrPath, view: nomeVista, settings: settingsRender } });

  const texto = `${[...comentarios, ...comandos.map((c) => JSON.stringify(c))].join('\n')}\n`;
  const cameraTexto = `${[
    '// CÂMERA (opcional, NÃO validada): o roteiro principal renderiza sem pose explícita porque a',
    '// API documentada do ConstructCraft não expõe setter da câmera da vista 3D. Confira o campo',
    '// com `ccad schema view_set`; se este `params.camera` for aceito, rode este arquivo com',
    '// `ccad -p <shot>.ccad script <shot>.camera.jsonl` e repita os dois view_render.',
    JSON.stringify({
      command: 'view_set',
      args: {
        view: nomeVista,
        params: { camera: { position: camera.pos, target: camera.target, up: camera.up, fov_deg: camera.fovYDeg } },
      },
    }),
  ].join('\n')}\n`;
  const vista = {
    t: 'render.benchmark.vista',
    version: 1,
    caseId: shot.caseId ?? null,
    shot: shot.id,
    cena: cena ? { nome: cena.nome ?? null, versao: cena.versao ?? null, arquivo: cena.arquivo ?? null } : null,
    camera: {
      projection: 'perspective',
      position: camera.pos,
      target: camera.target,
      up: camera.up,
      fovYDeg: camera.fovYDeg,
      near: camera.near,
      far: camera.far,
    },
    resolucao,
    sol: solNormalizado,
    solConstructCraft,
    configuracoesDoRender,
    saidas: { obj: objPath, png: pngPath, exr: exrPath, projeto: projetoPath },
    diferencas,
    comandos: comandos.length,
  };

  return { texto, cameraTexto, vista, comandos, diferencas };
}

/** Grava `<out>/<shot>.comandos.jsonl`, `<out>/<shot>.camera.jsonl` e `<out>/<shot>.vista.json`. */
export function escreverComandos(opcoes) {
  const { shot, out } = opcoes;
  if (!shot || typeof shot.id !== 'string') throw new ErroDeUso('escreverComandos: falta o shot (com id)');
  if (typeof out !== 'string' || out.length === 0) throw new ErroDeUso('escreverComandos: falta a pasta de saída');
  garantirPasta(out);
  const { texto, cameraTexto, vista, diferencas } = gerarComandos(opcoes);
  const base = path.join(out, `${slug(shot.id)}`);
  const comandosPath = `${base}.comandos.jsonl`;
  const cameraPath = `${base}.camera.jsonl`;
  const vistaPath = `${base}.vista.json`;
  writeFileSync(comandosPath, texto, 'utf8');
  writeFileSync(cameraPath, cameraTexto, 'utf8');
  writeFileSync(vistaPath, `${JSON.stringify(vista, null, 2)}\n`, 'utf8');
  return { comandosPath, cameraPath, vistaPath, texto, vista, diferencas };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function principal(argv) {
  const args = lerArgumentos(argv, {
    comValor: ['shot', 'obj', 'out', 'shots', 'png', 'exr', 'projeto', 'nome-cena', 'sol'],
  });
  if (args.ajuda) {
    console.log(USO);
    return 0;
  }
  if (!args.shot) throw new ErroDeUso(comUso('falta --shot <id>', USO));
  if (!args.obj) throw new ErroDeUso(comUso('falta --obj <cena.obj>', USO));
  if (!args.out) throw new ErroDeUso(comUso('falta --out <pasta>', USO));

  const arquivoShots = path.resolve(args.shots ?? SHOTS_PADRAO);
  const { shot, cena, defaults } = carregarShot(arquivoShots, args.shot);
  const out = path.resolve(args.out);
  const base = path.join(out, slug(shot.id));
  const sol = args.sol ? lerJson(path.resolve(args.sol), 'sol') : SOL_PADRAO;
  const resultado = escreverComandos({
    shot,
    cena: args['nome-cena'] ? { nome: args['nome-cena'], versao: cena.versao, arquivo: cena.arquivo } : cena,
    out,
    objPath: path.resolve(args.obj),
    pngPath: path.resolve(args.png ?? `${base}.png`),
    exrPath: path.resolve(args.exr ?? `${base}.exr`),
    projetoPath: path.resolve(args.projeto ?? `${base}.ccad`),
    sol,
    defaults,
  });
  console.log(`camera-para-comandos: shot ${shot.id} (${resultado.vista.camera.position.join(', ')})`);
  console.log(`  ${resultado.comandosPath}`);
  console.log(`  ${resultado.cameraPath} (opcional; confira \`ccad schema view_set\`)`);
  console.log(`  ${resultado.vistaPath}`);
  return 0;
}

const executadoDiretamente = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (executadoDiretamente) {
  try {
    process.exitCode = principal(process.argv.slice(2));
  } catch (err) {
    console.error(`camera-para-comandos: ${err.message}`);
    process.exitCode = 1;
  }
}
