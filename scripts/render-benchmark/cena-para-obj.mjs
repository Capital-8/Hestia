// W6 — converte uma cena nossa (SceneSnapshot, `render-scene/1.2`) em OBJ + MTL para o
// ConstructCraft (régua externa de imagem; ver scripts/render-benchmark/README.md).
//
// Convenções:
//  - metros e Z para cima (o `obj_import` do ConstructCraft recebe `z_up: true` e `units: "m"`);
//  - `Kd` em sRGB, que é a convenção do MTL: o `color` do snapshot já vem em sRGB
//    (CONTRATO-CENA §2.4), decodificamos com a EOTF exata para o linear-sRGB de trabalho e
//    recodificamos em sRGB — nunca `pow(2.2)`, nunca dupla codificação;
//  - um grupo (`g` + `usemtl`) por material dentro de cada objeto (`o`), preservando a
//    estrutura de entidades do snapshot;
//  - saída determinística: ordem de entrada, nada de data/hora/aleatoriedade.
//
// Uso: node scripts/render-benchmark/cena-para-obj.mjs --cena <cena.json> --out <pasta> [--nome cena]

import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { srgbToLinear } from '../render-compare/metrics.mjs';
import {
  ErroDeUso,
  comUso,
  extrairCena,
  formatarNumero,
  garantirPasta,
  lerArgumentos,
  lerJson,
  numeroFixo,
  sanitizarNome,
} from './comum.mjs';

const USO =
  'uso: node scripts/render-benchmark/cena-para-obj.mjs --cena <cena.json> --out <pasta> [--nome cena]';

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const COR_PADRAO = '#cccccc';
const GLOSS_PADRAO = 0.5;

// ---------------------------------------------------------------------------
// Cor: hex sRGB -> linear (espaço de trabalho) -> sRGB (convenção do Kd do MTL)
// ---------------------------------------------------------------------------

/** `#rgb` ou `#rrggbb` -> [r, g, b] em 0–255. */
export function hexParaRgb8(hex) {
  if (typeof hex !== 'string') throw new ErroDeUso(`cor de material inválida: ${JSON.stringify(hex)}`);
  const texto = hex.trim().replace(/^#/, '');
  const expandido = texto.length === 3 ? texto.split('').map((c) => c + c).join('') : texto;
  if (!/^[0-9a-fA-F]{6}$/.test(expandido)) {
    throw new ErroDeUso(`cor de material inválida: "${hex}" (esperava #rrggbb)`);
  }
  return [0, 2, 4].map((i) => Number.parseInt(expandido.slice(i, i + 2), 16));
}

/** OETF sRGB exata (IEC 61966-2-1): linear 0–1 -> sRGB 0–1. */
export function linearParaSrgb(valor) {
  const l = Math.min(1, Math.max(0, valor));
  if (l <= 0) return 0;
  if (l >= 1) return 1;
  return l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
}

/** `color` do snapshot (sRGB) -> componentes do `Kd` do MTL (sRGB), em 0–1. */
export function corParaKd(hex) {
  return hexParaRgb8(hex).map((v8) => linearParaSrgb(srgbToLinear(v8)));
}

// ---------------------------------------------------------------------------
// Transformações (matriz 4×4 em ordem de colunas, como no SceneSnapshot)
// ---------------------------------------------------------------------------

function multiplicarPonto(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

/** Normal pelo inverso-transposto da 3×3 (cofatores/determinante), normalizada. */
function transformarNormal(m, x, y, z) {
  const a00 = m[0];
  const a10 = m[1];
  const a20 = m[2];
  const a01 = m[4];
  const a11 = m[5];
  const a21 = m[6];
  const a02 = m[8];
  const a12 = m[9];
  const a22 = m[10];
  const c00 = a11 * a22 - a12 * a21;
  const c01 = -(a10 * a22 - a12 * a20);
  const c02 = a10 * a21 - a11 * a20;
  const c10 = -(a01 * a22 - a02 * a21);
  const c11 = a00 * a22 - a02 * a20;
  const c12 = -(a00 * a21 - a01 * a20);
  const c20 = a01 * a12 - a02 * a11;
  const c21 = -(a00 * a12 - a02 * a10);
  const c22 = a00 * a11 - a01 * a10;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  let nx;
  let ny;
  let nz;
  if (Math.abs(det) > 1e-12) {
    nx = (c00 * x + c01 * y + c02 * z) / det;
    ny = (c10 * x + c11 * y + c12 * z) / det;
    nz = (c20 * x + c21 * y + c22 * z) / det;
  } else {
    nx = a00 * x + a01 * y + a02 * z;
    ny = a10 * x + a11 * y + a12 * z;
    nz = a20 * x + a21 * y + a22 * z;
  }
  const comprimento = Math.hypot(nx, ny, nz);
  if (comprimento < 1e-12) return [0, 0, 1];
  return [nx / comprimento, ny / comprimento, nz / comprimento];
}

// ---------------------------------------------------------------------------
// Gerador puro (sem tocar no disco)
// ---------------------------------------------------------------------------

function gruposDaMalha(malha, entidade) {
  if (Array.isArray(malha.groups) && malha.groups.length > 0) return malha.groups;
  const indice = malha.indices?.length ?? 0;
  if (indice === 0) return [];
  return [{ start: 0, count: indice, materialId: entidade.materialIds?.[0] ?? null }];
}

function criarAcumulador() {
  const valores = [];
  const indices = new Map();
  return {
    valores,
    /** Devolve o índice 1-based do valor, criando-o na ordem de primeira aparição. */
    obter(chave, valor) {
      const existente = indices.get(chave);
      if (existente !== undefined) return existente;
      valores.push(valor);
      const indice = valores.length; // OBJ é 1-based
      indices.set(chave, indice);
      return indice;
    },
  };
}

function faceObj(v, vt, vn) {
  if (vt !== null && vn !== null) return `${v}/${vt}/${vn}`;
  if (vt !== null) return `${v}/${vt}`;
  if (vn !== null) return `${v}//${vn}`;
  return `${v}`;
}

/**
 * Gera os textos do OBJ e do MTL a partir de um SceneSnapshot.
 *
 * `texturas` mapeia `textureId` -> caminho relativo já resolvido (com `/`) a gravar em
 * `map_Kd`. Texturas sem caminho recebem um aviso e não geram `map_Kd`.
 */
export function gerarObjMtl(snapshot, { nomeObj = 'cena', texturas = {} } = {}) {
  const avisos = [];
  const materiaisPorId = new Map();
  for (const material of snapshot.materials ?? []) {
    if (material && typeof material.id === 'string') materiaisPorId.set(material.id, material);
  }

  const v = criarAcumulador();
  const vt = criarAcumulador();
  const vn = criarAcumulador();
  const nomesDeMaterial = new Map(); // materialId|null -> nome MTL
  const nomesUsados = new Set();
  const materiaisMtl = new Map(); // nome MTL -> { chave, material }
  const objetosUsados = new Set();
  const entidades = [];

  const nomeDoMaterial = (chave) => {
    const existente = nomesDeMaterial.get(chave);
    if (existente) return existente;
    let base = sanitizarNome(chave ?? 'sem_material', 'sem_material');
    let nome = base;
    let n = 2;
    while (nomesUsados.has(nome)) nome = `${base}_${n++}`;
    nomesUsados.add(nome);
    nomesDeMaterial.set(chave, nome);
    const material = chave === null ? null : materiaisPorId.get(chave) ?? null;
    if (chave !== null && material === null) {
      avisos.push(`material "${chave}" não está em snapshot.materials; usando Kd ${COR_PADRAO}`);
    }
    materiaisMtl.set(nome, { chave, material });
    return nome;
  };

  let totalFaces = 0;
  let totalGrupos = 0;

  for (const entidade of snapshot.entities ?? []) {
    if (!entidade || entidade.visible === false) continue;
    const malha = entidade.mesh;
    if (!malha || !Array.isArray(malha.positions) || malha.positions.length === 0) continue;
    const posicoes = malha.positions;
    const indices = Array.isArray(malha.indices) ? malha.indices : [];
    const normais = Array.isArray(malha.normals) ? malha.normals : null;
    const uvs = Array.isArray(malha.uvs) ? malha.uvs : null;
    if (indices.length === 0) continue;
    if (posicoes.length % 3 !== 0) throw new ErroDeUso(`entidade "${entidade.id}": positions com comprimento ${posicoes.length} (esperava múltiplo de 3)`);
    const transform = Array.isArray(entidade.transform) && entidade.transform.length === 16 ? entidade.transform : IDENTIDADE;
    const totalVertices = posicoes.length / 3;
    // Um face OBJ não pode misturar cantos com e sem vt/vn: só usa o atributo se ele cobre a malha inteira.
    const temNormais = Boolean(normais && normais.length >= totalVertices * 3);
    const temUvs = Boolean(uvs && uvs.length >= totalVertices * 2);

    let baseObjeto = sanitizarNome(entidade.id ?? entidade.name ?? 'entidade', 'entidade');
    let nomeObjeto = baseObjeto;
    let n = 2;
    while (objetosUsados.has(nomeObjeto)) nomeObjeto = `${baseObjeto}_${n++}`;
    objetosUsados.add(nomeObjeto);

    const porMaterial = new Map();
    for (const grupo of gruposDaMalha(malha, entidade)) {
      const inicio = grupo.start ?? 0;
      const quantidade = grupo.count ?? 0;
      if (inicio < 0 || quantidade < 0 || inicio + quantidade > indices.length) {
        throw new ErroDeUso(`entidade "${entidade.id}": grupo fora dos índices (${inicio}+${quantidade} > ${indices.length})`);
      }
      if (quantidade === 0) continue;
      if (quantidade % 3 !== 0) {
        avisos.push(`entidade "${entidade.id}": grupo com ${quantidade} índices (não múltiplo de 3); sobra ignorada`);
      }
      const chaveMaterial = typeof grupo.materialId === 'string' ? grupo.materialId : null;
      const nomeMaterial = nomeDoMaterial(chaveMaterial);
      let faces = porMaterial.get(nomeMaterial);
      if (!faces) {
        faces = [];
        porMaterial.set(nomeMaterial, faces);
      }
      for (let k = 0; k + 2 < quantidade; k += 3) {
        const cantos = [];
        for (let c = 0; c < 3; c++) {
          const indice = indices[inicio + k + c];
          if (!Number.isInteger(indice) || indice < 0 || indice >= totalVertices) {
            throw new ErroDeUso(`entidade "${entidade.id}": índice ${indice} fora da malha (${totalVertices} vértices)`);
          }
          const [x, y, z] = multiplicarPonto(transform, posicoes[indice * 3], posicoes[indice * 3 + 1], posicoes[indice * 3 + 2]);
          const chaveV = `${formatarNumero(x)} ${formatarNumero(y)} ${formatarNumero(z)}`;
          const iv = v.obter(chaveV, [formatarNumero(x), formatarNumero(y), formatarNumero(z)]);
          let it = null;
          if (temUvs && Number.isFinite(uvs[indice * 2]) && Number.isFinite(uvs[indice * 2 + 1])) {
            const u = formatarNumero(uvs[indice * 2]);
            const w = formatarNumero(uvs[indice * 2 + 1]);
            it = vt.obter(`${u} ${w}`, [u, w]);
          }
          let inorm = null;
          if (temNormais) {
            const [nx, ny, nz] = transformarNormal(transform, normais[indice * 3], normais[indice * 3 + 1], normais[indice * 3 + 2]);
            const chaveN = `${formatarNumero(nx)} ${formatarNumero(ny)} ${formatarNumero(nz)}`;
            inorm = vn.obter(chaveN, [formatarNumero(nx), formatarNumero(ny), formatarNumero(nz)]);
          }
          cantos.push(faceObj(iv, it, inorm));
        }
        if (cantos[0] === cantos[1] && cantos[1] === cantos[2]) continue; // triângulo degenerado
        faces.push(cantos.join(' '));
        totalFaces++;
      }
      totalGrupos++;
    }
    if (porMaterial.size > 0) entidades.push({ nome: nomeObjeto, porMaterial });
  }

  const linhas = [];
  linhas.push(`# Hestia -> ConstructCraft: ${nomeObj} (SceneSnapshot convertido por cena-para-obj.mjs)`);
  linhas.push('# Metros, Z para cima (X leste, Y norte, Z cima). Importe com units=m e z_up=true.');
  linhas.push('# Determinístico: mesma cena, mesmos bytes.');
  linhas.push(`mtllib ${nomeObj}.mtl`);
  linhas.push('');
  for (const p of v.valores) linhas.push(`v ${p.join(' ')}`);
  for (const t of vt.valores) linhas.push(`vt ${t.join(' ')}`);
  for (const norma of vn.valores) linhas.push(`vn ${norma.join(' ')}`);
  linhas.push('');
  for (const objeto of entidades) {
    linhas.push(`o ${objeto.nome}`);
    for (const [nomeMaterial, faces] of objeto.porMaterial) {
      linhas.push(`g ${nomeMaterial}`);
      linhas.push(`usemtl ${nomeMaterial}`);
      for (const face of faces) linhas.push(`f ${face}`);
    }
    linhas.push('');
  }
  const obj = `${linhas.join('\n').replace(/\n+$/, '')}\n`;

  const mtlLinhas = [];
  mtlLinhas.push(`# MTL de ${nomeObj} gerado por cena-para-obj.mjs`);
  mtlLinhas.push('# Kd em sRGB (convenção do MTL); Ns/Ks aproximam gloss/metalness, que o MTL clássico não tem.');
  for (const [nome, { chave, material }] of materiaisMtl) {
    const cor = material?.color ?? COR_PADRAO;
    let kd;
    try {
      kd = corParaKd(cor);
    } catch (err) {
      avisos.push(`material "${chave}": ${err.message}; usando Kd ${COR_PADRAO}`);
      kd = corParaKd(COR_PADRAO);
    }
    const gloss = Number.isFinite(material?.gloss) ? material.gloss : GLOSS_PADRAO;
    const metalness = Number.isFinite(material?.metalness) ? material.metalness : 0;
    const opacidade = Number.isFinite(material?.opacity) ? material.opacity : 1;
    const ks = kd.map((c) => 0.04 * (1 - metalness) + c * metalness);
    const ns = Math.max(0, Math.min(1000, 1000 * gloss * gloss));
    mtlLinhas.push('');
    mtlLinhas.push(`newmtl ${nome}`);
    mtlLinhas.push(`Kd ${kd.map((c) => numeroFixo(c, 3)).join(' ')}`);
    mtlLinhas.push(`Ks ${ks.map((c) => numeroFixo(c, 3)).join(' ')}`);
    mtlLinhas.push(`Ns ${numeroFixo(ns, 3)}`);
    if (opacidade < 1) mtlLinhas.push(`d ${numeroFixo(opacidade, 3)}`);
    mtlLinhas.push('illum 2');
    const referencia = (material?.textures ?? []).find((t) => t.slot === 'color');
    const caminhoTextura = referencia ? texturas[referencia.textureId] : undefined;
    if (caminhoTextura) mtlLinhas.push(`map_Kd ${caminhoTextura}`);
    else if (referencia) avisos.push(`material "${chave}": textura "${referencia.textureId}" sem caminho; map_Kd omitido`);
  }
  const mtl = `${mtlLinhas.join('\n').replace(/\n+$/, '')}\n`;

  return {
    obj,
    mtl,
    avisos,
    estatisticas: {
      entidades: entidades.length,
      vertices: v.valores.length,
      normais: vn.valores.length,
      uvs: vt.valores.length,
      faces: totalFaces,
      grupos: totalGrupos,
      materiais: materiaisMtl.size,
    },
  };
}

// ---------------------------------------------------------------------------
// Disco: copia texturas e grava OBJ + MTL
// ---------------------------------------------------------------------------

function extensaoDaTextura(texture, uri) {
  const ext = path.posix.extname(uri.replace(/\\/g, '/'));
  if (ext) return ext;
  const mime = texture?.mime ?? '';
  if (mime === 'image/jpeg') return '.jpg';
  if (mime === 'image/webp') return '.webp';
  if (mime === 'image/ktx2') return '.ktx2';
  return '.png';
}

/**
 * Grava `<pasta>/<nome>.obj` e `<pasta>/<nome>.mtl`, copiando as texturas de cor para
 * `<pasta>/<nome>-texturas/` e referenciando-as por caminho relativo (barras `/`).
 * `baseDir` resolve os `uri` relativos do snapshot (o diretório do arquivo da cena).
 */
export function escreverObj(snapshot, pasta, { nome = 'cena', baseDir = pasta } = {}) {
  garantirPasta(pasta);
  const dirTexturas = path.join(pasta, `${nome}-texturas`);
  const caminhos = {};
  const copiadas = [];
  const avisos = [];
  const nomesUsados = new Set();

  for (const material of snapshot.materials ?? []) {
    const referencia = (material?.textures ?? []).find((t) => t.slot === 'color');
    if (!referencia) continue;
    if (caminhos[referencia.textureId]) continue;
    const texture = (snapshot.textures ?? []).find((t) => t?.id === referencia.textureId);
    if (!texture || typeof texture.uri !== 'string') {
      avisos.push(`material "${material.id}": textura "${referencia.textureId}" não está em snapshot.textures`);
      continue;
    }
    const origem = path.isAbsolute(texture.uri) ? texture.uri : path.resolve(baseDir, texture.uri);
    if (!existsSync(origem)) {
      avisos.push(`textura "${texture.uri}" não encontrada em ${origem}; map_Kd omitido`);
      continue;
    }
    const ext = extensaoDaTextura(texture, texture.uri);
    const base = sanitizarNome(path.posix.basename(texture.uri.replace(/\\/g, '/'), path.posix.extname(texture.uri)), 'textura');
    let arquivo = `${base}${ext}`;
    let n = 2;
    while (nomesUsados.has(arquivo)) arquivo = `${base}-${n++}${ext}`;
    nomesUsados.add(arquivo);
    garantirPasta(dirTexturas);
    const destino = path.join(dirTexturas, arquivo);
    copyFileSync(origem, destino);
    caminhos[texture.id] = `${nome}-texturas/${arquivo}`;
    copiadas.push({ id: texture.id, origem, destino, relativo: caminhos[texture.id] });
  }

  const gerado = gerarObjMtl(snapshot, { nomeObj: nome, texturas: caminhos });
  const objPath = path.join(pasta, `${nome}.obj`);
  const mtlPath = path.join(pasta, `${nome}.mtl`);
  writeFileSync(objPath, gerado.obj, 'utf8');
  writeFileSync(mtlPath, gerado.mtl, 'utf8');

  return {
    objPath,
    mtlPath,
    texturas: copiadas,
    estatisticas: gerado.estatisticas,
    avisos: [...avisos, ...gerado.avisos],
  };
}

/** Lê o arquivo da cena e devolve `{ snapshot, nome, caminho }` (aceita envelope `{ snapshot }`). */
export function carregarCena(caminho) {
  const doc = lerJson(caminho, 'cena');
  const snapshot = extrairCena(doc, 'cena');
  const nome = doc?.reference?.scene ?? snapshot.projectName ?? null;
  return { snapshot, nome, caminho };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function principal(argv) {
  const args = lerArgumentos(argv, { comValor: ['cena', 'out', 'nome'] });
  if (args.ajuda) {
    console.log(USO);
    return 0;
  }
  if (!args.cena) throw new ErroDeUso(comUso('falta --cena <cena.json>', USO));
  if (!args.out) throw new ErroDeUso(comUso('falta --out <pasta>', USO));
  const { snapshot } = carregarCena(args.cena);
  const resultado = escreverObj(snapshot, args.out, {
    nome: args.nome ?? 'cena',
    baseDir: path.dirname(path.resolve(args.cena)),
  });
  for (const aviso of resultado.avisos) console.error(`cena-para-obj: aviso: ${aviso}`);
  const e = resultado.estatisticas;
  console.log(
    `cena-para-obj: ${e.entidades} entidades, ${e.vertices} vértices, ${e.faces} faces, ${e.materiais} materiais, ${resultado.texturas.length} texturas`,
  );
  console.log(`  ${resultado.objPath}`);
  console.log(`  ${resultado.mtlPath}`);
  return 0;
}

const executadoDiretamente = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (executadoDiretamente) {
  try {
    process.exitCode = principal(process.argv.slice(2));
  } catch (err) {
    console.error(`cena-para-obj: ${err.message}`);
    process.exitCode = 1;
  }
}
