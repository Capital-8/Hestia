/**
 * Pré-aquecimento do renderizador (W10): sobe/autentica o sidecar e monta a cena **no ocioso**, depois que o projeto
 * abriu, para que abrir a aba Render só precise enviar a cena.
 *
 * Regras:
 * - só no desktop com sidecar disponível (`emDesktop()`); no web/navegador nunca chama o supervisor;
 * - nunca duplica o processo: o supervisor já é idempotente por fase e aqui há uma única agenda/uma única referência;
 * - falha é silenciosa: descarta a referência e a abertura seguinte segue o caminho normal (spawn sob demanda);
 * - mantém o sidecar vivo por `ociosidadeMs` depois que a última aba fecha; encerra por ociosidade e no fechamento do app;
 * - o relógio é injetado (os testes usam um relógio manual).
 *
 * A referência do pré-aquecimento é a única coisa que segura o processo entre as aberturas: quando a aba fecha, ela
 * mantém a contagem > 0, então o supervisor não manda `bye`; ao vencer a ociosidade, solta a referência e o supervisor
 * encerra (`bye` + terminate ≤ 2 s + kill após 5 s, do lado Rust).
 */

import type { FaseSupervisor, Relogio } from '../supervisor.ts';

/** Espera depois da abertura do projeto antes de ocupar a máquina (a interface vem primeiro). */
export const ATRASO_PREAQUECIMENTO_MS = 1_500;
/** Quanto tempo o sidecar fica vivo depois da última aba Render fechada (reabrir na hora). */
export const OCIOSIDADE_SIDECAR_MS = 180_000;

export type FasePreAquecimento = 'parado' | 'agendado' | 'aquecendo' | 'pronto' | 'falha';

/** O mínimo do supervisor usado aqui (o `SupervisorRender` real e um dublê nos testes). */
export interface SupervisorAquecivel {
  iniciar(): Promise<void>;
  parar(): Promise<void>;
  estado(): { fase: FaseSupervisor };
}

/** O mínimo de `Window` para encerrar no fechamento do app (injetável no teste em Node). */
export interface JanelaDeSaida {
  addEventListener(tipo: string, ouvinte: () => void): void;
  removeEventListener(tipo: string, ouvinte: () => void): void;
}

export interface OpcoesPreAquecimento {
  supervisor: SupervisorAquecivel;
  /** `false` no navegador: o pré-aquecimento não existe sem o sidecar nativo. */
  emDesktop(): boolean;
  relogio: Relogio;
  /** Default `ATRASO_PREAQUECIMENTO_MS`. */
  atrasoMs?: number;
  /** Default `OCIOSIDADE_SIDECAR_MS`. */
  ociosidadeMs?: number;
  /** Trabalho de CPU do ocioso (montar/cachear a cena). Nunca pode derrubar o pré-aquecimento. */
  aoAquecer?: () => void | Promise<void>;
  /** `pagehide`/`beforeunload`: encerra o processo ao fechar o app. */
  janela?: JanelaDeSaida | null;
  diag?: (linha: string) => void;
}

export class PreAquecimento {
  private readonly supervisor: SupervisorAquecivel;
  private readonly emDesktop: () => boolean;
  private readonly relogio: Relogio;
  private readonly atrasoMs: number;
  private readonly ociosidadeMs: number;
  private readonly aoAquecer: (() => void | Promise<void>) | null;
  private readonly janela: JanelaDeSaida | null;
  private readonly diag: (linha: string) => void;

  private fase: FasePreAquecimento = 'parado';
  /** `true` quando a referência do pré-aquecimento está contada no supervisor. */
  private segurando = false;
  private timerInicio: unknown = null;
  private timerOcioso: unknown = null;
  private abasAbertas = 0;

  constructor(opcoes: OpcoesPreAquecimento) {
    this.supervisor = opcoes.supervisor;
    this.emDesktop = opcoes.emDesktop;
    this.relogio = opcoes.relogio;
    this.atrasoMs = opcoes.atrasoMs ?? ATRASO_PREAQUECIMENTO_MS;
    this.ociosidadeMs = opcoes.ociosidadeMs ?? OCIOSIDADE_SIDECAR_MS;
    this.aoAquecer = opcoes.aoAquecer ?? null;
    this.janela = opcoes.janela ?? null;
    this.diag = opcoes.diag ?? (() => undefined);
    this.janela?.addEventListener('pagehide', this.aoFecharApp);
    this.janela?.addEventListener('beforeunload', this.aoFecharApp);
  }

  /** `parado` → `agendado`. Idempotente: chamar de novo não cria outro timer nem outro processo. */
  agendar(): void {
    if (!this.emDesktop()) return;
    if (this.fase !== 'parado' && this.fase !== 'falha') return;
    this.fase = 'agendado';
    this.timerInicio = this.relogio.setTimeout(() => {
      this.timerInicio = null;
      void this.aquecer();
    }, this.atrasoMs);
  }

  /** A aba Render abriu: o timer de ociosidade não pode encerrar o processo enquanto ela existir. */
  aoAbrirView(): void {
    this.abasAbertas += 1;
    this.cancelarOciosidade();
  }

  /**
   * A aba Render fechou: adota o processo (uma referência própria) e programa o encerramento por ociosidade. Sem
   * processo vivo não faz nada — fechar uma aba que nunca abriu não pode subir um sidecar.
   */
  aoFecharView(): void {
    this.abasAbertas = Math.max(0, this.abasAbertas - 1);
    if (!this.emDesktop()) return;
    const fase = this.supervisor.estado().fase;
    if (fase !== 'pronta' && fase !== 'iniciando' && fase !== 'conectando' && fase !== 'reconectando') return;
    if (!this.segurando) {
      this.segurando = true;
      // Com o supervisor pronto/`iniciando`, `iniciar` só conta a referência: não sobe outro processo.
      void this.supervisor.iniciar().catch(() => undefined);
    }
    this.fase = 'pronto';
    this.programarOciosidade();
  }

  /** Encerramento definitivo (fechar o app/teste): solta a referência agora. */
  encerrar(): void {
    this.cancelarInicio();
    this.cancelarOciosidade();
    this.abasAbertas = 0;
    this.fase = 'parado';
    this.janela?.removeEventListener('pagehide', this.aoFecharApp);
    this.janela?.removeEventListener('beforeunload', this.aoFecharApp);
    if (!this.segurando) return;
    this.segurando = false;
    void this.supervisor.parar().catch(() => undefined);
  }

  estado(): FasePreAquecimento {
    return this.fase;
  }

  /** `true` enquanto o pré-aquecimento segura o processo (para o teste do ciclo de vida). */
  segurandoSidecar(): boolean {
    return this.segurando;
  }

  private readonly aoFecharApp = (): void => this.encerrar();

  private async aquecer(): Promise<void> {
    if (this.fase !== 'agendado') return;
    this.fase = 'aquecendo';
    this.diag('pré-aquecimento: iniciando sidecar e cena');
    // Cena e processo em paralelo: o custo da cena é CPU; o sidecar sobe/autentica sozinho.
    try {
      void Promise.resolve(this.aoAquecer?.()).catch(() => undefined);
    } catch {
      // Cena é conveniência: falhou, a abertura monta na hora (caminho normal).
    }
    // `supervisor.iniciar()` já contou a referência; soltá-la é o que evita um processo órfão em caso de falha.
    this.segurando = true;
    try {
      await this.supervisor.iniciar();
    } catch {
      // Falha silenciosa: o caminho normal de abertura faz spawn sob demanda.
    }
    if (this.fase !== 'aquecendo') return;
    if (this.supervisor.estado().fase === 'pronta') {
      this.fase = 'pronto';
      this.diag('pré-aquecimento: pronto (abrir o Render só envia a cena)');
      this.programarOciosidade();
      return;
    }
    this.fase = 'falha';
    this.diag('pré-aquecimento: indisponível; a abertura usa o caminho normal');
    this.liberar('falha');
  }

  private programarOciosidade(): void {
    this.cancelarOciosidade();
    if (!this.emDesktop()) return;
    this.timerOcioso = this.relogio.setTimeout(() => {
      this.timerOcioso = null;
      if (this.abasAbertas > 0) {
        this.programarOciosidade();
        return;
      }
      this.diag('pré-aquecimento: ocioso, encerrando o sidecar');
      this.liberar();
    }, this.ociosidadeMs);
  }

  private liberar(faseFinal: FasePreAquecimento = 'parado'): void {
    this.cancelarOciosidade();
    this.fase = faseFinal;
    if (!this.segurando) return;
    this.segurando = false;
    void this.supervisor.parar().catch(() => undefined);
  }

  private cancelarInicio(): void {
    if (this.timerInicio === null) return;
    this.relogio.clearTimeout(this.timerInicio);
    this.timerInicio = null;
  }

  private cancelarOciosidade(): void {
    if (this.timerOcioso === null) return;
    this.relogio.clearTimeout(this.timerOcioso);
    this.timerOcioso = null;
  }
}
