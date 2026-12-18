import { describe, expect, it } from 'vitest';
import { createEmptyProject, dadosPlacaDesenho, ambientePlaca, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { LARGURA_MINIMA_PLACA_PX, limiarZoomPlacaSimplificada } from './planPlacas.ts';
import { LIGHT, type FillOp } from './types.ts';

/*
 * Texto da placa na planta e na prancha: as letras saem como polígonos legíveis em papel pequeno; só a tela muito afastada simplifica
 * (e então é o retângulo na cor da placa, sem barra no meio). Prancha/PDF nunca simplifica.
 */

const familia = (): Familia => structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);

function comp(id: string, values: Record<string, string | number>, extra: Partial<Component> = {}): Component {
  return { id, kind: 'component', familyId: 'fam_inc_placa_saida', typeId: 'p300', levelId: 'lv_0', order: 0, x: 1, y: 2, z: 0, rotation: Math.PI / 2, mirrored: false, mark: id, values, ...extra };
}

function cena(...componentes: Component[]): Project {
  const p = createEmptyProject('placas');
  p.componentFamilies = { fam_inc_placa_saida: familia() };
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

const ops = (p: Project, opts: Parameters<typeof componentsPlanOps>[7] = {}) =>
  componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, opts);

const CLARO = '#ebe6b4';
const letras = (fills: FillOp[]): FillOp[] => fills.filter((f) => f.color === CLARO);

describe('texto da placa na planta: tela e prancha', () => {
  it('papel de 7,5 mm (1:100, tela normal): a placa só de texto leva as letras como polígonos na cor clara, com a placa girada pela parede', () => {
    for (const rot of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.7]) {
      const p = cena(comp('t1', { modo: 'texto', conteudo: 'saida_cima' }, { rotation: rot }));
      const r = ops(p, { escala: 100, zoom: 100 });
      // S, A, Í (+ acento), D, A: pelo menos 5 letras, cada uma com 2 ou mais polígonos de traço, além da seta
      expect(letras(r.fills).length, `rot ${rot}`).toBeGreaterThanOrEqual(10);
      expect(r.fills.length).toBeGreaterThan(20);
    }
  });

  it('o limiar de simplificação é de tela MUITO afastada: a largura de 24 px na tela é sempre o mesmo papel: abaixo de 40 px/m no 1:100 e o dobro no 1:50 (placa menor no modelo)', () => {
    const d = dadosPlacaDesenho(familia(), ambientePlaca(familia(), 'p300', { modo: 'texto' } as never), 'pt')!;
    const a100 = limiarZoomPlacaSimplificada(d, 100);
    const a50 = limiarZoomPlacaSimplificada(d, 50);
    expect(a100).toBeCloseTo(LARGURA_MINIMA_PLACA_PX / 0.75, 6);
    expect(a100).toBeLessThan(40);
    expect(a50).toBeCloseTo(2 * a100, 6);
  });

  it('acima do limiar as letras aparecem; abaixo vira só o retângulo na cor da placa (sem letras, sem barra); a prancha nunca simplifica', () => {
    const p = cena(comp('t1', { modo: 'figura_texto', texto2: 'EXIT' }));
    const d = dadosPlacaDesenho(familia(), ambientePlaca(familia(), 'p300', { modo: 'figura_texto' } as never), 'pt')!;
    const limiar = limiarZoomPlacaSimplificada(d, 100);
    const perto = ops(p, { escala: 100, zoom: limiar * 1.2 });
    expect(letras(perto.fills).length).toBeGreaterThan(10);
    const longe = ops(p, { escala: 100, zoom: limiar * 0.8 });
    expect(letras(longe.fills)).toHaveLength(0);
    expect(longe.fills).toHaveLength(1);
    expect(longe.fills[0]!.color).toBe('#0b6b3c');
    expect(longe.labels).toHaveLength(0);
    // a prancha/PDF (placaCompleta) segue completa mesmo com a vista em zoom pequeno
    const prancha = ops(p, { escala: 100, zoom: limiar * 0.2, placaCompleta: true } as never);
    expect(letras(prancha.fills).length).toBeGreaterThan(10);
  });

  it('segunda linha e texto longo continuam como polígonos de letras na tela e na prancha', () => {
    const p = cena(comp('t2', { modo: 'texto', conteudo: 'abrigo_hidrante', texto: 'ABRIGO DE HIDRANTE', texto2: 'HYDRANT CABINET' }));
    const r = ops(p, { escala: 100, zoom: 150 });
    // 14 letras da principal + 14 da segunda, cada letra com pelo menos um polígono
    expect(letras(r.fills).length).toBeGreaterThanOrEqual(28);
    // todas as letras ficam dentro da caixa da placa
    const fundo = r.fills.find((f) => f.color !== CLARO && f.polygons[0]![0]!.length === 4)!;
    const pts = fundo.polygons.flat(2);
    const [x0, x1] = [Math.min(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.x))];
    const [y0, y1] = [Math.min(...pts.map((q) => q.y)), Math.max(...pts.map((q) => q.y))];
    for (const f of letras(r.fills)) for (const q of f.polygons.flat(2)) {
      expect(q.x).toBeGreaterThanOrEqual(x0 - 1e-9); expect(q.x).toBeLessThanOrEqual(x1 + 1e-9);
      expect(q.y).toBeGreaterThanOrEqual(y0 - 1e-9); expect(q.y).toBeLessThanOrEqual(y1 + 1e-9);
    }
  });
});
