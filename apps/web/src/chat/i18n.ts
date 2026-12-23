/**
 * Textos do painel de chat nativo em pt-BR, inglês e espanhol (0.2.9 · E1).
 *
 * Idiomas fora de `pt`/`en`/`es` caem no inglês (`en`).
 */

import { useI18n, type Lang } from '../editor/i18n.ts';
import { EN, ES } from './i18nLangs.ts';

export interface ChatStrings {
  readonly title: string;
  readonly openAssistant: string;
  readonly closeAssistant: string;
  readonly configureProvider: string;
  readonly configureProviderTitle: string;
  readonly configuredStatus: (model: string) => string;
  readonly notConfiguredStatus: string;
  readonly bridgeDisconnected: string;
  readonly nativeReady: string;
  readonly consultingKeyring: string;
  readonly consultingBridge: string;
  readonly providerHost: (host: string) => string;
  readonly disconnectBridge: string;
  readonly connectBridgeFirst: string;
  readonly notConfiguredBannerNative: string;
  readonly notConfiguredBannerBridge: string;
  readonly emptyThread: string;
  readonly assistantTyping: string;
  readonly undoNotice: string;
  readonly inputLabel: string;
  readonly inputPlaceholder: string;
  readonly send: string;
  readonly stop: string;
  readonly deleteSession: string;
  readonly deleteSessionConfirm: string;
  readonly yesDelete: string;
  readonly no: string;
  readonly exportMd: string;
  readonly roleSystem: string;
  readonly roleUser: string;
  readonly roleAssistant: string;
  readonly messageAt: (role: string, when: string) => string;

  // Sessões
  readonly sessionsLabel: string;
  readonly newSessionOption: string;
  readonly newSessionButton: string;
  readonly newSessionEmptyHint: string;
  readonly newSessionHint: string;

  // Gravação / proposta / desfazer
  readonly confirmBeforeApply: string;
  readonly proposalAria: string;
  readonly proposalTitle: string;
  readonly proposalHint: string;
  readonly apply: string;
  readonly discard: string;
  readonly undoRequest: string;
  readonly undoing: string;
  readonly batchesApplied: (count: number) => string;

  // Conexão externa (navegador / desenvolvimento)
  readonly connectTitle: string;
  readonly connectBody: string;
  readonly bridgePortLabel: string;
  readonly bridgeTokenLabel: string;
  readonly bridgeTokenPlaceholder: string;
  readonly connectButton: string;
  readonly connectingButton: string;
  readonly useDevToken: string;
  readonly invalidPort: string;
  readonly shortToken: (min: number) => string;

  // Configuração do provedor
  readonly configFormAria: string;
  readonly configAdvancedAria: string;
  readonly keySavedKeyring: (provider?: string) => string;
  readonly keySavedBridge: (provider?: string) => string;
  readonly simpleIntroKeyring: string;
  readonly simpleIntroBridge: string;
  readonly apiKeyLabel: string;
  readonly apiKeyPlaceholder: string;
  readonly detectProvider: string;
  readonly detecting: string;
  readonly forgetKey: string;
  readonly forgettingKey: string;
  readonly listingModels: string;
  readonly modelsReleased: (provider: string | undefined, countText: string) => string;
  readonly modelSelectLabel: string;
  readonly useThisModel: string;
  readonly saving: string;
  readonly configureLater: string;
  readonly advancedLink: string;
  readonly advancedIntroKeyring: string;
  readonly advancedIntroBridge: string;
  readonly providerLabel: string;
  readonly baseUrlLabel: string;
  readonly providerKeyLabel: string;
  readonly placeholderLocal: string;
  readonly placeholderReuseKeyring: string;
  readonly placeholderReuseBridge: string;
  readonly save: string;
  readonly backToSimple: string;
  readonly configFootnoteKeyring: string;
  readonly configFootnoteBridge: string;

  // Campo de modelo
  readonly modelInputLabel: string;
  readonly modelPlaceholderList: string;
  readonly fetchModels: string;
  readonly fetchingModels: string;
  readonly refreshModels: string;
  readonly missingBaseUrl: string;
  readonly missingKeyForModels: (label: string, nativeMode: boolean) => string;
  readonly modelFallbackSuffix: string;
  readonly fetchingCatalog: string;
  readonly catalogCountHint: (countText: string) => string;
  readonly fetchOrTypeHint: string;
  readonly recommendedModels: string;
  readonly moreModels: (count: number) => string;
  readonly hideMoreModels: string;
  readonly filterModelsPlaceholder: string;
  readonly noModelsMatch: string;
  readonly badgePrincipal: string;
  readonly badgeEquilibrado: string;
  readonly badgeRapido: string;
  readonly resizePanelAria: string;

  // Crítico arquitetônico (fiscal da IA)
  readonly criticTitle: string;
  readonly criticAria: string;
  readonly criticScore: (score: string) => string;
  readonly criticRound: (round: number, max: number) => string;
  readonly criticNoIssues: string;
  readonly criticShowFindings: (count: number) => string;
  readonly criticHideFindings: string;
  readonly criticGrave: string;
  readonly criticImportant: string;
  readonly criticNote: string;
  readonly criticFloorsLabel: string;
  readonly criticSuggestionPrefix: string;
  readonly criticDismissAria: string;
}

const PT: ChatStrings = {
  title: 'Arquiteto',
  openAssistant: 'Abrir o Arquiteto',
  closeAssistant: 'Fechar o Arquiteto',
  configureProvider: 'Configurar o provedor',
  configureProviderTitle: 'Configurar o provedor de IA (chave da IA)',
  configuredStatus: (model) => `Configurado: ${model}`,
  notConfiguredStatus: 'modelo não configurado',
  bridgeDisconnected: 'bridge desconectado',
  nativeReady: 'chat nativo',
  consultingKeyring: 'Consultando configuração…',
  consultingBridge: 'Consultando o bridge…',
  providerHost: (host) => `provedor: ${host}`,
  disconnectBridge: 'Desconectar',
  connectBridgeFirst: 'Conecte o bridge primeiro. O token do bridge é a senha local; a chave da IA vai aqui no ⚙.',
  notConfiguredBannerNative: 'Modelo não configurado. Use ⚙ para informar a chave da IA (salva no cofre do sistema) e escolher o modelo.',
  notConfiguredBannerBridge: 'Modelo não configurado. Use ⚙ para escolher o provedor e informar a chave (ela fica só no bridge).',
  emptyThread: 'Esta conversa ainda está vazia. Pergunte algo ou peça uma alteração no modelo em edição (ex.: “crie uma sala 4×5 com porta e janela”).',
  assistantTyping: 'Arquiteto respondendo…',
  undoNotice: 'O Arquiteto pode alterar o projeto; cada pedido aplicado é um único passo de Desfazer.',
  inputLabel: 'Mensagem para o Arquiteto',
  inputPlaceholder: 'Escreva para o Arquiteto… (Enter envia, Shift+Enter quebra)',
  send: 'Enviar',
  stop: 'Parar',
  deleteSession: 'Apagar sessão',
  deleteSessionConfirm: 'Apagar esta sessão?',
  yesDelete: 'Sim, apagar',
  no: 'Não',
  exportMd: 'Exportar .md',
  roleSystem: 'Sistema',
  roleUser: 'Você',
  roleAssistant: 'Arquiteto',
  messageAt: (role, when) => `${role} em ${when}`,

  sessionsLabel: 'Conversas deste projeto',
  newSessionOption: 'Nova conversa',
  newSessionButton: 'Nova conversa',
  newSessionEmptyHint: 'Ainda não há mensagens suas nesta conversa',
  newSessionHint: 'Começar uma nova conversa neste projeto (a atual fica guardada)',

  confirmBeforeApply: 'Confirmar antes de aplicar',
  proposalAria: 'Confirmar antes de aplicar',
  proposalTitle: 'O Arquiteto quer alterar o projeto',
  proposalHint: 'Sua resposta vale para este pedido inteiro; tudo o que ele aplicar é um único passo de Desfazer.',
  apply: 'Aplicar',
  discard: 'Descartar',
  undoRequest: 'Desfazer este pedido',
  undoing: 'Desfazendo…',
  batchesApplied: (count) => (count === 1 ? '1 lote aplicado' : `${count} lotes aplicados`),

  connectTitle: '1) Conexão local (navegador / agente externo):',
  connectBody: 'conecte o bridge (o app web não abre porta). O token abaixo é a senha local do bridge — não é a chave da IA; a chave vai no ⚙.',
  bridgePortLabel: 'Porta do bridge',
  bridgeTokenLabel: 'Token do bridge (senha local)',
  bridgeTokenPlaceholder: 'senha local do bridge',
  connectButton: 'Conectar',
  connectingButton: 'Conectando…',
  useDevToken: 'usar token de desenvolvimento',
  invalidPort: 'Porta inválida (1024..65535).',
  shortToken: (min) => `Token 1.1 curto: mínimo ${min} caracteres.`,

  configFormAria: 'Configurar o provedor',
  configAdvancedAria: 'Configurar o provedor (avançado)',
  keySavedKeyring: (p) => `Chave salva no cofre de senhas do sistema${p ? ` (${p})` : ''}. Escolha o modelo.`,
  keySavedBridge: (p) => `Chave salva no bridge${p ? ` (${p})` : ''}. Escolha o modelo.`,
  simpleIntroKeyring: 'Cole a chave da IA uma vez: o app descobre o provedor, lista os modelos e guarda a chave no cofre de senhas do sistema.',
  simpleIntroBridge: 'Cole a chave da IA: o bridge descobre o provedor e mostra os modelos que ela libera. A chave fica só no bridge — não é o token de conexão local.',
  apiKeyLabel: 'Chave da IA',
  apiKeyPlaceholder: 'cole a chave aqui',
  detectProvider: 'Detectar provedor',
  detecting: 'Detectando…',
  forgetKey: 'Esquecer chave',
  forgettingKey: 'Removendo…',
  listingModels: 'Consultando o catálogo do provedor…',
  modelsReleased: (provider, countText) => `${provider ? `Provedor: ${provider}. ` : ''}${countText} liberados pela chave.`,
  modelSelectLabel: 'Modelo',
  useThisModel: 'Usar este modelo',
  saving: 'Salvando…',
  configureLater: 'configurar depois',
  advancedLink: 'avançado: endereço personalizado',
  advancedIntroKeyring: 'Provedor OpenAI-compatible direto do app. A chave fica guardada no cofre de senhas do sistema.',
  advancedIntroBridge: 'Provedor OpenAI-compatible do bridge. A chave vai uma vez ao processo local, nunca ao app.',
  providerLabel: 'Provedor do modelo',
  baseUrlLabel: 'URL base do provedor',
  providerKeyLabel: 'Chave da IA (provedor)',
  placeholderLocal: 'vazio neste provedor local',
  placeholderReuseKeyring: 'vazio: usa a chave salva no cofre (mesma base)',
  placeholderReuseBridge: 'vazio: usa a chave salva no bridge (mesma base)',
  save: 'Salvar',
  backToSimple: 'voltar ao modo simples',
  configFootnoteKeyring: 'Só URL base e modelo ficam em arquivo de configuração; a chave fica apenas no cofre de senhas do sistema.',
  configFootnoteBridge: 'Só a URL base e o modelo ficam lembrados; a chave não é guardada no app.',

  modelInputLabel: 'Modelo do provedor',
  modelPlaceholderList: 'escolha na lista ou digite',
  fetchModels: 'Buscar modelos',
  fetchingModels: 'Buscando…',
  refreshModels: 'Atualizar',
  missingBaseUrl: 'Informe a URL base do provedor antes de buscar os modelos.',
  missingKeyForModels: (label, nativeMode) =>
    nativeMode
      ? `Informe a chave do ${label} para buscar os modelos (ela será guardada no cofre do sistema).`
      : `Informe a chave do ${label} para buscar os modelos (ela fica só no bridge).`,
  modelFallbackSuffix: ' O campo do modelo continua aceitando o nome digitado.',
  fetchingCatalog: 'Consultando o catálogo do provedor…',
  catalogCountHint: (countText) => `${countText} na lista; digite para filtrar.`,
  fetchOrTypeHint: 'Use “Buscar modelos” ou digite o nome do modelo.',
  recommendedModels: 'Modelos recomendados',
  moreModels: (count) => `Mais modelos (${count})`,
  hideMoreModels: 'Ocultar outros modelos',
  filterModelsPlaceholder: 'Filtrar outros modelos…',
  noModelsMatch: 'Nenhum modelo encontrado.',
  badgePrincipal: 'Recomendado',
  badgeEquilibrado: 'Equilibrado',
  badgeRapido: 'Rápido',
  resizePanelAria: 'Redimensionar painel do Arquiteto',

  criticTitle: 'Revisão arquitetônica',
  criticAria: 'Achados da revisão arquitetônica',
  criticScore: (score) => `Nota ${score}/10`,
  criticRound: (round, max) => `Rodada ${round}/${max}`,
  criticNoIssues: 'Sem achados arquitetônicos.',
  criticShowFindings: (count) => `Ver achados (${count})`,
  criticHideFindings: 'Recolher',
  criticGrave: 'Grave',
  criticImportant: 'Importante',
  criticNote: 'Observação',
  criticFloorsLabel: 'Pavimentos',
  criticSuggestionPrefix: 'Sugestão:',
  criticDismissAria: 'Ocultar revisão arquitetônica',
};

const DICTS: Partial<Record<Lang, ChatStrings>> = { pt: PT, en: EN, es: ES };

export function chatStrings(lang: Lang): ChatStrings {
  return DICTS[lang] ?? EN;
}

export function useChatI18n(): ChatStrings {
  const lang = useI18n((s) => s.lang);
  return chatStrings(lang);
}
