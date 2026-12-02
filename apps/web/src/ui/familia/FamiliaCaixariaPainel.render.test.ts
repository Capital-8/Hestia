import { criarCaixariaPadrao } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { SecaoCaixariaBase } from './FamiliaCaixariaBase.tsx';
import { useFamilia } from './familiaStore.ts';
import { FAMILIA_ARMARIO } from '@hestia/model';

beforeEach(() => {
  useFamilia.getState().novaFamilia(structuredClone(FAMILIA_ARMARIO));
});

describe('painel lateral da camada Caixa (kit compacto)', () => {
  const cx = { ...criarCaixariaPadrao('base_topo'), tampo: { espessura: 25, avancoFrente: 20, avancoEsq: 0, avancoDir: 0, avancoTras: 0 } } as unknown as ReturnType<typeof criarCaixariaPadrao>;
  const html = renderToStaticMarkup(createElement(SecaoCaixariaBase, { cx }));

  it('usa linhas do kit (rótulo + controle) com selects e números do kit, sem inputs soltos', () => {
    expect(html).toContain('class="kit-linha"');
    expect(html).toContain('class="kit-linha-rotulo"');
    expect(html).toContain('class="kit-linha-ctl"');
    expect(html).toContain('select kit-lista');
    expect(html).toContain('input num');
    expect(html).not.toContain('type="number"');
    expect(html).not.toContain('fam-f');
  });

  it('mantém o título da seção e os rótulos sem quebra forçada', () => {
    expect(html).toContain('Caixaria base');
    expect(html).toContain('Rodapé');
    expect(html).toContain('Fundo');
  });
});

describe('css do painel lateral compacto', () => {
  const css = readFileSync(join(__dirname, 'familia.css'), 'utf8');
  const bloco = (sel: string): string => new RegExp(`${sel.replace(/[.\-:()>]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

  it('a linha do kit no painel usa rótulo de 46% (como a antiga .fam-row), não os 160 px do diálogo', () => {
    const b = bloco('.fam-dock .kit-linha');
    expect(b).toMatch(/grid-template-columns:\s*46%\s+minmax\(0,\s*1fr\)/);
    expect(b).toMatch(/margin-bottom:\s*0/);
  });

  it('número e lista preenchem a coluna do controle sem estourar', () => {
    expect(bloco('.fam-dock .kit-linha-ctl > .numwrap')).toMatch(/min-width:\s*0/);
    expect(bloco('.fam-dock .kit-linha-ctl > .numwrap > .input.num:not(.num-w)')).toMatch(/width:\s*auto/);
    expect(css).toMatch(/\.fam-dock \.kit-linha-ctl > \.select[^{]*\{[^}]*min-width:\s*0/);
  });

  it('o rótulo não quebra no meio da palavra', () => {
    const b = bloco('.fam-dock .kit-linha-rotulo');
    expect(b).toMatch(/overflow-wrap:\s*break-word/);
    expect(b).not.toMatch(/anywhere/);
  });
});
