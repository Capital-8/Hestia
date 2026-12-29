import type { RelogioSessao } from './boot.ts';
import type { RenderFailure, RenderSessionState } from './types.ts';

/** Uma segunda queda por silêncio dentro desta janela mostra o erro em vez de insistir. */
export const JANELA_RETOMADA_MS = 60_000;

/** Teto da espera pela conexão nova; o supervisor desiste antes (1 + 2 + 4 + 8 + 15 s). */
export const TETO_RECONEXAO_MS = 60_000;

/** O que a espera precisa do supervisor (sem depender da classe). */
export interface FonteDeFase {
  estado(): { fase: string };
  aoMudar(ouvinte: (estado: { fase: string }) => void): () => void;
}

/**
 * Espera a conexão que caiu ser refeita. O aviso `heartbeat_timeout` chega ANTES de o socket fechar, então `pronta`
 * só conta depois de a fase ter saído dela; `falha`/`parada` encerram a espera sem conexão.
 */
export function esperarReconexao(fonte: FonteDeFase): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let caiu = false;
    let resolvido = false;
    let parar: (() => void) | null = null;
    const fim = (ok: boolean): void => {
      if (resolvido) return;
      resolvido = true;
      parar?.();
      resolve(ok);
    };
    parar = fonte.aoMudar(({ fase }) => {
      if (fase === 'falha' || fase === 'parada' || fase === 'encerrando') fim(false);
      else if (fase !== 'pronta') caiu = true;
      else if (caiu) fim(true);
    });
    // `aoMudar` avisa na hora: se já terminou ali, a assinatura ainda não existia para ser solta.
    if (resolvido) parar();
  });
}

/**
 * Decide se a queda é por silêncio da interface (máquina sobrecarregada, computador suspenso) e pode ser refeita
 * sozinha: o renderizador está vivo e só fechou a conexão. Captura em andamento não entra: o trabalho se perdeu e a
 * pessoa precisa saber.
 */
export class RetomadaPorSilencio {
  private ultimaMs: number | null = null;

  constructor(private readonly relogio: RelogioSessao) {}

  pode(falha: RenderFailure, estado: RenderSessionState): boolean {
    if (falha.code !== 'heartbeat_timeout' || (estado !== 'preview' && estado !== 'paused')) return false;
    const agora = this.relogio.agora();
    if (this.ultimaMs !== null && agora - this.ultimaMs < JANELA_RETOMADA_MS) return false;
    this.ultimaMs = agora;
    return true;
  }

  /** `false` também quando a conexão não volta dentro do teto. */
  esperar(aguardar: () => Promise<boolean>): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const id = this.relogio.setTimeout(() => resolve(false), TETO_RECONEXAO_MS);
      const fim = (ok: boolean): void => {
        this.relogio.clearTimeout(id);
        resolve(ok);
      };
      aguardar().then(fim, () => fim(false));
    });
  }
}
