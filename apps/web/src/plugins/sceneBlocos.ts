import {
  assetParts,
  furnitureDefArrays,
  furniturePartWorldTransform,
  furnitureWorldTransform,
  isFurniture,
  meshHashOf,
  type Furniture,
  type FurnitureAsset,
  type FurnitureMaterial,
  type FurnitureMeshDef,
  type FurnitureTexture,
  type Project,
} from '@hestia/model';
import type { SceneEntity, SceneMaterial, SceneMesh, SceneTexture } from '@hestia/plugin-api';

/**
 * Blocos (móveis da biblioteca e importados, todos `FurnitureAsset`) no contrato de cena do render (W9).
 *
 * O 3D desenha cada definição como `InstancedMesh`, sem faixas de elemento (só a caixa de picking tem `ranges`), então a
 * extração pela cena viva nunca viu a geometria real. Aqui a geometria vem direto do modelo, sem passar pela cena three:
 *  - UMA malha por definição (hash de conteúdo `blake3:`), em coordenadas locais da definição, com `uvs`;
 *  - UMA entidade por instância do móvel × peça do bloco, com a matriz local→mundo (inclui espelho e escala): o sidecar
 *    deduplica pelo hash e inverte o enrolamento quando o determinante é negativo;
 *  - UM material por grupo (`FurnitureMaterial`), com a textura embutida quando o 3D também a mostra.
 *
 * Convenções: `uvs` do bloco são repetições da textura com origem embaixo à esquerda (o 3D carrega a imagem invertida);
 * o contrato usa origem em cima à esquerda (`CONTRATO-CENA §2.3`), então `v' = 1 − v` na saída.
 */

/** Teto de uma textura embutida enviada ao render (o mesmo do comando de gravação e do sidecar). */
export const TEXTURA_BLOCO_LIMITE_BYTES = 32 * 1024 * 1024;
/** Máximo de grupos por malha no contrato (`MESH_MAX_GROUPS`). */
const MAX_GRUPOS = 64;

/** Textura embutida já gravada no cache do app (preenchido pela ponte do host). */
export interface TexturaLocalDeBloco {
  /** Nome relativo ao cache de texturas. */
  uri: string;
  /** BLAKE3 dos bytes do arquivo devolvido por `render_gravar_textura`. */
  hash: string;
}

export interface OpcoesBlocos {
  /** Textura de bloco já gravada (por SHA-256 do arquivo): evita o hash provisório e o reenvio da cena. */
  resolver?: (sha256: string) => TexturaLocalDeBloco | undefined;
}

export interface BlocosDaCena {
  entities: SceneEntity[];
  /** Materiais dos blocos (os do projeto, com a textura embutida, e as variantes por grupo), por id. */
  materials: Map<string, SceneMaterial>;
  textures: SceneTexture[];
}

const hex32 = (sha256: string): string => sha256.toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 32);

/** Id da textura embutida no contrato: `bloco-<32 primeiros hex do SHA-256>`. */
export function idTexturaDeBloco(t: FurnitureTexture): string {
  return `bloco-${hex32(t.sha256)}`;
}

/** Nome do arquivo no cache de texturas: `bloco-<sha>.png|jpg` (alfabeto aceito pelo comando de gravação). */
export function nomeTexturaDeBloco(t: FurnitureTexture): string {
  return `${idTexturaDeBloco(t)}.${t.mime === 'image/png' ? 'png' : 'jpg'}`;
}

/** Hash provisório (SHA-256 não é BLAKE3: o sidecar o trata como não verificável); a ponte do host o troca pelo BLAKE3. */
export function hashProvisorioDeBloco(t: FurnitureTexture): string {
  return `sha256:${t.sha256.toLowerCase()}`;
}

function texturaUsavel(asset: FurnitureAsset, fm: FurnitureMaterial): FurnitureTexture | null {
  if (fm.textureIndex === undefined || fm.useEmbeddedTexture === false) return null;
  const t = asset.textures[fm.textureIndex];
  if (!t || !/^[0-9a-f]{32,64}$/i.test(t.sha256) || (t.mime !== 'image/png' && t.mime !== 'image/jpeg')) return null;
  if (!(t.byteLength > 0) || t.byteLength > TEXTURA_BLOCO_LIMITE_BYTES) return null;
  return t;
}

interface UsoDeMaterial {
  /** Id do material do grupo no contrato (base ou variante). */
  id: string;
  fmIndex: number;
  doubleSided: boolean;
  /** A definição não tem UVs: o grupo usa a cor, sem textura. */
  semUv: boolean;
}

interface MalhaDeBloco {
  mesh: SceneMesh;
  usos: UsoDeMaterial[];
}

const cacheDeMalhas = new WeakMap<FurnitureMeshDef, { chave: string; malha: MalhaDeBloco | null }>();

function idDoGrupo(fm: FurnitureMaterial, doubleSided: boolean, semUv: boolean): string {
  return `${fm.id}${semUv ? '#nu' : ''}${doubleSided ? '#ds' : ''}`;
}

/** Reagrupa os índices por material quando a definição passa de `MAX_GRUPOS` grupos (o contrato recusa mais que isso). */
function compactarGrupos(indices: number[], grupos: Array<{ start: number; count: number; materialId: string }>): { indices: number[]; groups: Array<{ start: number; count: number; materialId: string }> } {
  const porMaterial = new Map<string, number[]>();
  for (const g of grupos) {
    let lista = porMaterial.get(g.materialId);
    if (!lista) porMaterial.set(g.materialId, (lista = []));
    for (let i = g.start; i < g.start + g.count; i++) lista.push(indices[i]!);
  }
  const out: number[] = [];
  const groups: Array<{ start: number; count: number; materialId: string }> = [];
  for (const [materialId, lista] of porMaterial) {
    groups.push({ start: out.length, count: lista.length, materialId });
    for (const v of lista) out.push(v);
  }
  return { indices: out, groups };
}

/** Malha do contrato de uma definição (local), com cache por objeto: o BLAKE3 de malhas grandes não se repete a cada cena. */
function malhaDaDefinicao(asset: FurnitureAsset, def: FurnitureMeshDef): MalhaDeBloco | null {
  const chave = asset.materials.map((m) => m.id).join(',');
  const guardada = cacheDeMalhas.get(def);
  if (guardada && guardada.chave === chave) return guardada.malha;
  const a = furnitureDefArrays(def);
  const n = a.positions.length / 3;
  let malha: MalhaDeBloco | null = null;
  if (n > 0 && a.indices.length >= 3) {
    const temUv = a.uvs.length === n * 2;
    const usos = new Map<string, UsoDeMaterial>();
    let grupos: Array<{ start: number; count: number; materialId: string }> = [];
    for (const g of def.groups) {
      if (!(g.count > 0)) continue;
      const fmIndex = asset.materials[g.materialIndex] ? g.materialIndex : 0;
      const fm = asset.materials[fmIndex];
      if (!fm) continue;
      const uso: UsoDeMaterial = { id: idDoGrupo(fm, g.doubleSided === true, !temUv), fmIndex, doubleSided: g.doubleSided === true, semUv: !temUv };
      usos.set(uso.id, uso);
      grupos.push({ start: g.start, count: g.count, materialId: uso.id });
    }
    let indices = Array.from(a.indices);
    if (grupos.length > MAX_GRUPOS) ({ indices, groups: grupos } = compactarGrupos(indices, grupos));
    if (grupos.length > 0) {
      const positions = Array.from(a.positions);
      const normals = a.normals.length === a.positions.length ? Array.from(a.normals) : undefined;
      const uvs = temUv ? Array.from(a.uvs, (v, i) => (i % 2 === 1 ? 1 - v : v)) : undefined;
      const hash = meshHashOf({ positions, normals, uvs, indices, groups: grupos });
      malha = {
        mesh: { vertexCount: n, indexCount: indices.length, positions, ...(normals ? { normals } : {}), ...(uvs ? { uvs } : {}), indices, groups: grupos, hash },
        usos: [...usos.values()],
      };
    }
  }
  cacheDeMalhas.set(def, { chave, malha });
  return malha;
}

/** Material do contrato de um material do asset quando o projeto não o tem (asset sem `Material` correspondente). */
function materialDoAsset(fm: FurnitureMaterial): SceneMaterial {
  const gloss = fm.roughness !== undefined ? Math.min(1, Math.max(0, 1 - fm.roughness)) : 0.1;
  return { id: fm.id, name: fm.name, color: fm.color, gloss, opacity: fm.opacity };
}

/**
 * Blocos da cena: entidades (uma por instância × peça), materiais (com a textura embutida) e texturas.
 * `materiaisBase` são os materiais do projeto já convertidos (com a textura de catálogo, se houver): o material de bloco
 * com textura de catálogo não troca para a embutida. `opcoes === false` não envia textura embutida (plugins, web).
 */
export function blocosDaCena(project: Project, materiaisBase: ReadonlyMap<string, SceneMaterial>, opcoes: OpcoesBlocos | false = {}): BlocosDaCena {
  const out: BlocosDaCena = { entities: [], materials: new Map(), textures: [] };
  const assets = project.furniture?.assets;
  if (!assets) return out;
  const texturas = new Map<string, SceneTexture>();
  const usados = new Map<string, { asset: FurnitureAsset; indices: Set<number> }>();
  const moveis = Object.values(project.elements).filter((e): e is Furniture => isFurniture(e as { kind: string }));
  moveis.sort((a, b) => (a.id < b.id ? -1 : 1));
  const cotas = new Map(project.levels.map((l) => [l.id, l.elevation]));

  for (const e of moveis) {
    const asset = assets[e.assetId];
    const base = { kind: 'furniture', ...(e.name ? { name: e.name } : {}), ...(e.levelId ? { levelId: e.levelId } : {}) };
    const partes = asset ? assetParts(asset) : [];
    const porDef = new Map((asset?.defs ?? []).map((d) => [d.id, d]));
    const entidades: SceneEntity[] = [];
    partes.forEach((parte, k) => {
      const def = porDef.get(parte.defId);
      const malha = asset && def ? malhaDaDefinicao(asset, def) : null;
      if (!asset || !malha) return;
      const entry = usados.get(asset.id) ?? { asset, indices: new Set<number>() };
      for (const u of malha.usos) entry.indices.add(u.fmIndex);
      usados.set(asset.id, entry);
      entidades.push({
        id: partes.length === 1 ? e.id : `${e.id}#${k}`,
        ...base,
        materialIds: [...new Set(malha.usos.map((u) => u.id))],
        transform: furniturePartWorldTransform(e, parte, asset, cotas.get(e.levelId) ?? 0),
        mesh: malha.mesh,
        visible: true,
      });
    });
    if (entidades.length === 0) {
      // Sem asset ou sem geometria: a entidade continua na lista (sem malha), como qualquer elemento do projeto.
      out.entities.push({ id: e.id, ...base, transform: furnitureWorldTransform(e, asset, cotas.get(e.levelId) ?? 0), mesh: null, visible: true });
    } else out.entities.push(...entidades);
  }

  for (const { asset, indices } of usados.values()) {
    for (const i of indices) {
      const fm = asset.materials[i];
      if (!fm) continue;
      const base = materiaisBase.get(fm.id) ?? materialDoAsset(fm);
      const textura = opcoes === false || base.textures?.length ? null : texturaUsavel(asset, fm);
      let comTextura: SceneMaterial = base;
      if (fm.metallic !== undefined && fm.metallic > 0) comTextura = { ...comTextura, metalness: Math.min(1, fm.metallic) };
      if (textura && opcoes !== false) {
        const id = idTexturaDeBloco(textura);
        const local = opcoes.resolver?.(textura.sha256);
        if (!texturas.has(id)) texturas.set(id, { id, mime: textura.mime, hash: local?.hash ?? hashProvisorioDeBloco(textura), uri: local?.uri ?? nomeTexturaDeBloco(textura) });
        // A textura já traz a cor (a cor do material era a média dela): o fator vira branco, como no 3D.
        comTextura = {
          ...comTextura,
          color: '#ffffff',
          textures: [{ slot: 'color', textureId: id }],
          textureMapping: { scaleMeters: fm.sizeM?.[0] && fm.sizeM[0] > 0 ? fm.sizeM[0] : 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
          uvSource: 'mesh',
        };
      }
      const semTextura: SceneMaterial = { ...base, ...(comTextura.metalness !== undefined ? { metalness: comTextura.metalness } : {}) };
      out.materials.set(fm.id, comTextura);
      out.materials.set(`${fm.id}#ds`, { ...comTextura, id: `${fm.id}#ds`, doubleSided: true });
      out.materials.set(`${fm.id}#nu`, { ...semTextura, id: `${fm.id}#nu` });
      out.materials.set(`${fm.id}#nu#ds`, { ...semTextura, id: `${fm.id}#nu#ds`, doubleSided: true });
    }
  }
  // Só as variantes que alguma malha usa entram na cena (o resto é ruído e conta no limite de materiais).
  const referenciados = new Set<string>();
  for (const e of out.entities) for (const g of e.mesh?.groups ?? []) if (g.materialId) referenciados.add(g.materialId);
  for (const id of [...out.materials.keys()]) if (id.includes('#') && !referenciados.has(id)) out.materials.delete(id);
  const usadas = new Set<string>();
  for (const m of out.materials.values()) for (const t of m.textures ?? []) usadas.add(t.textureId);
  out.textures = [...texturas.values()].filter((t) => usadas.has(t.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
  return out;
}
