/* eslint-disable max-lines -- estado base da sessão de render (ciclo de vida, protocolo, pausa e eventos) num só dono. */
/**
 * Núcleo da `RenderSession` (F1.12): estado, snapshot, assinatura, transporte e efeitos da máquina.
 *
 * Fica separado de `store.ts` só pelo limite de linhas (`docs/01 §9`); a API pública (abrir, pausar,
 * capturar, fechar) está em `RenderSessionStore`, que estende esta classe. Nada aqui importa React,
 * `UiState` ou `DialogKind`.
 */

import {
  type RenderCamera,
  type RenderMaterialPreviewResultMsg,
  type RenderPickResultMsg,
  type RenderSettings,
  type SceneSnapshot,
} from '@hestia/plugin-api';
import { type Caixa3, cameraInicial } from '../camera/orbit.ts';
import { relogioSessaoPadrao, type RelogioSessao } from './boot.ts';
import { agendarVigia } from './vigiaPrimeiroFrame.ts';
import { CanalCena } from './canalCena.ts';
import { EnvioCamera } from './cameraSender.ts';
import { ControlePausas } from './controlePausas.ts';
import { camerasIguais, copiarCamera, rascunhoPadrao } from './helpers.ts';
import { montarOutputSpec } from './job.ts';
import { ControladorStill } from './jobController.ts';
import {
  despacharRespostaRpcMaterial,
  limparMapaRpcPendentes,
  resolverPastaPadraoCaptura,
  type OpcoesSessaoRender,
  type PastaSaidaPreparada,
} from './pastaCaptura.ts';
import { etapaDoPreparoDeMensagem, prepararDaSessao } from './preparo.ts';
import { RecuperadorDePins } from './pinsVelhos.ts';
import { RetomadaPorSilencio } from './retomadaSilencio.ts';
import {
  criarServicosDaSessao,
  criarSinalPrimeiroFrame,
  pastaDentroDasRaizes,
  raizesSaidaDaCaptura,
} from './servicosSessao.ts';
import { criarSnapshot } from './snapshot.ts';
import { TransporteSessao } from './transporteSessao.ts';
import { transitar, type ContextoTransicao, type EfeitoSessao, type EventoSessao } from './machine.ts';
import {
  falhaDe,
  falhaFatalDeMensagem,
  type RenderBackendInfo,
  type RenderCaptureDraft,
  type RenderFailure,
  type RenderNavMode,
  type RenderPauseReason,
  type RenderPrepareStep,
  type RenderSessionSnapshot,
  type RenderSessionState,
  type StillResult,
} from './types.ts';

export type { OpcoesSessaoRender, PastaSaidaPreparada };

export class RenderSessionBase {
  protected readonly relogio: RelogioSessao;
  protected readonly perfil: 'desktop' | 'web';
  protected readonly timeoutPreparoMs: number;
  protected readonly viewId: string;
  protected readonly nomeShm: string | null;
  protected readonly resolverPastaPadrao: (() => Promise<string | null>) | null;
  protected readonly prepararPastaSaida: ((dir: string | null) => Promise<PastaSaidaPreparada | null>) | null;
  protected readonly controle: ControladorStill;
  protected readonly envioCamera: EnvioCamera;
  protected readonly transporte: TransporteSessao;
  protected readonly pausas: ControlePausas;

  protected estadoAtual: RenderSessionState = 'idle';
  protected pausa: RenderPauseReason | null = null;
  protected navMode: RenderNavMode = 'livre';
  protected readonly canal: CanalCena;
  protected settings: RenderSettings | null = null;
  protected settingsRev = 0;
  protected settingsHash: string | null = null;
  protected camera: RenderCamera = cameraInicial(null);
  protected cameraRev = 0;
  protected cameraDeCasa: RenderCamera = cameraInicial(null);
  protected resultado: StillResult | null = null;
  protected erro: RenderFailure | null = null;
  protected etapa: RenderPrepareStep | null = null;
  protected backendInfo: RenderBackendInfo = { estado: 'ausente', protocolo: null, contrato: null, previa: null };
  protected captureDraft: RenderCaptureDraft = rascunhoPadrao();
  protected videoDraft: import('./types.ts').VideoDraftSpec | null = null;
  private videoEmCurso: import('./types.ts').VideoDraftSpec | null = null; // o rascunho é consumido no pedido
  private readonly recuperadorPins: RecuperadorDePins;
  private readonly retomada: RetomadaPorSilencio;
  /** Raízes canonicalizadas do `welcome.render.outputRoots` (R1); a troca de pasta confere aqui. */
  protected outputRoots: string[] = [];
  protected frames = 0;
  protected firstFrameAt: number | null = null;

  protected ouvintes = new Set<(snapshot: RenderSessionSnapshot) => void>();
  protected geracao = 0;
  protected primeiraFrame: { promessa: Promise<void>; resolver: () => void } | null = null;
  protected encerrando = false;
  /** Salvaguarda de abertura: o renderizador travado só é reiniciado uma vez por tentativa de preparo. */
  protected reinicioAutomaticoFeito = false;
  /** Cancelamento do ponto de verificação do primeiro quadro; chamado ao sair de `preparing`. */
  private cancelarTimerVigia: (() => void) | null = null;
  protected gpuPausadaPorJanela = false;
  private pausaBackendEnviada = false;
  protected reqSeq = 0;
  protected picksPendentes = new Map<string, (res: RenderPickResultMsg | null) => void>();
  protected esferasPendentes = new Map<string, (res: RenderMaterialPreviewResultMsg | null) => void>();

  constructor(opcoes: OpcoesSessaoRender = {}) {
    this.relogio = opcoes.relogio ?? relogioSessaoPadrao;
    this.retomada = new RetomadaPorSilencio(this.relogio);
    this.perfil = opcoes.perfil ?? 'desktop';
    this.timeoutPreparoMs = opcoes.timeoutPreparoMs ?? 60_000;
    this.viewId = opcoes.viewId ?? 'render';
    this.nomeShm = opcoes.nomeShm ?? null;
    this.resolverPastaPadrao = opcoes.pastaSaidaPadrao ?? null;
    this.prepararPastaSaida = opcoes.prepararPastaSaida ?? null;
    const servicos = criarServicosDaSessao({
      opcoes,
      relogio: this.relogio,
      perfil: this.perfil,
      viewId: this.viewId,
      estado: () => this.estadoAtual,
      cameraEnviavel: () => this.estadoAtual === 'preview' && this.backendInfo.estado === 'pronta',
      camera: () => this.camera,
      settings: () => this.settings,
      aoMensagem: (mensagem) => this.aoMensagem(mensagem),
      aoFechar: (motivo) => this.aoFecharBackend(motivo),
      aoEvento: (evento) => void this.aplicarEvento(evento),
      notificar: () => this.notificar(),
      aoFalharJob: (falha) => (this.tentarRecuperarPinVelho(falha) ? undefined : this.definirFalha(falha)),
      aoConcluirJob: (resultado) => {
        this.resultado = resultado;
        this.erro = null;
        void this.aplicarEvento({ tipo: 'job-done' });
      },
      aoCancelarJob: () => void this.aplicarEvento({ tipo: 'job-cancelado' }),
      novaCameraRev: () => ++this.cameraRev,
      novaSettingsRev: () => ++this.settingsRev,
    });
    this.transporte = servicos.transporte;
    this.canal = servicos.canal;
    this.pausas = servicos.pausas;
    this.recuperadorPins = servicos.recuperadorPins;
    this.controle = servicos.controle;
    this.envioCamera = servicos.envioCamera;
  }

  // ── leitura ──────────────────────────────────────────────────────────────

  /** Snapshot imutável para a UI (câmera, job e resultado são copiados). */
  snapshot(): RenderSessionSnapshot {
    return criarSnapshot({
      state: this.estadoAtual,
      pauseReason: this.pausa,
      navMode: this.navMode,
      projectId: this.canal.cenaAtual()?.projectId ?? null,
      sceneRevision: this.canal.cenaAtual()?.revision ?? null,
      pendingDeltas: this.canal.temPendentes(),
      camera: this.camera,
      cameraRev: this.cameraRev,
      settingsRev: this.settingsRev,
      settingsHash: this.settingsHash,
      job: this.controle.jobAtual(),
      result: this.resultado,
      error: this.erro,
      captureDraft: this.captureDraft,
      etapa: this.etapa,
      backend: this.backendInfo,
      frames: this.frames,
      firstFrameAt: this.firstFrameAt,
    });
  }

  /** Assina mudanças de estado; chama imediatamente com o snapshot atual. */
  assinar(ouvinte: (snapshot: RenderSessionSnapshot) => void): () => void {
    this.ouvintes.add(ouvinte);
    ouvinte(this.snapshot());
    return () => this.ouvintes.delete(ouvinte);
  }

  cameraAtual(): RenderCamera {
    return this.camera;
  }

  caixaDaCenaAtual(): Caixa3 | null {
    return this.canal.caixaAtual();
  }

  /** Snapshot atual para o raycast da navegação livre (na mesma revisão enviada ao render). */
  cenaAtual(): SceneSnapshot | null {
    return this.canal.cenaAtual();
  }

  cameraInicialDaSessao(): RenderCamera {
    return copiarCamera(this.cameraDeCasa);
  }

  estado(): RenderSessionState {
    return this.estadoAtual;
  }

  // ── transporte ───────────────────────────────────────────────────────────

  private aoMensagem(mensagem: Record<string, unknown>): void {
    if (this.controle.aoMensagem(mensagem)) return;
    if (despacharRespostaRpcMaterial(mensagem, this.picksPendentes, this.esferasPendentes)) return;
    const etapaPreparo = etapaDoPreparoDeMensagem(mensagem, this.estadoAtual);
    if (etapaPreparo) {
      this.etapa = etapaPreparo;
      this.notificar();
      return;
    }
    if (this.canal.consumirMensagem(mensagem)) return;
    if (mensagem.t !== 'error') return;
    const falha = falhaFatalDeMensagem(mensagem);
    if (!falha) return;
    const aguardar = this.transporte.obter().aguardarReconexao;
    if (aguardar && this.retomada.pode(falha, this.estadoAtual)) void this.retomarDepoisDoSilencio(falha, aguardar);
    else this.definirFalha(falha);
  }

  /** O renderizador fechou a conexão por falta de sinal: espera a nova e refaz a preparação, com a mesma câmera e pausa. */
  private async retomarDepoisDoSilencio(falha: RenderFailure, aguardar: () => Promise<boolean>): Promise<void> {
    const pausaDoUsuario = this.estadoAtual === 'paused' && this.pausa === 'user';
    const geracao = ++this.geracao;
    this.estadoAtual = 'preparing';
    this.pausa = null;
    this.etapa = 'backend';
    this.erro = null;
    this.backendInfo = { ...this.backendInfo, estado: 'iniciando' };
    this.limparPendenciasRpc();
    this.notificar();
    const voltou = await this.retomada.esperar(aguardar);
    if (geracao !== this.geracao || this.estadoAtual !== 'preparing') return;
    if (!voltou) {
      this.backendInfo = { ...this.backendInfo, estado: 'falha' };
      this.definirFalha(falha);
      return;
    }
    await this.iniciarPreparo();
    if (pausaDoUsuario && this.estado() === 'preview') await this.aplicarEvento({ tipo: 'pausar', motivo: 'user' });
  }

  private aoFecharBackend(motivo: string): void {
    if (this.encerrando || this.estadoAtual === 'idle') return;
    this.backendInfo = { ...this.backendInfo, estado: 'falha' };
    this.controle.limpar();
    this.definirFalha({ scope: 'session', code: 'backend_crash', message: motivo, retryable: true });
  }

  // ── efeitos da máquina ───────────────────────────────────────────────────

  private contexto(): ContextoTransicao {
    return {
      podeCapturar: this.podeCapturar(),
      temJob: this.controle.temJob(),
      escopoErro: this.erro?.scope ?? null,
      erroRetentavel: this.erro?.retryable ?? false,
    };
  }

  private podeCapturar(): boolean {
    return this.backendInfo.estado === 'pronta' && this.canal.cenaAtual() !== null && this.settings !== null && this.controle.jobAtual() === null;
  }

  /**
   * Canonicaliza a pasta de captura e devolve as raízes que vão no `welcome`. No desktop a pasta
   * precisa ser absoluta; no web não há raiz e o campo é omitido.
   */
  protected raizesSaidaAtuais(): string[] {
    return raizesSaidaDaCaptura(this.perfil, this.captureDraft);
  }

  /** Troca de pasta depois de abrir só vale dentro das raízes negociadas no `welcome` (R1). */
  protected pastaSaidaPermitida(dir: string): boolean {
    return pastaDentroDasRaizes(this.perfil, this.outputRoots, dir);
  }

  protected async aplicarEvento(evento: EventoSessao): Promise<void> {
    const resultado = transitar(this.estadoAtual, this.pausa, evento, this.contexto());
    const mudou = resultado.estado !== this.estadoAtual || resultado.pausa !== this.pausa;
    const entrouEmPreparo = resultado.estado === 'preparing' && this.estadoAtual !== 'preparing';
    this.estadoAtual = resultado.estado;
    this.pausa = resultado.pausa;
    this.sincronizarPausaBackend();
    // M2: cria o sinal antes de notificar o snapshot `preparing`; um frame precoce encontra o sinal.
    if (entrouEmPreparo) this.primeiraFrame = this.novoSinalPrimeiroFrame();
    if (mudou) this.notificar();
    await this.executarEfeitos(resultado.efeitos);
  }

  private async executarEfeitos(efeitos: readonly EfeitoSessao[]): Promise<void> {
    for (const efeito of efeitos) {
      if (efeito === 'iniciar-backend') await this.iniciarPreparo();
      else if (efeito === 'encerrar-backend') await this.desligarBackend();
      else if (efeito === 'enviar-cancelamento') this.controle.cancelar();
      else if (efeito === 'aplicar-deltas') this.canal.aplicarPendentes();
      else if (efeito === 'novo-job') {
        this.recuperadorPins.novoPedido();
        this.iniciarPedidoStill();
      }
    }
  }

  private async iniciarPreparo(restanteMs?: number): Promise<void> {
    const cena = this.canal.cenaAtual();
    const settings = this.settings;
    if (!cena || !settings) {
      this.definirFalha({ scope: 'session', code: 'invalid_settings', message: 'cena/settings ausentes para preparar o render', retryable: false });
      return;
    }
    // R1: a raiz do `welcome` é a pasta atual canonicalizada; caminho relativo/`..` é `bad_output`
    // aqui, antes de subir o backend (o Rust exige absoluto e `dir.starts_with(root)`).
    // W71: a pasta é criada pelo host antes do welcome — o sidecar canonicaliza as raízes e uma
    // pasta inexistente deixava a allowlist vazia (o still morria com `bad output`).
    const avisoPasta = await this.aplicarPastaPadrao();
    let outputRoots: string[];
    try {
      outputRoots = this.raizesSaidaAtuais();
    } catch (erro) {
      this.definirFalha(falhaDe(erro, 'session'));
      return;
    }
    this.outputRoots = outputRoots;
    const geracao = ++this.geracao;
    // Teto TOTAL do 1º quadro: o reinício automático passa o que sobrou (`restanteMs`), sem zerar o relógio.
    if (restanteMs === undefined) this.reinicioAutomaticoFeito = false;
    const timeoutPreparo = restanteMs ?? this.timeoutPreparoMs;
    this.vigiarPrimeiroFrame(geracao);
    this.controle.limpar();
    this.backendInfo = { estado: 'iniciando', protocolo: null, contrato: null, previa: null };
    this.etapa = 'backend';
    this.erro = avisoPasta;
    this.notificar();
    // M2: o sinal existe antes de qualquer snapshot `preparing` (inclusive o da transição).
    const sinal = this.primeiraFrame ?? this.novoSinalPrimeiroFrame();
    this.primeiraFrame = sinal;
    // M4: o que foi pinado no início da preparação; divergência é reenviada em `aoConcluir`.
    const settingsHashEnviado = this.settingsHash;
    const cameraEnviada = copiarCamera(this.camera);
    await prepararDaSessao({
      backend: this.transporte.obter(),
      cena,
      settings,
      camera: cameraEnviada,
      settingsRev: Math.max(this.settingsRev, 1),
      cameraRev: Math.max(this.cameraRev, 1),
      outputRoots,
      primeiroFrame: sinal.promessa,
      timeoutMs: timeoutPreparo,
      relogio: this.relogio,
      perfil: this.perfil,
      aindaValido: () => geracao === this.geracao && this.estadoAtual === 'preparing',
      aoEtapa: (etapa) => {
        this.etapa = etapa;
        this.notificar();
      },
      aoConcluir: (resultado) => {
        this.cancelarVigia();
        this.backendInfo = {
          estado: 'pronta',
          protocolo: resultado.hello.protocolo,
          contrato: resultado.hello.contrato,
          previa: resultado.canalPrevia,
          features: [...(resultado.hello.features ?? [])],
          largura: resultado.hello.largura ?? 1920,
          altura: resultado.hello.altura ?? 1080,
          webgpu: resultado.hello.webgpu ?? null,
          nomeShm: this.nomeShm,
        };
        this.settingsRev = Math.max(this.settingsRev, resultado.settingsRev);
        this.cameraRev = Math.max(this.cameraRev, resultado.cameraRev);
        this.canal.configurarBinario(Boolean(resultado.binarioAtivo), resultado.hashesEnviados);
        this.etapa = null;
        this.pausaBackendEnviada = false;
        void this.aplicarEvento({ tipo: 'primeiro-frame' });
        this.sincronizarPausaBackend();
        // M4: settings/câmera mudados durante `preparing` não podem ficar só no cliente.
        if (
          this.estadoAtual === 'preview' &&
          this.settings &&
          this.settingsHash !== null &&
          (this.settingsRev > resultado.settingsRev || this.settingsHash !== settingsHashEnviado)
        ) {
          this.transporte.enviar({ t: 'render.settings.set', settingsRev: this.settingsRev, settings: this.settings });
        }
        if (this.estadoAtual === 'preview' && !camerasIguais(this.camera, cameraEnviada)) {
          this.envioCamera.forcar();
        }
        if (this.canal.temPendentes()) this.canal.aplicarPendentes();
      },
      aoFalhar: (erro) => {
        this.cancelarVigia();
        this.etapa = null;
        this.backendInfo = { ...this.backendInfo, estado: 'falha' };
        this.definirFalha(falhaDe(erro, 'session'));
      },
    });
    // M2: anula o sinal depois de consumido; a próxima entrada em `preparing` cria outro.
    // W46: um preparo antigo (view fechada durante `Preparando…` e reaberta na mesma volta) não
    // pode zerar o sinal da preparação nova — sem isto o 1º quadro chega e a view fica em `preparing`.
    if (this.primeiraFrame === sinal) this.primeiraFrame = null;
  }

  /** Salvaguarda do 1º quadro (`agendarVigia`): ping a 40 % do teto, no máximo um reinício, sempre dentro do teto. */
  private vigiarPrimeiroFrame(geracao: number): void {
    this.cancelarVigia();
    if (this.reinicioAutomaticoFeito) return;
    const b = this.transporte.obter();
    const preparando = (): boolean => geracao === this.geracao && this.estadoAtual === 'preparing';
    this.cancelarTimerVigia = agendarVigia({ relogio: this.relogio, timeoutPreparoMs: this.timeoutPreparoMs, aindaVale: () => preparando() && !this.reinicioAutomaticoFeito, pingar: b.pingar?.bind(b), reiniciar: b.reiniciarProcesso?.bind(b), marcarReinicio: () => (this.reinicioAutomaticoFeito = true), seguePreparando: preparando, aoReiniciar: (prazo) => this.iniciarPreparo(prazo) });
  }

  protected cancelarVigia(): void {
    this.cancelarTimerVigia?.();
    this.cancelarTimerVigia = null;
  }

  private novoSinalPrimeiroFrame(): { promessa: Promise<void>; resolver: () => void } {
    return criarSinalPrimeiroFrame();
  }

  /** Rede de segurança de `stale_*`: reenvia o pin recusado e refaz o pedido UMA vez; na 2ª falha o erro aparece. */
  private tentarRecuperarPinVelho(falha: RenderFailure): boolean {
    if (this.estadoAtual !== 'rendering-still' || this.backendInfo.estado !== 'pronta' || !this.recuperadorPins.tentar(falha)) return false;
    this.videoDraft = this.videoEmCurso;
    this.iniciarPedidoStill();
    return true;
  }

  private iniciarPedidoStill(): void {
    const cena = this.canal.cenaAtual();
    const settings = this.settings;
    if (!cena || !settings || !this.settingsHash) return;
    // O still pina a revisão que o backend aplicou (a local anda com edições `noop`/cena coalescida: `stale_scene`).
    const pins = {
      sceneRevision: this.canal.revisaoNoBackend() ?? cena.revision,
      cameraRev: Math.max(this.cameraRev, 1),
      settingsRev: Math.max(this.settingsRev, 1),
      settingsHash: this.settingsHash,
      camera: copiarCamera(this.camera),
      settings,
    };
    const spec = this.videoDraft;
    this.videoDraft = null;
    this.videoEmCurso = spec;
    if (spec !== null) {
      this.controle.iniciarVideo({ ...pins, path: spec.path, output: spec.output, deadlineMs: spec.deadlineMs });
      return;
    }
    try {
      this.controle.iniciar({ ...pins, output: montarOutputSpec(this.captureDraft, this.perfil), deadlineMs: undefined });
    } catch (erro) {
      this.definirFalha(falhaDe(erro, 'job'));
    }
  }

  /**
   * W71/F1.20-D1: garante a pasta de saída antes do `welcome`. Com o host (`prepararPastaSaida`)
   * a pasta pedida é criada/canonicalizada e, se não puder ser usada, cai no padrão do app com um
   * aviso (`fallback`). Sem o host, mantém o caminho antigo (`pastaSaidaPadrao`).
   */
  private async aplicarPastaPadrao(): Promise<RenderFailure | null> {
    return resolverPastaPadraoCaptura({ perfil: this.perfil, captureDraft: this.captureDraft, prepararPastaSaida: this.prepararPastaSaida, resolverPastaPadrao: this.resolverPastaPadrao });
  }

  /** W71: pasta de captura atual (canonicalizada pelo host na abertura/preparação). */
  pastaDeCaptura(): string | null {
    return this.captureDraft.dir ?? null;
  }

  /** W71: a pasta devolvida pelo host pode ser usada agora? (raízes negociadas no `welcome`). */
  pastaDeCapturaPermitida(dir: string): boolean {
    return this.pastaSaidaPermitida(dir);
  }

  /**
   * F1.20/D2: um pedido de captura inválido (pasta, resolução, formato) **não** é falha de sessão:
   * a prévia continua e o aviso fica em `snapshot().error` até a próxima captura ou `dispensarErro`.
   */
  protected rejeitarCaptura(falha: RenderFailure): null {
    this.erro = falha;
    this.notificar();
    return null;
  }

  protected definirFalha(falha: RenderFailure): void {
    this.erro = falha;
    this.estadoAtual = 'error';
    this.pausa = null;
    this.notificar();
  }

  protected limparErroForaDoEstado(): void {
    if (this.estadoAtual === 'error') return;
    this.erro = null;
    this.notificar();
  }

  // ── encerramento ─────────────────────────────────────────────────────────

  /**
   * Em `done` a imagem pronta cobre o palco e a prévia não desenha (`DESENHA_PREVIA`). Sem a pausa, o motor refinava por
   * trás dela, e trocar de aba ou abrir a galeria não o parava: a placa ficava em 100 % fora do render.
   */
  protected sincronizarPausaBackend(): void {
    const querPausar = this.estadoAtual === 'paused' || this.estadoAtual === 'done' || this.gpuPausadaPorJanela;
    if (this.backendInfo.estado !== 'pronta') return;
    if (querPausar === this.pausaBackendEnviada) return;
    this.pausaBackendEnviada = querPausar;
    this.transporte.enviar({ t: querPausar ? 'render.preview.pause' : 'render.preview.resume' });
  }

  protected async desligarBackend(): Promise<void> {
    this.cancelarVigia();
    this.gpuPausadaPorJanela = false;
    this.pausaBackendEnviada = false;
    this.backendInfo = { estado: 'ausente', protocolo: null, contrato: null, previa: null };
    this.etapa = null;
    this.primeiraFrame?.resolver();
    this.primeiraFrame = null;
    this.limparPendenciasRpc();
    await this.transporte.desligar();
  }

  protected limparPendenciasRpc(): void {
    limparMapaRpcPendentes(this.picksPendentes, this.esferasPendentes);
  }

  protected limparTimers(): void {
    this.cancelarVigia();
    this.pausas.limpar();
    this.envioCamera.limpar();
  }

  protected notificar(): void {
    if (this.ouvintes.size === 0) return;
    const snapshot = this.snapshot();
    for (const ouvinte of this.ouvintes) {
      try {
        ouvinte(snapshot);
      } catch {
        // Um ouvinte com defeito não pode derrubar a sessão.
      }
    }
  }
}
