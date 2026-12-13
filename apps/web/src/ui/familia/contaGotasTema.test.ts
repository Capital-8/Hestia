import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { violacoes } from '../kit/kitRegras.ts';

const ler = (nome: string): string => readFileSync(new URL(nome, import.meta.url), 'utf8');

const COR_LITERAL =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|\b(?:rgba?|hsla?)\(|\b(?:white|black|red|blue|green|yellow|orange|gray|grey|cyan|magenta|purple|silver|maroon|navy|teal|lime|olive|aqua|fuchsia)(?![\w-])/i;

function bloco(css: string, seletor: string): string {
  const escapado = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`(?:^|\\n)\\s*${escapado}\\s*\\{([^}]*)\\}`));
  return m?.[1] ?? '';
}

describe('conta-gotas de material no editor de famílias', () => {
  it('os componentes da ferramenta de material não têm cor fixa nem estilo inline', () => {
    for (const nome of ['FamiliaSecoesAcabamento.tsx', 'familia3dSonda.ts']) {
      const v = violacoes(ler(nome));
      expect(v, nome).not.toContain('cor-fixa');
      expect(v, nome).not.toContain('style-inline');
    }
  });

  it('o rótulo do material capturado usa fundo, borda e sombra do tema', () => {
    const css = ler('familia.css');
    const aviso = bloco(css, '.fam-aviso-desfazer');
    expect(aviso).toContain('var(--chrome)');
    expect(aviso).toContain('var(--line-strong)');
    expect(aviso).toContain('var(--fg-soft)');
    expect(aviso).not.toMatch(COR_LITERAL);

    const flutuante = bloco(css, '.fam-aviso-desfazer.flutuante');
    expect(flutuante).toContain('var(--shadow)');
    expect(flutuante).not.toMatch(COR_LITERAL);
  });

  it('os botões da ferramenta usam os tokens do tema', () => {
    const css = ler('familia.css');
    const botao = bloco(css, '.fam-bt');
    expect(botao).toContain('var(--fg)');
    expect(botao).toContain('var(--ribbon)');
    expect(botao).toContain('var(--line-strong)');
    expect(botao).not.toMatch(COR_LITERAL);
  });

  it('o aviso do 3D e o alvo de seleção não embutem vermelho nem branco fixos', () => {
    const caixaria = ler('familiaCaixaria.css');
    const aviso = bloco(caixaria, '.fam3d-badge-aviso');
    expect(aviso).toContain('var(--danger)');
    expect(aviso).not.toMatch(COR_LITERAL);

    const alvo = bloco(ler('familia3d.css'), '.fam3d-alvo button.on');
    expect(alvo).toContain('var(--accent)');
    expect(alvo).toContain('var(--accent-fg)');
    expect(alvo).not.toMatch(COR_LITERAL);
  });

  it('a esfera do seletor cai num token de tema, como no painel do Render', () => {
    const esfera = bloco(ler('familiaCaixaria.css'), '.fam-mat-btn .rp-sphere-css');
    expect(esfera).toContain('var(--rp-mat-color, var(--fg-faint))');
  });
});
