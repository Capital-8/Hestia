/**
 * Guia do Arquiteto publicado pelo MCP (instructions, prompts e resources).
 *
 * O texto é o MESMO guia do chat interno (`MCP_GUIA`: só os nomes dos parâmetros mudam), fonte única em `@hestia/action-api`; aqui só entram a nota
 * curta de nomes de ferramentas da superfície MCP e os invólucros do protocolo MCP. Nada de copiar o guia.
 */

import {
  MCP_GUIA,
  MCP_ARQUITETO_PROMPT,
  MCP_ARQUITETO_RESOURCE_URI,
  MCP_SYSTEM_PROMPT,
} from '../../../packages/action-api/src/chatCore/prompt.ts';
import { ActionError } from '../../../packages/action-api/src/types.ts';

export const MCP_INSTRUCTIONS = MCP_SYSTEM_PROMPT;

export const MCP_PROMPT_DESCRIPTION =
  'Guia do Arquiteto do Hestia: fluxograma com aprovação antes de construir, crítico e conferência visual.';
export const MCP_RESOURCE_DESCRIPTION = 'Guia de trabalho do Arquiteto do Hestia (mesmo texto do chat interno).';

export function mcpCapabilities(): { readonly prompts: { readonly listChanged: false }; readonly resources: { readonly subscribe: false; readonly listChanged: false } } {
  return { prompts: { listChanged: false }, resources: { subscribe: false, listChanged: false } };
}

export function listPrompts(): readonly Record<string, unknown>[] {
  return [{ name: MCP_ARQUITETO_PROMPT, description: MCP_PROMPT_DESCRIPTION, arguments: [] }];
}

export function getPrompt(params: unknown): Record<string, unknown> {
  const nome = typeof params === 'object' && params !== null && !Array.isArray(params)
    ? (params as Record<string, unknown>).name
    : undefined;
  if (nome !== MCP_ARQUITETO_PROMPT) throw new ActionError('not_found', `prompt desconhecido: "${String(nome ?? '').slice(0, 64)}"`);
  return {
    description: MCP_PROMPT_DESCRIPTION,
    messages: [{ role: 'user', content: { type: 'text', text: MCP_GUIA } }],
  };
}

export function listResources(): readonly Record<string, unknown>[] {
  return [
    {
      uri: MCP_ARQUITETO_RESOURCE_URI,
      name: MCP_ARQUITETO_PROMPT,
      description: MCP_RESOURCE_DESCRIPTION,
      mimeType: 'text/plain',
    },
  ];
}

export function readResource(params: unknown): Record<string, unknown> {
  const uri = typeof params === 'object' && params !== null && !Array.isArray(params)
    ? (params as Record<string, unknown>).uri
    : undefined;
  if (uri !== MCP_ARQUITETO_RESOURCE_URI) throw new ActionError('not_found', `recurso desconhecido: "${String(uri ?? '').slice(0, 120)}"`);
  return {
    contents: [{ uri: MCP_ARQUITETO_RESOURCE_URI, mimeType: 'text/plain', text: MCP_GUIA }],
  };
}
