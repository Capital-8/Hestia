import { describe, expect, it } from 'vitest';
import { I18N } from '../../i18n.ts';
import { PT_QUADRO_MONTAR } from './quadroMontar031.ts';

describe('textos da janela Montar quadro nos sete idiomas', () => {
  it('todas as chaves existem, não estão vazias e usam as mesmas variáveis do português', () => {
    const variaveis = (s: string): string => [...s.matchAll(/\{[a-z]+\}/g)].map((m) => m[0]).sort().join();
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const [k, pt] of Object.entries(PT_QUADRO_MONTAR)) {
        expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
        expect(variaveis(dic[k]!), `${lang}/${k}`).toBe(variaveis(pt));
      }
    }
  });
});
