import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  estatisticasCacheArmadura,
  gerarArmaduraEstrutural,
  isSlab,
  limparEstatisticasCacheArmadura,
  makeLevel,
  makeSlab,
  ProjectStore,
  type ArmaduraDef,
  type Element,
  type Project,
  type Slab,
} from '@hestia/model';
import { detalharLaje } from './laje.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const RECT = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
const chamadasDe = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text).filter((t) => /^N\d+ ø/.test(t));
const corte = (p: Project, id: string, nome: string): DesenhoDetalhe => detalharLaje(p, id, PT).desenhos.find((d) => d.id === nome)!;

function projeto(): Project {
  const p = createEmptyProject('corte da laje');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  return p;
}

function tipo(p: Project, id: string, armadura: ArmaduraDef[]): void {
  p.slabTypes[id] = { ...p.slabTypes.ls_mac12!, id, name: id, estrutural: true, armadura };
}

function laje(p: Project, id: string, typeId: string, boundary: { x: number; y: number }[], marca: string, order: number): void {
  p.elements[id] = { ...makeSlab({ id, typeId, levelId: 'lv_0', boundary, marca }), order } as Element;
}

const POSITIVA: ArmaduraDef[] = [
  { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 },
  { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
];
const POSITIVA_4X3: ArmaduraDef[] = [
  ...POSITIVA,
  { papel: 'malha', face: 'superior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 },
  { papel: 'malha', face: 'superior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
];

describe('corte da laje: a linha escolhida e só as barras que passam nela', () => {
  it('dois panos com armaduras diferentes: o corte de um não chama posição do outro', () => {
    const p = projeto();
    tipo(p, 'ls_a', [
      { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 },
      { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 15 },
    ]);
    tipo(p, 'ls_b', [
      { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 12.5, espacamentoCm: 15 },
      { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 10, espacamentoCm: 20 },
    ]);
    laje(p, 'l_a', 'ls_a', RECT, 'L1', 1);
    laje(p, 'l_b', 'ls_b', [{ x: 4.5, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 2.5 }, { x: 4.5, y: 2.5 }], 'L2', 2);

    for (const c of ['corte-A', 'corte-B'] as const) {
      const a = chamadasDe(corte(p, 'l_a', c));
      const b = chamadasDe(corte(p, 'l_b', c));
      expect(a.length, `L1 ${c}`).toBeGreaterThan(0);
      expect(b.length, `L2 ${c}`).toBeGreaterThan(0);
      expect(a.some((t) => t.includes('ø12,5') || t.includes('ø10,0')), `L1 ${c}`).toBe(false);
      expect(b.some((t) => t.includes('ø6,3') || t.includes('ø8,0')), `L2 ${c}`).toBe(false);
      expect(a.some((t) => t.includes('ø8,0')), `L1 ${c} x`).toBe(true);
      expect(a.some((t) => t.includes('ø6,3')), `L1 ${c} y`).toBe(true);
      expect(b.some((t) => t.includes('ø12,5')), `L2 ${c} x`).toBe(true);
      expect(b.some((t) => t.includes('ø10,0')), `L2 ${c} y`).toBe(true);
      expect(a.some((t) => b.includes(t)), `cruzou ${c}`).toBe(false);
    }
  });

  it('barra negativa só no pano de apoio não aparece no corte do pano longe dele', () => {
    const p = projeto();
    tipo(p, 'ls_pos', POSITIVA);
    tipo(p, 'ls_neg', [
      { papel: 'malha', face: 'superior', direcao: 'x', bitolaMm: 12.5, espacamentoCm: 15 },
      { papel: 'malha', face: 'superior', direcao: 'y', bitolaMm: 10, espacamentoCm: 15 },
    ]);
    laje(p, 'l_pos', 'ls_pos', RECT, 'L1', 1);
    laje(p, 'l_neg', 'ls_neg', [{ x: 4.2, y: 0 }, { x: 4.6, y: 0 }, { x: 4.6, y: 3 }, { x: 4.2, y: 3 }], 'L2', 2);
    for (const c of ['corte-A', 'corte-B'] as const) {
      const calls = chamadasDe(corte(p, 'l_pos', c));
      expect(calls.length, c).toBeGreaterThan(0);
      expect(calls.some((t) => t.includes('(sup.')), c).toBe(false);
      expect(calls.some((t) => t.includes('ø12,5') || t.includes('ø10,0')), c).toBe(false);
    }
    const doApoio = chamadasDe(corte(p, 'l_neg', 'corte-A'));
    expect(doApoio.some((t) => t.includes('(sup.'))).toBe(true);
  });

  it('planta marca A e B, corte tem a largura da linha, chamadas e líderes únicos, sem risco solto', () => {
    const p = projeto();
    tipo(p, 'ls_mac12', POSITIVA_4X3);
    laje(p, 'l', 'ls_mac12', RECT, 'L1', 1);
    const d = detalharLaje(p, 'l', PT);
    for (const planta of d.desenhos.filter((x) => x.id.startsWith('planta-'))) {
      const rotulos = planta.lista.labels.map((l) => l.text);
      expect(rotulos.filter((t) => t === 'A'), planta.id).toHaveLength(2);
      expect(rotulos.filter((t) => t === 'B'), planta.id).toHaveLength(2);
      expect(planta.lista.strokes.some((s) => s.role === 'simbolo-corte'), planta.id).toBe(true);
    }
    for (const [id, largura] of [['corte-A', 4], ['corte-B', 3]] as const) {
      const c = d.desenhos.find((x) => x.id === id)!;
      const concretos = c.lista.fills.filter((f) => (f.polygons[0]?.[0]?.length ?? 0) === 4);
      expect(concretos.length).toBeGreaterThan(0);
      const xs = concretos.flatMap((f) => f.polygons[0]![0]!.map((q) => q.x));
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(largura, 6);
      const chamadas = chamadasDe(c);
      expect(chamadas).toHaveLength(4);
      expect(new Set(chamadas).size).toBe(4);
      const lideres = c.lista.strokes.filter((s) => s.role === 'lider');
      expect(lideres).toHaveLength(4);
      const inicios = lideres.map((s) => `${s.pts[0]!.x.toFixed(5)}|${s.pts[0]!.y.toFixed(5)}`);
      expect(new Set(inicios).size).toBe(4);
      const contornos = c.lista.strokes.filter((s) => s.role === 'contorno-concreto');
      expect(contornos.every((s) => s.closed && s.pts.length === 4)).toBe(true);
    }
  });

  it('camadas em alturas distintas: pontos e linha ao longo do corte não se encostam', () => {
    const p = projeto();
    tipo(p, 'ls_mac12', POSITIVA_4X3);
    laje(p, 'l', 'ls_mac12', RECT, 'L1', 1);
    const c = corte(p, 'l', 'corte-A');
    const linhas = c.lista.strokes.filter((s) => (s.role === 'barra' || s.role === 'barra-negativa') && s.pts.length === 2);
    const pontos = c.lista.fills.filter((f) => (f.polygons[0]?.[0]?.length ?? 0) === 14);
    expect(linhas.length).toBeGreaterThan(0);
    expect(pontos.length).toBeGreaterThan(0);
    let conferidos = 0;
    for (const ponto of pontos) {
      const pts = ponto.polygons[0]![0]!;
      const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
      const cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
      const raio = Math.max(...pts.map((q) => Math.hypot(q.x - cx, q.y - cy)));
      for (const linha of linhas) {
        const xs = linha.pts.map((q) => q.x);
        if (cx < Math.min(...xs) || cx > Math.max(...xs)) continue;
        const y = linha.pts[0]!.y;
        expect(Math.abs(cy - y), `ponto em (${cx.toFixed(3)}, ${cy.toFixed(4)}) × linha y=${y.toFixed(4)}`).toBeGreaterThan(raio);
        conferidos += 1;
      }
    }
    expect(conferidos).toBeGreaterThan(0);
  });

  it('ganchos modelados aparecem de perfil na barra ao longo do corte', () => {
    const p = projeto();
    tipo(p, 'ls_mac12', [{ papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20, gancho: 90 }]);
    laje(p, 'l', 'ls_mac12', RECT, 'L1', 1);
    const c = corte(p, 'l', 'corte-A');
    const perfis = c.lista.strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa');
    expect(perfis.length).toBeGreaterThan(0);
    const perfil = perfis.find((s) => s.pts.length > 2)!;
    expect(perfil).toBeDefined();
    const ys = perfil.pts.map((q) => q.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.05);
    const temPerna = perfil.pts.some((q, i) => i > 0 && Math.abs(q.x - perfil.pts[i - 1]!.x) < 1e-6 && Math.abs(q.y - perfil.pts[i - 1]!.y) > 0.02);
    expect(temPerna).toBe(true);
  });
});

describe('fluidez do corte da laje em projeto grande', () => {
  function cenario(n = 200): { store: ProjectStore; ids: string[] } {
    const p = projeto();
    tipo(p, 'ls_mac12', POSITIVA_4X3);
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const x = (i % 20) * 10;
      const y = Math.floor(i / 20) * 8;
      const id = `l_${i}`;
      ids.push(id);
      p.elements[id] = { ...makeSlab({ id, typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x, y }, { x: x + 4, y }, { x: x + 4, y: y + 3 }, { x, y: y + 3 }], marca: `L${i + 1}` }), order: i + 1 } as Element;
    }
    return { store: new ProjectStore(p), ids };
  }

  it('cache do detalhe e mover/inserir uma laje não recalcula as outras (200 lajes)', () => {
    const { store, ids } = cenario();
    const slabs = Object.values(store.project.elements).filter((e): e is Slab => isSlab(e));
    for (const s of slabs) gerarArmaduraEstrutural(store.project, s);
    const aquecidas = ids.map((id) => detalharLaje(store.project, id, PT));
    limparEstatisticasCacheArmadura();

    const t0 = performance.now();
    const repetidas = ids.map((id) => detalharLaje(store.project, id, PT));
    const quente = performance.now() - t0;
    for (let i = 0; i < ids.length; i++) expect(repetidas[i]).toBe(aquecidas[i]);
    expect(estatisticasCacheArmadura().calculos).toBe(0);
    expect(quente).toBeLessThan(500);

    store.exec({ type: 'transform', ids: ['l_0'], transform: { kind: 'translate', d: { x: 0.2, y: 0.1 } } });
    limparEstatisticasCacheArmadura();
    const t1 = performance.now();
    const depoisMover = ids.map((id) => detalharLaje(store.project, id, PT));
    const moverMs = performance.now() - t1;
    const mudou = ids.filter((_, i) => depoisMover[i] !== aquecidas[i]);
    expect(mudou).toEqual(['l_0']);
    expect(estatisticasCacheArmadura().calculos).toBe(1);
    expect(moverMs).toBeLessThan(1000);

    limparEstatisticasCacheArmadura();
    store.exec({ type: 'addSlab', slab: makeSlab({ id: 'l_novo', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 1000, y: 0 }, { x: 1004, y: 0 }, { x: 1004, y: 3 }, { x: 1000, y: 3 }], marca: 'LN' }) });
    const t2 = performance.now();
    const depoisInserir = ids.map((id) => detalharLaje(store.project, id, PT));
    const inserirMs = performance.now() - t2;
    for (let i = 0; i < ids.length; i++) expect(depoisInserir[i]).toBe(depoisMover[i]);
    expect(detalharLaje(store.project, 'l_novo', PT).desenhos.length).toBeGreaterThan(0);
    expect(estatisticasCacheArmadura().calculos).toBe(1);
    expect(inserirMs).toBeLessThan(1000);
    console.log(`[fluidez corte laje 200] cache ${quente.toFixed(1)} ms; mover ${moverMs.toFixed(1)} ms; inserir ${inserirMs.toFixed(1)} ms; cálculos por operação 0/1/1`);
  }, 60_000);
});
