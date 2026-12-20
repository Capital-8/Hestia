import {
  malhaDoComponente,
  malhaDosCorpos,
  malhaDasPecas,
  recortarMalhaPorVazios,
  resolverComponente,
  type Malha,
  type ResolucaoFamilia,
} from '@hestia/engine';
import {
  ACABAMENTOS_MOVEIS,
  categoriaDoElemento,
  familiaDoComponente,
  idComMapeamento,
  idComVeio,
  isComponent,
  normalizarMapeamentoPeca,
  levelElevation,
  type Component,
  MAPA_ACABAMENTOS,
  MATERIAIS_INSTALACOES,
  matrizDoComponente,
  materialDaInstalacao,
  materialDoAcabamento,
  materialDoCatalogoUnico,
  resolverMaterialVisualCorpo,
  resolverMaterialVisualPeca,
  type FacePeca,
  type GraphicsCategory,
  type Id,
  type Material,
  type Project,
} from '@hestia/model';
import { corpoVisivel3d } from '../familia/corposVisual.ts';
import { pecaVisivel } from '../familia/logica.ts';
import type { ElementRange, LoteSolido } from './solids.ts';

/* eslint-disable max-lines -- geometria compacta, malha base compartilhada e cache LRU de componentes num módulo só. */
/*
 * Componentes (móveis) na vista 3D do projeto (ADR 0049): geometria compacta (Float32Array/Uint32Array), malha base
 * compartilhada entre instâncias da mesma família/tipo/valores e cache por componente limitado por bytes (LRU).
 */

export const MATERIAIS_DE_COMPONENTE: Readonly<Record<Id, Material>> = {
  ...Object.fromEntries(ACABAMENTOS_MOVEIS.map((a) => [a.id, materialDoAcabamento(a)])),
  ...Object.fromEntries(MATERIAIS_INSTALACOES.map((m) => [m.id, materialDaInstalacao(m)])),
  ...Object.fromEntries(
    (['comp_corpo', 'comp_porta', 'comp_tampo', 'comp_fundo', 'comp_rodape'] as const).map((id) => [id, materialDoCatalogoUnico(id)!]),
  ),
};

/** Lote de componentes: mesmos campos de `LoteSolido`, com buffers compactos e normais sempre presentes. */
export interface LoteDeComponente extends LoteSolido {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  uvs?: Float32Array;
  ids: ElementRange[];
}

/** Material do corpo no projeto (fichas K1 e K2): material do projeto, id do catálogo, apelido `mat_*` ou cinza neutro. */
const materialDoCorpo = (p: Project, material: string | null): Id => resolverMaterialVisualCorpo(material, p.materials, (id) => MAPA_ACABAMENTOS[id] !== undefined);

/** Teto padrão do cache de componentes, em bytes (registros e malhas base/layouts). */
export const TETO_CACHE_COMPONENTES_BYTES = 16 * 2 ** 20;
/** Custo estimado de um registro por componente (matriz Float64Array(16) + metadados). */
export const CUSTO_REGISTRO_COMPONENTE_BYTES = 256;

const FACES: readonly FacePeca[] = ['frente', 'fundo', 'topo', 'base', 'esq', 'dir'];

type VetorPreciso = Float32Array | Float64Array;

interface MalhasBase {
  pecaPos: VetorPreciso;
  pecaNor: VetorPreciso;
  pecaUv?: VetorPreciso;
  pecaIdx: Uint32Array;
  pecaPeca: Uint32Array;
  pecaFace: Uint8Array;
  pecaTemUv: boolean;
  corpoPos?: VetorPreciso;
  corpoNor?: VetorPreciso;
  corpoIdx?: Uint32Array;
  corpoPeca?: Uint32Array;
  layouts: WeakMap<Project['materials'], Map<string, Layout>>;
  bytesBase: number;
  bytesLayouts: number;
  ordem: number;
}

interface GrupoLayout {
  materialId: Id;
  pieceTris: Uint32Array;
  bodyTris: Uint32Array;
}

interface Layout {
  grupos: GrupoLayout[];
  bytes: number;
}

interface RegistroComponente {
  componente: Component;
  res: ResolucaoFamilia;
  cota: number;
  materiais: Project['materials'];
  familias: unknown;
  disciplinas: unknown;
  cat: string;
  base: MalhasBase;
  layout: Layout;
  matriz: Float64Array;
  inverte: boolean;
  ordem: number;
}

const CACHE_BASES = new Map<ResolucaoFamilia, MalhasBase>();
const CACHE_REGISTROS = new Map<Id, RegistroComponente>();
let totalBytes = 0;
let tetoBytes = TETO_CACHE_COMPONENTES_BYTES;
let relogio = 0;
/** Bases em uso pela montagem corrente: não são descartadas no meio do mesmo nível. */
let basesFixadas: Set<MalhasBase> | null = null;

function removerRegistro(id: Id): void {
  if (!CACHE_REGISTROS.delete(id)) return;
  totalBytes -= CUSTO_REGISTRO_COMPONENTE_BYTES;
}

function removerBase(base: MalhasBase): void {
  for (const [res, b] of CACHE_BASES) {
    if (b !== base) continue;
    CACHE_BASES.delete(res);
    totalBytes -= base.bytesBase + base.bytesLayouts;
    for (const [id, r] of [...CACHE_REGISTROS]) if (r.base === base) removerRegistro(id);
    return;
  }
}

/** Descarta o menos usado (base ou registro) até caber no teto. Bases fixadas pela montagem atual ficam. */
function enforcarTeto(): void {
  while (totalBytes > tetoBytes) {
    let menor = Infinity;
    let alvoBase: MalhasBase | null = null;
    let alvoRegistro: Id | null = null;
    for (const b of CACHE_BASES.values()) {
      if (basesFixadas?.has(b)) continue;
      if (b.ordem < menor) { menor = b.ordem; alvoBase = b; alvoRegistro = null; }
    }
    for (const [id, r] of CACHE_REGISTROS) {
      if (r.ordem < menor) { menor = r.ordem; alvoBase = null; alvoRegistro = id; }
    }
    if (alvoBase) removerBase(alvoBase);
    else if (alvoRegistro !== null) removerRegistro(alvoRegistro);
    else break;
  }
}

function converterMalha(m: Malha): { pos: VetorPreciso; nor: VetorPreciso; idx: Uint32Array; peca: Uint32Array; uv?: VetorPreciso; bytes: number } {
  const compacto = m.indices.length / 3 > LIMITE_TRIANGULOS_PRECISAO_DUPLA;
  const pos = compacto ? Float32Array.from(m.positions) : Float64Array.from(m.positions);
  const nor = compacto ? Float32Array.from(m.normals) : Float64Array.from(m.normals);
  const idx = Uint32Array.from(m.indices);
  const peca = Uint32Array.from(m.pecaDoTriangulo);
  const uvValido = m.uvs !== undefined && m.uvs.length === (m.positions.length / 3) * 2;
  const uv = uvValido ? (compacto ? Float32Array.from(m.uvs!) : Float64Array.from(m.uvs!)) : undefined;
  return { pos, nor, idx, peca, ...(uv ? { uv } : {}), bytes: pos.byteLength + nor.byteLength + idx.byteLength + peca.byteLength + (uv?.byteLength ?? 0) };
}

function criarBase(res: ResolucaoFamilia): MalhasBase {
  const bruta = malhaDasPecas(res.pecas);
  const temVazio = res.corpos !== undefined && res.corpos.some((x) => x.vazio);
  const local = temVazio ? recortarMalhaPorVazios(bruta.solidas, res.corpos!) : bruta.solidas;
  const p = converterMalha(local);
  const pecaFace = new Uint8Array(p.peca.length);
  if (local.faceDoTriangulo) {
    for (let t = 0; t < pecaFace.length; t++) {
      const f = local.faceDoTriangulo[t];
      const i = f === undefined ? -1 : FACES.indexOf(f);
      pecaFace[t] = i < 0 ? 0 : i + 1;
    }
  }
  let bytesBase = p.bytes + pecaFace.byteLength;
  let corpoPos: VetorPreciso | undefined;
  let corpoNor: VetorPreciso | undefined;
  let corpoIdx: Uint32Array | undefined;
  let corpoPeca: Uint32Array | undefined;
  const corpos = res.corpos ?? [];
  if (corpos.length > 0) {
    const c = converterMalha(malhaDosCorpos(corpos).solidas);
    corpoPos = c.pos;
    corpoNor = c.nor;
    corpoIdx = c.idx;
    corpoPeca = c.peca;
    bytesBase += c.bytes;
  }
  const base: MalhasBase = {
    pecaPos: p.pos,
    pecaNor: p.nor,
    ...(p.uv ? { pecaUv: p.uv } : {}),
    pecaIdx: p.idx,
    pecaPeca: p.peca,
    pecaFace,
    pecaTemUv: p.uv !== undefined,
    ...(corpoPos ? { corpoPos, corpoNor, corpoIdx, corpoPeca } : {}),
    layouts: new WeakMap(),
    bytesBase,
    bytesLayouts: 0,
    ordem: ++relogio,
  };
  CACHE_BASES.set(res, base);
  return base;
}

function obterBase(res: ResolucaoFamilia): MalhasBase {
  let base = CACHE_BASES.get(res);
  if (base) {
    CACHE_BASES.delete(res);
    CACHE_BASES.set(res, base);
    base.ordem = ++relogio;
    return base;
  }
  base = criarBase(res);
  totalBytes += base.bytesBase;
  basesFixadas?.add(base);
  enforcarTeto();
  return base;
}

function montarLayout(base: MalhasBase, res: ResolucaoFamilia, p: Project, c: Component, ocultarPecas: boolean): Layout {
  const porMaterial = new Map<Id, { piece: number[]; body: number[] }>();
  const grupoDe = (id: Id): { piece: number[]; body: number[] } => {
    let g = porMaterial.get(id);
    if (!g) { g = { piece: [], body: [] }; porMaterial.set(id, g); }
    return g;
  };
  const faceMemo = new Map<string, Id>();
  const materialDaFace = (indicePeca: number, peca: ResolucaoFamilia['pecas'][number], face: FacePeca | undefined): Id => {
    const chave = `${indicePeca}|${face ?? ''}`;
    const guardado = faceMemo.get(chave);
    if (guardado !== undefined) return guardado;
    const explicito = (face === undefined ? undefined : peca.faces?.[face]?.material) ?? peca.material ?? undefined;
    const baseId = explicito !== undefined && (MATERIAIS_DE_COMPONENTE[explicito] !== undefined || p.materials[explicito] !== undefined)
      ? explicito
      : resolverMaterialVisualPeca(c, peca.papel, explicito);
    const mapa = normalizarMapeamentoPeca(peca.mapeamento);
    const resolvido = mapa === undefined ? baseId : idComMapeamento(baseId, mapa);
    faceMemo.set(chave, resolvido);
    return resolvido;
  };
  if (!ocultarPecas) {
    for (let t = 0; t < base.pecaPeca.length; t++) {
      const indicePeca = base.pecaPeca[t]!;
      const peca = res.pecas[indicePeca];
      if (!peca || peca.vazio || !pecaVisivel(peca, 'fino', true)) continue;
      const code = base.pecaFace[t]!;
      const face = code === 0 ? undefined : FACES[code - 1];
      grupoDe(materialDaFace(indicePeca, peca, face)).piece.push(t);
    }
  }
  if (base.corpoPeca) {
    const materialDoCorpoMemo = new Map<number, Id | null>();
    for (let t = 0; t < base.corpoPeca.length; t++) {
      const indiceDoCorpo = base.corpoPeca[t]!;
      let materialId = materialDoCorpoMemo.get(indiceDoCorpo);
      if (materialId === undefined) {
        const corpo = res.corpos?.[indiceDoCorpo];
        materialId =
          !corpo || !corpoVisivel3d(corpo, 'fino')
            ? null
            : corpo.variarVeio !== undefined
              ? idComVeio(materialDoCorpo(p, corpo.material), corpo.variarVeio, corpo.indice)
              : materialDoCorpo(p, corpo.material);
        materialDoCorpoMemo.set(indiceDoCorpo, materialId);
      }
      if (materialId !== null) grupoDe(materialId).body.push(t);
    }
  }
  const grupos: GrupoLayout[] = [];
  let bytes = 0;
  for (const [materialId, t] of porMaterial) {
    const pieceTris = Uint32Array.from(t.piece);
    const bodyTris = Uint32Array.from(t.body);
    bytes += pieceTris.byteLength + bodyTris.byteLength + 48;
    grupos.push({ materialId, pieceTris, bodyTris });
  }
  return { grupos, bytes };
}

function obterLayout(base: MalhasBase, res: ResolucaoFamilia, p: Project, c: Component): Layout {
  const fam = familiaDoComponente(p, c);
  const ocultarPecas =
    fam?.corposSubstituemPecas3d === true &&
    (res.corpos ?? []).some((x) => !x.vazio && corpoVisivel3d(x, 'fino'));
  const valores = c.values;
  const chave = JSON.stringify([valores?.acabCorpo ?? null, valores?.acabPorta ?? null, valores?.acabTampo ?? null, ocultarPecas]);
  let porMateriais = base.layouts.get(p.materials);
  if (!porMateriais) { porMateriais = new Map(); base.layouts.set(p.materials, porMateriais); }
  const guardado = porMateriais.get(chave);
  if (guardado) return guardado;
  const layout = montarLayout(base, res, p, c, ocultarPecas);
  porMateriais.set(chave, layout);
  base.bytesLayouts += layout.bytes;
  totalBytes += layout.bytes;
  enforcarTeto();
  return layout;
}

function obterRegistro(p: Project, c: Component, res: ResolucaoFamilia, cat: string): RegistroComponente {
  const cota = levelElevation(p, c.levelId);
  const guardado = CACHE_REGISTROS.get(c.id);
  if (
    guardado &&
    guardado.componente === c &&
    guardado.res === res &&
    guardado.cota === cota &&
    guardado.materiais === p.materials &&
    guardado.familias === p.componentFamilies &&
    guardado.disciplinas === p.disciplines &&
    guardado.cat === cat
  ) {
    CACHE_REGISTROS.delete(c.id);
    CACHE_REGISTROS.set(c.id, guardado);
    guardado.ordem = ++relogio;
    basesFixadas?.add(guardado.base);
    return guardado;
  }
  // Mesma chamada da cena de antes: a malha da instância só é refeita quando o componente (ou o nível/materiais) muda.
  malhaDoComponente(p, c, res);
  const base = obterBase(res);
  basesFixadas?.add(base);
  const layout = obterLayout(base, res, p, c);
  if (guardado) removerRegistro(c.id);
  const matriz = Float64Array.from(matrizDoComponente({ ...c, z: cota + c.z }));
  const registro: RegistroComponente = {
    componente: c,
    res,
    cota,
    materiais: p.materials,
    familias: p.componentFamilies,
    disciplinas: p.disciplines,
    cat,
    base,
    layout,
    matriz,
    inverte: c.mirrored,
    ordem: ++relogio,
  };
  CACHE_REGISTROS.set(c.id, registro);
  totalBytes += CUSTO_REGISTRO_COMPONENTE_BYTES;
  enforcarTeto();
  return registro;
}

interface LoteAcumulado {
  materialId: Id;
  category: GraphicsCategory;
  ids: ElementRange[];
  nV: number;
  comUv: boolean | null;
}

/**
 * Acima deste total de triângulos o lote usa Float32Array (compacto, a precisão que a GPU consome); lotes minúsculos
 * mantêm Float64Array para não perder precisão em conferências numéricas de peça isolada.
 */
const LIMITE_TRIANGULOS_PRECISAO_DUPLA = 200;

interface LotePronto {
  materialId: Id;
  category: GraphicsCategory;
  ids: ElementRange[];
  positions: VetorPreciso;
  normals: VetorPreciso;
  indices: Uint32Array;
  uvs?: VetorPreciso;
  cursor: number;
}

function primeiroTemUv(base: MalhasBase, grupo: GrupoLayout): boolean {
  return grupo.pieceTris.length > 0 ? base.pecaTemUv : false;
}

function escreverFonte(
  lote: LotePronto,
  base: MalhasBase,
  tris: Uint32Array,
  corpo: boolean,
  m: Float64Array,
  inverte: boolean,
): void {
  const pos = corpo ? base.corpoPos! : base.pecaPos;
  const nor = corpo ? base.corpoNor! : base.pecaNor;
  const idx = corpo ? base.corpoIdx! : base.pecaIdx;
  const uv = !corpo && lote.uvs !== undefined ? base.pecaUv : undefined;
  const m0 = m[0]!, m1 = m[1]!, m2 = m[2]!, m4 = m[4]!, m5 = m[5]!, m6 = m[6]!, m8 = m[8]!, m9 = m[9]!, m10 = m[10]!, m12 = m[12]!, m13 = m[13]!, m14 = m[14]!;
  let v = lote.cursor;
  const destPos = lote.positions, destNor = lote.normals, destUv = lote.uvs;
  for (let q = 0; q < tris.length; q++) {
    const tri = tris[q]!;
    for (let k = 0; k < 3; k++) {
      const kk = inverte ? (k === 0 ? 1 : k === 1 ? 0 : 2) : k;
      const i = idx[tri * 3 + kk]!;
      const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
      destPos[v * 3] = m0 * x + m4 * y + m8 * z + m12;
      destPos[v * 3 + 1] = m1 * x + m5 * y + m9 * z + m13;
      destPos[v * 3 + 2] = m2 * x + m6 * y + m10 * z + m14;
      const nx = nor[i * 3]!, ny = nor[i * 3 + 1]!, nz = nor[i * 3 + 2]!;
      destNor[v * 3] = m0 * nx + m4 * ny + m8 * nz;
      destNor[v * 3 + 1] = m1 * nx + m5 * ny + m9 * nz;
      destNor[v * 3 + 2] = m2 * nx + m6 * ny + m10 * nz;
      if (uv && destUv) {
        destUv[v * 2] = uv[i * 2] ?? 0;
        destUv[v * 2 + 1] = uv[i * 2 + 1] ?? 0;
      }
      v++;
    }
  }
  lote.cursor = v;
}

export function buildComponentSolids(p: Project, levelId: Id): LoteDeComponente[] {
  const anterior = basesFixadas;
  basesFixadas = new Set();
  try {
    const registros: Array<{ id: Id; registro: RegistroComponente }> = [];
    const acumulados = new Map<string, LoteAcumulado>();
    for (const c of Object.values(p.elements)) {
      if (!isComponent(c) || c.levelId !== levelId) continue;
      const cat = categoriaDoElemento(c, p);
      if (!cat) continue;
      const res = resolverComponente(p, c);
      const registro = obterRegistro(p, c, res, cat);
      registros.push({ id: c.id, registro });
      for (const grupo of registro.layout.grupos) {
        const chave = `${grupo.materialId}\u0000${cat}`;
        let acc = acumulados.get(chave);
        if (!acc) {
          acc = { materialId: grupo.materialId, category: cat, ids: [], nV: 0, comUv: null };
          acumulados.set(chave, acc);
        }
        if (acc.comUv === null) acc.comUv = primeiroTemUv(registro.base, grupo);
        acc.nV += 3 * (grupo.pieceTris.length + grupo.bodyTris.length);
      }
    }
    let totalTriangulos = 0;
    for (const acc of acumulados.values()) totalTriangulos += acc.nV / 3;
    const compacto = totalTriangulos > LIMITE_TRIANGULOS_PRECISAO_DUPLA;
    const prontos = new Map<string, LotePronto>();
    for (const [chave, acc] of acumulados) {
      if (acc.nV === 0) continue;
      const positions = compacto ? new Float32Array(acc.nV * 3) : new Float64Array(acc.nV * 3);
      const normals = compacto ? new Float32Array(acc.nV * 3) : new Float64Array(acc.nV * 3);
      const indices = new Uint32Array(acc.nV);
      for (let i = 0; i < indices.length; i++) indices[i] = i;
      const uvs = acc.comUv === true ? (compacto ? new Float32Array(acc.nV * 2) : new Float64Array(acc.nV * 2)) : undefined;
      prontos.set(chave, {
        materialId: acc.materialId,
        category: acc.category,
        ids: acc.ids,
        positions,
        normals,
        indices,
        ...(uvs ? { uvs } : {}),
        cursor: 0,
      });
    }
    for (const { id, registro } of registros) {
      for (const grupo of registro.layout.grupos) {
        const lote = prontos.get(`${grupo.materialId}\u0000${registro.cat}`);
        if (!lote) continue;
        const inicio = lote.cursor;
        if (grupo.pieceTris.length > 0) escreverFonte(lote, registro.base, grupo.pieceTris, false, registro.matriz, registro.inverte);
        if (grupo.bodyTris.length > 0) escreverFonte(lote, registro.base, grupo.bodyTris, true, registro.matriz, registro.inverte);
        if (lote.cursor > inicio) lote.ids.push({ id, start: inicio, count: lote.cursor - inicio });
      }
    }
    return [...prontos.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([, b]) => ({ ...b, positions: b.positions as Float32Array, normals: b.normals as Float32Array, ...(b.uvs ? { uvs: b.uvs as Float32Array } : {}) }) as LoteDeComponente)
      .filter((b) => b.indices.length > 0);
  } finally {
    basesFixadas = anterior;
  }
}

/** Diagnóstico do cache (testes e medição). Bytes incluem geometria base, layouts e registros. */
export function estatisticasCacheComponentes(): { bytes: number; tetoBytes: number; bases: number; registros: number; bytesBases: number; bytesRegistros: number; layouts: number } {
  let bytesBases = 0;
  for (const b of CACHE_BASES.values()) bytesBases += b.bytesBase + b.bytesLayouts;
  // Conta layouts por base sem iterar WeakMap: a contagem exata vem dos registros únicos.
  const vistos = new Set<Layout>();
  for (const r of CACHE_REGISTROS.values()) vistos.add(r.layout);
  const layouts = vistos.size;
  return {
    bytes: totalBytes,
    tetoBytes,
    bases: CACHE_BASES.size,
    registros: CACHE_REGISTROS.size,
    bytesBases,
    bytesRegistros: CACHE_REGISTROS.size * CUSTO_REGISTRO_COMPONENTE_BYTES,
    layouts,
  };
}

/** Limpa todo o cache de componentes (útil em testes; a cena o refaz sob demanda). */
export function limparCacheComponentes(): void {
  CACHE_BASES.clear();
  CACHE_REGISTROS.clear();
  totalBytes = 0;
  relogio = 0;
  basesFixadas = null;
}

/** Ajusta o teto em bytes do cache (diagnóstico/testes); descarta o menos usado na hora. */
export function definirTetoCacheComponentes(bytes: number): void {
  tetoBytes = Math.max(1, Math.floor(bytes));
  enforcarTeto();
}
