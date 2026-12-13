import { LimitadorDeEnvio, type RelogioDeEnvio, relogioDeEnvioPadrao } from '../integracao/limitadorEnvio.ts';

/**
 * Fila em segundo plano para geração fiel de esferas PBR (`96 px` na grade, `256 px` no editor).
 *
 * - Pausa imediatamente enquanto a câmera da prévia se move e retoma após `atrasoRetomadaMs` (250 ms);
 * - Prioriza a esfera `256 px` do editor na frente da grade `96 px`;
 * - Consulta cache em memória -> URL pré-gerada do catálogo (opcional) -> cache em disco (Tauri)
 *   -> sidecar (`render.materialPreview`).
 */

export interface PedidoEsferaMaterial {
  hash: string;
  size: 96 | 256;
  material: Record<string, unknown>;
  textures?: Array<Record<string, unknown>>;
  /** Id do material no catálogo padrão quando ainda não foi editado (permite pré-gerada embutida). */
  catalogPresetId?: string;
  /** Fundo/iluminação de estúdio (`G-profissional`, aditivo). */
  studio?: 'neutral' | 'light' | 'dark' | 'exterior';
  /** Forma do objeto da miniatura: esfera (padrão), pano dobrado (tecido) ou placa com relevo (piso/revestimento). */
  forma?: 'sphere' | 'cloth' | 'slab';
  /** Giro da câmera em graus (prévia grande giratória); quantizado por quem pede. */
  yawDeg?: number;
}

export interface OpcoesFilaEsferas {
  lerDisco?: (hash: string, size: 96 | 256) => Promise<string | null>;
  gravarDisco?: (hash: string, size: 96 | 256, dataUrlOrB64: string) => Promise<boolean>;
  renderizar?: (pedido: PedidoEsferaMaterial) => Promise<string | null>;
  verificarPresetEmbutido?: boolean;
  relogio?: RelogioDeEnvio;
  atrasoRetomadaMs?: number;
  atrasoNotificacaoMs?: number;
}

export const CHAVE_ESFERA = (hash: string, size: 96 | 256): string => `${hash}_${size}`;
export const ATRASO_RETOMADA_ESFERAS_MS = 250;
export const ATRASO_ROLAGEM_ESFERAS_MS = 180;
export const ATRASO_NOTIFICACAO_ESFERAS_MS = 32;
export const INTERVALO_ESFERA_EDITOR_MS = 200; // ~5 Hz durante arraste no editor

export class FilaEsferasMaterial {
  private readonly urls = new Map<string, string>();
  private readonly filaAlta: PedidoEsferaMaterial[] = [];
  private readonly filaBaixa: PedidoEsferaMaterial[] = [];
  private readonly enfileirados = new Set<string>();
  private readonly emVoo = new Set<string>();
  private readonly ouvintes = new Set<() => void>();
  private cameraMovendo = false;
  private rolagemPausada = false;
  private processando = false;
  private timerRetomada: unknown = null;
  private timerRolagem: unknown = null;
  private timerNotificacao: unknown = null;

  private readonly lerDisco?: OpcoesFilaEsferas['lerDisco'];
  private readonly gravarDisco?: OpcoesFilaEsferas['gravarDisco'];
  private readonly renderizar?: OpcoesFilaEsferas['renderizar'];
  private readonly relogio: RelogioDeEnvio;
  private readonly atrasoRetomadaMs: number;
  private readonly atrasoNotificacaoMs: number;

  constructor(opcoes: OpcoesFilaEsferas = {}) {
    this.lerDisco = opcoes.lerDisco;
    this.gravarDisco = opcoes.gravarDisco;
    this.renderizar = opcoes.renderizar;
    this.relogio = opcoes.relogio ?? relogioDeEnvioPadrao;
    this.atrasoRetomadaMs = opcoes.atrasoRetomadaMs ?? ATRASO_RETOMADA_ESFERAS_MS;
    this.atrasoNotificacaoMs = opcoes.atrasoNotificacaoMs ?? ATRASO_NOTIFICACAO_ESFERAS_MS;
  }

  /** URL pronta (ou `null` quando a UI deve desenhar a esfera CSS leve de espera). */
  obterUrl(hash: string, size: 96 | 256): string | null {
    return this.urls.get(CHAVE_ESFERA(hash, size)) ?? null;
  }

  /** Snapshot imutável de URLs indexadas por `<hash>_<size>`. */
  snapshotUrls(): ReadonlyMap<string, string> {
    return new Map(this.urls);
  }

  tamanhoFila(): number {
    return this.filaAlta.length + this.filaBaixa.length;
  }

  pausada(): boolean {
    return this.cameraMovendo || this.rolagemPausada;
  }

  /** Pausa brevemente o consumo da fila durante rolagem/entrada na lateral sem descartar cache. */
  notificarRolagem(ms = ATRASO_ROLAGEM_ESFERAS_MS): void {
    this.rolagemPausada = true;
    if (this.timerRolagem !== null) {
      this.relogio.cancelar(this.timerRolagem);
    }
    this.timerRolagem = this.relogio.agendar(() => {
      this.timerRolagem = null;
      this.rolagemPausada = false;
      void this.drenar();
    }, ms);
  }

  assinar(ouvinte: () => void): () => void {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  }

  /** Pausa quando a câmera entra em movimento e agenda retomada após 250 ms em repouso. */
  definirCameraEmMovimento(movendo: boolean): void {
    if (this.timerRetomada !== null) {
      this.relogio.cancelar(this.timerRetomada);
      this.timerRetomada = null;
    }
    if (movendo) {
      this.cameraMovendo = true;
      return;
    }
    this.cameraMovendo = false;
    void this.drenar();
  }

  /** Avisa movimento com retomada automática caso o chamador não envie `false`. */
  notificarMovimentoCamera(): void {
    this.cameraMovendo = true;
    if (this.timerRetomada !== null) {
      this.relogio.cancelar(this.timerRetomada);
    }
    this.timerRetomada = this.relogio.agendar(() => {
      this.timerRetomada = null;
      this.cameraMovendo = false;
      void this.drenar();
    }, this.atrasoRetomadaMs);
  }

  /** Injeta esfera pré-calculada (útil em catálogo embutido ou testes). */
  definirUrl(hash: string, size: 96 | 256, url: string): void {
    const key = CHAVE_ESFERA(hash, size);
    if (this.urls.get(key) === url) return;
    this.urls.set(key, url);
    this.notificar();
  }

  solicitar(pedido: PedidoEsferaMaterial): void {
    const key = CHAVE_ESFERA(pedido.hash, pedido.size);
    if (this.urls.has(key) || this.enfileirados.has(key) || this.emVoo.has(key)) return;
    this.enfileirados.add(key);
    if (pedido.size >= 256) this.filaAlta.push(pedido);
    else this.filaBaixa.push(pedido);
    void this.drenar();
  }

  async drenar(): Promise<void> {
    if (this.processando || this.pausada()) return;
    this.processando = true;
    try {
      while (!this.pausada()) {
        const prox = this.filaAlta.shift() ?? this.filaBaixa.shift();
        if (!prox) break;
        const key = CHAVE_ESFERA(prox.hash, prox.size);
        this.enfileirados.delete(key);
        if (this.urls.has(key)) continue;

        this.emVoo.add(key);
        try {
          if (this.lerDisco) {
            const cached = await this.lerDisco(prox.hash, prox.size);
            if (cached) {
              this.urls.set(key, cached);
              this.agendarNotificacao();
              continue;
            }
          }
          if (this.pausada()) {
            this.enfileirados.add(key);
            if (prox.size >= 256) this.filaAlta.unshift(prox);
            else this.filaBaixa.unshift(prox);
            break;
          }
          if (this.renderizar) {
            const url = await this.renderizar(prox);
            if (url) {
              this.urls.set(key, url);
              this.agendarNotificacao();
              if (this.gravarDisco) {
                void this.gravarDisco(prox.hash, prox.size, url).catch(() => undefined);
              }
            }
          }
        } finally {
          this.emVoo.delete(key);
        }
      }
    } finally {
      this.processando = false;
    }
  }

  /** Cancela retomadas pendentes e descarta itens não iniciados na fila. */
  limpar(): void {
    if (this.timerRetomada !== null) {
      this.relogio.cancelar(this.timerRetomada);
      this.timerRetomada = null;
    }
    if (this.timerRolagem !== null) {
      this.relogio.cancelar(this.timerRolagem);
      this.timerRolagem = null;
    }
    if (this.timerNotificacao !== null) {
      this.relogio.cancelar(this.timerNotificacao);
      this.timerNotificacao = null;
    }
    this.cameraMovendo = false;
    this.rolagemPausada = false;
    this.filaAlta.length = 0;
    this.filaBaixa.length = 0;
    this.enfileirados.clear();
  }

  private agendarNotificacao(): void {
    if (this.ouvintes.size === 0) return;
    if (this.atrasoNotificacaoMs <= 0) {
      this.notificar();
      return;
    }
    if (this.timerNotificacao !== null) return;
    this.timerNotificacao = this.relogio.agendar(() => {
      this.timerNotificacao = null;
      this.notificar();
    }, this.atrasoNotificacaoMs);
  }

  private notificar(): void {
    for (const o of this.ouvintes) {
      try {
        o();
      } catch {
        // ouvinte isolado
      }
    }
  }
}

/** Limita atualizações da esfera grande (~256 px) durante arraste a ~5 Hz + envio imediato ao soltar. */
export function criarLimitadorEsferaEditor(
  enviar: (pedido: PedidoEsferaMaterial) => void,
  relogio: RelogioDeEnvio = relogioDeEnvioPadrao,
): LimitadorDeEnvio<PedidoEsferaMaterial> {
  return new LimitadorDeEnvio<PedidoEsferaMaterial>(enviar, relogio, INTERVALO_ESFERA_EDITOR_MS);
}
