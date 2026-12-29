import { resolverComponente } from '@hestia/engine';
import {
  categoriaDoElemento,
  ehFamiliaPlacaParametrica,
  isComponent,
  levelElevation,
  matrizDoComponente,
  meshHashOf,
  type Component,
  type GraphicsCategory,
  type Id,
  type Project,
} from '@hestia/model';
import type { ArestasBaseLote, BaseDeArestasLote, ElementRange, LoteSolido } from './solids.ts';
import {
  baseDeArestasDoGrupo,
  dadosLocais,
  executarComBasesFixadas,
  obterRegistro,
  primeiroTemUv,
  proxyLocal,
  type Layout,
  type MalhasBase,
  type RegistroComponente,
} from './componentSolidsBase.ts';
import { familiaElegivelLod } from './lodComponentes3d.ts';

export {
  MATERIAIS_DE_COMPONENTE,
  TETO_CACHE_COMPONENTES_BYTES,
  CUSTO_REGISTRO_COMPONENTE_BYTES,
  estatisticasCacheComponentes,
  limparCacheComponentes,
  definirTetoCacheComponentes,
} from './componentSolidsBase.ts';
export { planejarLodDoNivel, type CameraLod, type PlanoLodNivel } from './componentSolidsLod.ts';

/*
 * Componentes (móveis e famílias elétricas/preventivas) na vista 3D do projeto (ADR 0049): monta os lotes por categoria e
 * material (`buildComponentSolids`) com geometria compacta (Float32Array/Uint32Array), malha base compartilhada entre
 * instâncias da mesma família/tipo/valores, cache por componente limitado por bytes (LRU), LOD por instância e reuso de
 * arestas base por grupo. Os dados locais/proxy estão em `componentSolidsBase.ts` e o LOD em `componentSolidsLod.ts`.
 */

/** Lote de componentes: mesmos campos de `LoteSolido`, com buffers compactos e normais sempre presentes. */
export interface LoteDeComponente extends LoteSolido {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  uvs?: Float32Array;
  ids: ElementRange[];
}

export interface OpcoesComponentSolids {
  /** Ids que devem sair na versão simples (LOD): caixa/cilindro com a mesma caixa e cor principal. Ausente = detalhado. */
  lodSimples?: ReadonlySet<Id>;
}

interface LoteAcumulado {
  materialId: Id;
  category: GraphicsCategory;
  ids: ElementRange[];
  nV: number;
  comUv: boolean | null;
}

interface LotePronto {
  materialId: Id;
  category: GraphicsCategory;
  ids: ElementRange[];
  positions: VetorPreciso;
  normals: VetorPreciso;
  indices: Uint32Array;
  uvs?: VetorPreciso;
  cursor: number;
  arestasBase: ArestasBaseLote[];
}

type VetorPreciso = Float32Array | Float64Array;

type ItemBuild =
  | { id: Id; tipo: 'detalhado'; registro: RegistroComponente }
  | {
    id: Id;
    tipo: 'proxy';
    cat: GraphicsCategory;
    grupos: Array<{
      materialId: Id;
      positions: number[];
      normals: number[];
      base: BaseDeArestasLote;
    }>;
    matriz: Float64Array;
    inverte: boolean;
  };

/**
 * Sólidos dos componentes do nível `levelId`, em lotes por categoria e material (`SolidBatch`). A categoria vem de
 * `categoriaDoElemento` (adendos 1 e 2 do ADR 0060): arquitetura/estrutura = `component`, hidrossanitário =
 * `plumbingFixture`, elétrico = `electricalFixture`, HVAC = `mechanicalEquipment`; assim "Ocultar categoria" atinge só os
 * componentes daquela disciplina. Para cada elemento `component` do nível: `malhaDoComponente(p, c)` de `@hestia/engine`
 * (só `solidas`; peças vazias não aparecem no projeto) e, para cada peça, `resolverMaterialVisualPeca(c, peca.papel,
 * peca.material ?? undefined)` resolve o acabamento visual. Os triângulos de cada elemento ficam numa faixa de `indices`
 * registrada com o id do elemento (como `ofElement` faz em `genericSolids.ts`), para o picking e o realce funcionarem.
 * Lotes ordenados por categoria e material; sem componente, `[]`. Elementos ocultos NÃO são tratados aqui (a cena já
 * filtra). Com `lodSimples`, os ids indicados trocam a malha detalhada pelo proxy simples.
 */
export function buildComponentSolids(p: Project, levelId: Id, opcoes?: OpcoesComponentSolids): LoteDeComponente[] {
  return executarComBasesFixadas(() => {
    const comLod = opcoes?.lodSimples && opcoes.lodSimples.size > 0 ? opcoes.lodSimples : null;
    const itens: ItemBuild[] = [];
    const acumulados = new Map<string, LoteAcumulado>();
    const acumular = (materialId: Id, category: GraphicsCategory): LoteAcumulado => {
      const chave = `${materialId}\u0000${category}`;
      let acc = acumulados.get(chave);
      if (!acc) {
        acc = { materialId, category, ids: [], nV: 0, comUv: null };
        acumulados.set(chave, acc);
      }
      return acc;
    };
    for (const c of Object.values(p.elements)) {
      if (!isComponent(c) || c.levelId !== levelId) continue;
      const cat = categoriaDoElemento(c, p);
      if (!cat) continue;
      const res = resolverComponente(p, c);
      const elegivelLod = familiaElegivelLod(p.componentFamilies?.[c.familyId], c.familyId);
      if (comLod?.has(c.id) && elegivelLod) {
        const dados = dadosLocais(p, c, res);
        // Na tela o difusor da versão simples usa o mesmo material da detalhada: a peça não muda ao afastar a câmera.
        const proxy = proxyLocal(dados);
        if (proxy && dados.materialPrincipal !== null) {
          for (const grupo of proxy.grupos) {
            const acc = acumular(grupo.materialId, cat);
            if (acc.comUv === null) acc.comUv = false;
            acc.nV += grupo.positions.length / 3;
          }
          const matriz = Float64Array.from(matrizDoComponente({ ...c, z: levelElevation(p, c.levelId) + c.z }));
          itens.push({ id: c.id, tipo: 'proxy', cat, grupos: proxy.grupos, matriz, inverte: c.mirrored });
          continue;
        }
      }
      const registro = obterRegistro(p, c, res, cat);
      itens.push({ id: c.id, tipo: 'detalhado', registro });
      for (const grupo of registro.layout.grupos) {
        const acc = acumular(grupo.materialId, cat);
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
        ids: [],
        positions,
        normals,
        indices,
        ...(uvs ? { uvs } : {}),
        cursor: 0,
        arestasBase: [],
      });
    }
    for (const item of itens) {
      if (item.tipo === 'proxy') {
        for (const grupo of item.grupos) {
          const lote = prontos.get(`${grupo.materialId}\u0000${item.cat}`);
          if (!lote) continue;
          const inicio = lote.cursor;
          escreverProxy(lote, grupo.positions, grupo.normals, item.matriz, item.inverte);
          if (lote.cursor > inicio) {
            lote.ids.push({ id: item.id, start: inicio, count: lote.cursor - inicio });
            lote.arestasBase.push({ base: grupo.base, matriz: item.matriz });
          }
        }
        continue;
      }
      const { registro } = item;
      for (const grupo of registro.layout.grupos) {
        const lote = prontos.get(`${grupo.materialId}\u0000${registro.cat}`);
        if (!lote) continue;
        const inicio = lote.cursor;
        if (grupo.pieceTris.length > 0) escreverFonte(lote, registro.base, grupo.pieceTris, false, registro.matriz, registro.inverte);
        if (grupo.bodyTris.length > 0) escreverFonte(lote, registro.base, grupo.bodyTris, true, registro.matriz, registro.inverte);
        if (lote.cursor > inicio) {
          lote.ids.push({ id: item.id, start: inicio, count: lote.cursor - inicio });
          lote.arestasBase.push({ base: baseDeArestasDoGrupo(registro.base, grupo), matriz: registro.matriz });
        }
      }
    }
    return [...prontos.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([, b]) => {
        const { arestasBase, ...rest } = b;
        return {
          ...rest,
          positions: rest.positions as Float32Array,
          normals: rest.normals as Float32Array,
          ...(rest.uvs ? { uvs: rest.uvs as Float32Array } : {}),
          ...(arestasBase.length > 0 ? { arestasBase } : {}),
        } as LoteDeComponente;
      })
      .filter((b) => b.indices.length > 0);
  });
}

/**
 * Acima deste total de triângulos o lote usa Float32Array (compacto, a precisão que a GPU consome); lotes minúsculos
 * mantêm Float64Array para não perder precisão em conferências numéricas de peça isolada.
 */
const LIMITE_TRIANGULOS_PRECISAO_DUPLA = 200;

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

/** Malha local deduplicada de um componente (compartilhada entre instâncias de mesmo layout). */
export interface ComponentLocalMesh {
  vertexCount: number;
  indexCount: number;
  positions: number[];
  uvs?: number[];
  indices: number[];
  groups: Array<{ start: number; count: number; materialId: Id | null }>;
  hash: string;
}

const CACHE_MALHA_LOCAL = new WeakMap<Layout, ComponentLocalMesh>();

function montarMalhaLocal(base: MalhasBase, layout: Layout): ComponentLocalMesh {
  const cached = CACHE_MALHA_LOCAL.get(layout);
  if (cached) return cached;
  const gruposOrd = [...layout.grupos].sort((a, b) => (a.materialId < b.materialId ? -1 : a.materialId > b.materialId ? 1 : 0));
  const temUv = gruposOrd.length > 0 && gruposOrd.every((g) => primeiroTemUv(base, g));
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const groups: Array<{ start: number; count: number; materialId: Id | null }> = [];
  const remap = new Map<string, number>();

  const adicionarTris = (tris: Uint32Array, corpo: boolean): void => {
    const pos = corpo ? base.corpoPos! : base.pecaPos;
    const idx = corpo ? base.corpoIdx! : base.pecaIdx;
    const uv = !corpo && temUv ? base.pecaUv : undefined;
    const pref = corpo ? 'b' : 'p';
    for (let q = 0; q < tris.length; q++) {
      const tri = tris[q]!;
      for (let k = 0; k < 3; k++) {
        const vi = idx[tri * 3 + k]!;
        const key = `${pref}:${vi}`;
        let to = remap.get(key);
        if (to === undefined) {
          to = positions.length / 3;
          positions.push(pos[vi * 3]!, pos[vi * 3 + 1]!, pos[vi * 3 + 2]!);
          if (temUv) uvs.push(uv ? (uv[vi * 2] ?? 0) : 0, uv ? (uv[vi * 2 + 1] ?? 0) : 0);
          remap.set(key, to);
        }
        indices.push(to);
      }
    }
  };

  for (const g of gruposOrd) {
    const start = indices.length;
    if (g.pieceTris.length > 0) adicionarTris(g.pieceTris, false);
    if (g.bodyTris.length > 0) adicionarTris(g.bodyTris, true);
    const count = indices.length - start;
    if (count > 0) groups.push({ start, count, materialId: g.materialId });
  }

  const mesh: ComponentLocalMesh = {
    vertexCount: positions.length / 3,
    indexCount: indices.length,
    positions,
    ...(temUv ? { uvs } : {}),
    indices,
    groups,
    hash: meshHashOf({ positions, indices, groups, ...(temUv ? { uvs } : {}) }),
  };
  CACHE_MALHA_LOCAL.set(layout, mesh);
  return mesh;
}

/**
 * Extrai a malha local compartilhada e a matriz mundo (`Float64Array` 4×4 em ordem de colunas)
 * de um componente não-placa. Instâncias com a mesma resolução e layout compartilham exatamente
 * o mesmo objeto `ComponentLocalMesh` e `hash`.
 */
export function obterMalhaLocalComponente(
  p: Project,
  c: Component,
): { mesh: ComponentLocalMesh; transform: number[]; category: GraphicsCategory } | null {
  if (ehFamiliaPlacaParametrica(p.componentFamilies?.[c.familyId])) return null;
  const cat = categoriaDoElemento(c, p);
  if (!cat) return null;
  return executarComBasesFixadas(() => {
    const res = resolverComponente(p, c);
    const registro = obterRegistro(p, c, res, cat);
    const mesh = montarMalhaLocal(registro.base, registro.layout);
    if (mesh.indexCount === 0) return null;
    return {
      mesh,
      transform: Array.from(registro.matriz),
      category: cat,
    };
  });
}

function escreverProxy(
  lote: LotePronto,
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  m: Float64Array,
  inverte: boolean,
): void {
  const m0 = m[0]!, m1 = m[1]!, m2 = m[2]!, m4 = m[4]!, m5 = m[5]!, m6 = m[6]!, m8 = m[8]!, m9 = m[9]!, m10 = m[10]!, m12 = m[12]!, m13 = m[13]!, m14 = m[14]!;
  const destPos = lote.positions, destNor = lote.normals;
  const nTri = Math.floor(positions.length / 9);
  let v = lote.cursor;
  for (let t = 0; t < nTri; t++) {
    for (let k = 0; k < 3; k++) {
      const kk = inverte ? (k === 0 ? 1 : k === 1 ? 0 : 2) : k;
      const o = (t * 3 + kk) * 3;
      const x = positions[o]!, y = positions[o + 1]!, z = positions[o + 2]!;
      destPos[v * 3] = m0 * x + m4 * y + m8 * z + m12;
      destPos[v * 3 + 1] = m1 * x + m5 * y + m9 * z + m13;
      destPos[v * 3 + 2] = m2 * x + m6 * y + m10 * z + m14;
      const nx = normals[o]!, ny = normals[o + 1]!, nz = normals[o + 2]!;
      destNor[v * 3] = m0 * nx + m4 * ny + m8 * nz;
      destNor[v * 3 + 1] = m1 * nx + m5 * ny + m9 * nz;
      destNor[v * 3 + 2] = m2 * nx + m6 * ny + m10 * nz;
      v++;
    }
  }
  lote.cursor = v;
}
