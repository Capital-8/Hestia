/**
 * API pública da `RenderSession` (F1.12; `FLUXO §3.1/§3.2/§3.3`).
 *
 * O estado, o snapshot e os efeitos da máquina vivem em `storeBase.ts` (limite de linhas). Aqui
 * ficam só as ações que a view/painel chamam: abrir, câmera, pausas, settings, cena, still e
 * fechamento. Nenhuma ação de câmera notifica a UI.
 */

import {
  cleanRenderSettings,
  renderSettingsHash,
  type RenderCamera,
  type RenderMaterialPreviewResultMsg,
  type RenderPickResultMsg,
  type RenderSettings,
  type SceneDelta,
  type SceneSnapshot,
} from '@hestia/plugin-api';
import { cameraInicial } from '../camera/orbit.ts';
import { cameraNativaAtiva, reiniciarCameraNativa } from '../nativo/cameraNativa.ts';
import { fechamentoPrecisaConfirmacao, PODE_CAPTURAR } from './machine.ts';
import { cameraValida, copiarCamera, normalizarCaminhoSaida, rascunhoPadrao } from './helpers.ts';
import { montarOutputSpec } from './job.ts';
import { RenderSessionBase, type OpcoesSessaoRender, type PastaSaidaPreparada } from './storeBase.ts';
import { ErroSessaoRender, falhaDe, type RenderCaptureDraft, type RenderNavMode, type RenderSessionState, type VideoDraftSpec } from './types.ts';

export { PAUSA_OCULTA_MS } from './controlePausas.ts';
export { INTERVALO_CAMERA_MS } from './cameraSender.ts';
export { ErroSessaoRender };
export type { OpcoesSessaoRender, PastaSaidaPreparada };

export interface OpcoesAbertura {
  cena: SceneSnapshot;
  settings: RenderSettings;
  settingsRev?: number;
  camera?: RenderCamera;
  cameraRev?: number;
  captureDraft?: Partial<RenderCaptureDraft>;
}

export type ResultadoFechamento = 'fechado' | 'confirmar';

export class RenderSessionStore extends RenderSessionBase {
  // ── abertura / preparação ────────────────────────────────────────────────

  /** Abre a sessão. Sem geometria fica `idle` e **não** sobe backend (`FLUXO §3.3`). */
  async abrir(opcoes: OpcoesAbertura): Promise<void> {
    this.encerrando = false;
    reiniciarCameraNativa();
    this.geracao += 1;
    this.limparTimers();
    this.controle.limpar();
    this.canal.substituir(opcoes.cena);
    this.cameraDeCasa = cameraInicial(this.canal.caixaAtual());
    this.camera = opcoes.camera && cameraValida(opcoes.camera) ? copiarCamera(opcoes.camera) : copiarCamera(this.cameraDeCasa);
    this.cameraRev = opcoes.cameraRev ?? 1;
    this.settings = opcoes.settings;
    this.settingsRev = opcoes.settingsRev ?? 1;
    // O fio leva `cleanRenderSettings(settings)` (allowlist do serde); o hash tem de ser o do
    // MESMO objeto limpo, senão o Rust recusa o still com "settingsHash does not match".
    this.settingsHash = renderSettingsHash(cleanRenderSettings(opcoes.settings));
    this.captureDraft = { ...rascunhoPadrao(), ...opcoes.captureDraft, formats: [...(opcoes.captureDraft?.formats ?? ['png'])] };
    // R1: a raiz é canonicalizada já na abertura; caminho relativo é recusado na preparação.
    if (this.captureDraft.dir) {
      const normalizado = normalizarCaminhoSaida(this.captureDraft.dir);
      if (normalizado) this.captureDraft.dir = normalizado;
    }
    this.outputRoots = [];
    this.resultado = null;
    this.erro = null;
    this.etapa = null;
    this.frames = 0;
    this.firstFrameAt = null;
    // Caixa vazia mas com entidades = cena anunciada sem malha ainda (view Render sem a cena 3D montada):
    // o backend sobe e desenha o ambiente; a geometria chega em `scene.delta`/próximo snapshot.
    const temCena = this.canal.cenaAtual() !== null && (this.canal.caixaAtual() !== null || (this.canal.cenaAtual()?.entities.length ?? 0) > 0);
    this.notificar();
    await this.aplicarEvento({ tipo: 'abrir', temCena });
  }

  /** “Iniciar”/“Tentar de novo” depois de cancelar a preparação. */
  async iniciar(): Promise<void> {
    await this.aplicarEvento({ tipo: 'iniciar' });
  }

  async cancelarPreparacao(): Promise<void> {
    this.geracao += 1;
    this.primeiraFrame?.resolver();
    await this.aplicarEvento({ tipo: 'cancelar-preparacao' });
  }

  /** F1.14 avisa quando o primeiro frame foi apresentado no canvas. */
  primeiroFrameApresentado(): void {
    // M2: um frame antes da preparação (ou durante um job) não resolve o sinal de boot.
    if (this.estadoAtual !== 'preparing' && this.estadoAtual !== 'preview') return;
    this.frames += 1;
    const primeiro = this.firstFrameAt === null;
    if (primeiro) this.firstFrameAt = this.relogio.agora();
    this.primeiraFrame?.resolver();
    if (primeiro) this.notificar();
  }

  // ── câmera e modo ────────────────────────────────────────────────────────

  /** Atualiza a câmera **sem notificar**: um frame de navegação não pode redesenhar o React. */
  definirCamera(camera: RenderCamera): void {
    if (this.estadoAtual === 'rendering-still' || !cameraValida(camera)) return;
    this.camera = copiarCamera(camera);
    if (this.estadoAtual === 'done') this.aplicarEvento({ tipo: 'navegar' });
    // Canal nativo direto (Bloco A): sem espera de 16 ms quando ativo; cai no agrupador WS caso contrário.
    if (this.perfil === 'desktop' && cameraNativaAtiva() && this.estadoAtual === 'preview' && this.backendInfo.estado === 'pronta') {
      this.envioCamera.forcar();
      return;
    }
    this.envioCamera.agendar();
  }

  definirModo(modo: RenderNavMode): void {
    if (modo === this.navMode) return;
    this.navMode = modo;
    this.notificar();
  }

  // ── pausas ───────────────────────────────────────────────────────────────

  pausar(): void {
    this.pausas.pausar();
  }

  retomar(): void {
    this.pausas.retomar();
  }

  abaOculta(): void {
    this.pausas.abaOculta();
  }

  abaVisivel(): void {
    this.pausas.abaVisivel();
  }

  abaInativa(): void {
    this.pausas.abaInativa();
  }

  abaAtiva(): void {
    this.pausas.abaAtiva();
  }

  abrirGaleria(): void {
    this.pausas.abrirGaleria();
  }

  fecharGaleria(): void {
    this.pausas.fecharGaleria();
  }

  /** Pausa/retoma imediatamente o despacho de GPU no backend (minimizar, ocultar ou blur da janela). */
  pausarPreviaGpu(): void {
    this.gpuPausadaPorJanela = true;
    this.sincronizarPausaBackend();
  }

  retomarPreviaGpu(): void {
    this.gpuPausadaPorJanela = false;
    this.sincronizarPausaBackend();
  }

  // ── settings, cena e deltas ──────────────────────────────────────────────

  /** Hash do settings corrente (`settingsHash` canônico) — dedupe de envios no host (W72). */
  hashDosSettings(): string | null {
    return this.settingsHash;
  }

  /** Aplica settings completos; no still o painel está travado (`FLUXO §3.8`). */
  definirSettings(settings: RenderSettings, revisao?: number): boolean {
    if (this.estadoAtual === 'rendering-still' || !settings) return false;
    this.settings = settings;
    this.settingsRev = revisao ?? this.settingsRev + 1;
    this.settingsHash = renderSettingsHash(cleanRenderSettings(settings));
    if (this.estadoAtual === 'done') this.aplicarEvento({ tipo: 'ajuste' });
    if ((this.estadoAtual === 'preview' || this.estadoAtual === 'paused') && this.backendInfo.estado === 'pronta') {
      this.transporte.enviar({ t: 'render.settings.set', settingsRev: this.settingsRev, settings });
    }
    this.notificar();
    return true;
  }

  /** Cena nova do host: durante o still fica pendente e é aplicada ao voltar (`FLUXO §3.8`). */
  definirCena(cena: SceneSnapshot): void {
    this.canal.definir(cena);
  }

  /** Vento da vegetação: atualiza só o override `__hestia_wind` (sem remontar a cena); verificou mudança antes de chamar. */
  definirVento(params: Record<string, string | number | boolean>): void {
    this.canal.definirParametrosVento(params);
  }

  /** Delta de cena; revisão fora de ordem pede `scene.resync` (`FLUXO §4.4`). */
  aplicarDelta(delta: SceneDelta): void {
    this.canal.aplicarDelta(delta);
  }

  // ── still ────────────────────────────────────────────────────────────────

  /** Captura: congela câmera/cena/settings num pedido com pins (`FLUXO §6.1`). */
  iniciarStill(patch?: Partial<RenderCaptureDraft>): string | null {
    if (!PODE_CAPTURAR.has(this.estadoAtual) || this.controle.jobAtual()) return null;
    if (patch?.dir !== undefined) {
      // R1: trocar de pasta depois de abrir não pode furar a allowlist do `welcome`.
      const normalizado = normalizarCaminhoSaida(patch.dir);
      if (!normalizado) return this.recusarPastaSaida(`pasta de saída precisa ser absoluta e sem '..' acima da raiz: ${patch.dir}`);
      if (!this.pastaSaidaPermitida(normalizado)) {
        const raizes = this.outputRoots.join(', ') || 'nenhuma';
        return this.recusarPastaSaida(
          `pasta de saída fora das raízes da sessão (welcome.render.outputRoots): ${normalizado} (raízes: ${raizes}). Feche e reabra o render para usar esta pasta`,
        );
      }
      patch = { ...patch, dir: normalizado };
    }
    // F1.20/D2: valida o pedido ANTES de mexer no estado; recusa não derruba a prévia.
    const rascunho: RenderCaptureDraft = { ...this.captureDraft, ...patch, formats: [...(patch?.formats ?? this.captureDraft.formats)] };
    try {
      montarOutputSpec(rascunho, this.perfil);
    } catch (erro) {
      return this.rejeitarCaptura(falhaDe(erro, 'job'));
    }
    this.captureDraft = rascunho;
    this.videoDraft = null;
    if (this.erro?.scope === 'job' && this.estadoAtual !== 'error') this.erro = null;
    void this.aplicarEvento({ tipo: 'still-pedido' });
    return this.controle.jobAtual()?.jobId ?? null;
  }

  /** G-video: inicia geração offline de sequência PNG (`render.video.request`). */
  iniciarVideo(spec: VideoDraftSpec): string | null {
    if (!PODE_CAPTURAR.has(this.estadoAtual) || this.controle.jobAtual()) return null;
    if (spec.output.dir !== undefined) {
      const normalizado = normalizarCaminhoSaida(spec.output.dir);
      if (!normalizado) return this.recusarPastaSaida(`pasta de saída precisa ser absoluta e sem '..' acima da raiz: ${spec.output.dir}`);
      if (!this.pastaSaidaPermitida(normalizado)) {
        return this.recusarPastaSaida(`pasta de saída fora das raízes da sessão: ${normalizado}`);
      }
      spec = { ...spec, output: { ...spec.output, dir: normalizado } };
    }
    this.videoDraft = spec;
    if (this.erro?.scope === 'job' && this.estadoAtual !== 'error') this.erro = null;
    void this.aplicarEvento({ tipo: 'still-pedido' });
    return this.controle.jobAtual()?.jobId ?? null;
  }

  pausarJob(): void {
    this.controle.pausar();
  }

  retomarJob(): void {
    this.controle.retomar();
  }

  // ── materiais ao vivo, pick e esferas PBR (`G-materiais-vivo`) ───────────

  /** Envia só materiais/texturas alterados no caminho rápido uniforme sem remontar geometria. */
  atualizarMateriaisRapido(
    materials: Array<Record<string, unknown>>,
    textures?: Array<Record<string, unknown>>,
  ): boolean {
    if (this.estadoAtual !== 'preview' && this.estadoAtual !== 'paused') return false;
    if (this.backendInfo.estado !== 'pronta' || materials.length === 0) return false;
    this.transporte.enviar({
      t: 'scene.materials.update',
      materials,
      ...(textures && textures.length > 0 ? { textures } : {}),
    });
    return true;
  }

  /**
   * Liga o destaque de material no palco (overlay do motor; instantâneo, sem refazer cena nem
   * materiais). Lista vazia desliga. Devolve `false` quando o motor não anuncia o recurso.
   */
  destacarMateriais(materialIds: readonly string[], modo: 'pulse' | 'outline' = 'pulse'): boolean {
    if (this.estadoAtual !== 'preview' && this.estadoAtual !== 'paused') return false;
    if (this.backendInfo.estado !== 'pronta') return false;
    if (!this.backendInfo.features?.includes('highlight')) return false;
    this.transporte.enviar({
      t: 'render.highlight.set',
      materialIds: materialIds.slice(0, 256) as string[],
      ...(materialIds.length > 0 ? { mode: modo } : {}),
    });
    return true;
  }

  /** Consulta não-bloqueante de 1 pixel no palco (`render.pick` -> `render.pick.result`). */
  escolherNoPalco(x: number, y: number, timeoutMs = 1_500): Promise<RenderPickResultMsg | null> {
    if (this.estadoAtual !== 'preview' && this.estadoAtual !== 'paused') return Promise.resolve(null);
    if (this.backendInfo.estado !== 'pronta') return Promise.resolve(null);
    if (!this.backendInfo.features?.includes('pick')) return Promise.resolve(null);

    const id = `pick-${++this.reqSeq}`;
    return new Promise((resolve) => {
      let timer: unknown = null;
      const concluir = (res: RenderPickResultMsg | null): void => {
        if (timer !== null) this.relogio.clearTimeout(timer);
        this.picksPendentes.delete(id);
        resolve(res);
      };
      this.picksPendentes.set(id, concluir);
      timer = this.relogio.setTimeout(() => concluir(null), timeoutMs);
      this.transporte.enviar({ t: 'render.pick', id, x, y });
    });
  }

  /** Enfileira esfera PBR de estúdio em baixa prioridade no sidecar (`render.materialPreview`). */
  pedirEsferaMaterial(
    hash: string,
    size: 96 | 256,
    material: Record<string, unknown>,
    textures?: Array<Record<string, unknown>>,
    timeoutMs = 10_000,
    studio?: 'neutral' | 'light' | 'dark' | 'exterior',
    extras?: { forma?: 'sphere' | 'cloth' | 'slab'; yawDeg?: number },
  ): Promise<RenderMaterialPreviewResultMsg | null> {
    if (this.estadoAtual !== 'preview' && this.estadoAtual !== 'paused') return Promise.resolve(null);
    if (this.backendInfo.estado !== 'pronta') return Promise.resolve(null);
    if (!this.backendInfo.features?.includes('material-preview')) return Promise.resolve(null);

    const id = `mat-${++this.reqSeq}`;
    return new Promise((resolve) => {
      let timer: unknown = null;
      const concluir = (res: RenderMaterialPreviewResultMsg | null): void => {
        if (timer !== null) this.relogio.clearTimeout(timer);
        this.esferasPendentes.delete(id);
        resolve(res);
      };
      this.esferasPendentes.set(id, concluir);
      timer = this.relogio.setTimeout(() => concluir(null), timeoutMs);
      this.transporte.enviar({
        t: 'render.materialPreview',
        id,
        hash,
        size,
        // Forma e giro viajam na chave reservada `_preview` do material (o motor a remove antes de ler o material).
        material:
          extras && ((extras.forma && extras.forma !== 'sphere') || extras.yawDeg)
            ? { ...material, _preview: { shape: extras.forma ?? 'sphere', yawDeg: extras.yawDeg ?? 0 } }
            : material,
        ...(textures && textures.length > 0 ? { textures } : {}),
        ...(studio && studio !== 'neutral' ? { studio } : {}),
      });
    });
  }

  private recusarPastaSaida(mensagem: string): null {
    return this.rejeitarCaptura(falhaDe(new ErroSessaoRender('bad_output', mensagem, false), 'job'));
  }

  /** Cancelamento idempotente; a UI só considera concluído no terminal (`FLUXO §3.5`). */
  cancelarStill(): void {
    this.controle.cancelar();
  }

  /** "Parar e salvar" (W35a): encerra a acumulação e grava com as amostras já feitas. */
  pararESalvarStill(): void {
    this.controle.pararESalvar();
  }

  retomarErro(): void {
    const transicao = this.aplicarEvento({ tipo: 'tentar-de-novo' });
    this.limparErroForaDoEstado();
    void transicao;
  }

  retentarStill(): void {
    const transicao = this.aplicarEvento({ tipo: 'retry-still' });
    this.limparErroForaDoEstado();
    void transicao;
  }

  dispensarErro(): void {
    const transicao = this.aplicarEvento({ tipo: 'dispensar-erro' });
    if (this.estadoAtual !== 'error') {
      this.erro = null;
      this.controle.limpar();
      this.notificar();
    }
    void transicao;
  }

  voltarParaPrevia(): void {
    this.aplicarEvento({ tipo: 'voltar-previa' });
  }

  // ── fechamento ───────────────────────────────────────────────────────────

  precisaConfirmacaoFechamento(): boolean {
    return fechamentoPrecisaConfirmacao(this.estadoAtual, this.controle.temJob());
  }

  /** `confirmar` só é aceito depois da UI perguntar (`E6`). */
  fechar(opcoes: { confirmar?: boolean } = {}): ResultadoFechamento {
    if (this.precisaConfirmacaoFechamento() && !opcoes.confirmar) return 'confirmar';
    const jobVivo = this.controle.jobAtual();
    this.encerrando = true;
    this.geracao += 1;
    this.limparTimers();
    this.controle.limpar();
    if (jobVivo && !jobVivo.terminal) this.transporte.enviar({ t: 'render.cancel', jobId: jobVivo.jobId });
    if (this.backendInfo.estado === 'pronta') this.transporte.enviar({ t: 'render.preview.pause' });
    this.estadoAtual = 'idle';
    this.pausa = null;
    this.resultado = null;
    this.erro = null;
    this.etapa = null;
    this.canal.limpar();
    this.primeiraFrame?.resolver();
    this.primeiraFrame = null;
    this.backendInfo = { estado: 'ausente', protocolo: null, contrato: null, previa: null };
    this.notificar();
    void this.desligarBackend();
    return 'fechado';
  }

  /** Teardown de teste/logout: fecha à força e solta os ouvintes. */
  destruir(): void {
    this.fechar({ confirmar: true });
    this.transporte.soltar();
    this.ouvintes.clear();
  }
}

/** Tipo do estado para consumidores que só leem (F1.13/F1.14). */
export type EstadoRenderSession = RenderSessionState;
