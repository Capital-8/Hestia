import { describe as suite, expect, it } from 'vitest';
import { formatarData, threadToMarkdown } from './exportar.ts';
import type { ChatThread } from './types.ts';

const em = (hora: number, minuto: number): number => new Date(2026, 10, 22, hora, minuto).getTime();

suite('exportar markdown', () => {
  it('gera título, data e mensagens com autor e hora', () => {
    const thread: ChatThread = {
      id: 't1',
      projectId: 'p1',
      title: 'Casa térrea',
      updatedAt: em(14, 5),
      messages: [
        { id: 'm1', role: 'user', text: 'Oi\nTudo bem?', at: em(14, 0) },
        { id: 'm2', role: 'assistant', text: 'Tudo. Como posso ajudar?', at: em(14, 1) },
      ],
    };
    expect(threadToMarkdown(thread)).toBe(
      '# Casa térrea\n\n' +
        'Atualizado em 22/11/2026 14:05\n\n' +
        '## Você — 22/11/2026 14:00\n\nOi\nTudo bem?\n\n' +
        '## Arquiteto — 22/11/2026 14:01\n\nTudo. Como posso ajudar?\n',
    );
  });

  it('sem mensagens ainda entrega um arquivo válido', () => {
    const thread: ChatThread = { id: 't1', projectId: 'p1', title: '', updatedAt: em(9, 3), messages: [] };
    expect(threadToMarkdown(thread)).toBe('# Conversa\n\nAtualizado em 22/11/2026 09:03\n\n_Sem mensagens._\n');
    expect(formatarData(em(9, 3))).toBe('22/11/2026 09:03');
  });
});
