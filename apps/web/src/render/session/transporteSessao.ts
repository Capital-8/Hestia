/**
 * Transporte da sessão (F1.12): liga o store ao backend (supervisor F1.8 ou worker) sem espalhar
 * assinaturas e `try/catch` pelo arquivo do store.
 *
 * O `bye`/terminate continuam do supervisor (`fechar`); aqui só se repassa. Nada de token ou log.
 */

import { projectRenderMessage } from '@hestia/plugin-api';
import type { BackendRender } from './boot.ts';

export interface AcoesTransporteSessao {
  /** Backend injetado (testes/web) ou `null` para criar o supervisor sob demanda. */
  backend: BackendRender | null;
  obterPadrao(): BackendRender;
  aoMensagem(mensagem: Record<string, unknown>): void;
  aoFechar(motivo: string): void;
}

export class TransporteSessao {
  private backend: BackendRender | null;
  private unsubMensagens: (() => void) | null = null;
  private unsubFechamento: (() => void) | null = null;

  constructor(private readonly acoes: AcoesTransporteSessao) {
    this.backend = acoes.backend;
    if (this.backend) this.assinar();
  }

  /** Backend pronto para uso; na primeira chamada cria o supervisor da view. */
  obter(): BackendRender {
    if (this.backend) return this.backend;
    this.backend = this.acoes.obterPadrao();
    this.assinar();
    return this.backend;
  }

  enviar(mensagem: Record<string, unknown>): number | undefined {
    try {
      // Fio estrito também fora do boot (b3): `scene.delta`, `camera.update` e snapshot passam
      // pela mesma allowlist do protocolo. A projeção é idempotente.
      const res = this.backend?.enviar(projectRenderMessage(mensagem));
      return typeof res === 'number' ? res : undefined;
    } catch {
      return undefined;
    }
  }

  suportaBinario(): boolean {
    if (!this.backend?.enviarBinario) return false;
    const features = this.backend.hello()?.features ?? [];
    return features.includes('mesh.blob') && (features.includes('scene.binary') || features.includes('mesh.binary'));
  }

  enviarBinario(dados: Uint8Array): boolean {
    if (!this.backend?.enviarBinario) return false;
    try {
      this.backend.enviarBinario(dados);
      return true;
    } catch {
      return false;
    }
  }

  /** `bye` + encerramento; idempotente. */
  async desligar(): Promise<void> {
    const backend = this.backend;
    if (!backend) return;
    try {
      await backend.fechar('view_closed');
    } catch {
      // Fechar de novo é idempotente no supervisor.
    }
  }

  soltar(): void {
    this.unsubMensagens?.();
    this.unsubFechamento?.();
    this.unsubMensagens = null;
    this.unsubFechamento = null;
  }

  private assinar(): void {
    if (!this.backend) return;
    this.unsubMensagens = this.backend.aoMensagem((mensagem) => this.acoes.aoMensagem(mensagem));
    this.unsubFechamento = this.backend.aoFechar((motivo) => this.acoes.aoFechar(motivo));
  }
}
