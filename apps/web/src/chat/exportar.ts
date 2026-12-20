/** Exporta a conversa em Markdown e entrega como download (Blob). Texto puro: nada é interpretado. */

import type { ChatMessage, ChatRole, ChatThread } from './types.ts';

const dois = (n: number): string => String(n).padStart(2, '0');

/** Data local, estável e legível: `22/11/2026 14:05`. */
export function formatarData(at: number): string {
  const d = new Date(at);
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

const ROTULO: Record<ChatRole, string> = { system: 'Sistema', user: 'Você', assistant: 'Arquiteto' };

function rotulo(m: ChatMessage): string {
  return `${ROTULO[m.role]} — ${formatarData(m.at)}`;
}

/** Markdown completo da thread: título, data de atualização e cada mensagem com autor/hora. */
export function threadToMarkdown(thread: ChatThread): string {
  const linhas: string[] = [`# ${thread.title.trim() || 'Conversa'}`, '', `Atualizado em ${formatarData(thread.updatedAt)}`, ''];
  if (thread.messages.length === 0) linhas.push('_Sem mensagens._', '');
  for (const mensagem of thread.messages) linhas.push(`## ${rotulo(mensagem)}`, '', mensagem.text, '');
  return `${linhas.join('\n').replace(/\n+$/, '')}\n`;
}

function nomeDeArquivo(thread: ChatThread): string {
  const titulo = (thread.title.trim() || 'conversa').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  const d = new Date(thread.updatedAt);
  return `${titulo || 'conversa'}-${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}.md`;
}

/** Baixa a thread como `.md`. Fora do navegador (testes) não faz nada. */
export function baixarMarkdown(thread: ChatThread): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const blob = new Blob([threadToMarkdown(thread)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeDeArquivo(thread);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
