import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  ProjectStore,
  aplicarPresetPreventivo,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  familiaDaBiblioteca,
  inicializarInteriorDoQuadroNovo,
  ligarAutomaticamenteQuadro,
  makeRoom,
  makeSlab,
  makeWall,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
  type SheetViewport,
} from '@hestia/model';
import { prefetchViewportParts, mepSheetPartsOf, mepSheetSizeMm, planoEmergenciaPartsOf, planPartsOf, esquemaQuadroPartsOf, sheetCacheStats, buildSheetLayers, type ViewportParts } from '@hestia/render';
import { duplicateSheetCommand, moveViewportAction, toggleViewportLockAction } from './sheetActions.ts';
import { preventivoSheetSetAction } from './sheetInsert.ts';
import { alignViewportsAction } from './sheetAlign.ts';
import { buildBigProject } from './pranchasFixture.ts';

const L0 = 'lv_0';
const fam = (id: string) => {
  const f = familiaDaBiblioteca(id) ?? BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};
const comp = (id: string, familyId: string, x = 1, y = 1, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: L0, order: 1, x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});

function retangulo(store: ProjectStore, lv: string, w: number, h: number): void {
  const pts = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    store.exec({ type: 'addWall' as never, wall: makeWall({ id: `w_${lv}_${i}`, typeId: 'wt_alv14', levelId: lv, a, b }) } as never);
  });
}

function projetoComDisciplinas(): Project {
  const p = createEmptyProject('Disciplinas');
  const elem = p.elements;
  elem.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: L0, a: { x: 0, y: 0 }, b: { x: 8, y: 0 } }), order: 1 };
  elem.w2 = { ...makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: L0, a: { x: 8, y: 0 }, b: { x: 8, y: 6 } }), order: 2 };
  elem.w3 = { ...makeWall({ id: 'w3', typeId: 'wt_alv14', levelId: L0, a: { x: 8, y: 6 }, b: { x: 0, y: 6 } }), order: 3 };
  elem.w4 = { ...makeWall({ id: 'w4', typeId: 'wt_alv14', levelId: L0, a: { x: 0, y: 6 }, b: { x: 0, y: 0 } }), order: 4 };
  elem.r1 = { ...makeRoom({ id: 'r1', levelId: L0, name: 'Sala', number: '1', point: { x: 4, y: 3 } }), order: 5 };
  elem.e1 = comp('e1', 'fam_tomada_2p_t', 2, 1);
  elem.l1 = comp('l1', 'fam_luminaria_plafon_redondo', 4, 3, { z: 2.7 });
  elem.f1 = comp('f1', 'fam_inc_extintor_pqs', 6, 4);
  elem.p1 = comp('p1', 'fam_inc_placa_saida', 3, 5);
  p.componentFamilies = {
    ...(p.componentFamilies ?? {}),
    fam_tomada_2p_t: fam('fam_tomada_2p_t'),
    fam_luminaria_plafon_redondo: fam('fam_luminaria_plafon_redondo'),
    fam_inc_extintor_pqs: fam('fam_inc_extintor_pqs'),
    fam_inc_placa_saida: fam('fam_inc_placa_saida'),
  };
  p.nextOrder = 10;
  aplicarPresetPreventivo(p, 'pt');
  p.planViews = [
    { id: 'pv_elet', levelId: L0, discipline: 'eletrico', name: 'Elétrica' },
    { id: 'pv_prev', levelId: L0, discipline: 'preventivo', name: 'Preventivo' },
  ];
  return p;
}

function semElementos(p: Project, ...ids: string[]): Project {
  const elements = { ...p.elements };
  for (const id of ids) delete elements[id];
  return { ...p, elements };
}

const vpDe = (view: SheetViewport['view'], w: number, h: number): SheetViewport => ({
  id: 'vp_test', view, at: { x: 20, y: 20 }, size: { w, h }, scale: 100,
});

const assinatura = (parts: ViewportParts): string =>
  JSON.stringify({ fills: parts.fills, paths: parts.paths, texts: parts.texts });

function dentroDaCaixa(parts: ViewportParts, vp: SheetViewport): boolean {
  const eps = 0.05;
  const dentro = (x: number, y: number): boolean => x >= vp.at.x - eps && y >= vp.at.y - eps && x <= vp.at.x + vp.size.w + eps && y <= vp.at.y + vp.size.h + eps;
  for (const s of parts.paths) for (const q of s.pts) if (!dentro(q.x, q.y)) return false;
  for (const f of parts.fills) for (const poly of f.polygons) for (const ring of poly) for (const q of ring) if (!dentro(q.x, q.y)) return false;
  for (const t of parts.texts) {
    const linhas = t.text.split('\n');
    const w = Math.max(...linhas.map((l) => l.length)) * t.sizeMm * 0.62;
    const h = linhas.length * t.sizeMm;
    const x0 = t.center ? t.at.x - w / 2 : t.at.x;
    const y0 = t.center ? t.at.y - h / 2 : t.at.y;
    const pontos = [[x0, y0], [x0 + w, y0], [x0, y0 + h], [x0 + w, y0 + h]];
    for (const [x, y] of pontos) if (!dentro(x!, y!)) return false;
  }
  return true;
}

type Caixa = { x0: number; y0: number; x1: number; y1: number; texto: string; size: number };
function caixasDeTexto(parts: ViewportParts): Caixa[] {
  return parts.texts.filter((t) => (t.rotation ?? 0) === 0).map((t) => {
    const w = t.text.length * t.sizeMm * 0.62;
    const x0 = t.center ? t.at.x - w / 2 : t.at.x;
    const y0 = t.center ? t.at.y - t.sizeMm / 2 : t.at.y;
    return { x0, y0, x1: x0 + w, y1: y0 + t.sizeMm, texto: t.text, size: t.sizeMm };
  });
}
function textosSobrepostos(parts: ViewportParts): string[] {
  const cs = caixasDeTexto(parts);
  const out: string[] = [];
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i]!, b = cs[j]!;
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (ox > 0.25 && oy > 0.25) out.push(`"${a.texto}" x "${b.texto}" (${ox.toFixed(2)} × ${oy.toFixed(2)} mm)`);
    }
  }
  return out;
}

describe('folhas do preventivo: a planta escolhe a escala que cabe (não corta)', () => {
  it('edificação alta em A1 a 1:50 desce de escala, a caixa cabe na área útil e o desenho fica inteiro dentro dela', () => {
    const s = new ProjectStore(createEmptyProject('Alta'));
    retangulo(s, L0, 20, 30);
    s.exec({ type: 'addRoom' as never, room: makeRoom({ id: 'r', levelId: L0, name: 'Salão', number: '1', point: { x: 10, y: 15 } }) } as never);
    s.exec({ type: 'upsertFamily' as never, family: fam('fam_inc_extintor_pqs') } as never);
    s.exec({ type: 'addComponent' as never, component: comp('ext', 'fam_inc_extintor_pqs', 5, 5) } as never);
    const ids = preventivoSheetSetAction(s, { scale: 50 });
    const floor = s.project.sheets!.find((sh) => sh.id === ids[0])!;
    const vp = floor.viewports.find((v) => v.view.kind === 'plan')!;
    expect(vp.scale).toBeGreaterThan(50);
    // 20×30 m + folga a 1:100 = 230 × 330 mm (cabe em A1); a 1:50 daria 430 × 630 mm (não cabe). 1:75 não está no seletor.
    expect(vp.scale).toBe(100);
    expect(vp.size.w).toBeCloseTo(20 * 1000 / vp.scale + 30, 6);
    expect(vp.size.h).toBeCloseTo(30 * 1000 / vp.scale + 30, 6);
    expect(vp.at.y).toBeGreaterThanOrEqual(floor.margin);
    expect(vp.at.y + vp.size.h).toBeLessThanOrEqual(594 - floor.margin);
    const parts = planPartsOf(s.project, L0, vp, 'pt');
    expect(dentroDaCaixa(parts, vp)).toBe(true);
  });
});

describe('folhas: disciplinas não se misturam', () => {
  it('a planta elétrica não desenha placas/extintor do preventivo', () => {
    const p = projetoComDisciplinas();
    const vp = vpDe({ kind: 'plan', levelId: L0, planId: 'pv_elet' }, 300, 250);
    const com = planPartsOf(p, L0, vp, 'pt', 'pv_elet');
    const sem = planPartsOf(semElementos(p, 'f1', 'p1'), L0, vp, 'pt', 'pv_elet');
    expect(assinatura(com)).toBe(assinatura(sem));
  });

  it('a planta do preventivo e o plano de emergência não desenham a rede elétrica', () => {
    const p = projetoComDisciplinas();
    const vp = vpDe({ kind: 'plan', levelId: L0, planId: 'pv_prev' }, 300, 250);
    const com = planPartsOf(p, L0, vp, 'pt', 'pv_prev');
    const sem = planPartsOf(semElementos(p, 'e1', 'l1'), L0, vp, 'pt', 'pv_prev');
    expect(assinatura(com)).toBe(assinatura(sem));

    const vpEmerg = vpDe({ kind: 'planoEmergencia', levelId: L0, planId: 'pv_prev' }, 360, 300);
    const comEmerg = planoEmergenciaPartsOf(p, vpEmerg, 'pt');
    const semEmerg = planoEmergenciaPartsOf(semElementos(p, 'e1', 'l1'), vpEmerg, 'pt');
    expect(assinatura(comEmerg)).toBe(assinatura(semEmerg));
  });
});

describe('folhas do preventivo: sem folha vazia', () => {
  it('cobertura sem conteúdo útil não gera prancha; a de detalhes nasce com os detalhes construtivos', () => {
    const s = new ProjectStore(createEmptyProject('Cobertura'));
    s.exec({ type: 'upsertLevel' as never, level: { ...s.project.levels[1]!, id: 'lv_2', name: 'Cobertura', elevation: 6 } } as never);
    retangulo(s, L0, 6, 4);
    s.exec({ type: 'addRoom' as never, room: makeRoom({ id: 'r', levelId: L0, name: 'Sala', number: '1', point: { x: 3, y: 2 } }) } as never);
    s.exec({ type: 'upsertFamily' as never, family: fam('fam_inc_extintor_pqs') } as never);
    s.exec({ type: 'addComponent' as never, component: comp('ext', 'fam_inc_extintor_pqs', 1, 1) } as never);
    // Cobertura só com laje: não tem ambiente nem item de preventivo.
    s.exec({ type: 'addSlab' as never, slab: makeSlab({ id: 'sl_cob', typeId: Object.keys(s.project.slabTypes)[0]!, levelId: 'lv_2', boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }] }) } as never);
    const ids = preventivoSheetSetAction(s);
    const sheets = s.project.sheets!.filter((sh) => ids.includes(sh.id));
    expect(sheets.some((sh) => sh.name.includes('Cobertura'))).toBe(false);
    expect(sheets.every((sh) => sh.viewports.length > 0)).toBe(true);
    expect(sheets.some((sh) => sh.viewports.some((v) => v.view.kind === 'freeText'))).toBe(false);
    const detalhes = sheets.flatMap((sh) => sh.viewports).filter((v) => v.view.kind === 'detalhePreventivo');
    expect(detalhes).toHaveLength(7);
  });
});

function projetoDeTabelas(): Project {
  const p = projetoComDisciplinas();
  p.circuitosEletricos = {
    c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 'l1', potenciaVA: 60 }] } as CircuitoEletrico,
    c2: { id: 'c2', nome: 'C2', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'e1', potenciaVA: 200 }] } as CircuitoEletrico,
  };
  p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 1' } };
  return p;
}

describe('legendas, quadros, especificações e montagem: geométrico, legível e sem sobreposição', () => {
  it('legenda (elétrica e preventivo) fica dentro da caixa, sem sobreposição e com letra legível', () => {
    const p = projetoDeTabelas();
    for (const view of [{ kind: 'mepLegend' as const, levelId: L0 }, { kind: 'mepLegend' as const, part: 'fire' as const }]) {
      const size = mepSheetSizeMm(p, view, 'pt')!;
      const vp = vpDe(view, size.w, size.h);
      const parts = mepSheetPartsOf(p, vp, view, 'pt');
      expect(dentroDaCaixa(parts, vp), view.kind).toBe(true);
      expect(textosSobrepostos(parts)).toEqual([]);
      for (const t of parts.texts) expect(t.sizeMm).toBeGreaterThanOrEqual(2);
    }
  });

  it('quadro de cargas: total sem risco em cima do texto, dentro da caixa, sem sobreposição', () => {
    const p = projetoDeTabelas();
    const view = { kind: 'loadSchedule' as const, quadroId: 'qd' };
    const size = mepSheetSizeMm(p, view, 'pt')!;
    const vp = vpDe(view, size.w, size.h);
    const parts = mepSheetPartsOf(p, vp, view, 'pt');
    expect(dentroDaCaixa(parts, vp)).toBe(true);
    expect(textosSobrepostos(parts)).toEqual([]);
    const total = caixasDeTexto(parts).find((c) => c.texto.includes('circuito(s)'))!;
    expect(total).toBeDefined();
    // Nenhum traço horizontal cruza a caixa do texto da linha de total.
    for (const s of parts.paths) {
      if (s.pts.length !== 2) continue;
      const [a, b] = s.pts;
      if (!a || !b || Math.abs(a.y - b.y) > 1e-6) continue;
      const y = a.y;
      const x0 = Math.min(a.x, b.x);
      const x1 = Math.max(a.x, b.x);
      if (x1 < total.x0 || x0 > total.x1) continue;
      expect(y < total.y0 - 0.3 || y > total.y1 + 0.3, `linha em y=${y} cruza o total`).toBe(true);
    }
    expect(parts.texts.every((t) => t.sizeMm >= 2)).toBe(true);
  });

  it('tabelas de especificação e notas: dentro da caixa, sem sobreposição e legíveis', () => {
    const p = projetoDeTabelas();
    for (const view of [
      { kind: 'preventivoTable' as const, equipamento: 'central' as const },
      { kind: 'preventivoNotes' as const },
      { kind: 'mepTable' as const, table: 'incendio' as const },
      { kind: 'mepTable' as const, table: 'placas' as const },
    ]) {
      const size = mepSheetSizeMm(p, view, 'pt')!;
      const vp = vpDe(view, size.w, size.h);
      const parts = mepSheetPartsOf(p, vp, view, 'pt');
      expect(dentroDaCaixa(parts, vp), view.kind).toBe(true);
      expect(textosSobrepostos(parts), `${view.kind}:${'table' in view ? view.table : ''}`).toEqual([]);
      for (const t of parts.texts) expect(t.sizeMm).toBeGreaterThanOrEqual(2);
    }
  });

  it('montagem do quadro: título com o nome do quadro, diferenciais rotulados, lista com disjuntor/cabo e sem sobreposição', () => {
    const p = projetoDeTabelas();
    const modulos: ModuloQuadro[] = [
      { id: 'g', tipo: 'GERAL', polos: 1, corrente: 50 } as ModuloQuadro,
      { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, circuitoId: 'c1' } as ModuloQuadro,
      { id: 'm2', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'c2' } as ModuloQuadro,
    ];
    const base: Component = comp('qd', ID_QUADRO_ELETRICO, 0, 0, {
      z: 1.2, mark: 'QD 7', typeId: 'dn20', values: { modulosDIN: 12, mostrarInterior: true }, modulos,
    });
    const dim = dimensoesBasicasDoQuadro(p, base);
    base.values = { ...base.values, L: dim.L, A: dim.A, P: dim.P };
    p.elements.qd = base;
    const interior = inicializarInteriorDoQuadroNovo(p, base) as Component;
    const lig = ligarAutomaticamenteQuadro(p, interior);
    const c: Component = { ...interior, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
    p.elements.qd = c;
    p.componentFamilies = { ...(p.componentFamilies ?? {}), [FAMILIA_QUADRO_ELETRICO.id]: structuredClone(FAMILIA_QUADRO_ELETRICO) };
    const vp = vpDe({ kind: 'esquemaQuadro', quadroId: 'qd' }, 260, 380);
    const parts = esquemaQuadroPartsOf(p, vp, 'pt');
    const textos = parts.texts.map((t) => t.text).join(' | ');
    expect(textos).toContain('QD 7');
    expect(textos).toContain('DR');
    expect(textos).toMatch(/mm²/);
    expect(textos).toMatch(/\d+ A/);
    expect(dentroDaCaixa(parts, vp)).toBe(true);
    expect(textosSobrepostos(parts)).toEqual([]);
  });
});

describe('fluidez: mover/inserir/modificar vistas não recalcula as outras', () => {
  it('projeto grande: cache por vista, contagem estável nas ferramentas do Modificar e teto de tempo folgado', () => {
    const t0 = performance.now();
    const store = buildBigProject({ levels: 3, rooms: 6 });
    expect(Object.keys(store.project.elements).length).toBeGreaterThan(400);
    const ids = preventivoSheetSetAction(store);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    sheetCacheStats.clear();
    const layers = (): number => ids.reduce((n, id) => n + (buildSheetLayers(store.project, id, 'pt')?.layers.length ?? 0), 0);
    const t1 = performance.now();
    expect(layers()).toBeGreaterThan(0);
    const frio = performance.now() - t1;
    const first = sheetCacheStats.parts();
    expect(first.hits).toBe(0);

    const firstSheet = store.project.sheets!.find((sh) => sh.id === ids[0])!;
    const vp = firstSheet.viewports[0]!;
    // Mover e alinhar (Modificar): nada é recalculado.
    expect(moveViewportAction(store, ids[0]!, vp.id, { x: vp.at.x + 2, y: vp.at.y + 3 })).toBeNull();
    expect(layers()).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(first.misses);
    expect(alignViewportsAction(store, ids[0]!, firstSheet.viewports.map((v) => v.id), 'left')).toBeNull();
    expect(layers()).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(first.misses);
    // Travar/destravar e duplicar a prancha: reusa os mesmos desenhos.
    expect(toggleViewportLockAction(store, ids[0]!, vp.id)).toBeNull();
    expect(layers()).toBeGreaterThan(0);
    expect(toggleViewportLockAction(store, ids[0]!, vp.id)).toBeNull();
    const copia = duplicateSheetCommand(store.project, ids[0]!);
    store.exec(copia!);
    const copiaId = store.project.sheets!.find((sh) => sh.id !== ids[0] && sh.name === firstSheet.name)?.id;
    if (copiaId) expect(buildSheetLayers(store.project, copiaId, 'pt')?.layers.length).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(first.misses);
    // Desfazer remove a cópia sem recalcular as vistas originais.
    store.undo();
    expect(layers()).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(first.misses);

    // Inserir uma vista nova (tabela) recalcula só ela.
    prefetchViewportParts(store.project, { id: 'tmp', view: { kind: 'areaTable', scope: 'levels', levelId: L0 }, at: { x: 20, y: 20 }, size: { w: 180, h: 34 }, scale: 100 }, 'pt');
    const depoisPrefetch = sheetCacheStats.parts().misses;
    expect(depoisPrefetch).toBe(first.misses + 1);

    const total = performance.now() - t0;
    // units-ok: medida de diagnóstico da fluidez (ms)
    console.log(`[folhas-031] ${Object.keys(store.project.elements).length} elementos · frio ${frio.toFixed(1)} ms · total ${total.toFixed(1)} ms`);
    expect(frio).toBeLessThan(10000);
    expect(total).toBeLessThan(20000);
  }, 40000);
});
