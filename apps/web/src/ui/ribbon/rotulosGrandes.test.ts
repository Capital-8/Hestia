import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ribbon = readFileSync(new URL('../../ribbon.css', import.meta.url), 'utf8');

function regra(seletor: string): string {
  const i = ribbon.indexOf(`${seletor} {`);
  if (i < 0) throw new Error(`regra não encontrada: ${seletor}`);
  return ribbon.slice(i, ribbon.indexOf('}', i));
}

/*
 * Botões grandes com rótulos longos em português ("Propriedades", "Propriedades de tipo") e nos demais idiomas: a
 * largura máxima precisa caber a palavra inteira; a quebra dentro da palavra continua só como emergência (a regra do
 * rótulo mantém overflow-wrap: anywhere, 2 linhas e o corte no botão).
 */
describe('rótulos grandes da faixa', () => {
  it('o botão grande comporta a palavra longa sem quebrar no meio', () => {
    expect(regra('.rb-large')).toContain('max-width: 112px');
    expect(regra('.rb-large')).toContain('overflow: hidden');
  });

  it('o botão dividido grande tem a mesma largura máxima', () => {
    expect(regra('.rb-split.large')).toContain('max-width: 112px');
  });

  it('o rótulo continua com a quebra de emergência e no máximo 2 linhas', () => {
    const r = regra('.rb-large .rb-lbl, .rb-split.large .rb-bottom .rb-lbl');
    expect(r).toContain('overflow-wrap: anywhere');
    expect(r).toContain('-webkit-line-clamp: 2');
    expect(r).toContain('max-width: 100%');
  });
});
