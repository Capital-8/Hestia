// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SeletorEstavel, seletorIgual, type PropsNativo } from './SeletorEstavel.tsx';

const fonte = readFileSync(new URL('./ViewControlBar.tsx', import.meta.url), 'utf8');

describe('ViewControlBar: escala e disciplina', () => {
  it('as listas da barra são SeletorEstavel (nenhum <select> cru, que o React reescreve a cada render)', () => {
    expect(fonte).not.toMatch(/<select[\s>]/);
    expect(fonte.match(/<SeletorEstavel/g)?.length).toBe(4);
  });

  it('nenhuma lista da barra tem `key` (foco ou valor não remonta o nó)', () => {
    const blocos = fonte.split('<SeletorEstavel').slice(1).map((b) => b.slice(0, b.indexOf('/>') > 0 ? b.indexOf('/>') : 400));
    for (const b of blocos) expect(b).not.toMatch(/\bkey=/);
  });

  it('a escala fora da lista padrão ganha a opção própria e continua marcada', () => {
    const html = renderToStaticMarkup(createElement(SeletorEstavel, {
      className: 'vcb-select', value: '', ariaLabel: 'Escala', onChange: () => {},
      opcoes: [{ valor: '', rotulo: '1 : 75' }, { valor: '50', rotulo: '1 : 50' }],
    }));
    expect(html).toContain('<option value="" selected="">1 : 75</option>');
    expect(html).toContain('aria-label="Escala"');
  });
});

describe('seletorIgual: re-render do pai com props equivalentes não toca no <select>', () => {
  const base: PropsNativo = {
    className: 'vcb-select', value: '50', ariaLabel: 'Escala', onChange: () => {},
    opcoes: [{ valor: '50', rotulo: '1 : 50' }, { valor: '100', rotulo: '1 : 100' }],
  };
  it('opções reconstruídas com o mesmo conteúdo são iguais', () => {
    expect(seletorIgual(base, { ...base, opcoes: base.opcoes.map((o) => ({ ...o })) })).toBe(true);
  });
  it('valor, rótulo ou onChange diferente é diferença', () => {
    expect(seletorIgual(base, { ...base, value: '100' })).toBe(false);
    expect(seletorIgual(base, { ...base, opcoes: [{ valor: '50', rotulo: 'x' }, base.opcoes[1]!] })).toBe(false);
    expect(seletorIgual(base, { ...base, onChange: () => {} })).toBe(false);
  });
});
