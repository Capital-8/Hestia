import type { ChatTransport } from './client.ts';
import type { ChatPedidoDetalhe, ChatResultadoPedido } from './types.ts';
import type { FerramentaChat } from './ferramentas.ts';
import type { ChatPersistence } from './persistence.ts';
import type { ChatPrefsStorage } from './prefs.ts';
import type { ChatSessaoResumo } from './sessoes.ts';
import type {
  ChatConfigureRequest,
  ChatCriticReport,
  ChatDiffMedida,
  ChatEvent,
  ChatImage,
  ChatInfo,
  ChatModel,
  ChatModelsRequest,
  ChatMovelPrefs,
  ChatMovelStage,
  ChatReferenceCard,
  ChatReferenceItem,
  ChatRefinementRound,
  ChatStageDecision,
  ChatThread,
} from './types.ts';

export interface EtapaAtivaChat {
  readonly stageId: string;
  readonly stage: ChatMovelStage;
  readonly title: string;
  readonly summary?: string;
  readonly awaitingConfirm: boolean;
  readonly diffsMm?: readonly ChatDiffMedida[];
  readonly image?: ChatImage;
}

export interface ConsentimentoBuscaPendente {
  readonly consentId: string;
  readonly provider: string;
  readonly model: string;
  readonly query: string;
}

export interface CartaoPendente {
  readonly proposalId: string;
  readonly title: string;
  readonly summary: string;
  readonly detalhe?: ChatPedidoDetalhe;
}

export interface AtividadeExterna {
  readonly proposalId: string;
  readonly resultado: ChatResultadoPedido;
  readonly title: string;
  readonly summary: string;
  readonly detalhe?: ChatPedidoDetalhe;
  readonly at: number;
  /** Rótulo do passo no histórico (só o que foi aplicado): diz se depois foi desfeito. */
  readonly passo?: string;
}

export interface ChatState {
  readonly projectId: string | null;
  readonly thread: ChatThread | null;
  /** Sessões guardadas do projeto atual (a aberta entra assim que tem mensagem), da mais recente para a mais antiga. */
  readonly sessoes: readonly ChatSessaoResumo[];
  readonly streaming: boolean;
  readonly error: string | null;
  readonly info: ChatInfo | null;
  readonly infoError: string | null;
  readonly infoLoading: boolean;
  readonly modoNativo: boolean;
  readonly painelAberto: boolean;
  readonly larguraPainel: number;
  /** Wizard do provedor visível (abre sozinho quando `chat.info` diz que falta configurar). */
  readonly configOpen: boolean;
  readonly saving: boolean;
  readonly configError: string | null;
  /** Último provedor salvo (ou lembrado do `localStorage`); só URL base e modelo, nunca a chave. */
  readonly configBaseUrl: string;
  readonly configModel: string;
  /** Ferramentas da resposta atual (`chat.event` tipo `tool`); transiente, nunca persistido. */
  readonly tools: readonly FerramentaChat[];
  /** Catálogo da última busca (nunca persistido). */
  readonly modelos: readonly ChatModel[];
  readonly buscandoModelos: boolean;
  readonly erroModelos: string | null;
  /** Base da última busca: trocar de provedor/URL invalida a lista. */
  readonly modelosBaseUrl: string | null;
  /** Provedor detectado/conhecido da última busca. */
  readonly modelosProvedor: string | null;
  /** "Confirmar antes de aplicar" (ligado por padrão). */
  readonly confirmarAntes: boolean;
  /** "Conferir visualmente ao terminar": captura plantas/3D/corte após construção grande (ligado por padrão). */
  readonly conferirVisual: boolean;
  /** Preferências do fluxo de móveis (confirmar etapas, busca, revisão separada, limites). */
  readonly movelPrefs: ChatMovelPrefs;
  /** Cartão atual de referências (busca + imagens/links do usuário). */
  readonly referencias: ChatReferenceCard | null;
  /** Etapa atual do fluxo de móveis (a..d). */
  readonly etapaAtual: EtapaAtivaChat | null;
  /** Rodadas do controlador de refino autônomo do móvel. */
  readonly rodadasRefino: readonly ChatRefinementRound[];
  /** Pedido de confirmação de custo antes da primeira busca na internet. */
  readonly consentimentoBusca: ConsentimentoBuscaPendente | null;
  /** Cartão pendente (Aplicar/Descartar). */
  readonly proposta: CartaoPendente | null;
  /** Cartão pendente de um assistente externo (app instalado, onde o chat usa outro canal). */
  readonly propostaExterna: CartaoPendente | null;
  /** O que o assistente externo pediu e como terminou (só nesta abertura do app). */
  readonly atividadeExterna: readonly AtividadeExterna[];
  /** Último pedido externo que venceu sem resposta: fica um aviso até a pessoa dispensar. */
  readonly avisoVencido: AtividadeExterna | null;
  dispensarAvisoVencido(): void;
  /** Lotes gravados pelo pedido atual/último (>0 habilita "Desfazer este pedido"). */
  readonly pedidoAplicado: number;
  readonly desfazendo: boolean;
  readonly avisoDesfazer: string | null;
  readonly critico: ChatCriticReport | null;
  /** Fluxograma proposto pelo Arquiteto (resultado de `fluxo.propor`), aguardando aprovação no painel. */
  readonly fluxograma: { readonly proposta: Extract<ChatEvent, { type: 'fluxograma' }>['proposta'] } | null;
  definirConfirmar(valor: boolean): void;
  definirConferirVisual(valor: boolean): void;
  definirMovelPrefs(patch: Partial<ChatMovelPrefs>): void;
  removerReferencia(itemId: string): void;
  adicionarReferencia(item: ChatReferenceItem): void;
  editarReferencia(itemId: string, patch: Partial<Pick<ChatReferenceItem, 'title' | 'url' | 'medidasMm' | 'selo'>>): void;
  decidirEtapa(stageId: string, decisao: ChatStageDecision): Promise<void>;
  decidirConsentimentoBusca(consentId: string, aceitar: boolean): Promise<void>;
  decidirRefino(acao: 'parar' | 'aceitar'): Promise<void>;
  decidir(aplicar: boolean): Promise<void>;
  aprovarFluxograma(mensagem: string): Promise<void>;
  ajustarFluxograma(mensagem: string): Promise<void>;
  cancelarFluxograma(): void;
  desfazerPedido(): Promise<void>;
  limparCritico(): void;
  setTransport(transport: ChatTransport | null): void;
  vincularAgenteExterno(transport: ChatTransport | null): void;
  abrirPainel(): void;
  fecharPainel(): void;
  alternarPainel(): void;
  definirLarguraPainel(px: number, salvar?: boolean): void;
  openConfig(): void;
  closeConfig(): void;
  configurar(request: ChatConfigureRequest): Promise<boolean>;
  esquecerChave(): Promise<void>;
  buscarModelos(request: ChatModelsRequest): Promise<void>;
  limparModelos(): void;
  load(projectId: string): Promise<void>;
  novaSessao(): Promise<void>;
  abrirSessao(threadId: string): Promise<void>;
  apagarSessao(threadId: string): Promise<void>;
  renomearProjeto(novoId: string): void;
  refreshInfo(): Promise<void>;
  send(text: string, images?: readonly ChatImage[]): Promise<void>;
  stop(): Promise<void>;
  clear(): Promise<void>;
  exportar(): void;
  markdown(): string;
}

export interface ChatStoreOptions {
  readonly persistence?: ChatPersistence;
  readonly transport?: ChatTransport | null;
  /** Onde lembrar URL base/modelo; `null` desliga. A chave nunca é gravada. */
  readonly prefs?: ChatPrefsStorage | null;
  readonly now?: () => number;
  readonly createId?: (prefix: string) => string;
}
