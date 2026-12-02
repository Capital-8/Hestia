// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ListaSuspensa } from './kit/ListaSuspensa.tsx';
import { SeletorEstavel, seletorIgual, type PropsNativo } from './SeletorEstavel.tsx';

const fonte = readFileSync(new URL('./ViewControlBar.tsx', import.meta.url), 'utf8');

describe('ViewControlBar: escala, detalhe, estilo e disciplina', () => {
  it('as listas da barra são ListaSuspensa (nenhum <select> nativo, que abria por cima do controle e escolhia sozinho)', () => {
    expect(fonte).not.toMatch(/<select[\s>]/);
    expect(fonte).not.toMatch(/<SeletorEstavel/);
    expect(fonte.match(/<ListaSuspensa/g)?.length).toBe(4);
  });

  it('nenhuma lista da barra tem `key` (foco ou valor não remonta o nó)', () => {
    const blocos = fonte.split('<ListaSuspensa').slice(1).map((b) => b.slice(0, b.indexOf('/>') > 0 ? b.indexOf('/>') : 400));
    for (const b of blocos) expect(b).not.toMatch(/\bkey=/);
  });

  it('o campo da barra não é <label> (um clique no rótulo não pode reabrir a lista)', () => {
    expect(fonte).not.toMatch(/<label className="vcb-field"/);
  });

  it('a escala fora da lista padrão ganha a opção própria e o gatilho mostra o valor atual', () => {
    const html = renderToStaticMarkup(createElement(ListaSuspensa, {
      className: 'vcb-select', value: '', ariaLabel: 'Escala', onChange: () => {},
      opcoes: [{ valor: '', rotulo: '1 : 75' }, { valor: '50', rotulo: '1 : 50' }],
    }));
    expect(html).toContain('aria-label="Escala"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('>1 : 75</span>');
    expect(html).not.toContain('role="listbox"');
  });
});

describe('seletorIgual: re-render do pai com props equivalentes não toca no <select>', () => {
  const base: PropsNativo = {
    className: 'select', value: '50', ariaLabel: 'Escala', onChange: () => {},
    opcoes: [{ valor: '50', rotulo: '1 : 50' }, { valor: '100', rotulo: '1 : 100' }],
  };
  it('opções reconstruídas com o mesmo conteúdo são iguais', () => {
    expect(seletorIgual(base, { ...base, opcoes: base.opcoes.map((o) => ({ ...o })) })).toBe(true);
  });
  it('valor, rótulo ou onChange diferente é diferença', () => {
    expect(seletorIgual(base, { ...base, value: '100' })).toBe(false);
    expect(seletorIgual(base, { ...base, opcoes: [{ valor: '50', rotulo: 'x' }, base.opcoes[1]!] })).toBe(false);
    expect(seletorIgual(base, { ...base, onChange: () => {} })).toBe(false);
    expect(seletorIgual(base, { ...base, ajustar: true })).toBe(false);
  });
  it('o select nativo leva o rótulo escolhido no title (texto completo quando corta com reticências)', () => {
    const html = renderToStaticMarkup(createElement(SeletorEstavel, { value: '100', onChange: () => {}, opcoes: base.opcoes }));
    expect(html).toContain('title="1 : 100"');
  });
});
