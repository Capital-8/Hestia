/**
 * Reexporta o contrato congelado do chat (`packages/action-api/src/chat.ts`) para o app.
 *
 * Nada de formato novo aqui: o painel, a persistência e o cliente falam exatamente os tipos que o bridge recebe.
 */

export {
  CHAT_EVENT_METHOD,
  CHAT_LIMITS,
  fitChatHistory,
  type ChatConfigureRequest,
  type ChatConfigureResult,
  type ChatCriticFinding,
  type ChatCriticFloorSummary,
  type ChatCriticReport,
  type ChatCriticSeverity,
  type ChatEvent,
  type ChatImage,
  type ChatInfo,
  type ChatMessage,
  type ChatModel,
  type ChatModelsRequest,
  type ChatModelsResult,
  type ChatRole,
  type ChatUndoResult,
  type ChatSendRequest,
  type ChatVisualCapture,
  type ChatThread,
  type ChatPedidoDetalhe,
  type ChatResultadoPedido,
} from '@hestia/action-api';
