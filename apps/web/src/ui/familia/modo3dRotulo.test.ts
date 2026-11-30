import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import { chaveDicaDoModo3d, chaveDoModo3d } from './modo3dRotulo.ts';

const MODOS = [
  'selecionar', 'prateleira', 'divisoria', 'frente', 'porta', 'gavetas', 'gaveta_interna',
  'cabideiro', 'ripado', 'sapateira', 'tampo', 'tamponamento', 'recorte',
  'fachada_porta', 'fachada_gaveta', 'fachada_dividir', 'material_conta_gotas', 'fita_borda',
] as const;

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

  it('textos da fachada e do alvo do Selecionar existem nos 7 idiomas, com as mesmas variáveis', () => {
    const chaves = [
      'famf_fach_titulo', 'famf_fach_cota_porta', 'famf_fach_cota_corte_z', 'famf_fach_cota_corte_x', 'famf_fach_migrar',
      'famf_fach_aviso_gavetas', 'famf_sel_alvo_peca', 'famf_sel_alvo_espaco', 'famf_sel_alvo_fachada',
      'famf_sel_dica_peca', 'famf_sel_dica_espaco', 'famf_sel_dica_fachada', 'famf_salvar_modelo', 'famf_esvaziar_espaco',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const chave of chaves) {
        const texto = t(lang, chave);
        expect(texto.length, `${lang}/${chave}`).toBeGreaterThan(0);
        expect(texto, `${lang}/${chave}`).not.toBe(chave);
        expect([...texto.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), `${lang}/${chave}`)
          .toEqual([...t('pt', chave).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort());
      }
    }
  });

  it('em português: Tamponamento virou Lateral de acabamento e vão virou espaço', () => {
    expect(t('pt', chaveDoModo3d('tamponamento')!)).toBe('Lateral de acabamento');
    expect(t('pt', chaveDicaDoModo3d('prateleira')!)).toContain('espaço');
    expect(t('pt', chaveDicaDoModo3d('prateleira')!)).not.toContain('vão');
  });
});
