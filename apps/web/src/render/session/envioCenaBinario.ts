/**
 * Seleção incremental e empacotamento binário (`HSR1`) do canal de cena (`FLUXO §4.4`, `CONTRATO-CENA §3.3/§4`).
 *
 * Mantém a semântica estrita do contrato (`delta.revision === baseRevision + 1` e ordem de ops
 * aceita por `plan_delta`) e cai automaticamente para JSON inline em qualquer erro de codificação.
 */

import {
  diffSceneIncremental,
  encodeSceneDeltaBinary,
  encodeSceneSnapshotBinary,
  type SceneDelta,
  type SceneOp,
  type SceneSnapshot,
} from '@hestia/plugin-api';
import { diffLuzes } from '../../plugins/luzesDaCena.ts';
import { snapshotParaOFio } from './malhasCompartilhadas.ts';

export type DecisaoEnvioCena =
  | { modo: 'noop' }
  | { modo: 'delta'; delta: SceneDelta }
  | { modo: 'snapshot'; snapshot: SceneSnapshot };

export interface PacoteEnvioCena {
  mensagem: Record<string, unknown>;
  frames: Uint8Array[];
  packedHashes: string[];
  /** Verdadeiro quando o codificador binário falhou e recuou para JSON inline. */
  fallbackJson: boolean;
  motivoFallback?: string;
}

const LIMIAR_RAZAO_ENTIDADES_DELTA = 0.6;
const MIN_ENTIDADES_DELTA = 32;

/**
 * O delta parte do que o backend TEM (`anterior`). A revisão local pode ter andado mais que a do fio (edições sem efeito
 * visível viram `noop` e nunca chegam ao backend); o delta sai sempre como `anterior + 1` (contrato: `revision = base + 1`),
 * e quem publica passa a tratar essa revisão do fio como a revisão aplicada (`CanalCena.revisaoNoBackend`).
 */
function podeEnviarDelta(anterior: SceneSnapshot, cena: SceneSnapshot): boolean {
  return anterior.projectId === cena.projectId && cena.revision > anterior.revision;
}

/** Decide entre não enviar (`noop`), delta incremental (`scene.delta`) ou snapshot completo (`scene.snapshot`). */
export function decidirEnvioCena(anterior: SceneSnapshot | null, cena: SceneSnapshot): DecisaoEnvioCena {
  if (!anterior || !podeEnviarDelta(anterior, cena)) {
    return { modo: 'snapshot', snapshot: cena };
  }
  const opsEstrutura = diffSceneIncremental(anterior, cena);
  const opsLuz = opsEstrutura.some((op) => op.op.startsWith('light.')) ? [] : diffLuzes(anterior.lights, cena.lights);
  const ops: SceneOp[] = opsLuz.length > 0 ? [...opsEstrutura, ...opsLuz] : opsEstrutura;
  if (ops.length === 0) {
    return { modo: 'noop' };
  }
  const entidadesAlteradas = ops.filter(
    (op) => op.op === 'entity.add' || op.op === 'entity.update' || op.op === 'entity.remove',
  ).length;
  const limiteDelta = Math.max(MIN_ENTIDADES_DELTA, Math.floor(cena.entities.length * LIMIAR_RAZAO_ENTIDADES_DELTA));
  if (entidadesAlteradas <= limiteDelta || anterior.entities.length === 0) {
    return {
      modo: 'delta',
      delta: { baseRevision: anterior.revision, revision: anterior.revision + 1, ops },
    };
  }
  return { modo: 'snapshot', snapshot: cena };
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
