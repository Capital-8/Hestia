import { criarFamiliaCaixaria, desenharPortaNaFachada, retanguloFinalDaFrente } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { pontoComSnap, retanguloDoArrasto } from './fachadaDesenho.ts';
import { contextoDaFachada, opcoesDaPorta, retanguloDaPortaNoGesto } from './fachadaGestoNucleo.ts';

// Armário 800 × 720: frente de 0 a 800 e de 0 a 720.
const g = { xs: [0, 800], zs: [0, 720] };
const SEM_TECLAS = { altKey: false, shiftKey: false };

describe('D12: desenhar porta dá o mesmo tamanho começando dentro ou fora da frente', () => {
  it('arrasto começando ~20 mm dentro gruda na borda externa, como o que começa fora', () => {
    const dentro = retanguloDoArrasto({ xMm: 20, zMm: 20 }, { xMm: 780, zMm: 700 }, g);
    const fora = retanguloDoArrasto({ xMm: -20, zMm: -20 }, { xMm: 820, zMm: 740 }, g);
    expect(dentro).toEqual({ x0: 0, x1: 800, z0: 0, z1: 720 });
    expect(fora).toEqual(dentro);
  });

  it('o ponto de início normalizado é a borda da frente (mesmo canto nos dois sentidos)', () => {
    expect(pontoComSnap({ xMm: 20, zMm: 20 }, g)).toMatchObject({ xMm: 0, zMm: 0, origemX: 'borda', origemZ: 'borda' });
    expect(pontoComSnap({ xMm: 780, zMm: 700 }, g)).toMatchObject({ xMm: 800, zMm: 720, origemX: 'borda', origemZ: 'borda' });
  });

  it('porta desenhada começando dentro ou fora fica com a mesma sobreposição sobreposta: 796 × 716', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    const c = contextoDaFachada(f, {})!;
    const rDentro = retanguloDaPortaNoGesto(c, { xMm: 20, zMm: 20 }, { xMm: 780, zMm: 700 }, SEM_TECLAS, opcoesDaPorta({ folhasDesenho: 1, ladoDesenho: 'esquerda', sobreposicaoDesenho: null, folgaDesenho: null }));
    const rFora = retanguloDaPortaNoGesto(c, { xMm: -20, zMm: -20 }, { xMm: 820, zMm: 740 }, SEM_TECLAS, opcoesDaPorta({ folhasDesenho: 1, ladoDesenho: 'esquerda', sobreposicaoDesenho: null, folgaDesenho: null }));
    expect(rDentro).toEqual(rFora);
    expect(rDentro.erro).toBeNull();
    expect(rDentro.ret).toEqual({ x0: 0, x1: 800, z0: 0, z1: 720 });

    const r = desenharPortaNaFachada(f.caixaria!, rDentro.ret, { folhas: 1 }, { L: 800, A: 720, esp: 18 });
    expect(r.erro).toBeNull();
    const frente = f.caixaria!.frentes!.frentes.find((x) => x.id === r.id)!;
    expect(retanguloFinalDaFrente(f.caixaria!, frente, { L: 800, A: 720, esp: 18 })).toEqual({ x0: 2, x1: 798, z0: 2, z1: 718 });
  });

  it('arrasto no meio da frente continua no meio; Alt e Shift mantêm o valor pedido', () => {
    expect(retanguloDoArrasto({ xMm: 100, zMm: 100 }, { xMm: 700, zMm: 600 }, g)).toEqual({ x0: 100, x1: 700, z0: 100, z1: 600 });
    expect(pontoComSnap({ xMm: 20, zMm: 20 }, g, { snap: false, fino: false })).toMatchObject({ xMm: 20, zMm: 20, origemX: 'livre', origemZ: 'livre' });
    expect(pontoComSnap({ xMm: 20, zMm: 20 }, g, { snap: true, fino: true })).toMatchObject({ xMm: 20, zMm: 20, origemX: 'grade', origemZ: 'grade' });
  });
});
