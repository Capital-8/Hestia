/* eslint-disable max-lines -- ciclo de vida do sidecar: iniciar/parar, reconexão e o teardown aguardável (A2). */
/**
 * Supervisor do sidecar de render no webview desktop (F1.8; `ARQUITETURA-RUST §3.2/§3.6/§3.7`).
 *
 * Responsabilidades:
 * - iniciar o processo **sob demanda** (nunca no boot), uma única vez por view;
 * - ler o `ready` (porta/pid/versão) e o token pelo comando Tauri — nunca `localStorage`;
 * - conectar por WebSocket e reconectar com recuo 1, 2, 4, 8, 15 s;
 * - fechar com `bye` + terminate ≤ 2 s + kill após 5 s (o Rust faz o relógio do processo);
 * - não entrar em laço de crash: uma tentativa automática, duas quedas em 60 s = erro para a UI;
 * - guardar as últimas 200 linhas de `stderr` e publicar estado para a UI.
 *
 * Nada aqui loga o token: ele só aparece como argumento de `assinar` (HMAC) e nunca é guardado em
 * estado observável. O formato do slot de prévia também é desconhecido aqui: `quadroPrevia` devolve
 * bytes crus do comando `render_preview_frame`.
 */

import { conectar, type Assinador, type Fechamento, type Transporte } from './transport.ts';
import { ErroSupervisor } from './erros.ts';
import { portaRenderDoDesktop } from './portaTauri.ts';

// A porta e o erro ficam em módulos próprios (limite de linhas e sem ciclo de execução); seguem
// exportados daqui para quem já consome o supervisor.
export { ErroSupervisor } from './erros.ts';
export { emDesktopComRender, portaRenderDoDesktop } from './portaTauri.ts';

/** Fases visíveis para a UI. `falha` é terminal até `reiniciar()` (botão “Tentar de novo”). */
export type FaseSupervisor = 'parada' | 'iniciando' | 'conectando' | 'pronta' | 'reconectando' | 'encerrando' | 'falha';

export interface DiagnosticoSidecar {
  codigo: string;
  mensagem: string;
  dica: string | null;
  codigoSaida: number | null;
  /** Últimas linhas de `stderr` do processo (≤ 200), já sem qualquer segredo. */
  stderr: string[];
}

export interface EstadoSupervisor {
  fase: FaseSupervisor;
  /** Tentativas de reconexão já usadas (0 = nenhuma). */
  tentativa: number;
  proximaTentativaMs: number | null;
  porta: number | null;
  pid: number | null;
  protocolo: string | null;
  contrato: string | null;
  previa: string | null;
  /** `hello.render.features` (F1.13/F1.14); vazio antes do handshake. */
  features: string[]; largura: number; altura: number; webgpu: boolean | null;
  mensagens: number;
  diagnostico: DiagnosticoSidecar | null;
}

/** Resultado de `render_spawn` (uma linha `ready` lida pelo Rust). */
export interface ProntoSidecar {
  pid: number;
  porta: number;
  protocolo: string;
  contrato: string;
  previa: string;
}

/** Resultado de `render_status`. */
export interface StatusSidecar {
  rodando: boolean;
  porta: number | null;
  saida: number | null;
  stderr: string[];
}

/** Porta injetável do desktop (comandos Rust) — os testes usam um dublê. */
export interface PortaRender {
  emDesktop(): boolean;
  iniciar(): Promise<ProntoSidecar>;
  /** Prova HMAC; o token fica do lado Rust (ou é lido e usado sem sair do supervisor). */
  assinar: Assinador;
  parar(): Promise<void>;
  status(): Promise<StatusSidecar>;
  quadroPrevia(nome: string): Promise<Uint8Array | null>;
  /** Pasta padrão das capturas (`<Documentos>/Hestia/Renderizacoes`), já criada; `null` se o host não souber. */
  pastaSaidaPadrao(): Promise<string | null>;
  /** W35b: pasta de capturas do projeto aberto (`<pasta>/Renders`) ou o padrão, já criada. */
  pastaCapturas?(projeto: import('./captura/pasta.ts').PastaProjeto | null): Promise<string | null>;
  /** W71: cria/canonicaliza a pasta de saída do still; fallback para a padrão com aviso. */
  prepararPastaSaida?(dir: string | null): Promise<{ dir: string; fallback: boolean } | null>;
}

export interface Relogio {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  agora(): number;
}

export type Conector = (opcoes: {
  url: string;
  assinar: Assinador;
  aoMensagem: (mensagem: Record<string, unknown>) => void;
  /** Quadro binário de prévia no fallback `ws` (F1.9/F1.14). */
  aoBinario?: (bytes: Uint8Array) => void;
  aoFechar: (fechamento: Fechamento) => void;
}) => Promise<Transporte>;

/** Recuo de reconexão do `ARQUITETURA-RUST §3.4`/`§3.7`. */
export const RECONEXAO_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;
/** Janela do “2 crashes em 60 s” (`§3.7`). */
export const JANELA_CRASH_MS = 60_000;
/** Recuo entre a queda do processo e a única tentativa automática (`§3.7`). */
export const BACKOFF_CRASH_MS = 500;
/** Linhas de `stderr` guardadas para o relatório de erro (`§3.6`). */
export const MAX_LINHAS_STDERR = 200;

/** Capacidades do `hello` que o supervisor guarda para a UI (F1.13/F1.14). */
const CAPACIDADES_INICIAIS = { features: [] as string[], largura: 1920, altura: 1080, webgpu: null as boolean | null };

const ESTADO_INICIAL: EstadoSupervisor = {
  fase: 'parada',
  tentativa: 0,
  proximaTentativaMs: null,
  porta: null,
  pid: null,
  protocolo: null,
  contrato: null,
  previa: null,
  ...CAPACIDADES_INICIAIS,
  mensagens: 0,
  diagnostico: null,
};

const relogioPadrao: Relogio = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  agora: () => Date.now(),
};

export interface OpcoesSupervisor {
  porta: PortaRender;
  conector?: Conector;
  relogio?: Relogio;
  /** Identificador da view; o registro por view garante uma instância por view. */
  viewId?: string;
}

/**
 * Um supervisor por view. `iniciar`/`parar` são contados por referência: o StrictMode do React
 * monta, desmonta e monta de novo em sequência, e o encerramento é adiado um tick para o segundo
 * `iniciar` cancelá-lo (sem matar o sidecar que acabou de subir).
 */
export class SupervisorRender {
  readonly viewId: string;
  private readonly porta: PortaRender;
  private readonly conector: Conector;
  private readonly relogio: Relogio;

  private estadoAtual: EstadoSupervisor = { ...ESTADO_INICIAL };
  private readonly ouvintes = new Set<(estado: EstadoSupervisor) => void>();
  private readonly ouvintesMensagem = new Set<(mensagem: Record<string, unknown>) => void>();
  private readonly ouvintesBinario = new Set<(bytes: Uint8Array) => void>();

  private transporte: Transporte | null = null;
  private referencias = 0;
  private geracao = 0;
  private parando = false;
  private desligando = false;
  private timerEncerramento: unknown = null;
  private timerReconexao: unknown = null;
  /** A2: teardown em curso; `iniciar()` espera para não cair em `sem_conexao` sem retry. */
  private encerramento: Promise<void> | null = null;
  private concluirEncerramento: (() => void) | null = null;
  private crashes: number[] = [];
  private ultimoErro: string | null = null;
  /** Identifica cada tentativa de conexão; uma queda só pode ser tratada uma vez por tentativa. */
  private tentativasConexao = 0;
  private ultimaQuedaTratada = 0;

  constructor(opcoes: OpcoesSupervisor) {
    this.porta = opcoes.porta;
    this.conector = opcoes.conector ?? conectar;
    this.relogio = opcoes.relogio ?? relogioPadrao;
    this.viewId = opcoes.viewId ?? 'render';
  }

  /** Snapshot imutável para a UI (o `stderr` é copiado). */
  estado(): EstadoSupervisor {
    return this.copiarEstado();
  }

  /** Observa mudanças de estado. Chama o ouvinte imediatamente com o estado atual. */
  aoMudar(ouvinte: (estado: EstadoSupervisor) => void): () => void {
    this.ouvintes.add(ouvinte);
    ouvinte(this.copiarEstado());
    return () => this.ouvintes.delete(ouvinte);
  }

  /** Mensagens já autenticadas do protocolo (cena, câmera, `stats`…). */
  aoMensagem(ouvinte: (mensagem: Record<string, unknown>) => void): () => void {
    this.ouvintesMensagem.add(ouvinte);
    return () => this.ouvintesMensagem.delete(ouvinte);
  }

  /**
   * Quadros binários do fallback `ws` (F1.9/F1.14). Aditivo: não altera o estado observável nem
   * conta como mensagem; quem não assina não vê diferença. O consumidor valida `HSR1`/tamanho.
   */
  aoBinario(ouvinte: (bytes: Uint8Array) => void): () => void {
    this.ouvintesBinario.add(ouvinte);
    return () => this.ouvintesBinario.delete(ouvinte);
  }

  /** Abre a view: sobe o sidecar se preciso e conecta. Idempotente por referência. */
  async iniciar(): Promise<void> {
    this.referencias += 1;
    if (this.timerEncerramento !== null) {
      this.relogio.clearTimeout(this.timerEncerramento);
      this.timerEncerramento = null;
    }
    // A2: reabrir durante `encerrando` não pode devolver cedo e deixar `enviar()` sem transporte.
    // Espera o `bye`/terminate terminar e então sobe uma geração nova.
    if (this.estadoAtual.fase === 'encerrando' && this.encerramento) {
      await this.encerramento;
    }
    if (this.estadoAtual.fase === 'iniciando' || this.estadoAtual.fase === 'conectando' || this.estadoAtual.fase === 'pronta' || this.estadoAtual.fase === 'reconectando' || this.estadoAtual.fase === 'encerrando') {
      return;
    }
    if (this.estadoAtual.fase === 'falha') {
      this.crashes = [];
      this.definir({ diagnostico: null, tentativa: 0, proximaTentativaMs: null });
    }
    await this.executarInicio();
  }

  /** Fecha a view: quando a última referência sai, manda `bye` e encerra o processo. */
  async parar(): Promise<void> {
    this.referencias = Math.max(0, this.referencias - 1);
    if (this.referencias > 0 || this.timerEncerramento !== null) return;
    // Um tick de folga: o StrictMode remonta antes disso e cancela o encerramento.
    this.timerEncerramento = this.relogio.setTimeout(() => {
      this.timerEncerramento = null;
      void this.desligar();
    }, 0);
  }

  /** “Tentar de novo” da UI depois de `falha`: zera o histórico de crashes e sobe outra vez. */
  async reiniciar(): Promise<void> {
    if (this.estadoAtual.fase !== 'falha') return;
    this.crashes = [];
    this.definir({ fase: 'parada', tentativa: 0, proximaTentativaMs: null, diagnostico: null });
    await this.executarInicio();
  }

  /** Envia uma mensagem de protocolo; exige conexão pronta. */
  enviar(mensagem: Record<string, unknown>): void {
    if (!this.transporte) throw new ErroSupervisor('sem_conexao', 'o renderizador ainda não está conectado');
    this.transporte.enviar(mensagem);
  }

  /** Envia um quadro binário (`HSR1`); exige conexão pronta. */
  enviarBinario(dados: Uint8Array): void {
    if (!this.transporte?.enviarBinario) throw new ErroSupervisor('sem_conexao', 'o transporte não aceita binário');
    this.transporte.enviarBinario(dados);
  }

  /** Bytes crus de um slot de prévia — o formato do slot é de quem registrou a fonte (F1.9). */
  async quadroPrevia(nome: string): Promise<Uint8Array | null> {
    return this.porta.quadroPrevia(nome);
  }

  private copiarEstado(): EstadoSupervisor {
    const diagnostico = this.estadoAtual.diagnostico;
    return {
      ...this.estadoAtual,
      diagnostico: diagnostico ? { ...diagnostico, stderr: [...diagnostico.stderr] } : null,
    };
  }

  private definir(parcial: Partial<EstadoSupervisor>): void {
    this.estadoAtual = { ...this.estadoAtual, ...parcial };
    const copia = this.copiarEstado();
    for (const ouvinte of this.ouvintes) {
      try {
        ouvinte(copia);
      } catch {
        // Um ouvinte com defeito não pode derrubar o ciclo de vida do sidecar.
      }
    }
  }

  private cancelarTimers(): void {
    if (this.timerReconexao !== null) {
      this.relogio.clearTimeout(this.timerReconexao);
      this.timerReconexao = null;
    }
  }

  private async executarInicio(): Promise<void> {
    if (this.referencias === 0) return;
    if (!this.porta.emDesktop()) {
      this.falharSemDesktop();
      return;
    }
    this.cancelarTimers();
    this.definir({ fase: 'iniciando', proximaTentativaMs: null, porta: null, pid: null, protocolo: null, contrato: null, previa: null, ...CAPACIDADES_INICIAIS });

    try {
      const pronto = await this.porta.iniciar();
      if (this.referencias === 0 || this.estadoAtual.fase === 'encerrando') {
        // A view fechou enquanto o processo subia: não deixa o filho órfão.
        await this.porta.parar().catch(() => undefined);
        this.definir({ fase: 'parada', porta: null, pid: null });
        return;
      }
      this.definir({
        fase: 'conectando',
        porta: pronto.porta,
        pid: pronto.pid,
        protocolo: pronto.protocolo,
        contrato: pronto.contrato,
        previa: pronto.previa,
        tentativa: 0,
        proximaTentativaMs: null,
      });
    } catch (erro) {
      // Só a falha de spawn/ready chega aqui; o handshake é tratado em `abrirConexao`.
      await this.tratarQueda(erro);
      return;
    }
    await this.abrirConexao();
  }

  private async abrirConexao(): Promise<void> {
    const tentativa = ++this.tentativasConexao;
    try {
      const porta = this.estadoAtual.porta;
      if (porta === null) throw new ErroSupervisor('sem_porta', 'o renderizador não anunciou porta no ready');

      const geracao = ++this.geracao;
      const transporte = await this.conector({
        url: `ws://127.0.0.1:${porta}`,
        assinar: (rotulo, noncePlugin, nonceHost) => this.porta.assinar(rotulo, noncePlugin, nonceHost),
        aoMensagem: (mensagem) => this.contarMensagem(mensagem),
        aoBinario: (bytes) => this.contarBinario(bytes),
        aoFechar: (fechamento) => this.aoFecharTransporte(fechamento, geracao, tentativa),
      });

      if (geracao !== this.geracao || this.referencias === 0) {
        transporte.fechar();
        return;
      }

      this.transporte = transporte;
      this.definir({
        fase: 'pronta',
        tentativa: 0,
        proximaTentativaMs: null,
        diagnostico: null,
        protocolo: transporte.hello.protocolo,
        contrato: transporte.hello.contrato,
        previa: transporte.hello.previa,
        features: [...(transporte.hello.features ?? [])],
        largura: transporte.hello.largura ?? 1920,
        altura: transporte.hello.altura ?? 1080,
        webgpu: transporte.hello.webgpu ?? null,
      });
    } catch (erro) {
      await this.tratarQueda(erro, tentativa);
    }
  }

  private contarMensagem(mensagem: Record<string, unknown>): void {
    // Conta sem notificar: `stats`/prévia não podem redesenhar a UI a cada mensagem.
    this.estadoAtual = { ...this.estadoAtual, mensagens: this.estadoAtual.mensagens + 1 };
    for (const ouvinte of this.ouvintesMensagem) {
      try {
        ouvinte(mensagem);
      } catch {
        // Idem: o consumidor não derruba o supervisor.
      }
    }
  }

  /** Repassa o quadro binário sem tocar no estado (o caminho de prévia não pode notificar a UI). */
  private contarBinario(bytes: Uint8Array): void {
    for (const ouvinte of this.ouvintesBinario) {
      try {
        ouvinte(bytes);
      } catch {
        // Um apresentador com defeito não derruba o ciclo de vida do sidecar.
      }
    }
  }

  private aoFecharTransporte(fechamento: Fechamento, geracao: number, tentativa: number): void {
    if (geracao !== this.geracao) return;
    this.transporte = null;
    if (fechamento.limpo || this.parando || this.referencias === 0) return;
    void this.tratarQueda(
      new ErroSupervisor('conexao_caiu', fechamento.motivo || `o WebSocket fechou (${fechamento.codigo})`),
      tentativa,
    );
  }

  /**
   * Uma queda: processo vivo = reconexão; processo morto = backoff de crash.
   *
   * `tentativa` identifica a conexão que caiu. O socket emite `close` **e** o handshake pode ter
   * rejeitado pela mesma causa; marcar antes de qualquer `await` garante que a queda seja contada
   * uma única vez (senão o primeiro crash já viraria `crash_loop`).
   */
  private async tratarQueda(erro: unknown, tentativa?: number): Promise<void> {
    if (this.referencias === 0) return;
    if (tentativa !== undefined) {
      if (tentativa <= this.ultimaQuedaTratada) return;
      this.ultimaQuedaTratada = tentativa;
    }
    this.ultimoErro = erro instanceof Error ? erro.message : String(erro);
    const status = await this.porta.status().catch(() => null);
    if (this.referencias === 0) return;
    if (status?.rodando) {
      this.reconectar();
      return;
    }
    this.aoFalharProcesso(status);
  }

  private reconectar(): void {
    if (this.referencias === 0) return;
    if (this.timerReconexao !== null) return;

    const tentativa = this.estadoAtual.tentativa;
    const espera = RECONEXAO_MS[tentativa];
    if (espera === undefined) {
      void this.falharSemConexao();
      return;
    }

    this.definir({ fase: 'reconectando', tentativa: tentativa + 1, proximaTentativaMs: espera });
    this.timerReconexao = this.relogio.setTimeout(() => {
      this.timerReconexao = null;
      if (this.referencias === 0) return;
      this.definir({ fase: 'conectando', proximaTentativaMs: null });
      void this.abrirConexao();
    }, espera);
  }

  private aoFalharProcesso(status: StatusSidecar | null): void {
    if (this.referencias === 0) return;

    const agora = this.relogio.agora();
    this.crashes = this.crashes.filter((quando) => agora - quando < JANELA_CRASH_MS);
    this.crashes.push(agora);

    const stderr = (status?.stderr ?? []).slice(-MAX_LINHAS_STDERR);
    if (this.crashes.length >= 2) {
      this.cancelarTimers();
      this.definir({
        fase: 'falha',
        proximaTentativaMs: null,
        diagnostico: {
          codigo: 'crash_loop',
          mensagem: 'o renderizador nativo caiu duas vezes em menos de 60 s',
          dica: this.comDica('veja o stderr abaixo e use “Tentar de novo”; se repetir, reinstale o app'),
          codigoSaida: status?.saida ?? null,
          stderr,
        },
      });
      return;
    }

    this.definir({ fase: 'reconectando', tentativa: 0, proximaTentativaMs: BACKOFF_CRASH_MS });
    this.timerReconexao = this.relogio.setTimeout(() => {
      this.timerReconexao = null;
      if (this.referencias === 0) return;
      void this.executarInicio();
    }, BACKOFF_CRASH_MS);
  }

  private comDica(dica: string): string {
    return this.ultimoErro ? `${dica} — última falha: ${this.ultimoErro}` : dica;
  }

  private falharSemDesktop(): void {
    this.cancelarTimers();
    this.definir({
      fase: 'falha',
      proximaTentativaMs: null,
      diagnostico: {
        codigo: 'sem_desktop',
        mensagem: 'o renderizador nativo exige o app desktop (sidecar); no navegador o render é o worker WASM',
        dica: null,
        codigoSaida: null,
        stderr: [],
      },
    });
  }

  private async falharSemConexao(): Promise<void> {
    const status = await this.porta.status().catch(() => null);
    this.cancelarTimers();
    await this.porta.parar().catch(() => undefined);
    this.definir({
      fase: 'falha',
      proximaTentativaMs: null,
      diagnostico: {
        codigo: 'sem_conexao',
        mensagem: 'não foi possível conectar ao renderizador depois de 5 tentativas (1, 2, 4, 8, 15 s)',
        dica: this.comDica('o processo pode estar bloqueado; veja o stderr e use “Tentar de novo”'),
        codigoSaida: status?.saida ?? null,
        stderr: (status?.stderr ?? []).slice(-MAX_LINHAS_STDERR),
      },
    });
  }

  private async desligar(): Promise<void> {
    if (this.referencias > 0 || this.desligando) return;
    this.desligando = true;
    this.parando = true;
    this.cancelarTimers();
    this.geracao += 1;
    this.encerramento = new Promise<void>((resolve) => {
      this.concluirEncerramento = resolve;
    });
    this.definir({ fase: 'encerrando', proximaTentativaMs: null });

    try {
      const transporte = this.transporte;
      this.transporte = null;
      if (transporte) {
        try {
          transporte.bye('view_closed');
        } catch {
          // A conexão já tinha caído; o `render_stop` abaixo ainda encerra o processo.
        }
      }

      // O Rust espelha `bye` + terminate ≤ 2 s + kill após 5 s.
      await this.porta.parar().catch(() => undefined);
      this.definir({
        fase: 'parada',
        tentativa: 0,
        porta: null,
        pid: null,
        protocolo: null,
        contrato: null,
        previa: null,
        ...CAPACIDADES_INICIAIS,
        mensagens: 0,
        diagnostico: null,
      });
    } finally {
      this.parando = false;
      this.desligando = false;
      this.concluirEncerramento?.();
      this.concluirEncerramento = null;
      this.encerramento = null;
    }
  }
}

const supervisores = new Map<string, SupervisorRender>();

/**
 * Supervisor singleton por view. Use `supervisorDaView('render')` no efeito da view e chame
 * `iniciar`/`parar` no mount/unmount; nunca crie um supervisor novo por render.
 */
export function supervisorDaView(viewId = 'render'): SupervisorRender {
  let supervisor = supervisores.get(viewId);
  if (!supervisor) {
    supervisor = new SupervisorRender({ porta: portaRenderDoDesktop(), viewId });
    supervisores.set(viewId, supervisor);
  }
  return supervisor;
}

/** Remove o supervisor do registro (só depois de `parar`; usado em logout/teardown de teste). */
export function esquecerSupervisor(viewId = 'render'): void {
  supervisores.delete(viewId);
}
