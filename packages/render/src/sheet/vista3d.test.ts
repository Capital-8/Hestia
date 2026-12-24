import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { computeSection, resolveLevel } from '@hestia/engine';
import { createEmptyProject, emptyTitleBlock, makeSlab, makeTerrain, makeView3DPoint, makeWall, sectionLineOf, view3dOf, type Project, type Sheet, type SheetViewport, type SheetView3DCamera } from '@hestia/model';
import { ModelScene } from '../model3d/scene3d.ts';
import { buildSheetDrawList, buildSheetLayers } from './build.ts';
import { sheetCacheStats, temSectionCached, temViewportPartsCached } from './partsCache.ts';
import { vista3dParts } from './vista3d.ts';

export const sheet = (viewports: SheetViewport[]): Sheet => ({
  id: 'sh1',
  number: 'A-101',
  name: '3D',
  size: 'A3',
  orientation: 'landscape',
  margin: 10,
  titleBlock: emptyTitleBlock(),
  viewports,
});

const vp = (over: Partial<SheetViewport> = {}): SheetViewport => ({
  id: 'v3',
  view: { kind: '3d' },
  at: { x: 20, y: 20 },
  size: { w: 180, h: 120 },
  scale: 100,
  ...over,
});

const CAM = (over: Partial<SheetView3DCamera> = {}): SheetView3DCamera => ({
  azimuth: -Math.PI / 2,
  elevation: 0,
  distance: 12,
  target: { x: 2, y: 0.5, z: 1.5 },
  ortho: true,
  ...over,
});

/** Casa 4 × 3 m sem piso: quatro paredes de 14 cm. */
function casa(): Project {
  const p = createEmptyProject();
  const pts = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ];
  const lados: Array<[string, number, number]> = [
    ['a', 0, 1],
    ['b', 1, 2],
    ['c', 2, 3],
    ['d', 3, 0],
  ];
  let order = 1;
  for (const [id, i, j] of lados) {
    const w = makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: pts[i]!, b: pts[j]! });
    p.elements[w.id] = { ...w, order: order++ };
  }
  p.nextOrder = order;
  return p;
}

/** Duas paredes paralelas: a de y=1 na frente da de y=0 (vistas de y negativo). */
function duasParedes(): Project {
  const p = createEmptyProject();
  const a = makeWall({ id: 'frente', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 4, y: 1 } });
  p.elements[a.id] = { ...a, order: 1 };
  const b = makeWall({ id: 'fundo', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
  p.elements[b.id] = { ...b, order: 2 };
  p.nextOrder = 3;
  return p;
}

function comPonto(p: Project, camera: SheetView3DCamera): Project {
  const ponto = makeView3DPoint(camera, 'Ponto');
  return { ...p, view3dPoints: [ponto] };
}

const pathsOf = (p: Project, viewport: SheetViewport) => vista3dParts(p, viewport).paths;

describe('vista 3D vetorial na prancha', () => {
  it('gera caminhos de arestas dentro do quadro, com traço de papel', () => {
    const p = comPonto(casa(), CAM());
    const ponto = p.view3dPoints![0]!;
    const paths = pathsOf(p, vp({ view: { kind: '3d', pointId: ponto.id } }));
    expect(paths.length).toBeGreaterThan(0);
    for (const s of paths) {
      expect(s.closed).toBe(false);
      expect(s.widthMm).toBeGreaterThan(0);
      expect(s.color).toMatch(/^#[0-9a-f]{6}$/i);
      for (const q of s.pts) {
        expect(q.x).toBeGreaterThanOrEqual(20 - 0.01);
        expect(q.x).toBeLessThanOrEqual(200 + 0.01);
        expect(q.y).toBeGreaterThanOrEqual(20 - 0.01);
        expect(q.y).toBeLessThanOrEqual(140 + 0.01);
      }
    }
  });

  it('o ponto de vista escolhido muda o desenho (orientação, alvo e projeção)', () => {
    const base = casa();
    const a = makeView3DPoint(CAM({ azimuth: -Math.PI / 2 }), 'Sul');
    const b = makeView3DPoint(CAM({ azimuth: Math.PI / 2, elevation: 0.4, ortho: false }), 'Norte');
    const p: Project = { ...base, view3dPoints: [a, b] };
    const sul = pathsOf(p, vp({ view: { kind: '3d', pointId: a.id } }));
    const norte = pathsOf(p, vp({ view: { kind: '3d', pointId: b.id } }));
    expect(sul.length).toBeGreaterThan(0);
    expect(norte.length).toBeGreaterThan(0);
    expect(sul.map((s) => `${s.pts[0]!.x.toFixed(1)},${s.pts[0]!.y.toFixed(1)}`)).not.toEqual(
      norte.map((s) => `${s.pts[0]!.x.toFixed(1)},${s.pts[0]!.y.toFixed(1)}`),
    );
  });

  it('linha oculta: a parede da frente cobre a de trás (menos caminhos que as duas isoladas)', () => {
    const camera = CAM({ distance: 14, target: { x: 2, y: 0, z: 1.7 } });
    const ambas = comPonto(duasParedes(), camera);
    const ponto = ambas.view3dPoints![0]!;
    const juntas = pathsOf(ambas, vp({ view: { kind: '3d', pointId: ponto.id } }));

    const soFundo = comPonto({ ...createEmptyProject(), elements: { fundo: ambas.elements['fundo']! }, nextOrder: 2 }, camera);
    const soFrente = comPonto({ ...createEmptyProject(), elements: { frente: ambas.elements['frente']! }, nextOrder: 2 }, camera);
    const fundo = pathsOf(soFundo, vp({ view: { kind: '3d', pointId: soFundo.view3dPoints![0]!.id } }));
    const frente = pathsOf(soFrente, vp({ view: { kind: '3d', pointId: soFrente.view3dPoints![0]!.id } }));

    expect(fundo.length).toBeGreaterThan(0);
    expect(frente.length).toBeGreaterThan(0);
    expect(juntas.length).toBeLessThan(fundo.length + frente.length);
  });

  it('a câmera embutida (arquivo antigo) também desenha, e sem câmera enquadra o modelo', () => {
    const p = casa();
    const embutida = pathsOf(p, vp({ view: { kind: '3d', camera: CAM() } }));
    const padrao = pathsOf(p, vp());
    expect(embutida.length).toBeGreaterThan(0);
    expect(padrao.length).toBeGreaterThan(0);
  });

  it('não recria geometria: o exportador devolve as mesmas malhas e arestas da cena do 3D', () => {
    const p = casa();
    const projetoDeLinhas: Project = { ...p, view3d: { ...view3dOf(p), style: 'hiddenLine', edges: true } };
    const cena = new ModelScene({ instanciar: false });
    cena.update(projetoDeLinhas, p.levels.map((l) => resolveLevel(projetoDeLinhas, l.id)), { dark: false, edges: true, shadows: false });
    const vetores = cena.exportarVetores();

    const modelo = cena.scene.children.find((c): c is THREE.Group => c instanceof THREE.Group)!;
    let triangulos = 0;
    let segmentos = 0;
    modelo.updateMatrixWorld(true);
    modelo.traverse((o) => {
      if (o instanceof THREE.LineSegments) {
        segmentos += (o.geometry.getAttribute('position')?.count ?? 0) / 2;
        return;
      }
      if (!(o instanceof THREE.Mesh)) return;
      const pos = o.geometry.getAttribute('position');
      const idx = o.geometry.index;
      const porInstancia = (idx ? idx.count : (pos?.count ?? 0)) / 3;
      triangulos += porInstancia * (o instanceof THREE.InstancedMesh ? o.count : 1);
    });
    expect(vetores.triangleIndices.length / 3).toBe(triangulos);
    expect(vetores.edges.length / 6).toBe(segmentos);
    cena.dispose();
  });

  it('buildSheetLayers com resolverSecao retorna camada vazia enquanto pendente e semeia cache ao receber resultado', () => {
    sheetCacheStats.clear();
    const base = casa();
    const sec = { id: 'sec_t', name: 'Corte', kind: 'section' as const, a: { x: 2, y: -1 }, b: { x: 2, y: 4 }, depth: 2 };
    const sh = sheet([
      { id: 'vp_s', view: { kind: 'section', sectionId: sec.id }, at: { x: 20, y: 20 }, size: { w: 180, h: 120 }, scale: 100 },
    ]);
    const p: Project = { ...base, views: [sec], sheets: [sh] };
    const line = sectionLineOf(p, sec);
    expect(temSectionCached(p, line)).toBe(false);

    const pendente = buildSheetLayers(p, sh.id, 'pt', { resolverSecao: () => null });
    expect(pendente).not.toBeNull();
    expect(pendente!.layers[0]!.parts.paths).toHaveLength(0);
    expect(temSectionCached(p, line)).toBe(false);

    const resultado = computeSection(p, line);
    const pronta = buildSheetLayers(p, sh.id, 'pt', { resolverSecao: () => resultado });
    expect(pronta).not.toBeNull();
    expect(temSectionCached(p, line)).toBe(true);
    expect(pronta!.layers[0]!.parts.paths.length).toBeGreaterThan(0);
  });

  it('buildSheetLayers com limiteNovasVistas e resolverNivel monta vistas progressivamente sem bloquear', () => {
    sheetCacheStats.clear();
    const base = casa();
    const lv = base.levels[0]!.id;
    const sh = sheet([
      { id: 'vp_p1', view: { kind: 'plan', levelId: lv }, at: { x: 10, y: 10 }, size: { w: 100, h: 100 }, scale: 100 },
      { id: 'vp_p2', view: { kind: 'plan', levelId: lv }, at: { x: 120, y: 10 }, size: { w: 100, h: 100 }, scale: 50 },
    ]);
    const p: Project = { ...base, sheets: [sh] };
    expect(temViewportPartsCached(p, sh.viewports[0]!, 'pt')).toBe(false);

    // Limite 0: nenhuma vista nova é calculada (quadro 0 só desenha folha/carimbo).
    const q0 = buildSheetLayers(p, sh.id, 'pt', { limiteNovasVistas: 0 })!;
    expect(q0.layers[0]!.parts.paths).toHaveLength(0);
    expect(q0.layers[1]!.parts.paths).toHaveLength(0);

    // Nível pendente (null): não calcula síncrono nem grava no cache.
    const pend = buildSheetLayers(p, sh.id, 'pt', { limiteNovasVistas: 1, resolverNivel: () => null })!;
    expect(pend.layers[0]!.parts.paths).toHaveLength(0);
    expect(temViewportPartsCached(p, sh.viewports[0]!, 'pt')).toBe(false);

    // Limite 1: calcula somente a 1ª vista; a 2ª fica para o próximo quadro.
    const q1 = buildSheetLayers(p, sh.id, 'pt', { limiteNovasVistas: 1 })!;
    expect(q1.layers[0]!.parts.paths.length).toBeGreaterThan(0);
    expect(q1.layers[1]!.parts.paths).toHaveLength(0);
    expect(temViewportPartsCached(p, sh.viewports[0]!, 'pt')).toBe(true);
    expect(temViewportPartsCached(p, sh.viewports[1]!, 'pt')).toBe(false);

    // Próximo quadro com limite 1: reaproveita a 1ª do cache e calcula a 2ª.
    const q2 = buildSheetLayers(p, sh.id, 'pt', { limiteNovasVistas: 1 })!;
    expect(q2.layers[0]!.parts.paths.length).toBeGreaterThan(0);
    expect(q2.layers[1]!.parts.paths.length).toBeGreaterThan(0);
    expect(temViewportPartsCached(p, sh.viewports[1]!, 'pt')).toBe(true);
  });

  it('prancha com 4 vistas (planta, corte, fachada e 3D): montagem progressiva completa todas e exportação espera todas', () => {
    sheetCacheStats.clear();
    const base = casa();
    const lv = base.levels[0]!.id;
    const sec = { id: 'sec_t', name: 'Corte', kind: 'section' as const, a: { x: 2, y: -1 }, b: { x: 2, y: 4 }, depth: 2 };
    const elev = { id: 'elev_t', name: 'Fachada', kind: 'elevation' as const, a: { x: -1, y: -1 }, b: { x: 5, y: -1 }, depth: 4 };
    const sh = sheet([
      { id: 'vp_plan', view: { kind: 'plan', levelId: lv }, at: { x: 10, y: 10 }, size: { w: 150, h: 100 }, scale: 100 },
      { id: 'vp_sec', view: { kind: 'section', sectionId: sec.id }, at: { x: 170, y: 10 }, size: { w: 150, h: 100 }, scale: 100 },
      { id: 'vp_elev', view: { kind: 'section', sectionId: elev.id }, at: { x: 10, y: 120 }, size: { w: 150, h: 100 }, scale: 100 },
      { id: 'vp_3d', view: { kind: '3d' }, at: { x: 170, y: 120 }, size: { w: 150, h: 100 }, scale: 100 },
    ]);
    const p: Project = { ...base, views: [sec, elev], sheets: [sh] };

    // 1) Exportação síncrona logo após quadro 0 (cache frio): nenhuma das 4 vistas pode sair em branco.
    const q0 = buildSheetLayers(p, sh.id, 'pt', { limiteNovasVistas: 0, resolverNivel: () => null, resolverSecao: () => null, resolverVista3d: () => null })!;
    expect(q0.layers.every((l) => l.parts.fills.length + l.parts.paths.length === 0)).toBe(true);
    const draw = buildSheetDrawList(p, sh.id, 'pt')!;
    expect(draw.groups).toHaveLength(5); // 4 vistas + moldura/carimbo
    for (let i = 0; i < 4; i++) {
      const g = draw.groups[i]!;
      expect(g.fills.length + g.paths.length, `exportação da vista ${sh.viewports[i]!.id} não pode ficar em branco`).toBeGreaterThan(0);
    }

    // 2) Montagem progressiva na tela (simulando chegada assíncrona de nível, corte, fachada e 3D).
    sheetCacheStats.clear();
    let nivelPronto: ReturnType<typeof resolveLevel> | null = null;
    const secoesProntas = new Map<string, ReturnType<typeof computeSection>>();
    let partes3d: ReturnType<typeof vista3dParts> | null = null;
    const frame = (limite: number) => buildSheetLayers(p, sh.id, 'pt', {
      limiteNovasVistas: limite,
      resolverNivel: () => nivelPronto,
      resolverSecao: (id) => secoesProntas.get(id) ?? null,
      resolverVista3d: () => partes3d,
    })!;

    // Quadro 0: nada pronto ainda.
    frame(0);
    // Chegam em tempos distintos: primeiro nível, depois corte, depois 3D, por último fachada.
    nivelPronto = resolveLevel(p, lv);
    frame(1);
    secoesProntas.set(sec.id, computeSection(p, sectionLineOf(p, sec)));
    frame(1);
    partes3d = vista3dParts(p, sh.viewports[3]!);
    frame(1);
    secoesProntas.set(elev.id, computeSection(p, sectionLineOf(p, elev)));
    const finalLayers = frame(1);
    for (let i = 0; i < 4; i++) {
      const ly = finalLayers.layers[i]!;
      expect(ly.parts.fills.length + ly.parts.paths.length, `vista ${ly.id} não pode ficar em branco`).toBeGreaterThan(0);
    }
  });

  it('vista 3D na folha preserva todos os segmentos do contorno do terreno e das arestas do edifício (falha se faltar segmento)', () => {
    sheetCacheStats.clear();
    const base = casa();
    const terreno = makeSlab({
      id: 'sl_terreno',
      typeId: base.slabTypes ? Object.keys(base.slabTypes)[0]! : 'st_concreto10',
      levelId: 'lv_0',
      boundary: [
        { x: -8, y: -8 },
        { x: 12, y: -8 },
        { x: 12, y: 12 },
        { x: -8, y: 12 },
      ],
    });
    const vp3d = vp({ id: 'vp_3d', at: { x: 10, y: 10 }, size: { w: 200, h: 140 }, scale: 100 });
    const sh = sheet([vp3d]);
    const p: Project = {
      ...base,
      elements: { ...base.elements, [terreno.id]: { ...terreno, order: base.nextOrder } },
      nextOrder: base.nextOrder + 1,
      sheets: [sh],
    };

    const ref = vista3dParts(p, vp3d);
    expect(ref.paths.length).toBeGreaterThan(10);
    for (const seg of ref.paths) {
      expect(seg.pts).toHaveLength(2);
      expect(Number.isFinite(seg.pts[0]!.x) && Number.isFinite(seg.pts[0]!.y)).toBe(true);
      expect(Number.isFinite(seg.pts[1]!.x) && Number.isFinite(seg.pts[1]!.y)).toBe(true);
      expect(Math.hypot(seg.pts[1]!.x - seg.pts[0]!.x, seg.pts[1]!.y - seg.pts[0]!.y)).toBeGreaterThan(0);
      expect(seg.widthMm).toBeGreaterThan(0);
      expect(seg.color).toMatch(/^#/);
    }

    // Confere que o envelope externo projetado possui segmentos tocando os 4 extremos (esquerda, direita, topo, base).
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const seg of ref.paths) {
      for (const q of seg.pts) {
        if (q.x < minX) minX = q.x;
        if (q.x > maxX) maxX = q.x;
        if (q.y < minY) minY = q.y;
        if (q.y > maxY) maxY = q.y;
      }
    }
    const tol = 0.05;
    const tocaEsq = ref.paths.some((s) => s.pts.some((q) => Math.abs(q.x - minX) < tol));
    const tocaDir = ref.paths.some((s) => s.pts.some((q) => Math.abs(q.x - maxX) < tol));
    const tocaBase = ref.paths.some((s) => s.pts.some((q) => Math.abs(q.y - minY) < tol));
    const tocaTopo = ref.paths.some((s) => s.pts.some((q) => Math.abs(q.y - maxY) < tol));
    expect(tocaEsq && tocaDir && tocaBase && tocaTopo).toBe(true);

    // Exportação (buildSheetDrawList) e tela (buildSheetLayers) entregam exatamente a mesma quantidade e os mesmos extremos.
    const draw = buildSheetDrawList(p, sh.id, 'pt')!;
    const layers = buildSheetLayers(p, sh.id, 'pt')!;
    expect(draw.groups[0]!.paths.length).toBe(ref.paths.length);
    expect(layers.layers[0]!.parts.paths.length).toBe(ref.paths.length);
    const extremosDe = (paths: typeof ref.paths) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const s of paths) for (const q of s.pts) {
        if (q.x < x0) x0 = q.x;
        if (q.x > x1) x1 = q.x;
        if (q.y < y0) y0 = q.y;
        if (q.y > y1) y1 = q.y;
      }
      return { x0, x1, y0, y1 };
    };
    expect(extremosDe(draw.groups[0]!.paths)).toEqual({ x0: minX, x1: maxX, y0: minY, y1: maxY });
    expect(extremosDe(layers.layers[0]!.parts.paths)).toEqual({ x0: minX, x1: maxX, y0: minY, y1: maxY });
  });

  it('boxEdificacao separa o enquadramento do prédio de um terreno vasto', () => {
    const base = casa();
    const vp3d = vp({ id: 'vp_3d', at: { x: 10, y: 10 }, size: { w: 200, h: 140 }, scale: 100 });
    const pontos = [-60, -60, 0, 64, -60, 0, 64, 63, 0, -60, 63, 0];
    const ter = makeTerrain({ id: 'ter_grande', levelId: 'lv_0', name: 'Terreno Grande', pontos });
    const p: Project = {
      ...base,
      elements: { ...base.elements, [ter.id]: { ...ter, order: base.nextOrder } },
      nextOrder: base.nextOrder + 1,
    };
    const cena = new ModelScene({ semVegetacao: true });
    try {
      const projetoDeLinhas: Project = { ...p, view3d: { ...view3dOf(p), style: 'hiddenLine', edges: true } };
      cena.update(projetoDeLinhas, p.levels.map((l) => resolveLevel(p, l.id)), { dark: false, edges: true, shadows: false });
      const vet = cena.exportarVetores();
      expect(vet.boxEdificacao).toBeDefined();
      const tamTotal = vet.box.getSize(new THREE.Vector3());
      const tamEdif = vet.boxEdificacao!.getSize(new THREE.Vector3());
      // A edificação (4x3 m) nunca é inflada pelo terreno (124x123 m).
      expect(tamEdif.x).toBeLessThan(10);
      expect(tamEdif.y).toBeLessThan(10);
      expect(tamEdif.x).toBeLessThanOrEqual(tamTotal.x);
      expect(tamEdif.y).toBeLessThanOrEqual(tamTotal.y);
      const partes = vista3dParts(p, vp3d);
      expect(partes.paths.length).toBeGreaterThan(0);
    } finally {
      cena.dispose();
    }
  });
});
