import { describe, expect, it } from 'vitest';
import { assinarProjetoDoRender, soMudouORender } from './sessaoViewTipos.ts';

describe('soMudouORender', () => {
  const paredes = [{ id: 'p1' }];
  const base = { name: 'Casa', elements: paredes, render: { atmosphere: { timeOfDay: 12 } } };

  it('só o bloco render mudou: não remonta a cena', () => {
    const depois = { ...base, render: { atmosphere: { timeOfDay: 13 } } };
    expect(soMudouORender(base, depois)).toBe(true);
  });

  it('geometria mudou: remonta', () => {
    const depois = { ...base, elements: [...paredes, { id: 'p2' }] };
    expect(soMudouORender(base, depois)).toBe(false);
  });

  it('chave nova fora do render: remonta', () => {
    expect(soMudouORender(base, { ...base, localizacao: { lat: -23.5 } })).toBe(false);
  });

  it('sem versão anterior: remonta; mesma referência: só settings', () => {
    expect(soMudouORender(null, base)).toBe(false);
    expect(soMudouORender(base, base)).toBe(true);
  });
});

describe('assinarProjetoDoRender', () => {
  it('settings vão sem remontar; geometria remonta', () => {
    let ouvinte = (): void => undefined;
    let projeto: object = { elements: [1], render: { a: 1 } };
    const chamadas: string[] = [];
    const parar = assinarProjetoDoRender(
      { subscribe: (l) => ((ouvinte = l), () => undefined) },
      () => projeto,
      () => chamadas.push('cena'),
      () => chamadas.push('settings'),
    );
    projeto = { ...projeto, render: { a: 2 } };
    ouvinte();
    projeto = { ...projeto, elements: [1, 2] };
    ouvinte();
    expect(chamadas).toEqual(['settings', 'cena']);
    parar();
  });
});
