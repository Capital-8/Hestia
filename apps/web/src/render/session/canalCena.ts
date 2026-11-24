/**
 * Canal de cena da sessão (F1.12; `FLUXO §4.4/§4.6/§3.8`).
 *
 * Reutiliza a projeção existente (`applyDelta` de `@hestia/plugin-api`) e envia `scene.snapshot`/
 * `scene.delta`/`scene.resync`. Durante o still e em `done` nada é aplicado no fio: deltas e snapshot
 * ficam pendentes e são aplicados quando a sessão volta à prévia.
 */

import { applyDelta, type SceneDelta, type SceneEntity, type SceneOp, type SceneSnapshot } from '@hestia/plugin-api';
import { CacheCaixas, caixaDaCena, type Caixa3 } from '../camera/orbit.ts';
import { diffLuzes } from '../../plugins/luzesDaCena.ts';
import { snapshotParaOFio } from './malhasCompartilhadas.ts';
import type { RenderSessionState } from './types.ts';

/** Entidade igual sem serializar a geometria: id, `mesh.hash` e o resto por valor (o mesmo critério do `diffScene`). */
function mesmaEntidade(a: SceneEntity, b: SceneEntity): boolean {
  if ((a.mesh?.hash ?? null) !== (b.mesh?.hash ?? null)) return false;
  return JSON.stringify({ ...a, mesh: null }) === JSON.stringify({ ...b, mesh: null });
}

/**
 * A cena fora das luzes é idêntica? Guarda do atalho de delta: o `diffScene` do contrato não emite
 * `texture.update` (§4.1), então uma mudança de textura (hash/uri) não pode ser mascarada por um delta só de luz.
 */
function mesmaCenaSemLuzes(a: SceneSnapshot, b: SceneSnapshot): boolean {
  if (a.entities.length !== b.entities.length) return false;
  for (let i = 0; i < a.entities.length; i++) if (!mesmaEntidade(a.entities[i]!, b.entities[i]!)) return false;
  return (
    JSON.stringify(a.materials) === JSON.stringify(b.materials) && JSON.stringify(a.textures) === JSON.stringify(b.textures)
  );
}

export interface AcoesCanalCena {
  estado(): RenderSessionState;
  enviar(mensagem: Record<string, unknown>): void;
  notificar(): void;
}

export class CanalCena {
  private cena: SceneSnapshot | null = null;
  private pendente: SceneSnapshot | null = null;
  private deltas: SceneDelta[] = [];
  private caixa: Caixa3 | null = null;
  private readonly caixas = new CacheCaixas();

  constructor(private readonly acoes: AcoesCanalCena) {}

  cenaAtual(): SceneSnapshot | null {
    return this.cena;
  }

  caixaAtual(): Caixa3 | null {
    return this.caixa;
  }

  temPendentes(): boolean {
    return this.pendente !== null || this.deltas.length > 0;
  }

  /** Contadores do cache de caixas (diagnóstico/teste do R2). */
  estatisticasCaixas(): { acertos: number; faltas: number } {
    return { acertos: this.caixas.acertos, faltas: this.caixas.faltas };
  }

  /** Abrir a sessão: a cena do host entra sem enviar nada (a preparação envia o snapshot). */
  substituir(cena: SceneSnapshot): void {
    this.cena = cena;
    this.pendente = null;
    this.deltas = [];
    this.caixa = caixaDaCena(cena, this.caixas);
  }

  limpar(): void {
    this.cena = null;
    this.pendente = null;
    this.deltas = [];
    this.caixa = null;
    this.caixas.limpar();
  }

  /**
   * Cena nova do host. Só `preview`/`paused` falam com o backend; em `preparing`, still, `done` e
   * `error` a cena fica pendente até a volta a um estado que desenha (`FLUXO §3.8`).
   */
  definir(cena: SceneSnapshot): void {
    const estado = this.acoes.estado();
    if (estado === 'idle') {
      this.cena = cena;
      this.caixa = caixaDaCena(cena, this.caixas);
      this.acoes.notificar();
      return;
    }
    if (estado !== 'preview' && estado !== 'paused') {
      this.pendente = cena;
      this.acoes.notificar();
      return;
    }
    const anterior = this.cena;
    this.cena = cena;
    this.caixa = caixaDaCena(cena, this.caixas);
    // L2b: quando só as luzes mudam (ex.: Fotometria, mover/editar sem tocar na malha), o fio leva
    // `light.add|update|remove` em vez do snapshot inteiro. Mudança de geometria/material/textura continua indo como
    // snapshot — o delta genérico do contrato não cobre `texture.update` e valida refs op a op (§4.1/§4.4).
    const delta = anterior ? this.deltaSoDeLuzes(anterior, cena) : null;
    if (delta) {
      this.acoes.enviar({ t: 'scene.delta', delta: { baseRevision: anterior!.revision, revision: cena.revision, ops: delta } });
    } else {
      this.enviarSnapshot();
    }
    this.acoes.notificar();
  }

  /** Delta com só operações `light.*`, ou `null` quando algo além das luzes mudou (aí vale o snapshot inteiro). */
  private deltaSoDeLuzes(anterior: SceneSnapshot, cena: SceneSnapshot): SceneOp[] | null {
    // `CONTRATO-CENA §4.2`: delta publicado tem `revision = baseRevision + 1`.
    if (cena.revision !== anterior.revision + 1) return null;
    const ops = diffLuzes(anterior.lights, cena.lights);
    if (ops.length === 0) return null;
    return mesmaCenaSemLuzes(anterior, cena) ? ops : null;
  }

  /** Delta de cena; revisão fora de ordem pede `scene.resync`. */
  aplicarDelta(delta: SceneDelta): void {
    const estado = this.acoes.estado();
    if (estado === 'idle') {
      this.aplicarLocal(delta);
      return;
    }
    if (estado !== 'preview' && estado !== 'paused') {
      this.deltas.push(delta);
      this.acoes.notificar();
      return;
    }
    if (!this.cena) {
      this.enviarResync();
      return;
    }
    const proximo = applyDelta(this.cena, delta);
    if (proximo === 'resync') {
      this.enviarResync();
      return;
    }
    this.cena = proximo;
    this.caixa = caixaDaCena(proximo, this.caixas);
    this.acoes.enviar({ t: 'scene.delta', delta });
    this.acoes.notificar();
  }

  /** Em `idle` não há fio: mantém a cena local coerente para a próxima abertura. */
  private aplicarLocal(delta: SceneDelta): void {
    if (!this.cena) return;
    const proximo = applyDelta(this.cena, delta);
    if (proximo === 'resync') return;
    this.cena = proximo;
    this.caixa = caixaDaCena(proximo, this.caixas);
    this.acoes.notificar();
  }

  /** Aplica o que ficou pendente ao voltar do still/`done` (snapshot vence deltas enfileirados). */
  aplicarPendentes(): void {
    const snapshot = this.pendente;
    this.pendente = null;
    if (snapshot) {
      this.cena = snapshot;
      // R2: o snapshot pendente também usa o `CacheCaixas`; só malhas novas são varridas.
      this.caixa = caixaDaCena(snapshot, this.caixas);
      this.enviarSnapshot();
    } else if (this.cena) {
      for (const delta of this.deltas) {
        const proximo = applyDelta(this.cena, delta);
        if (proximo === 'resync') {
          this.enviarResync();
          break;
        }
        this.cena = proximo;
        this.caixa = caixaDaCena(proximo, this.caixas);
        this.acoes.enviar({ t: 'scene.delta', delta });
      }
    }
    this.deltas = [];
    this.acoes.notificar();
  }

  enviarSnapshot(): void {
    if (!this.cena) return;
    this.acoes.enviar({ t: 'scene.snapshot', snapshot: snapshotParaOFio(this.cena) });
  }

  private enviarResync(): void {
    this.acoes.enviar({ t: 'scene.resync', reason: 'base_revision_mismatch' });
  }
}
