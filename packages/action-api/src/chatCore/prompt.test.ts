import { describe, expect, it } from 'vitest';
import { CHAT_SYSTEM_PROMPT } from './prompt.ts';

describe('prompt do Arquiteto', () => {
  it('apresenta o papel como Arquiteto do Hestia, não como assistente', () => {
    expect(CHAT_SYSTEM_PROMPT).toContain('Você é o Arquiteto do Hestia');
    expect(CHAT_SYSTEM_PROMPT).not.toMatch(/Você é o assistente/i);
  });
});
