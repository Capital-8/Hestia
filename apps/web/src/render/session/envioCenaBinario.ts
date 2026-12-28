/**
 * Seleção incremental e empacotamento binário (`HSR1`) do canal de cena (`FLUXO §4.4`, `CONTRATO-CENA §3.3/§4`).
 *
 * O diff v2 (`upserts`/`removes` por id) acompanha a revisão do fio (`sceneRevision = anterior + 1`);
 * conteúdo igual vira `noop` e mudança acima da metade cai para snapshot. Cai automaticamente para
 * JSON inline em qualquer erro de codificação.
 */

import {
  blake3OfText,
  canonicalJson,
  encodeSceneDeltaBinary,
  encodeSceneDeltaV2Binary,
  encodeSceneSnapshotBinary,
  type SceneDelta,
  type SceneElement,
  type SceneOp,
  type SceneSnapshot,
} from '@hestia/plugin-api';
import { snapshotParaOFio } from './malhasCompartilhadas.ts';

/** Delta v2 (`sceneRevision`/`upserts`/`removes`): só os elementos que mudaram entre duas cenas. */
export interface DeltaCenaV2 {
  sceneRevision: number;
  upserts: SceneElement[];
  removes: string[];
}

export type DecisaoEnvioCena =
  | { modo: 'noop' }
  | { modo: 'delta'; delta: SceneDelta }
  | { modo: 'deltaV2'; delta: DeltaCenaV2 }
  | { modo: 'snapshot'; snapshot: SceneSnapshot };

export interface PacoteEnvioCena {
  mensagem: Record<string, unknown>;
  frames: Uint8Array[];
  packedHashes: string[];
  /** Verdadeiro quando o codificador binário falhou e recuou para JSON inline. */
  fallbackJson: boolean;
  motivoFallback?: string;
}

/** Acima desta fração de elementos alterados, o snapshot inteiro sai mais barato que o delta. */
const LIMIAR_MUDANCA_V2 = 0.5;

/**
 * O delta parte do que o backend TEM (`anterior`). A revisão local pode ter andado mais que a do fio (edições sem efeito
 * visível viram `noop` e nunca chegam ao backend); o delta sai sempre como `anterior + 1` (contrato v2:
 * `sceneRevision`), e quem publica passa a tratar essa revisão do fio como a revisão aplicada (`CanalCena.revisaoNoBackend`).
 */
function podeEnviarDelta(anterior: SceneSnapshot, cena: SceneSnapshot): boolean {
  return anterior.projectId === cena.projectId && cena.revision > anterior.revision;
}

/**
 * Cache de hash por identidade do objeto do elemento: entidades, materiais, texturas e luzes inalterados entre deltas
 * incrementais (ex.: lotes de texturas) custam O(1) em vez de re-serializar JSON canônico e recalcular BLAKE3.
 */
const cacheHashElemento = new WeakMap<object, string>();

/**
 * Hash de conteúdo do elemento (`CONTRATO-CENA §5.4`). A malha entra pelo `mesh.hash` (o conteúdo da geometria já está
 * coberto por ele); arrays inline gigantes não são re-serializados a cada diff. Sem hash, o elemento inteiro é usado.
 */
function hashElemento(elemento: SceneElement): string {
  const cached = cacheHashElemento.get(elemento);
  if (cached !== undefined) return cached;
  let hash: string;
  if ('transform' in elemento && 'kind' in elemento) {
    const mesh = elemento.mesh;
    const normalizado = mesh
      ? {
          ...elemento,
          mesh: { hash: mesh.hash, vertexCount: mesh.vertexCount, indexCount: mesh.indexCount, groups: mesh.groups },
        }
      : elemento;
    hash = blake3OfText(canonicalJson(normalizado));
  } else {
    hash = blake3OfText(canonicalJson(elemento));
  }
  cacheHashElemento.set(elemento, hash);
  return hash;
}

interface ElementoComHash {
  elemento: SceneElement;
  hash: string;
}

function contarElementos(cena: SceneSnapshot): number {
  return cena.entities.length + cena.materials.length + cena.textures.length + (cena.lights?.length ?? 0);
}

/**
 * Diff por id + hash de conteúdo: `upserts` traz os elementos novos/alterados e `removes` os ids que sumiram.
 * A revisão é a do fio (`anterior.revision + 1`), não a revisão local.
 * Coleções com a mesma referência (`anterior.entities === cena.entities` etc.) são ignoradas em O(1).
 */
export function diffCenaV2(anterior: SceneSnapshot, cena: SceneSnapshot): DeltaCenaV2 {
  const upserts: SceneElement[] = [];
  const removes: string[] = [];
  const compararLista = <T extends SceneElement>(a: readonly T[], b: readonly T[]): void => {
    if (a === b) return;
    const antes = new Map<string, ElementoComHash>();
    for (const el of a) antes.set(el.id, { elemento: el, hash: hashElemento(el) });
    const idsDepois = new Set<string>();
    for (const el of b) {
      idsDepois.add(el.id);
      const antigo = antes.get(el.id);
      if (!antigo || antigo.elemento === el) {
        if (!antigo) upserts.push(el);
        continue;
      }
      if (antigo.hash !== hashElemento(el)) upserts.push(el);
    }
    for (const id of antes.keys()) {
      if (!idsDepois.has(id)) removes.push(id);
    }
  };
  compararLista(anterior.entities, cena.entities);
  compararLista(anterior.materials, cena.materials);
  compararLista(anterior.textures, cena.textures);
  const luzesAntes = anterior.lights ?? [];
  const luzesDepois = cena.lights ?? [];
  if (luzesAntes !== luzesDepois && (luzesAntes.length > 0 || luzesDepois.length > 0)) {
    compararLista(luzesAntes, luzesDepois);
  }
  upserts.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  removes.sort();
  return { sceneRevision: anterior.revision + 1, upserts, removes };
}

/** Decide entre não enviar (`noop`), delta v2 incremental ou snapshot completo (primeira vez ou mudança grande). */
export function decidirEnvioCena(anterior: SceneSnapshot | null, cena: SceneSnapshot): DecisaoEnvioCena {
  if (!anterior || !podeEnviarDelta(anterior, cena)) {
    return { modo: 'snapshot', snapshot: cena };
  }
  const delta = diffCenaV2(anterior, cena);
  const alterados = delta.upserts.length + delta.removes.length;
  if (alterados === 0) {
    return { modo: 'noop' };
  }
  const total = Math.max(contarElementos(anterior), contarElementos(cena));
  if (total === 0 || alterados > total * LIMIAR_MUDANCA_V2) {
    return { modo: 'snapshot', snapshot: cena };
  }
  return { modo: 'deltaV2', delta };
}

function deltaParaJson(delta: SceneDelta): SceneDelta {
  const vistas = new Set<string>();
  const ops: SceneOp[] = delta.ops.map((op) => {
    if (op.op !== 'entity.add' && op.op !== 'entity.update') return op;
    const mesh = op.entity.mesh;
    if (!mesh) return op;
    if (mesh.shared || vistas.has(mesh.hash)) {
      return {
        op: op.op,
        entity: {
          ...op.entity,
          mesh: {
            vertexCount: mesh.vertexCount,
            indexCount: mesh.indexCount,
            positions: [],
            indices: [],
            groups: mesh.groups,
            hash: mesh.hash,
            shared: true,
          },
        },
      };
    }
    if (mesh.hash) vistas.add(mesh.hash);
    return op;
  });
  return { ...delta, ops };
}

/**
 * Codifica snapshot ou delta em quadro JSON + frames binários `HSR1` quando `binarioAtivo` é verdadeiro,
 * deduplicando malhas já conhecidas pelo backend (`knownHashes`). Recua para JSON inline em falhas.
 */
export function codificarEnvioCena(
  decisao: Exclude<DecisaoEnvioCena, { modo: 'noop' }>,
  binarioAtivo: boolean,
  knownHashes: ReadonlySet<string>,
): PacoteEnvioCena {
  // O delta v2 usa o mesmo empacotador `HSR1`, com `upserts/removes` no lugar de `delta.ops`.
  if (decisao.modo === 'deltaV2') {
    if (!binarioAtivo) {
      return {
        mensagem: { t: 'scene.delta', ...decisao.delta },
        frames: [],
        packedHashes: [],
        fallbackJson: false,
      };
    }
    try {
      const encoded = encodeSceneDeltaV2Binary(decisao.delta, knownHashes);
      return {
        mensagem: encoded.message as unknown as Record<string, unknown>,
        frames: encoded.frames,
        packedHashes: encoded.packedHashes,
        fallbackJson: false,
      };
    } catch (erro) {
      const motivoFallback = erro instanceof Error ? erro.message : String(erro);
      return {
        mensagem: { t: 'scene.delta', ...decisao.delta },
        frames: [],
        packedHashes: [],
        fallbackJson: true,
        motivoFallback,
      };
    }
  }
  if (!binarioAtivo) {
    if (decisao.modo === 'delta') {
      return {
        mensagem: { t: 'scene.delta', delta: deltaParaJson(decisao.delta) },
        frames: [],
        packedHashes: [],
        fallbackJson: false,
      };
    }
    return {
      mensagem: { t: 'scene.snapshot', snapshot: snapshotParaOFio(decisao.snapshot) },
      frames: [],
      packedHashes: [],
      fallbackJson: false,
    };
  }

  try {
    if (decisao.modo === 'delta') {
      const encoded = encodeSceneDeltaBinary(decisao.delta, knownHashes);
      return {
        mensagem: encoded.message as unknown as Record<string, unknown>,
        frames: encoded.frames,
        packedHashes: encoded.packedHashes,
        fallbackJson: false,
      };
    }
    const encoded = encodeSceneSnapshotBinary(decisao.snapshot, knownHashes);
    return {
      mensagem: encoded.message as unknown as Record<string, unknown>,
      frames: encoded.frames,
      packedHashes: encoded.packedHashes,
      fallbackJson: false,
    };
  } catch (erro) {
    const motivoFallback = erro instanceof Error ? erro.message : String(erro);
    if (decisao.modo === 'delta') {
      return {
        mensagem: { t: 'scene.delta', delta: deltaParaJson(decisao.delta) },
        frames: [],
        packedHashes: [],
        fallbackJson: true,
        motivoFallback,
      };
    }
    return {
      mensagem: { t: 'scene.snapshot', snapshot: snapshotParaOFio(decisao.snapshot) },
      frames: [],
      packedHashes: [],
      fallbackJson: true,
      motivoFallback,
    };
  }
}
