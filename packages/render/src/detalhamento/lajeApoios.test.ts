import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasCacheArmadura,
  isSlab,
  limparEstatisticasCacheArmadura,
  makeBeam,
  makeColumn,
  makeLevel,
  makeSlab,
  type Element,
  type Project,
} from '@hestia/model';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';
import { detalharLaje } from './laje.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const };

function projeto(): Project {
  const p = createEmptyProject('apoios-laje');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    armadura: [
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
      { papel: 'malha', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 15, direcao: 'y' },
    ],
  };
  p.columnTypes!['ct_conc_30x30'] = { ...p.columnTypes!['ct_conc_30x30']!, id: 'ct_conc_30x30', width: 0.3, depth: 0.3 };
  const add = (e: object, order: number): void => {
    const el = e as Element;
    p.elements[el.id] = { ...el, order } as Element;
  };
  add(
    makeSlab({
      id: 'L-1',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
      marca: 'L1',
    }),
    1,
  );
  add(makeBeam({ id: 'V-B01', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 3 }, b: { x: 4, y: 3 }, marca: 'V-B01' }), 2);
  add(makeBeam({ id: 'V-LONGE', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 3.5 }, b: { x: 4, y: 3.5 }, marca: 'V-LONGE' }), 3);
  add(makeColumn({ id: 'P-C01', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 0, y: 3 }, marca: 'P-C01' }), 4);
  add(makeColumn({ id: 'P-LONGE', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 2, y: 3.4 }, marca: 'P-LONGE' }), 5);
  return p;
}

const labels = (d: { desenhos: readonly { lista: { labels: readonly { text: string }[] } }[] }): string[] =>
  d.desenhos.flatMap((x) => x.lista.labels.map((l) => l.text));

describe('apoios na planta de armação da laje', () => {
  it('viga e pilar encostados aparecem com nome e seção; viga e pilar afastados não são desenhados como apoio', () => {
    const p = projeto();
    const nivel = detalharArmacaoDoNivel(p, 'lv_0', OPC);
    const textosNivel = labels(nivel);
    expect(textosNivel).toContain('V-B01 15x40');
    expect(textosNivel).toContain('P-C01 30x30');
    expect(textosNivel.some((t) => t.includes('V-LONGE'))).toBe(false);
    expect(textosNivel.some((t) => t.includes('P-LONGE'))).toBe(false);

    const laje = detalharLaje(p, 'L-1', OPC);
    const textosLaje = laje.desenhos.filter((d) => /^planta-(positiva|negativa)-/.test(d.id)).flatMap((d) => d.lista.labels.map((l) => l.text));
    expect(textosLaje).toContain('V-B01 15x40');
    expect(textosLaje).toContain('P-C01 30x30');
    expect(textosLaje.some((t) => t.includes('V-LONGE'))).toBe(false);
    expect(textosLaje.some((t) => t.includes('P-LONGE'))).toBe(false);
  });

  it('a folga de até 5 cm encosta; acima de 5 cm não é apoio', () => {
    const p = projeto();
    const add = (e: object, order: number): void => {
      const el = e as Element;
      p.elements[el.id] = { ...el, order } as Element;
    };
    add(makeBeam({ id: 'V-5CM', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 3.12 }, b: { x: 4, y: 3.12 }, marca: 'V-5CM' }), 6);
    add(makeBeam({ id: 'V-6CM', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 3.13 }, b: { x: 4, y: 3.13 }, marca: 'V-6CM' }), 7);
    const textos = labels(detalharArmacaoDoNivel(p, 'lv_0', OPC));
    expect(textos).toContain('V-5CM 15x40');
    expect(textos.some((t) => t.includes('V-6CM'))).toBe(false);
  });

  it('peça que passa da janela é recortada com indicação de ruptura', () => {
    const p = projeto();
    const el = p.elements['V-B01'] as never as { a: { x: number; y: number }; b: { x: number; y: number } };
    p.elements['V-B01'] = { ...p.elements['V-B01']!, a: { x: -5, y: 3 }, b: { x: 9, y: 3 } } as Element;
    void el;
    const nivel = detalharArmacaoDoNivel(p, 'lv_0', OPC);
    const textos = labels(nivel);
    expect(textos).toContain('V-B01 15x40');
    // A janela da folha é a laje com 0,6 m de margem: nada do apoio passa disso.
    // A tabela de ferros do pavimento é um desenho à parte, sem concreto: a janela vale para todas as plantas.
    const plantas = nivel.desenhos.filter((d) => !d.id.startsWith('nivel-tabela-ferros'));
    expect(plantas.length).toBeGreaterThan(0);
    for (const d of nivel.desenhos) if (!plantas.includes(d)) expect(d.lista.strokes.filter((x) => x.role === 'contorno-concreto')).toEqual([]);
    for (const d of plantas) {
      for (const s of d.lista.strokes.filter((x) => x.role === 'contorno-concreto')) {
        for (const q of s.pts) {
          expect(q.x).toBeGreaterThanOrEqual(-0.65);
          expect(q.x).toBeLessThanOrEqual(4.65);
          expect(q.y).toBeLessThanOrEqual(3.65);
        }
      }
      const quebras = d.lista.strokes.filter((s) => s.role === 'contorno-concreto' && s.pts.length === 6 && !s.closed);
      expect(quebras.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('no modelo de exemplo o passeio L-ACESSO fica como no arquitetônico e a planta não inventa apoio onde a viga não chega', () => {
    const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
    const project = (bruto.project ?? bruto) as Project;
    const laje = project.elements['L-ACESSO'];
    // A borda norte para em y = 5,9; a viga baldrame está no eixo y = 6,2 e não encosta no passeio.
    expect(laje && isSlab(laje) ? Math.max(...laje.boundary.map((q) => q.y)) : 0).toBe(5.9);
    const textos = labels(detalharArmacaoDoNivel(project, 'lv_0', OPC));
    expect(textos.length).toBeGreaterThan(0);
    expect(textos.filter((t) => /^[VP]\d+ \d+x\d+$/.test(t))).toEqual([]);
  });
});

describe('fluidez dos apoios na planta em cenário grande', () => {
  function cenarioGrande(n = 200): { store: ProjectStore; ids: string[] } {
    const p = createEmptyProject('apoios-fluidez');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    p.slabTypes.ls_mac12 = {
      ...p.slabTypes.ls_mac12!,
      estrutural: true,
      armadura: [
        { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
        { papel: 'malha', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 15, direcao: 'y' },
      ],
    };
    const ids: string[] = [];
    let ordem = 1;
    for (let i = 0; i < n; i++) {
      const x = (i % 20) * 60;
      const y = Math.floor(i / 20) * 60;
      const id = `l_${i}`;
      ids.push(id);
      p.elements[id] = { ...makeSlab({ id, typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x, y }, { x: x + 4, y }, { x: x + 4, y: y + 3 }, { x, y: y + 3 }], marca: `L${i + 1}` }), order: ordem++ } as Element;
      p.elements[`v_${i}`] = { ...makeBeam({ id: `v_${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x, y: y + 3 }, b: { x: x + 4, y: y + 3 }, marca: `V${i + 1}` }), order: ordem++ } as Element;
      p.elements[`c_${i}`] = { ...makeColumn({ id: `c_${i}`, typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x, y: y + 3 }, marca: `P${i + 1}` }), order: ordem++ } as Element;
    }
    return { store: new ProjectStore(p), ids };
  }

  it('segunda passada reaproveita cache dos 200 detalhes; mover uma viga refaz só as lajes vizinhas', () => {
    const { store, ids } = cenarioGrande();
    const primeira = ids.map((id) => detalharLaje(store.project, id, OPC));
    expect(labels(primeira[0]!)).toEqual(expect.arrayContaining(['V1 15x40', 'P1 30x30']));
    limparEstatisticasCacheArmadura();
    const t0 = performance.now();
    const segunda = ids.map((id) => detalharLaje(store.project, id, OPC));
    const ms = performance.now() - t0;
    for (let i = 0; i < ids.length; i++) expect(segunda[i]).toBe(primeira[i]);
    expect(estatisticasCacheArmadura().calculos).toBe(0);

    const antes = ids.map((id) => detalharLaje(store.project, id, OPC));
    const t1 = performance.now();
    store.exec({ type: 'transform', ids: ['v_0'], transform: { kind: 'translate', d: { x: 0, y: 10 } } });
    const depois = ids.map((id) => detalharLaje(store.project, id, OPC));
    const msMov = performance.now() - t1;
    const mudou = ids.filter((_, i) => depois[i] !== antes[i]);
    expect(mudou).toEqual(['l_0']);
    expect(labels(depois[0]!)).not.toContain('V1 15x40');
    expect(estatisticasCacheArmadura().calculos).toBe(0);
    console.log(`[fluidez apoios] 200 lajes: 2a passada ${ms.toFixed(1)} ms; mover 1 viga ${msMov.toFixed(1)} ms; recálculos de armadura 0`);
    expect(ms).toBeLessThan(2000);
    expect(msMov).toBeLessThan(2000);
  }, 60_000);
});
