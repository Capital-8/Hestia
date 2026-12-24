import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  createEmptyProject,
  emptyTitleBlock,
  familiaDaBiblioteca,
  migrateProject,
  projectSheets,
  ProjectStore,
  sheetInnerBox,
  stampBoxOf,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type ModuloQuadro,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList, sheetCacheStats } from '@hestia/render';
import { addSheetAction, changeSheetAction, moveViewportAction } from './sheetActions.ts';
import { addViewsAction, avisosDeCaixaDasVistas, contentSizeMm, regerarFolhasDeInstalacoes } from './sheetInsert.ts';
import { buildBigProject } from './pranchasFixture.ts';

const L0 = 'lv_0';
const fam = (id: string): Familia => {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};
const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: L0, order: 1, x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});

function cenaGrande(total = 12): Project {
  const p = createEmptyProject('qd2');
  const qd = fam('fam_quadro_distribuicao_eletrico');
  const tom = fam('fam_tomada_2p_t');
  p.componentFamilies = { [qd.id]: qd, [tom.id]: tom };
  p.elements.t1 = comp('t1', tom.id, { x: 2, y: 2 });
  const circuitos: Record<string, CircuitoEletrico> = {};
  for (let i = 1; i <= total; i++) {
    const id = `c${i}`;
    circuitos[id] = { id, nome: `C${i}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 900 }] };
  }
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true },
    { id: 'dr1', tipo: 'DR4P', polos: 4, corrente: 20, curva: 'C', ligado: true, circuitoId: 'c1', circuitosIds: ['c1', 'c2', 'c3', 'c4'] },
    { id: 'dr2', tipo: 'DR4P', polos: 4, corrente: 25, curva: 'C', ligado: true, circuitoId: 'c5', circuitosIds: ['c5', 'c6', 'c7', 'c8'] },
    { id: 'dr3', tipo: 'DR2P', polos: 2, corrente: 25, curva: 'C', ligado: true, circuitoId: 'c9', circuitosIds: ['c9'] },
    ...Array.from({ length: total }, (_, i): ModuloQuadro => ({ id: `m${i + 1}`, tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, circuitoId: `c${i + 1}` })),
  ];
  p.elements.qd = comp('qd', qd.id, { mark: 'QD2', modulos }) as Component;
  p.circuitosEletricos = circuitos;
  p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 2' } };
  return p;
}

function folhaAntiga(p: Project, viewports: SheetViewport[]): Project {
  const sheet: Sheet = {
    id: 'sht_old',
    number: 'A-105',
    name: 'Elétrica — unifilar',
    size: 'A3',
    orientation: 'landscape',
    margin: 10,
    titleBlock: emptyTitleBlock(),
    viewports,
  };
  return { ...p, sheets: [sheet] };
}

describe('item 2: caixa pequena avisa e a regeneração recalcula a altura', () => {
  it('unifilar QD2 em caixa 160×110 pede caixa maior; regenerar recalcula a altura e tira o aviso', () => {
    const p = cenaGrande();
    const view = { kind: 'unifilar' as const, quadroId: 'qd' };
    const antigo = folhaAntiga(p, [{ id: 'vp', view, at: { x: 138, y: 94 }, size: { w: 160, h: 110 }, scale: 50 }]);
    const avisos = avisosDeCaixaDasVistas(antigo, antigo.sheets![0]!);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]!.necessaria.h).toBeGreaterThan(110);
    const novo = regerarFolhasDeInstalacoes(antigo);
    const sheet = novo.sheets![0]!;
    const vp = sheet.viewports[0]!;
    expect(vp.size.h).toBeCloseTo(contentSizeMm(novo, view, 50).h, 6);
    expect(vp.size.h).toBeGreaterThan(110);
    expect(avisosDeCaixaDasVistas(novo, sheet)).toEqual([]);
  });

  it('tabela grande em caixa antiga pequena também pede caixa maior e a regeneração cresce a altura', () => {
    const p = cenaGrande(40);
    const view = { kind: 'mepTable' as const, table: 'eletrico' as const };
    const antigo = folhaAntiga(p, [{ id: 'vp', view, at: { x: 25, y: 10 }, size: { w: 210, h: 120 }, scale: 100 }]);
    antigo.sheets![0]!.number = 'A-103';
    antigo.sheets![0]!.size = 'A2';
    expect(avisosDeCaixaDasVistas(antigo, antigo.sheets![0]!)).toHaveLength(1);
    const novo = regerarFolhasDeInstalacoes(antigo);
    const vp = novo.sheets![0]!.viewports[0]!;
    expect(vp.size.h).toBeGreaterThan(120);
    expect(avisosDeCaixaDasVistas(novo, novo.sheets![0]!)).toEqual([]);
  });
});

type Caixa = { x0: number; y0: number; x1: number; y1: number; rotulo: string };
const cruza = (a: Caixa, b: Caixa): boolean =>
  a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6;
const caixaComTitulo = (v: SheetViewport, reserva = 14): Caixa => ({
  x0: v.at.x, x1: v.at.x + v.size.w, y0: v.at.y - reserva, y1: v.at.y + v.size.h, rotulo: `${v.view.kind}:${'table' in v.view ? v.view.table : ''}`,
});

function conferirFolha(p: Project, sheet: Sheet): void {
  const inner = sheetInnerBox(sheet);
  const stamp = stampBoxOf(p, sheet);
  const stampCaixa: Caixa = { x0: stamp.x, y0: stamp.y, x1: stamp.x + stamp.w, y1: stamp.y + stamp.h, rotulo: 'selo' };
  const caixas = sheet.viewports.map((v) => caixaComTitulo(v));
  for (const c of caixas) {
    expect(c.x0, c.rotulo).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
    expect(c.x1, c.rotulo).toBeLessThanOrEqual(inner.x1 + 1e-6);
    expect(c.y0, c.rotulo).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
    expect(c.y1, c.rotulo).toBeLessThanOrEqual(inner.y1 + 1e-6);
    expect(cruza(c, stampCaixa), `${c.rotulo} sobre o selo`).toBe(false);
  }
  for (let i = 0; i < caixas.length; i++) {
    for (let j = i + 1; j < caixas.length; j++) {
      expect(cruza(caixas[i]!, caixas[j]!), `${caixas[i]!.rotulo} x ${caixas[j]!.rotulo} em ${sheet.number}`).toBe(false);
    }
  }
  if (caixas.length > 0) {
    const xs = caixas.flatMap((c) => [c.x0, c.x1]);
    const ys = caixas.flatMap((c) => [c.y0, c.y1]);
    expect((Math.min(...xs) + Math.max(...xs)) / 2, `${sheet.number}: margens horizontais iguais`).toBeCloseTo((inner.x0 + inner.x1) / 2, 5);
    expect((Math.min(...ys) + Math.max(...ys)) / 2, `${sheet.number}: margens verticais iguais`).toBeCloseTo((inner.y0 + inner.y1) / 2, 5);
  }
  expect(buildSheetDrawList(p, sheet.id, 'pt')).not.toBeNull();
}

describe('item 6: prova do leiaute nos modelos reais, sem as folhas gravadas', () => {
  const home = process.env.HOME ?? '';
  const modeloHidro = join(home, 'hestia-tools/julg-hidro-031/s2/modelo-hidro.hestia.json');
  const modeloElet = join(home, 'hestia-tools/julg-eletrica-031/ferr2/com-folhas.hestia.json');
  const temModelos = existsSync(modeloHidro) && existsSync(modeloElet);

  it.skipIf(!temModelos)('modelo hidráulico: folhas novas, caixas com título dentro da folha e sem cruzar', () => {
    const base = migrateProject(JSON.parse(readFileSync(modeloHidro, 'utf8'))) as Project;
    const p = regerarFolhasDeInstalacoes({ ...base, sheets: [] }, { lang: 'pt' });
    const folhas = projectSheets(p);
    expect(folhas.length).toBe(2);
    for (const s of folhas) conferirFolha(p, s);
    const a101 = folhas.find((s) => s.number === 'A-101')!;
    expect(a101.viewports.map((v) => v.view.kind)).toEqual(['plan', 'mepLegend', 'mepTable']);
    const a102 = folhas.find((s) => s.number === 'A-102')!;
    expect(a102.viewports.map((v) => v.view.kind)).toEqual(['tabelaDimensionamentoHidraulico', '3d']);
    const d = buildSheetDrawList(p, a102.id, 'pt')!;
    const textos = d.groups.flatMap((g) => g.texts.map((x) => x.text));
    expect(textos).not.toContain('…');
  }, 120_000);

  it.skipIf(!temModelos)('modelo elétrico: folhas de instalações regeneradas, QD2 com altura nova e retângulos sem sobreposição', () => {
    const base = migrateProject(JSON.parse(readFileSync(modeloElet, 'utf8'))) as Project;
    const p = regerarFolhasDeInstalacoes({ ...base, sheets: [] }, { prefixo: 'A-1', lang: 'pt' });
    const folhas = projectSheets(p);
    expect(folhas).toHaveLength(9);
    for (const s of folhas) conferirFolha(p, s);
    const detalhes = folhas.filter((s) => s.viewports.length > 0 && s.viewports.every((v) => v.view.kind === 'detalhePreventivo'));
    expect(detalhes.length).toBeLessThanOrEqual(2);
    expect(detalhes.flatMap((s) => s.viewports)).toHaveLength(7);
    for (const s of detalhes) {
      const inner = sheetInnerBox(s);
      const xs = s.viewports.flatMap((v) => [v.at.x, v.at.x + v.size.w]);
      const ys = s.viewports.flatMap((v) => [v.at.y - 14, v.at.y + v.size.h]);
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo((inner.x0 + inner.x1) / 2, 5);
      expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo((inner.y0 + inner.y1) / 2, 5);
    }
    const a103 = folhas.find((s) => s.number === 'A-103')!;
    const d = buildSheetDrawList(p, a103.id, 'pt')!;
    const textos = d.groups.flatMap((g) => g.texts.map((x) => x.text));
    expect(textos).not.toContain('…');
    const a106 = folhas.find((s) => s.viewports.some((v) => v.view.kind === 'unifilar' && v.view.quadroId === 'cm_b5f0c6115'))!;
    const vpU = a106.viewports.find((v) => v.view.kind === 'unifilar')!;
    expect(vpU.size.h).toBeGreaterThan(110);
    expect(a106.viewports.some((v) => v.view.kind === 'loadSchedule' && v.view.quadroId === 'cm_b5f0c6115')).toBe(true);
    const d106 = buildSheetDrawList(p, a106.id, 'pt')!;
    const idxUnif = a106.viewports.findIndex((v) => v.view.kind === 'unifilar');
    const ts = d106.groups.flatMap((g) => g.texts.map((x) => x.text));
    expect(d106.groups[idxUnif]!.texts.map((x) => x.text).filter((x) => /^DR\s/.test(x)).length).toBe(3);
    expect(ts.every((x) => x !== '…')).toBe(true);
  }, 120_000);
});

describe('fluidez nova: mover vista e inserir não recalculam os desenhos já montados', () => {
  beforeEach(() => sheetCacheStats.clear());
  it('projeto grande com folha de instalações: cache estável ao mover e ao inserir, dentro do teto', () => {
    const store: ProjectStore = buildBigProject({ levels: 3, rooms: 6 });
    const id = addSheetAction(store);
    changeSheetAction(store, id, { size: 'A1', orientation: 'landscape' });
    addViewsAction(store, id, [
      { view: { kind: 'mepLegend' as const, levelId: L0 }, scale: 100 },
      { view: { kind: 'mepTable' as const, table: 'hidraulico' as const }, scale: 100 },
    ]);
    sheetCacheStats.clear();
    const t0 = performance.now();
    const draw = (): number => (buildSheetDrawList(store.project, id, 'pt')?.groups.length ?? 0);
    expect(draw()).toBeGreaterThan(0);
    const first = sheetCacheStats.parts();
    expect(first.hits).toBe(0);
    const sheet = projectSheets(store.project).find((s) => s.id === id)!;
    const vp = sheet.viewports[0]!;
    expect(moveViewportAction(store, id, vp.id, { x: vp.at.x + 3, y: vp.at.y + 2 })).toBeNull();
    for (let i = 0; i < 5; i++) expect(draw()).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(first.misses);
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(first.hits + 10);
    // Inserir a tabela elétrica recalcula só a vista nova.
    const antes = sheetCacheStats.parts().misses;
    addViewsAction(store, id, [{ view: { kind: 'mepTable' as const, table: 'eletrico' as const }, scale: 100 }]);
    expect(draw()).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(antes + 1);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
