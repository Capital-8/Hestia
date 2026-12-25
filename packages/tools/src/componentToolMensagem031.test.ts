import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca } from '@hestia/model';
import { t } from './i18n.ts';
import { makeEnv, P, tool } from './testEnv.ts';

/* Ficha elet-fix-quadro-capacidade: a ferramenta Componente confirma a inserção com forma neutra nos sete idiomas. */
describe('Componente: mensagem de inserção neutra nos sete idiomas', () => {
  it('Lâmpada é confirmada como "Inserção: Lâmpada." sem concordância de gênero', () => {
    const ctx = makeEnv();
    const familia = familiaDaBiblioteca('fam_lampada')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familia) });
    ctx.options.componentFamilyId = familia.id;
    ctx.options.componentTypeId = null;
    const mensagens: string[] = [];
    const env = { ...ctx.env, say: (m: string) => { mensagens.push(m); } };
    tool('component', env).click(P(1, 2));
    expect(mensagens.at(-1)).toBe('Inserção: Lâmpada. Clique para inserir outro; Esc sai. Lâmpada fora de soquete: apoiada na superfície.');
    expect(mensagens.at(-1)).not.toMatch(/Lâmpada inserido/i);

    const proibido = /\b(inserido|inserida|insertado|insertada|inserted|inséré|insérée|inserito|inserita|eingefügt|wstawiony|wstawiona)\b/i;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const chave = t(lang, 'tl_msg_component_inserted', { nome: 'Lâmpada' });
      expect(chave, lang).toContain('Lâmpada');
      expect(chave, lang).not.toMatch(proibido);
    }
  });
});
