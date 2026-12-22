import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  estatisticasCacheArmadura,
  gerarArmaduraEstrutural,
  isSlab,
  limparEstatisticasCacheArmadura,
  makeLevel,
  makeSlab,
  type Element,
  type Project,
  type Slab,
} from '@hestia/model';
import { detalharLaje } from './laje.ts';
import { marcasDeExibicao } from './marcas.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const };

function cenarioGrande(n = 400): Project {
  const p = createEmptyProject('detalhe-laje-fluidez');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    armadura: [
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
      { papel: 'malha', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 15, direcao: 'y' },
    ],
  };
  const elements: Record<string, Element> = {};
  for (let i = 0; i < n; i++) {
    const x = (i % 20) * 20;
    const y = Math.floor(i / 20) * 20;
    const boundary = [{ x, y }, { x: x + 4, y }, { x: x + 4, y: y + 3 }, { x, y: y + 3 }];
    elements[`l_${i}`] = {
      ...makeSlab({ id: `l_${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary, ...(i % 3 === 0 ? { direcaoArmadura: { modo: 'angulo' as const, graus: 90 } } : i % 3 === 1 ? { direcaoArmadura: { modo: 'angulo' as const, graus: 30 } } : {}) }),
      order: i + 1,
    } as Slab;
  }
  p.elements = elements;
  return p;
}

describe('fluidez do detalhamento da laje sem marca em projeto grande (400 lajes)', () => {
  it('gerar o detalhe de uma laje não recalcula a armadura das outras, reaproveita cache e fica no teto de tempo', () => {
    const p = cenarioGrande();
    const slabs = Object.values(p.elements).filter((e): e is Slab => isSlab(e));
    for (const s of slabs) gerarArmaduraEstrutural(p, s);
    limparEstatisticasCacheArmadura();

    const t0 = performance.now();
    const mapa = marcasDeExibicao(p);
    const marcasMs = performance.now() - t0;
    expect(mapa.get('l_0')).toBe('L1');
    expect(mapa.get('l_399')).toBe('L400');

    const t1 = performance.now();
    const detalhe = detalharLaje(p, 'l_0', OPC);
    const detalheMs = performance.now() - t1;
    expect(detalhe.marca).toBe('L1');
    const stats = estatisticasCacheArmadura();
    expect(stats.calculos).toBe(0);

    const t2 = performance.now();
    for (const id of ['l_1', 'l_2', 'l_250', 'l_399']) {
      const d = detalharLaje(p, id, OPC);
      expect(d.marca).not.toMatch(/^l_/);
      expect(d.desenhos.flatMap((x) => x.lista.labels.map((l) => l.text)).some((t) => t.includes(id))).toBe(false);
    }
    const outrosMs = performance.now() - t2;
    // Nenhuma armadura de outra laje foi recalculada para desenhar os quatro detalhes.
    expect(estatisticasCacheArmadura().calculos).toBe(0);
    expect(estatisticasCacheArmadura().acertos).toBeGreaterThanOrEqual(stats.acertos);
    expect(marcasMs).toBeLessThan(2000);
    expect(detalheMs).toBeLessThan(4000);
    expect(outrosMs).toBeLessThan(6000);
    // units-ok: diagnóstico de fluidez do detalhamento (ms)
    console.log(`[fluidez] detalhe-laje 400 sem marca: marcas ${marcasMs.toFixed(1)} ms, 1o detalhe ${detalheMs.toFixed(1)} ms, 4 detalhes ${outrosMs.toFixed(1)} ms, cálculos ${estatisticasCacheArmadura().calculos}`);
  }, 60_000);
});
