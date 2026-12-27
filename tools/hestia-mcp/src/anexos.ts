/**
 * Imagens no canal MCP: o cliente passa o CAMINHO de uma foto local e a ponte a entrega ao app; a imagem que uma ação
 * devolve (`imagemBase64`) sai como conteúdo de imagem, não como texto. Só PNG ou JPEG são lidos.
 */

import { Buffer } from 'node:buffer';
import { readFile, stat } from 'node:fs/promises';

import { ActionError, type JsonValue } from '../../../packages/action-api/src/types.ts';
import { textResult, type ToolResult } from './support.ts';

const MAX_BYTES = 6 * 1024 * 1024;
const ACOES_COM_IMAGEM = new Set(['criador.referencia']);

export async function comImagemLocal(id: string, params: Readonly<Record<string, JsonValue>> | undefined): Promise<Readonly<Record<string, JsonValue>> | undefined> {
  if (!ACOES_COM_IMAGEM.has(id) || params?.caminho === undefined) return params;
  const { caminho, ...resto } = params;
  if (typeof caminho !== 'string') throw new ActionError('invalid_params', '"caminho" deve ser texto');
  let bytes: Buffer;
  try {
    if ((await stat(caminho)).size > MAX_BYTES) throw new ActionError('invalid_params', 'imagem grande demais (máximo 6 MB)');
    bytes = await readFile(caminho);
  } catch (e) {
    if (e instanceof ActionError) throw e;
    throw new ActionError('not_found', `não consegui ler "${caminho}"`);
  }
  const png = bytes.subarray(0, 4).toString('latin1') === '\x89PNG';
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!png && !jpeg) throw new ActionError('invalid_params', 'só PNG ou JPEG');
  return { ...resto, dados: bytes.toString('base64') };
}

/** Resposta de texto, com a imagem (se houver) separada em conteúdo próprio. */
export function comImagem(corpo: Record<string, unknown>, campo: 'result' | 'summary'): ToolResult {
  const valor = corpo[campo] as Record<string, unknown> | null | undefined;
  if (!valor || typeof valor.imagemBase64 !== 'string' || valor.imagemBase64.length === 0) return textResult(corpo);
  const { imagemBase64, ...resto } = valor;
  const limpo = textResult({ ...corpo, [campo]: resto });
  return { ...limpo, content: [...limpo.content, { type: 'image', data: imagemBase64 as string, mimeType: 'image/png' }] };
}
