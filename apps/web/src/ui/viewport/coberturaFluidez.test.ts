import { casaDeTresComodos, comComponentes, componenteDeTeste, familiaExtintorTeste, familiaHidranteTeste } from '@hestia/engine';
import type { Component } from '@hestia/model';
import { describe, expect, it, vi } from 'vitest';

const espiao = vi.hoisted(() => ({ extintores: 0, hidrantes: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    coberturaDeExtintores: (...a: Parameters<typeof m.coberturaDeExtintores>) => {
      espiao.extintores++;
      return m.coberturaDeExtintores(...a);
    },
    coberturaDeHidrantes: (...a: Parameters<typeof m.coberturaDeHidrantes>) => {
      espiao.hidrantes++;
      return m.coberturaDeHidrantes(...a);
    },
  };
});

import { COBERTURAS_PREVENTIVO } from '../preventivo/coberturasPreventivo.ts';
import { previasDeExtintores } from './coberturaExtintores.ts';
import { previasDeHidrantes } from './coberturaHidrantes.ts';

/* Fluidez da cobertura restaurada: 300 componentes no nível; redesenhar/pan/zoom reaproveita o cache e só o pedido é calculado. */

function cenarioGrande() {
  const s = casaDeTresComodos({
    familias: [familiaExtintorTeste('fam_inc_extintor_pqs'), familiaHidranteTeste('fam_inc_hidrante_abrigo')],
  });
  const componentes = Array.from({ length: 300 }, (_, i) => {
    const extintor = i % 2 === 0;
    return componenteDeTeste(
      `c${i}`,
      extintor ? 'fam_inc_extintor_pqs' : 'fam_inc_hidrante_abrigo',
      1 + (i % 8) * 0.9,
      1 + (Math.floor(i / 8) % 6) * 0.9,
    );
  });
  return comComponentes(s, componentes);
}

describe('fluidez da cobertura do preventivo em cenário grande', () => {
  it('redesenhar, pan/zoom e alternar não recalculam a grade; mover/inserir um recalcula só a cobertura pedida uma vez', () => {
    const p = cenarioGrande();
    espiao.extintores = 0;
    espiao.hidrantes = 0;
    const t0 = performance.now();

    const extintores = previasDeExtintores(p, 'lv_0');
    expect(extintores.previas.length).toBeGreaterThan(0);
    expect(espiao.extintores).toBe(1);
    expect(espiao.hidrantes).toBe(0);

    // Redesenhar, passar o mouse, pan e zoom: mesma prévia, sem refazer o cálculo nem a outra cobertura.
    for (let k = 0; k < 50; k++) expect(previasDeExtintores(p, 'lv_0')).toBe(extintores);
    expect(espiao.extintores).toBe(1);
    expect(espiao.hidrantes).toBe(0);

    const hidrantes = previasDeHidrantes(p, 'lv_0');
    expect(hidrantes.previas.length).toBeGreaterThan(0);
    expect(espiao.hidrantes).toBe(1);
    expect(espiao.extintores).toBe(1);
    for (let k = 0; k < 50; k++) expect(previasDeHidrantes(p, 'lv_0')).toBe(hidrantes);
    expect(espiao.hidrantes).toBe(1);

    // Botão de mostrar cobertura: só calcula a cobertura pedida.
    espiao.extintores = 0;
    espiao.hidrantes = 0;
    const p2 = { ...p, elements: { ...p.elements, c0: { ...(p.elements.c0 as Component), x: 2.2, y: 2.2 } } };
    const outra = COBERTURAS_PREVENTIVO.extintores(p2, 'lv_0');
    expect(outra.previas.length).toBeGreaterThan(0);
    expect(espiao.extintores).toBe(1);
    expect(espiao.hidrantes).toBe(0);
    expect(previasDeExtintores(p2, 'lv_0')).toBe(outra);
    expect(espiao.extintores).toBe(1);

    expect(performance.now() - t0).toBeLessThan(5000);
  }, 60_000);
});
