import { describe, expect, it } from 'vitest';
import { assinarProjetoDoRender, mensagemDeFalhaDeCaptura, soMudouORender } from './sessaoViewTipos.ts';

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

describe('mensagemDeFalhaDeCaptura', () => {
  it('mapeia timeout, out_of_memory e gpu_lost para mensagens claras', () => {
    const tMsg = mensagemDeFalhaDeCaptura({ scope: 'job', code: 'timeout', message: 'raw', retryable: true });
    const oomMsg = mensagemDeFalhaDeCaptura({ scope: 'job', code: 'out_of_memory', message: 'raw', retryable: true });
    const gpuMsg = mensagemDeFalhaDeCaptura({ scope: 'job', code: 'gpu_lost', message: 'raw', retryable: false });
    expect(tMsg).not.toContain('raw');
    expect(oomMsg).not.toContain('raw');
    expect(gpuMsg).not.toContain('raw');
    expect(tMsg).not.toBe(oomMsg);
    expect(oomMsg).not.toBe(gpuMsg);
  });
});
