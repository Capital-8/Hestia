import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import { chaveDicaDoModo3d, chaveDoModo3d } from './modo3dRotulo.ts';

const MODOS = ['selecionar', 'prateleira', 'divisoria', 'frente', 'porta', 'gavetas', 'cabideiro', 'ripado', 'sapateira', 'tampo', 'tamponamento', 'recorte'] as const;

describe('rótulos dos modos 3D (nomes de oficina)', () => {
  it('todo modo tem nome e dica traduzidos nos 7 idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const modo of MODOS) {
        const nome = chaveDoModo3d(modo);
        const dica = chaveDicaDoModo3d(modo);
        expect(nome, modo).not.toBeNull();
        expect(t(lang, nome!).length, `${lang}/${modo}`).toBeGreaterThan(0);
        expect(t(lang, nome!), `${lang}/${modo}`).not.toBe(String(nome));
        expect(t(lang, dica!), `${lang}/${modo}/dica`).not.toBe(String(dica));
      }
    }
  });

  it('em português: Tamponamento virou Lateral de acabamento e vão virou espaço', () => {
    expect(t('pt', chaveDoModo3d('tamponamento')!)).toBe('Lateral de acabamento');
    expect(t('pt', chaveDicaDoModo3d('prateleira')!)).toContain('espaço');
    expect(t('pt', chaveDicaDoModo3d('prateleira')!)).not.toContain('vão');
  });
});
