import { describe, expect, it } from 'vitest';
import { chatStrings } from './i18n.ts';

describe('chat i18n (pt, en, es)', () => {
  const langs = ['pt', 'en', 'es'] as const;

  it('tem todas as chaves preenchidas em pt, en e es', () => {
    const base = Object.keys(chatStrings('pt')).sort();
    for (const lang of langs) {
      const dict = chatStrings(lang);
      expect(Object.keys(dict).sort()).toEqual(base);
      for (const k of base) {
        const val = dict[k as keyof typeof dict];
        if (typeof val === 'string') {
          expect(val.trim().length, `${lang}.${k}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('formata funções de tradução sem textos vazios', () => {
    for (const lang of langs) {
      const s = chatStrings(lang);
      expect(s.configuredStatus('gpt-4o')).toContain('gpt-4o');
      expect(s.providerHost('api.openai.com')).toContain('api.openai.com');
      expect(s.batchesApplied(1)).toBeTruthy();
      expect(s.batchesApplied(3)).toContain('3');
      expect(s.keySavedKeyring('OpenAI')).toContain('OpenAI');
      expect(s.missingKeyForModels('OpenAI', true)).toContain('OpenAI');
      expect(s.moreModels(12)).toContain('12');
      expect(s.criticScore('8.5')).toContain('8.5');
      expect(s.criticRound(1, 2)).toContain('1/2');
      expect(s.criticShowFindings(4)).toContain('4');
      for (const texto of Object.values(s)) {
        if (typeof texto === 'string') {
          expect(texto, lang).not.toMatch(/\b(norma|nbr|abnt)\b/i);
        }
      }
    }
    expect(chatStrings('pt').newSessionButton).toBe('Nova conversa');
    expect(chatStrings('en').newSessionButton).toBe('New conversation');
    expect(chatStrings('es').newSessionButton).toBe('Nueva conversación');
  });

  it('cai para inglês em idiomas não listados', () => {
    expect(chatStrings('de')).toEqual(chatStrings('en'));
  });

  it('o painel se chama Arquiteto nos sete idiomas e não Assistente', () => {
    const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    const nomeAntigo = /\b(assistente|assistant|asistente|assistent|assistante|asystent)\b/i;
    const campos = [
      'title',
      'openAssistant',
      'closeAssistant',
      'assistantTyping',
      'undoNotice',
      'inputLabel',
      'inputPlaceholder',
      'proposalTitle',
      'resizePanelAria',
    ] as const;
    for (const lang of idiomas) {
      const s = chatStrings(lang);
      expect(s.title, lang).toBe(s.roleAssistant);
      for (const campo of campos) {
        expect(s[campo], `${lang}.${campo}`).not.toMatch(nomeAntigo);
      }
    }
    expect(chatStrings('pt').title).toBe('Arquiteto');
    expect(chatStrings('pt').roleAssistant).toBe('Arquiteto');
    expect(chatStrings('pt').assistantTyping).toBe('Arquiteto respondendo…');
    expect(chatStrings('en').title).toBe('Architect');
    expect(chatStrings('en').roleAssistant).toBe('Architect');
    expect(chatStrings('en').assistantTyping).toBe('Architect replying…');
    expect(chatStrings('es').title).toBe('Arquitecto');
    expect(chatStrings('es').roleAssistant).toBe('Arquitecto');
    expect(chatStrings('es').assistantTyping).toBe('Arquitecto respondiendo…');
  });
});
