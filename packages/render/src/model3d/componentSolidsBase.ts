/* eslint-disable max-lines -- geometria compacta, malha base compartilhada, cache LRU e dados locais/proxy de LOD num módulo só. */
import {
  malhaDasPecas,
  malhaDosCorpos,
  malhaDoComponente,
  recortarMalhaPorVazios,
  type Malha,
  type ResolucaoFamilia,
} from '@hestia/engine';
import {
  ACABAMENTOS_MOVEIS,
  aparenciaDoCatalogoUnico,
  definicoesPorFonte,
  familiaDoComponente,
  idComMapeamento,
  idComVeio,
  MAPA_ACABAMENTOS,
  MATERIAIS_INSTALACOES,
  matrizDoComponente,
  materialDaInstalacao,
  materialDoAcabamento,
  materialDoCatalogoUnico,
  levelElevation,
  normalizarMapeamentoPeca,
  resolverMaterialVisualCorpo,
  resolverMaterialVisualPeca,
  type Component,
  type FacePeca,
  type Familia,
  type Id,
  type Material,
  type Project,
} from '@hestia/model';
import { corpoVisivel3d, malhaDoCorpoNoMundo } from '../familia/corposVisual.ts';
import { pecaVisivel } from '../familia/logica.ts';
import type { BaseDeArestasLote, SolidBatch } from './solids.ts';

/*
 * Dados locais e versão simples (proxy) dos componentes na vista 3D: materiais da tela, malha base compacta por resolução
 * compartilhada entre instâncias, cache por componente limitado por bytes (LRU), regra de material por face/corpo, caixa
 * envolvente e a caixa/cilindro usada pelo LOD. A montagem dos lotes fica em `componentSolids.ts`.
 */

export const MATERIAIS_DE_COMPONENTE: Readonly<Record<Id, Material>> = {
  ...Object.fromEntries(ACABAMENTOS_MOVEIS.map((a) => [a.id, materialDoAcabamento(a)])),
  ...Object.fromEntries(MATERIAIS_INSTALACOES.map((m) => [m.id, materialDaInstalacao(m)])),
  ...Object.fromEntries(definicoesPorFonte('placa').map((d) => [d.id, materialDoCatalogoUnico(d.id)!])),
  ...Object.fromEntries(
    (['comp_corpo', 'comp_porta', 'comp_tampo', 'comp_fundo', 'comp_rodape'] as const).map((id) => [id, materialDoCatalogoUnico(id)!]),
  ),
};

/** Material do corpo no projeto (fichas K1 e K2): material do projeto, id do catálogo, apelido `mat_*` ou cinza neutro. */
const materialDoCorpo = (p: Project, material: string | null): Id => resolverMaterialVisualCorpo(material, p.materials, (id) => MAPA_ACABAMENTOS[id] !== undefined);

/** Teto padrão do cache de componentes, em bytes (registros e malhas base/layouts). */
export const TETO_CACHE_COMPONENTES_BYTES = 16 * 2 ** 20;
/** Custo estimado de um registro por componente (matriz Float64Array(16) + metadados). */
export const CUSTO_REGISTRO_COMPONENTE_BYTES = 256;

const FACES: readonly FacePeca[] = ['frente', 'fundo', 'topo', 'base', 'esq', 'dir'];

type VetorPreciso = Float32Array | Float64Array;

export interface MalhasBase {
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

export interface GrupoLayout {
  materialId: Id;
  pieceTris: Uint32Array;
  bodyTris: Uint32Array;
  /** Base de arestas locais (posições compactas + índices do material), criada sob demanda e compartilhada por instância. */
  arestaBase?: BaseDeArestasLote;
}

interface LodDoLayout {
  triangulos: number;
  min: [number, number, number];
  max: [number, number, number];
  materialPrincipal: Id | null;
  materialDifusor: Id | null;
}

export interface GeometriaProxy {
  positions: number[];
  normals: number[];
  base: BaseDeArestasLote;
}

export interface GrupoProxy extends GeometriaProxy {
  materialId: Id;
}

export interface Layout {
  grupos: GrupoLayout[];
  bytes: number;
  lod?: LodDoLayout;
  dados?: { familia: Familia | undefined; dados: DadosLocaisDoComponente };
}

export interface RegistroComponente {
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

/** Executa a montagem com as bases que ela toca fixas contra o descarte do cache. */
export function executarComBasesFixadas<T>(fn: () => T): T {
  const anterior = basesFixadas;
  basesFixadas = new Set();
  try {
    return fn();
  } finally {
    basesFixadas = anterior;
  }
}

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

/**
 * Acima deste total de triângulos o lote usa Float32Array (compacto, a precisão que a GPU consome); lotes minúsculos
 * mantêm Float64Array para não perder precisão em conferências numéricas de peça isolada.
 */
const LIMITE_TRIANGULOS_PRECISAO_DUPLA = 200;

function converterMalha(m: Malha): { pos: VetorPreciso; nor: VetorPreciso; idx: Uint32Array; peca: Uint32Array; uv?: VetorPreciso; bytes: number } {
  const compacto = m.indices.length / 3 > LIMITE_TRIANGULOS_PRECISAO_DUPLA;
  const pos: VetorPreciso = compacto
    ? (m.positions instanceof Float32Array ? m.positions : Float32Array.from(m.positions))
    : (m.positions instanceof Float64Array ? m.positions : Float64Array.from(m.positions));
  const nor: VetorPreciso = compacto
    ? (m.normals instanceof Float32Array ? m.normals : Float32Array.from(m.normals))
    : (m.normals instanceof Float64Array ? m.normals : Float64Array.from(m.normals));
  const idx = m.indices instanceof Uint32Array ? m.indices : Uint32Array.from(m.indices);
  const peca = m.pecaDoTriangulo instanceof Uint32Array ? m.pecaDoTriangulo : Uint32Array.from(m.pecaDoTriangulo);
  const uvValido = m.uvs !== undefined && m.uvs.length === (m.positions.length / 3) * 2;
  const uv: VetorPreciso | undefined = uvValido
    ? (compacto
        ? (m.uvs! instanceof Float32Array ? m.uvs! : Float32Array.from(m.uvs!))
        : (m.uvs! instanceof Float64Array ? m.uvs! : Float64Array.from(m.uvs!)))
    : undefined;
  return { pos, nor, idx, peca, ...(uv ? { uv } : {}), bytes: pos.byteLength + nor.byteLength + idx.byteLength + peca.byteLength + (uv?.byteLength ?? 0) };
}

function criarBase(res: ResolucaoFamilia, solidasLocais?: Malha): MalhasBase {
  let local = solidasLocais;
  if (!local) {
    const bruta = malhaDasPecas(res.pecas);
    const temVazio = res.corpos !== undefined && res.corpos.some((x) => x.vazio);
    local = temVazio ? recortarMalhaPorVazios(bruta.solidas, res.corpos!) : bruta.solidas;
  }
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

function obterBase(res: ResolucaoFamilia, solidasLocais?: Malha): MalhasBase {
  let base = CACHE_BASES.get(res);
  if (base) {
    CACHE_BASES.delete(res);
    CACHE_BASES.set(res, base);
    base.ordem = ++relogio;
    return base;
  }
  base = criarBase(res, solidasLocais);
  totalBytes += base.bytesBase;
  basesFixadas?.add(base);
  enforcarTeto();
  return base;
}

/** Malha local dos corpos sólidos por resolução (família, tipo e valores): `res` muda quando algum deles muda, então o cache se invalida sozinho. */
const MALHA_LOCAL_CORPOS = new WeakMap<ResolucaoFamilia, Malha>();

function malhaLocalDosCorpos(res: ResolucaoFamilia): Malha | null {
  const corpos = res.corpos ?? [];
  if (corpos.length === 0) return null;
  let local = MALHA_LOCAL_CORPOS.get(res);
  if (!local) {
    local = malhaDosCorpos(corpos).solidas;
    MALHA_LOCAL_CORPOS.set(res, local);
  }
  return local;
}

/** Malha dos corpos da instância no mundo (`matrizDoComponente` + elevação do nível), ou `null` sem corpos sólidos. */
export function malhaDeCorposNoMundo(p: Project, c: Component, res: ResolucaoFamilia): Malha | null {
  const local = malhaLocalDosCorpos(res);
  if (!local) return null;
  return malhaDoCorpoNoMundo(local, matrizDoComponente(c), levelElevation(p, c.levelId));
}

/** Material visual de uma face/peça e de um corpo, com o mesmo critério do 3D de sempre (aparência explícita, depois padrão do papel). */
export function resolvedorDeMateriais(p: Project, c: Component, res: ResolucaoFamilia): {
  ocultarPecas: boolean;
  materialDaFace: (indicePeca: number, face: FacePeca | undefined) => Id;
  materialDoCorpoDoIndice: (indiceCorpo: number) => Id | null;
} {
  const fam = familiaDoComponente(p, c);
  const corpos = res.corpos ?? [];
  const ocultarPecas = fam?.corposSubstituemPecas3d === true && corpos.length > 0 && corpos.some((x) => !x.vazio && corpoVisivel3d(x, 'fino'));
  const materialDaFaceMemo = new Map<string, Id>();
  const materialDaFace = (indicePeca: number, face: FacePeca | undefined): Id => {
    const chave = `${indicePeca}|${face ?? ''}`;
    const guardado = materialDaFaceMemo.get(chave);
    if (guardado !== undefined) return guardado;
    const peca = res.pecas[indicePeca]!;
    const explicito = (face === undefined ? undefined : peca.faces?.[face]?.material) ?? peca.material ?? undefined;
    const base = explicito !== undefined && (MATERIAIS_DE_COMPONENTE[explicito] !== undefined || p.materials[explicito] !== undefined)
      ? explicito
      : resolverMaterialVisualPeca(c, peca.papel, explicito);
    const mapa = normalizarMapeamentoPeca(peca.mapeamento);
    const resolvido = mapa === undefined ? base : idComMapeamento(base, mapa);
    materialDaFaceMemo.set(chave, resolvido);
    return resolvido;
  };
  const materialDoCorpoMemo = new Map<number, Id | null>();
  const materialDoCorpoDoIndice = (indiceCorpo: number): Id | null => {
    let materialId = materialDoCorpoMemo.get(indiceCorpo);
    if (materialId === undefined) {
      const corpo = corpos[indiceCorpo];
      materialId = !corpo || !corpoVisivel3d(corpo, 'fino')
        ? null
        : corpo.variarVeio !== undefined
          ? idComVeio(materialDoCorpo(p, corpo.material), corpo.variarVeio, corpo.indice)
          : materialDoCorpo(p, corpo.material);
      materialDoCorpoMemo.set(indiceCorpo, materialId);
    }
    return materialId;
  };
  return { ocultarPecas, materialDaFace, materialDoCorpoDoIndice };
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

export function obterRegistro(p: Project, c: Component, res: ResolucaoFamilia, cat: string): RegistroComponente {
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
  // Reaproveita apenas a malha local: evita transformar cada instância em mundo e evita recalcular malhaDasPecas em criarBase.
  const local = malhaDoComponente(p, c, res, true);
  const base = obterBase(res, local.solidas);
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

export function primeiroTemUv(base: MalhasBase, grupo: GrupoLayout): boolean {
  return grupo.pieceTris.length > 0 ? base.pecaTemUv : false;
}

/**
 * Base de arestas do grupo material (uma por tipo/resolução/layout, compartilhada entre as instâncias): os índices saem
 * dos triângulos do layout e as posições continuam nos arrays compactos da malha base. Sob demanda: nada é copiado até
 * `arestasDosLotes` pedir as arestas.
 */
export function baseDeArestasDoGrupo(base: MalhasBase, grupo: GrupoLayout): BaseDeArestasLote {
  if (grupo.arestaBase) return grupo.arestaBase;
  let materializada: { posicoes: ArrayLike<number>; indices: ArrayLike<number> | null; normais: ArrayLike<number> } | null = null;
  const materializar = (): { posicoes: ArrayLike<number>; indices: ArrayLike<number> | null; normais: ArrayLike<number> } => {
    if (materializada) return materializada;
    const { pieceTris, bodyTris } = grupo;
    if (bodyTris.length === 0) {
      const indices = new Uint32Array(pieceTris.length * 3);
      for (let q = 0; q < pieceTris.length; q++) {
        const t = pieceTris[q]!;
        indices[q * 3] = base.pecaIdx[t * 3]!;
        indices[q * 3 + 1] = base.pecaIdx[t * 3 + 1]!;
        indices[q * 3 + 2] = base.pecaIdx[t * 3 + 2]!;
      }
      materializada = { posicoes: base.pecaPos, indices, normais: base.pecaNor };
    } else if (pieceTris.length === 0) {
      const indices = new Uint32Array(bodyTris.length * 3);
      for (let q = 0; q < bodyTris.length; q++) {
        const t = bodyTris[q]!;
        indices[q * 3] = base.corpoIdx![t * 3]!;
        indices[q * 3 + 1] = base.corpoIdx![t * 3 + 1]!;
        indices[q * 3 + 2] = base.corpoIdx![t * 3 + 2]!;
      }
      materializada = { posicoes: base.corpoPos!, indices, normais: base.corpoNor! };
    } else {
      const nTri = pieceTris.length + bodyTris.length;
      const posicoes = new Float32Array(nTri * 9);
      const normais = new Float32Array(nTri * 9);
      const indices = new Uint32Array(nTri * 3);
      let nv = 0;
      let ni = 0;
      const copiar = (pos: VetorPreciso, nor: VetorPreciso, idx: Uint32Array, tris: Uint32Array): void => {
        for (let q = 0; q < tris.length; q++) {
          const t = tris[q]!;
          for (let k = 0; k < 3; k++) {
            const i = idx[t * 3 + k]!;
            posicoes[nv * 3] = pos[i * 3]!;
            posicoes[nv * 3 + 1] = pos[i * 3 + 1]!;
            posicoes[nv * 3 + 2] = pos[i * 3 + 2]!;
            normais[nv * 3] = nor[i * 3]!;
            normais[nv * 3 + 1] = nor[i * 3 + 1]!;
            normais[nv * 3 + 2] = nor[i * 3 + 2]!;
            indices[ni++] = nv++;
          }
        }
      };
      copiar(base.pecaPos, base.pecaNor, base.pecaIdx, pieceTris);
      copiar(base.corpoPos!, base.corpoNor!, base.corpoIdx!, bodyTris);
      materializada = { posicoes, indices, normais };
    }
    return materializada;
  };
  const arestaBase: BaseDeArestasLote = {
    get posicoes() { return materializar().posicoes; },
    get indices() { return materializar().indices; },
    get normais() { return materializar().normais; },
    cache: new Map(),
  };
  grupo.arestaBase = arestaBase;
  return arestaBase;
}

/** Malha base local de um componente, por material, já referenciada ao cache compacto (uma cópia por tipo/resolução, não por instância). */
export interface GrupoBaseLocal {
  materialId: Id;
  base: BaseDeArestasLote;
}

export interface DadosLocaisDoComponente {
  grupos: GrupoBaseLocal[];
  triangulos: number;
  min: [number, number, number];
  max: [number, number, number];
  materialPrincipal: Id | null;
  formaProxy: 'caixa' | 'cilindro';
  /** Luminária (`familia.luz`): material-base do difusor e direção local da luz para dividir o proxy. */
  luminaria?: { materialDifusor: Id; eixo: 0 | 1 | 2; sinal: 1 | -1 };
  proxy?: GeometriaProxy;
  proxyLuminaria?: { corpo: GeometriaProxy; difusor: GeometriaProxy };
}

/** Famílias redondas (luminárias/detectores): símbolo com círculo e seção de dois lados iguais; a versão simples vira cilindro. */
function escolherFormaProxy(familia: Familia | undefined, min: readonly number[], max: readonly number[]): 'caixa' | 'cilindro' {
  const redondos = (familia?.simbolos ?? []).some((s) => s.primitivos.some((p) => p.tipo === 'circulo'));
  if (!redondos) return 'caixa';
  const d = [max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!];
  const menor = d.indexOf(Math.min(...d));
  const outros = d.filter((_, i) => i !== menor);
  const a = outros[0]!;
  const b = outros[1]!;
  if (a > 1e-6 && b > 1e-6 && Math.max(a, b) / Math.min(a, b) <= 1.2) return 'cilindro';
  return 'caixa';
}

function grupoTemPapelVisor(base: MalhasBase, res: ResolucaoFamilia, pieceTris: Uint32Array, bodyTris: Uint32Array): boolean {
  for (let q = 0; q < pieceTris.length; q++) {
    const indicePeca = base.pecaPeca[pieceTris[q]!]!;
    if ((res.pecas[indicePeca] as { papel: string } | undefined)?.papel === 'visor') return true;
  }
  for (let q = 0; q < bodyTris.length; q++) {
    const indiceCorpo = base.corpoPeca?.[bodyTris[q]!];
    if (indiceCorpo !== undefined && res.corpos?.[indiceCorpo]?.papel === 'visor') return true;
  }
  return false;
}

/** Material de difusor/lente pelo catálogo único (emissivo ou vidro) sem lista de ids de família. */
function materialPareceDifusor(materialId: Id): boolean {
  const ap = aparenciaDoCatalogoUnico(materialId);
  if (ap?.tipo === 'emissivo' || ap?.emissivo !== undefined) return true;
  return /difusor|lente|vidro|leitoso|transluc/i.test(materialId);
}

function calcularLod(base: MalhasBase, layout: Layout, res: ResolucaoFamilia): LodDoLayout {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let triangulos = 0;
  let materialPrincipal: Id | null = null;
  let maior = -1;
  const gruposInfo: Array<{ materialId: Id; total: number; visor: boolean }> = [];
  const visitar = (pos: VetorPreciso, idx: Uint32Array, tris: Uint32Array): void => {
    triangulos += tris.length;
    for (let q = 0; q < tris.length; q++) {
      const t = tris[q]!;
      for (let k = 0; k < 3; k++) {
        const i = idx[t * 3 + k]!;
        const x = pos[i * 3]!;
        const y = pos[i * 3 + 1]!;
        const z = pos[i * 3 + 2]!;
        if (x < min[0]) min[0] = x;
        if (y < min[1]) min[1] = y;
        if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x;
        if (y > max[1]) max[1] = y;
        if (z > max[2]) max[2] = z;
      }
    }
  };
  for (const grupo of layout.grupos) {
    if (grupo.pieceTris.length > 0) visitar(base.pecaPos, base.pecaIdx, grupo.pieceTris);
    if (grupo.bodyTris.length > 0) visitar(base.corpoPos!, base.corpoIdx!, grupo.bodyTris);
    const total = grupo.pieceTris.length + grupo.bodyTris.length;
    gruposInfo.push({
      materialId: grupo.materialId,
      total,
      visor: grupoTemPapelVisor(base, res, grupo.pieceTris, grupo.bodyTris),
    });
    if (total > maior) {
      maior = total;
      materialPrincipal = grupo.materialId;
    }
  }
  const porVisor = gruposInfo.find((g) => g.visor && g.materialId !== materialPrincipal) ?? gruposInfo.find((g) => g.visor);
  const porMaterial =
    gruposInfo.find((g) => g.materialId !== materialPrincipal && materialPareceDifusor(g.materialId)) ??
    gruposInfo.find((g) => materialPareceDifusor(g.materialId));
  const outroMaior = gruposInfo.filter((g) => g.materialId !== materialPrincipal).sort((a, b) => b.total - a.total)[0];
  const materialDifusor = porVisor?.materialId ?? porMaterial?.materialId ?? outroMaior?.materialId ?? materialPrincipal;
  return { triangulos, min, max, materialPrincipal, materialDifusor };
}

function eixoDoDifusor(familia: Familia | undefined): { eixo: 0 | 1 | 2; sinal: 1 | -1 } {
  const d = familia?.luz?.direcaoLocal ?? { x: 0, y: 0, z: -1 };
  const ax = Math.abs(d.x);
  const ay = Math.abs(d.y);
  const az = Math.abs(d.z);
  const eixo: 0 | 1 | 2 = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
  const comp = eixo === 0 ? d.x : eixo === 1 ? d.y : d.z;
  return { eixo, sinal: comp > 0 ? 1 : -1 };
}

export function dadosLocais(p: Project, c: Component, res: ResolucaoFamilia): DadosLocaisDoComponente {
  const anterior = basesFixadas;
  const fixadas = basesFixadas ?? (basesFixadas = new Set<MalhasBase>());
  try {
    const base = obterBase(res);
    fixadas.add(base);
    const layout = obterLayout(base, res, p, c);
    const familia = p.componentFamilies?.[c.familyId];
    if (layout.dados && layout.dados.familia === familia) return layout.dados.dados;
    const lod = layout.lod ?? (layout.lod = calcularLod(base, layout, res));
    const grupos: GrupoBaseLocal[] = layout.grupos.map((g) => ({ materialId: g.materialId, base: baseDeArestasDoGrupo(base, g) }));
    const materialDifusor = lod.materialDifusor ?? lod.materialPrincipal;
    const luz = familia?.luz;
    const dados: DadosLocaisDoComponente = {
      grupos,
      triangulos: lod.triangulos,
      min: [lod.min[0], lod.min[1], lod.min[2]],
      max: [lod.max[0], lod.max[1], lod.max[2]],
      materialPrincipal: lod.materialPrincipal,
      formaProxy: escolherFormaProxy(familia, lod.min, lod.max),
      ...(luz !== undefined && materialDifusor !== null
        ? { luminaria: { materialDifusor, ...eixoDoDifusor(familia) } }
        : {}),
    };
    layout.dados = { familia, dados };
    return dados;
  } finally {
    if (!anterior) basesFixadas = null;
  }
}

function novaBaseArestas(positions: number[], normals: number[]): BaseDeArestasLote {
  return { posicoes: positions, normais: normals, cache: new Map() };
}

function criarCaixaProxy(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): GeometriaProxy {
  const positions: number[] = [];
  const normals: number[] = [];
  const tri = (a: number[], b: number[], c: number[], n: number[]): void => {
    positions.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, c[0]!, c[1]!, c[2]!);
    for (let k = 0; k < 3; k++) normals.push(n[0]!, n[1]!, n[2]!);
  };
  const c = (x: number, y: number, z: number): number[] => [x, y, z];
  const faces: Array<[number[], number[], number[], number[], number[]]> = [
    [c(x0, y0, z0), c(x1, y0, z0), c(x1, y1, z0), c(x0, y1, z0), [0, 0, -1]],
    [c(x0, y1, z1), c(x1, y1, z1), c(x1, y0, z1), c(x0, y0, z1), [0, 0, 1]],
    [c(x0, y0, z1), c(x1, y0, z1), c(x1, y0, z0), c(x0, y0, z0), [0, -1, 0]],
    [c(x1, y1, z1), c(x0, y1, z1), c(x0, y1, z0), c(x1, y1, z0), [0, 1, 0]],
    [c(x0, y1, z1), c(x0, y0, z1), c(x0, y0, z0), c(x0, y1, z0), [-1, 0, 0]],
    [c(x1, y0, z1), c(x1, y1, z1), c(x1, y1, z0), c(x1, y0, z0), [1, 0, 0]],
  ];
  for (const [a, b, d, e, n] of faces) {
    tri(a!, b!, d!, n!);
    tri(a!, d!, e!, n!);
  }
  return { positions, normals, base: novaBaseArestas(positions, normals) };
}

function criarCilindroProxy(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): GeometriaProxy {
  const positions: number[] = [];
  const normals: number[] = [];
  const tri = (a: number[], b: number[], c: number[], n: number[]): void => {
    positions.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, c[0]!, c[1]!, c[2]!);
    for (let k = 0; k < 3; k++) normals.push(n[0]!, n[1]!, n[2]!);
  };
  const d = [x1 - x0, y1 - y0, z1 - z0];
  const eixo = d.indexOf(Math.min(...d));
  const a0 = eixo === 0 ? y0 : x0;
  const a1 = eixo === 0 ? y1 : x1;
  const b0 = eixo === 2 ? y0 : z0;
  const b1 = eixo === 2 ? y1 : z1;
  const ca = (a0 + a1) / 2;
  const cb = (b0 + b1) / 2;
  const ra = (a1 - a0) / 2;
  const rb = (b1 - b0) / 2;
  const c0 = eixo === 0 ? x0 : eixo === 1 ? y0 : z0;
  const c1 = eixo === 0 ? x1 : eixo === 1 ? y1 : z1;
  const ponto = (a: number, b: number, c: number): number[] => (eixo === 0 ? [c, a, b] : eixo === 1 ? [a, c, b] : [a, b, c]);
  const normal = (na: number, nb: number, nc: number): number[] => (eixo === 0 ? [nc, na, nb] : eixo === 1 ? [na, nc, nb] : [na, nb, nc]);
  const SEG = 8;
  const anel = (c: number): Array<{ p: number[]; n: number[] }> => {
    const out: Array<{ p: number[]; n: number[] }> = [];
    for (let k = 0; k < SEG; k++) {
      const t = (2 * Math.PI * k) / SEG;
      const a = ca + ra * Math.cos(t);
      const b = cb + rb * Math.sin(t);
      out.push({ p: ponto(a, b, c), n: normal(Math.cos(t), Math.sin(t), 0) });
    }
    return out;
  };
  const r0 = anel(c0);
  const r1 = anel(c1);
  const normalDoAro = (pontoDoAro: { n: number[] }): number[] => (
    eixo === 0 ? [0, pontoDoAro.n[1]!, pontoDoAro.n[2]!] : eixo === 1 ? [pontoDoAro.n[0]!, 0, pontoDoAro.n[2]!] : [pontoDoAro.n[0]!, pontoDoAro.n[1]!, 0]
  );
  for (let k = 0; k < SEG; k++) {
    const j = (k + 1) % SEG;
    const A = r0[k]!, B = r0[j]!, C = r1[j]!, D = r1[k]!;
    positions.push(A.p[0]!, A.p[1]!, A.p[2]!, B.p[0]!, B.p[1]!, B.p[2]!, C.p[0]!, C.p[1]!, C.p[2]!);
    normals.push(...normalDoAro(A), ...normalDoAro(B), ...normalDoAro(C));
    positions.push(A.p[0]!, A.p[1]!, A.p[2]!, C.p[0]!, C.p[1]!, C.p[2]!, D.p[0]!, D.p[1]!, D.p[2]!);
    normals.push(...normalDoAro(A), ...normalDoAro(C), ...normalDoAro(D));
  }
  const centro0 = ponto(ca, cb, c0);
  const centro1 = ponto(ca, cb, c1);
  const n0 = normal(0, 0, -1);
  const n1 = normal(0, 0, 1);
  for (let k = 0; k < SEG; k++) {
    const j = (k + 1) % SEG;
    tri(centro0, r0[j]!.p, r0[k]!.p, n0);
    tri(centro1, r1[k]!.p, r1[j]!.p, n1);
  }
  return { positions, normals, base: novaBaseArestas(positions, normals) };
}

/**
 * Versão simples (LOD) do componente no espaço local: para luminária (`familia.luz`) são DOIS grupos — corpo com o material
 * principal e difusor com o material do difusor da malha detalhada, no máximo 24 triângulos (duas caixas de 12); para as
 * demais famílias continua a caixa/cilindro de um grupo.
 */
export function proxyLocal(dados: DadosLocaisDoComponente): { grupos: GrupoProxy[] } | null {
  if (dados.materialPrincipal === null || dados.triangulos === 0) return null;
  const [x0, y0, z0] = dados.min;
  const [x1, y1, z1] = dados.max;
  if (dados.luminaria) {
    if (!dados.proxyLuminaria) {
      const min = [x0, y0, z0];
      const max = [x1, y1, z1];
      const { eixo, sinal } = dados.luminaria;
      const comprimento = max[eixo]! - min[eixo]!;
      const espessura = comprimento > 0 ? Math.min(comprimento * 0.2, Math.max(1e-3, comprimento * 0.1)) : 0;
      const corpoMin = [...min];
      const corpoMax = [...max];
      const difusorMin = [...min];
      const difusorMax = [...max];
      if (espessura > 0) {
        if (sinal < 0) {
          difusorMax[eixo] = min[eixo]! + espessura;
          corpoMin[eixo] = min[eixo]! + espessura;
        } else {
          difusorMin[eixo] = max[eixo]! - espessura;
          corpoMax[eixo] = max[eixo]! - espessura;
        }
      }
      dados.proxyLuminaria = {
        corpo: criarCaixaProxy(corpoMin[0]!, corpoMin[1]!, corpoMin[2]!, corpoMax[0]!, corpoMax[1]!, corpoMax[2]!),
        difusor: criarCaixaProxy(difusorMin[0]!, difusorMin[1]!, difusorMin[2]!, difusorMax[0]!, difusorMax[1]!, difusorMax[2]!),
      };
    }
    const geos = dados.proxyLuminaria;
    return {
      grupos: [
        { materialId: dados.materialPrincipal, ...geos.corpo },
        { materialId: dados.luminaria.materialDifusor, ...geos.difusor },
      ],
    };
  }
  if (!dados.proxy) {
    dados.proxy = dados.formaProxy === 'cilindro'
      ? criarCilindroProxy(x0, y0, z0, x1, y1, z1)
      : criarCaixaProxy(x0, y0, z0, x1, y1, z1);
  }
  return { grupos: [{ materialId: dados.materialPrincipal, ...dados.proxy }] };
}

export function empilharLocalTransformado(batch: SolidBatch, posicoes: ArrayLike<number>, normais: ArrayLike<number>, matriz: ArrayLike<number>): void {
  const m0 = matriz[0] ?? 1, m1 = matriz[1] ?? 0, m2 = matriz[2] ?? 0;
  const m4 = matriz[4] ?? 0, m5 = matriz[5] ?? 1, m6 = matriz[6] ?? 0;
  const m8 = matriz[8] ?? 0, m9 = matriz[9] ?? 0, m10 = matriz[10] ?? 1;
  const m12 = matriz[12] ?? 0, m13 = matriz[13] ?? 0, m14 = matriz[14] ?? 0;
  const base = batch.positions.length / 3;
  const n = posicoes.length / 3;
  for (let i = 0; i < posicoes.length; i += 3) {
    const x = posicoes[i]!;
    const y = posicoes[i + 1]!;
    const z = posicoes[i + 2]!;
    batch.positions.push(m0 * x + m4 * y + m8 * z + m12, m1 * x + m5 * y + m9 * z + m13, m2 * x + m6 * y + m10 * z + m14);
    const nx = normais[i]!;
    const ny = normais[i + 1]!;
    const nz = normais[i + 2]!;
    batch.normals.push(m0 * nx + m4 * ny + m8 * nz, m1 * nx + m5 * ny + m9 * nz, m2 * nx + m6 * ny + m10 * nz);
  }
  for (let i = 0; i < n; i++) batch.indices.push(base + i);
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
