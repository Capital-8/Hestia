/**
 * Canal de cena da sessão (F1.12; `FLUXO §4.4/§4.6/§3.8`).
 *
 * Emite `scene.delta` v2 (`diffCenaV2`: upserts/removes por id) com empacotamento binário `HSR1`
 * do snapshot e deduplicação de malhas residentes na sessão (`mesh.shared`), aguardando `ack`
 * enquanto um blob estiver em voo (`PROTOCOLO §1.5`) e recuando para JSON inline em qualquer erro.
 */

import { applyDelta, patchBlobHeaderSeq, type SceneDelta, type SceneSnapshot } from '@hestia/plugin-api';
import { CacheCaixas, caixaDaCena, type Caixa3 } from '../camera/orbit.ts';
import { codificarEnvioCena, decidirEnvioCena, type DecisaoEnvioCena } from './envioCenaBinario.ts';
import { snapshotParaOFio } from './malhasCompartilhadas.ts';
import type { RenderSessionState } from './types.ts';
import { mensagensDeOverrides } from './overridesCena.ts';

export interface AcoesCanalCena {
  estado(): RenderSessionState;
  enviar(mensagem: Record<string, unknown>): number | void;
  enviarBinario?(dados: Uint8Array): boolean;
  aoAviso?(mensagem: string): void;
  notificar(): void;
}

export class CanalCena {
  private cena: SceneSnapshot | null = null;
  private pendente: SceneSnapshot | null = null;
  private deltas: SceneDelta[] = [];
  private caixa: Caixa3 | null = null;
  private readonly caixas = new CacheCaixas();

  private binarioAtivo = false;
  private readonly hashesNoBackend = new Set<string>();
  private hashesEmVoo: string[] = [];
  private seqEmVoo: number | null = null;
  private cenaPublicada: SceneSnapshot | null = null;
  private cenaAguardandoAck: SceneSnapshot | null = null;
  private ultimoVentoJson: string | null = null;
  private ventoPendente: Record<string, string | number | boolean> | null = null;

  constructor(private readonly acoes: AcoesCanalCena) {}

  cenaAtual(): SceneSnapshot | null {
    return this.cena;
  }

  /**
   * Revisão de cena que o backend realmente aplicou (a do último snapshot/delta enviado). É ela que o `still`/vídeo pina:
   * a revisão local (`cenaAtual().revision`) anda mesmo quando a edição não muda nada visível (`noop`), quando a cena está
   * coalescida esperando `ack` ou pendente em `preparing`, e o backend recusa o pedido com `stale_scene` se os números divergirem.
   * Sem nada publicado ainda, cai na revisão local (a que a preparação envia).
   */
  revisaoNoBackend(): number | null {
    return this.cenaPublicada?.revision ?? this.cena?.revision ?? null;
  }

  caixaAtual(): Caixa3 | null {
    return this.caixa;
  }

  temPendentes(): boolean {
    return this.pendente !== null || this.deltas.length > 0 || this.ventoPendente !== null;
  }

  binarioHabilitado(): boolean {
    return this.binarioAtivo;
  }

  /** Contadores do cache de caixas (diagnóstico/teste do R2). */
  estatisticasCaixas(): { acertos: number; faltas: number } {
    return { acertos: this.caixas.acertos, faltas: this.caixas.faltas };
  }

  /** Configura envio binário e registra hashes já presentes após `prepararSessao`. */
  configurarBinario(ativo: boolean, hashesIniciais: readonly string[] = []): void {
    this.binarioAtivo = ativo && Boolean(this.acoes.enviarBinario);
    this.hashesNoBackend.clear();
    for (const h of hashesIniciais) this.hashesNoBackend.add(h);
    this.hashesEmVoo = [];
    this.seqEmVoo = null;
    this.cenaAguardandoAck = null;
    this.cenaPublicada = this.cena;
  }

  /** Abrir a sessão: a cena do host entra sem enviar nada (a preparação envia o snapshot). */
  substituir(cena: SceneSnapshot): void {
    this.cena = cena;
    this.pendente = null;
    this.deltas = [];
    this.cenaPublicada = null;
    this.cenaAguardandoAck = null;
    this.ultimoVentoJson = null;
    this.ventoPendente = null;
    this.seqEmVoo = null;
    this.hashesEmVoo = [];
    this.hashesNoBackend.clear();
    this.caixa = caixaDaCena(cena, this.caixas);
  }

  limpar(): void {
    this.cena = null;
    this.pendente = null;
    this.deltas = [];
    this.caixa = null;
    this.binarioAtivo = false;
    this.hashesNoBackend.clear();
    this.hashesEmVoo = [];
    this.seqEmVoo = null;
    this.cenaPublicada = null;
    this.cenaAguardandoAck = null;
    this.ultimoVentoJson = null;
    this.ventoPendente = null;
    this.caixas.limpar();
  }

  /**
   * Cena nova do host. Só `preview`/`paused` falam com o backend; em `preparing`, still, `done` e
   * `error` a cena fica pendente até a volta a um estado que desenha (`FLUXO §3.8`).
   */
  definir(cena: SceneSnapshot): void {
    const estado = this.acoes.estado();
    if (estado === 'idle') {
      const mesmasEntidades = this.cena !== null && this.cena.entities === cena.entities;
      this.cena = cena;
      if (!mesmasEntidades) this.caixa = caixaDaCena(cena, this.caixas);
      this.acoes.notificar();
      return;
    }
    if (estado !== 'preview' && estado !== 'paused') {
      this.pendente = cena;
      this.acoes.notificar();
      return;
    }
    const anterior = this.cenaPublicada;
    const mesmasEntidades = this.cena !== null && this.cena.entities === cena.entities;
    this.cena = cena;
    if (!mesmasEntidades) this.caixa = caixaDaCena(cena, this.caixas);
    if (this.seqEmVoo !== null) {
      // `PROTOCOLO §1.5`: outra mensagem de cena com blobs aguarda ack — coalescer até liberar.
      this.cenaAguardandoAck = cena;
      this.acoes.notificar();
      return;
    }
    this.publicarEntre(anterior, cena);
    this.enviarVentoPendente();
    this.acoes.notificar();
  }

  /**
   * Atualiza só o override do vento (`__hestia_wind.params`) na cena local e no backend quando a prévia está de pé: não
   * remonta a cena, não mexe na revisão nem reenvia geometria. Parâmetros iguais não geram mensagem.
   */
  definirParametrosVento(params: Record<string, string | number | boolean>): void {
    const json = JSON.stringify(params);
    if (json === this.ultimoVentoJson) return;
    this.ultimoVentoJson = json;
    if (this.cena) {
      const atual = this.cena.overrides['__hestia_wind'];
      this.cena = {
        ...this.cena,
        overrides: { ...this.cena.overrides, __hestia_wind: { ...(atual ?? {}), params: { ...params } } },
      };
    }
    if (this.pendente) {
      const atual = this.pendente.overrides['__hestia_wind'];
      this.pendente = {
        ...this.pendente,
        overrides: { ...this.pendente.overrides, __hestia_wind: { ...(atual ?? {}), params: { ...params } } },
      };
    }
    const estado = this.acoes.estado();
    if (estado === 'preview' || estado === 'paused') {
      this.acoes.enviar({ t: 'overrides.set', materialId: '__hestia_wind', override: { params: { ...params } } });
    } else if (estado !== 'idle') {
      this.ventoPendente = { ...params };
    }
  }

  private enviarVentoPendente(): void {
    const params = this.ventoPendente;
    if (!params) return;
    this.ventoPendente = null;
    this.acoes.enviar({ t: 'overrides.set', materialId: '__hestia_wind', override: { params: { ...params } } });
  }

  /** Confirmação de mensagem numerada do backend; libera coalescimento e consolida hashes enviados. */
  aoAck(mensagem: Record<string, unknown>): void {
    if (this.seqEmVoo === null) return;
    // O sidecar confirma com `{ t: 'ack', ack: <seq> }`; `re` é o formato dos dublês de teste. Aceita os dois, senão a primeira
    // cena com blobs nunca é confirmada e toda edição seguinte fica coalescida para sempre (achado no e2e real do conta-gotas).
    const confirmada = typeof mensagem.ack === 'number' ? mensagem.ack : mensagem.re;
    if (confirmada !== this.seqEmVoo) return;
    for (const h of this.hashesEmVoo) this.hashesNoBackend.add(h);
    this.hashesEmVoo = [];
    this.seqEmVoo = null;
    const proxima = this.cenaAguardandoAck;
    this.cenaAguardandoAck = null;
    if (proxima && (this.acoes.estado() === 'preview' || this.acoes.estado() === 'paused')) {
      this.publicarEntre(this.cenaPublicada, proxima);
      this.acoes.notificar();
    }
  }

  /** Trata `scene.resync`: limpa estado em voo/cache remoto e reenvia snapshot válido. */
  aoResync(mensagem: Record<string, unknown>): void {
    const reason = typeof mensagem.reason === 'string' ? mensagem.reason : '';
    this.seqEmVoo = null;
    this.hashesEmVoo = [];
    this.hashesNoBackend.clear();
    this.cenaAguardandoAck = null;
    if (reason === 'blob_hash' || reason === 'blob_timeout') {
      this.binarioAtivo = false;
      this.acoes.aoAviso?.(`Envio binário recuado para JSON (${reason})`);
      this.enviarSnapshot(true);
      return;
    }
    this.enviarSnapshot(false);
  }

  /**
   * Rede de segurança do still (`stale_scene`): reenvia a cena local inteira em JSON inline, sem depender de ack, de hashes
   * já conhecidos nem de delta anterior. Depois disto `revisaoNoBackend()` é a revisão local. `false` sem cena.
   */
  reenviarSnapshotCompleto(): boolean {
    if (!this.cena) return false;
    this.seqEmVoo = null;
    this.hashesEmVoo = [];
    this.cenaAguardandoAck = null;
    this.enviarSnapshot(true);
    return true;
  }

  /** Desativa caminho binário após erro não fatal de blob e reenvia snapshot JSON inline. */
  recusarBinario(motivo: string): void {
    this.binarioAtivo = false;
    this.seqEmVoo = null;
    this.hashesEmVoo = [];
    this.hashesNoBackend.clear();
    this.cenaAguardandoAck = null;
    this.acoes.aoAviso?.(`Envio binário desativado (${motivo}); mantendo modo JSON`);
    this.enviarSnapshot(true);
  }

  /** Consome mensagens de controle de cena vindas do backend (`ack`, `scene.resync`, blob errors). */
  consumirMensagem(mensagem: Record<string, unknown>): boolean {
    if (mensagem.t === 'ack') {
      this.aoAck(mensagem);
      return true;
    }
    if (mensagem.t === 'scene.resync') {
      this.aoResync(mensagem);
      return true;
    }
    if (mensagem.t === 'error') {
      const err = mensagem.error as Record<string, unknown> | undefined;
      if (err && (err.code === 'bad_blob' || err.code === 'blob_timeout') && err.fatal !== true) {
        this.recusarBinario(String(err.code));
        return true;
      }
    }
    return false;
  }

  /** Delta de cena explícito; revisão fora de ordem pede `scene.resync`. */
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
    const divergiu = this.cenaPublicada !== null && this.cenaPublicada.revision !== this.cena.revision;
    const proximo = applyDelta(this.cena, delta);
    if (proximo === 'resync') {
      this.enviarResync();
      return;
    }
    this.cena = proximo;
    this.caixa = caixaDaCena(proximo, this.caixas);
    // O backend está noutra revisão que a local (edições `noop`/coalescidas): o delta explícito não parte do que ele tem.
    if (divergiu) this.enviarSnapshot(true);
    else this.despacharDecisao({ modo: 'delta', delta }, proximo, !this.binarioAtivo);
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
      const anterior = this.cenaPublicada;
      this.cena = snapshot;
      this.caixa = caixaDaCena(snapshot, this.caixas);
      this.publicarEntre(anterior, snapshot);
    } else if (this.cena) {
      for (const delta of this.deltas) {
        const proximo = applyDelta(this.cena, delta);
        if (proximo === 'resync') {
          this.enviarResync();
          break;
        }
        const divergiu = this.cenaPublicada !== null && this.cenaPublicada.revision !== this.cena.revision;
        this.cena = proximo;
        this.caixa = caixaDaCena(proximo, this.caixas);
        if (divergiu) this.enviarSnapshot(true);
        else this.despacharDecisao({ modo: 'delta', delta }, proximo, !this.binarioAtivo);
      }
    }
    this.deltas = [];
    this.enviarVentoPendente();
    this.acoes.notificar();
  }

  enviarSnapshot(forcarJson = false): void {
    if (!this.cena) return;
    if (forcarJson) {
      this.hashesNoBackend.clear();
      this.acoes.enviar({ t: 'scene.snapshot', snapshot: snapshotParaOFio(this.cena) });
      this.cenaPublicada = this.cena;
      return;
    }
    this.despacharDecisao({ modo: 'snapshot', snapshot: this.cena }, this.cena, false);
  }

  private publicarEntre(anterior: SceneSnapshot | null, cena: SceneSnapshot): void {
    if (anterior) for (const m of mensagensDeOverrides(anterior, cena)) this.acoes.enviar(m);
    const decisao = decidirEnvioCena(anterior, cena);
    // `noop`: conteúdo idêntico ao que o backend já tem. Nada vai ao fio (delta vazio é proibido) e a revisão aplicada
    // continua a do backend — antes `cenaPublicada` avançava aqui e o still pinava uma revisão que o backend nunca viu.
    if (decisao.modo === 'noop') return;
    // O delta sai como `base + 1`; a cena "publicada" carrega a revisão do fio, não a local.
    const revisaoFio =
      decisao.modo === 'delta'
        ? decisao.delta.revision
        : decisao.modo === 'deltaV2'
          ? decisao.delta.sceneRevision
          : cena.revision;
    const alvo = revisaoFio !== cena.revision ? { ...cena, revision: revisaoFio } : cena;
    this.despacharDecisao(decisao, alvo, false);
  }

  private despacharDecisao(
    decisao: Exclude<DecisaoEnvioCena, { modo: 'noop' }>,
    cenaAlvo: SceneSnapshot,
    forcarJson: boolean,
  ): void {
    const usarBinario = !forcarJson && this.binarioAtivo && Boolean(this.acoes.enviarBinario);
    // O motor solta a malha sem nenhuma entidade (última planta apagada): só segue conhecida a que a cena publicada usa.
    if (this.cenaPublicada) esquecerHashesSoltos(this.hashesNoBackend, this.cenaPublicada);
    const pacote = codificarEnvioCena(decisao, usarBinario, this.hashesNoBackend);
    if (pacote.fallbackJson) {
      this.binarioAtivo = false;
      this.hashesNoBackend.clear();
      this.acoes.aoAviso?.(`Codificação binária falhou (${pacote.motivoFallback ?? 'erro'}); usando JSON`);
    }

    const seq = this.acoes.enviar(pacote.mensagem);
    if (pacote.frames.length === 0) {
      this.cenaPublicada = cenaAlvo;
      return;
    }

    const enviarBin = this.acoes.enviarBinario;
    if (typeof seq !== 'number' || seq <= 0 || !enviarBin) {
      this.binarioAtivo = false;
      this.hashesNoBackend.clear();
      this.acoes.aoAviso?.('Envio binário sem seq/transporte; aguardando recuo para JSON');
      return;
    }

    for (const frame of pacote.frames) {
      patchBlobHeaderSeq(frame, seq);
      if (!enviarBin(frame)) {
        this.binarioAtivo = false;
        this.seqEmVoo = seq;
        this.hashesEmVoo = [];
        this.acoes.aoAviso?.('Falha ao enviar quadro HSR1; desativando envio binário');
        return;
      }
    }

    this.seqEmVoo = seq;
    this.hashesEmVoo = pacote.packedHashes;
    this.cenaPublicada = cenaAlvo;
  }

  private enviarResync(): void {
    this.acoes.enviar({ t: 'scene.resync', reason: 'base_revision_mismatch' });
  }
}

function esquecerHashesSoltos(conhecidos: Set<string>, publicada: SceneSnapshot): void {
  const emUso = new Set(publicada.entities.map((entidade) => entidade.mesh?.hash));
  for (const hash of conhecidos) if (!emUso.has(hash)) conhecidos.delete(hash);
}
