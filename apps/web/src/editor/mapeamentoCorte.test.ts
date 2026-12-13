import { describe, expect, it } from 'vitest';
import type { Viewport } from '@hestia/render';
import { modeloParaTela, planoDaVistaDeCorte, plantaParaT, telaParaModelo, telaParaPlanta } from './mapeamentoCorte.ts';

const viewport: Viewport = { cx: 5, cy: 2, zoom: 50, width: 1000, height: 700 };

describe('mapeamento tela <-> modelo no corte e na elevação', () => {
  it('o centro da tela é o centro da vista e o y da tela cresce para baixo', () => {
    expect(telaParaModelo(viewport, { x: 500, y: 350 })).toEqual({ t: 5, z: 2 });
    expect(telaParaModelo(viewport, { x: 550, y: 300 })).toEqual({ t: 6, z: 3 });
    expect(modeloParaTela(viewport, { t: 6, z: 3 })).toEqual({ x: 550, y: 300 });
  });

  it('a volta tela -> modelo -> tela é a identidade', () => {
    for (const tela of [{ x: 0, y: 0 }, { x: 123, y: 456 }, { x: 999, y: 701 }]) {
      const ponto = telaParaModelo(viewport, tela);
      const volta = modeloParaTela(viewport, ponto);
      expect(volta.x).toBeCloseTo(tela.x, 9);
      expect(volta.y).toBeCloseTo(tela.y, 9);
    }
  });

  it('corte horizontal: o t da tela vira x da planta; na elevação vira y', () => {
    const corte = { a: { x: 0, y: 2 }, b: { x: 10, y: 2 } };
    expect(planoDaVistaDeCorte(corte)!.u).toEqual({ x: 1, y: 0 });
    expect(telaParaPlanta(corte, viewport, { x: 550, y: 300 })).toEqual({ x: 6, y: 2 });
    expect(plantaParaT(corte, { x: 6, y: 5 })).toBeCloseTo(6, 9);

    const elevacao = { a: { x: -4, y: 0 }, b: { x: -4, y: 12 } };
    expect(planoDaVistaDeCorte(elevacao)!.u.x).toBeCloseTo(0, 12);
    const p = telaParaPlanta(elevacao, viewport, { x: 500, y: 300 });
    expect(p!.x).toBeCloseTo(-4, 12);
    expect(p!.y).toBeCloseTo(5, 12);
    expect(plantaParaT(elevacao, { x: 2, y: 3 })).toBeCloseTo(3, 12);
  });

  it('linha degenerada não tem plano nem ponto de planta', () => {
    const linha = { a: { x: 1, y: 1 }, b: { x: 1, y: 1 } };
    expect(planoDaVistaDeCorte(linha)).toBeNull();
    expect(telaParaPlanta(linha, viewport, { x: 500, y: 350 })).toBeNull();
    expect(plantaParaT(linha, { x: 1, y: 1 })).toBeNull();
  });
});
