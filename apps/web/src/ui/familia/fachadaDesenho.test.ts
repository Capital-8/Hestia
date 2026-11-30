import { describe, expect, it } from 'vitest';
import { corteSobPonteiro, cotaDoCorte, cotasDoRetangulo, foiClique, pontoComSnap, retanguloDoArrasto } from './fachadaDesenho.ts';

// Estante 800 × 2100: faces das prateleiras em z 347/365, 694/712...; divisória central do armário em x 391/409.
const g = { xs: [0, 391, 409, 800], zs: [0, 347, 365, 694, 712, 2100] };

describe('desenhar na fachada: snap do ponteiro', () => {
  it('gruda na face da prateleira (351 → 347), na borda (3 → 0) e vai para a grade de 10 mm (503 → 500)', () => {
    expect(pontoComSnap({ xMm: 3, zMm: 351 }, g)).toMatchObject({ xMm: 0, zMm: 347, origemX: 'borda', origemZ: 'linha' });
    expect(pontoComSnap({ xMm: 203, zMm: 503 }, g)).toMatchObject({ xMm: 200, zMm: 500, origemX: 'grade', origemZ: 'grade' });
  });
  it('Alt desliga o snap e Shift usa 1 mm', () => {
    expect(pontoComSnap({ xMm: 203.46, zMm: 503.04 }, g, { snap: false, fino: false })).toMatchObject({ xMm: 203.5, zMm: 503 });
    expect(pontoComSnap({ xMm: 203.46, zMm: 503.04 }, g, { snap: true, fino: true })).toMatchObject({ xMm: 203, zMm: 503 });
  });
  it('retângulo do arraste normaliza os cantos (arrastar de cima para baixo e da direita para a esquerda)', () => {
    expect(retanguloDoArrasto({ xMm: 603, zMm: 1197 }, { xMm: 198, zMm: 99 }, g)).toEqual({ x0: 200, x1: 600, z0: 100, z1: 1200 });
  });
});

describe('cotas', () => {
  it('retângulo: largura, altura e distâncias das bordas', () => {
    expect(cotasDoRetangulo({ x0: 200, x1: 600, z0: 100, z1: 1200 }, g)).toEqual({
      larguraMm: 400, alturaMm: 1100, daEsquerdaMm: 200, daBaseMm: 100, doTopoMm: 900, daDireitaMm: 200,
    });
  });
  it('corte: posição e distância até as linhas vizinhas', () => {
    expect(cotaDoCorte('z', 500, g)).toEqual({ posMm: 500, antesMm: 135, depoisMm: 194 });
    expect(cotaDoCorte('x', 100, g)).toEqual({ posMm: 100, antesMm: 100, depoisMm: 291 });
  });
  it('corte sob o ponteiro (tolerância de 15 mm) e clique sem arraste', () => {
    const cortes = [{ id: 'a', posMm: 1000 }, { id: 'b', posMm: 1500 }];
    expect(corteSobPonteiro(cortes, 1008)?.id).toBe('a');
    expect(corteSobPonteiro(cortes, 1100)).toBeNull();
    expect(foiClique({ x: 10, y: 10 }, { x: 12, y: 12 })).toBe(true);
    expect(foiClique({ x: 10, y: 10 }, { x: 30, y: 10 })).toBe(false);
  });
});
