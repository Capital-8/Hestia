import { beforeEach, describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  DETALHES_PREVENTIVO,
  EQUIPAMENTOS_ESPECIFICACAO,
  ProjectStore,
  createEmptyProject,
  definicaoDoDetalhePreventivo,
  estatisticasLegendaPreventivo,
  familiaDaBiblioteca,
  makeRoom,
  makeWall,
  zerarEstatisticasLegendaPreventivo,
  type Component,
  type Familia,
  type Project,
  type Room,
  type Sheet,
  type SheetViewport,
  type SheetViewSource,
  type Wall,
} from '@hestia/model';
import { buildSheetLayers } from './build.ts';
import { sheetCacheStats } from './partsCache.ts';
import { mepSheetSizeMm } from './mepTables.ts';
import { detalhePreventivoContentMm } from './preventivo/detalhes.ts';
import { estatisticasChamadaPreventivaPlanta, zerarEstatisticasChamadaPreventivaPlanta } from '../plan/planComponents.ts';
import { estatisticasSimboloPisoAntiderrapante, zerarEstatisticasSimboloPisoAntiderrapante } from '../plan/pisoAntiderrapante.ts';

const FAMILIAS_NOVAS = [
  ['fam_inc_abrigo_gas', 'gas2'],
  ['fam_inc_ventilacao_permanente', 'par'],
  ['fam_inc_suporte_extintor', 'parede'],
] as const;
const EXTRAS = ['fam_inc_voce_aqui', 'fam_inc_ponto_encontro'] as const;
const N_ITENS = 300;

function cenario(): { p: Project; sheetId: string } {
  const p = createEmptyProject('prédio preventivo');
  const familias: Record<string, Familia> = {};
  for (const [id] of FAMILIAS_NOVAS) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  for (const id of EXTRAS) familias[id] = structuredClone(BIBLIOTECA_MEP.find((f) => f.id === id)!);
  p.componentFamilies = familias;
  let order = 1;
  const largura = 45;
  const altura = 32;
  const anel = [{ x: 0, y: 0 }, { x: largura, y: 0 }, { x: largura, y: altura }, { x: 0, y: altura }];
  anel.forEach((a, i) => {
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: anel[(i + 1) % 4]!, locationLine: 'finishInterior' }), order: order++ } as Wall;
  });
  p.levels[0]!.roomSeparators = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `sv${i}`, a: { x: (i + 1) * 7.5, y: 0 }, b: { x: (i + 1) * 7.5, y: altura } })),
    { id: 'sh0', a: { x: 0, y: 16 }, b: { x: largura, y: 16 } },
  ];
  for (let i = 0; i < 12; i++) {
    const col = i % 6;
    const row = Math.floor(i / 6);
    p.elements[`r${i}`] = {
      ...makeRoom({ id: `r${i}`, levelId: 'lv_0', name: `Sala ${i}`, number: String(i), point: { x: col * 7.5 + 3.75, y: row * 16 + 8 } }),
      order: order++,
      pisoAntiderrapante: i % 2 === 0 ? 'Classe 2' : 'Classe 3',
    } as Room;
  }
  for (let i = 0; i < N_ITENS; i++) {
    const [familiaId, tipoId] = FAMILIAS_NOVAS[i % FAMILIAS_NOVAS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    } as Component;
  }
  p.elements.va = { id: 'va', kind: 'component', familyId: 'fam_inc_voce_aqui', typeId: 'padrao', levelId: 'lv_0', order: order++, x: 4, y: 4, z: 0, rotation: 0, mirrored: false, mark: 'VA' } as Component;
  p.elements.pe = { id: 'pe', kind: 'component', familyId: 'fam_inc_ponto_encontro', typeId: 'padrao', levelId: 'lv_0', order: order++, x: 40, y: 20, z: 0, rotation: 0, mirrored: false, mark: 'PE' } as Component;
  p.preventivoEspecificacoes = { central: { modelo: 'Central do projeto' } };
  p.preventivoNotasGerais = ['Nota própria 1', 'Nota própria 2'];
  p.planViews = [{ id: 'pv_prev', levelId: 'lv_0', discipline: 'preventivo', name: 'Preventivo' }];

  const views: SheetViewSource[] = [
    { kind: 'plan', levelId: 'lv_0', planId: 'pv_prev' },
    { kind: 'mepLegend', levelId: 'lv_0' },
    { kind: 'mepTable', table: 'incendio' },
    { kind: 'preventivoNotes' },
    ...EQUIPAMENTOS_ESPECIFICACAO.map((equipamento): SheetViewSource => ({ kind: 'preventivoTable', equipamento })),
    ...DETALHES_PREVENTIVO.map((d): SheetViewSource => ({ kind: 'detalhePreventivo', detalhe: d.id })),
    { kind: 'planoEmergencia', levelId: 'lv_0' },
  ];
  const viewports: SheetViewport[] = views.map((view, i) => {
    const scale = view.kind === 'detalhePreventivo' ? definicaoDoDetalhePreventivo(view.detalhe).escala : 50;
    const size = view.kind === 'detalhePreventivo'
      ? detalhePreventivoContentMm(p, view, scale)
      : view.kind === 'plan' || view.kind === 'planoEmergencia'
        ? { w: 300, h: 200 }
        : mepSheetSizeMm(p, view, 'pt') ?? { w: 200, h: 100 };
    return {
      id: `vp_${i}`,
      view,
      scale,
      size,
      at: { x: 15 + (i % 4) * 330, y: 15 + Math.floor(i / 4) * 240 },
    };
  });
  const sheet: Sheet = {
    id: 'sh_prev', number: 'P-01', name: 'Preventivo', size: 'A0', orientation: 'landscape', margin: 10,
    paperMm: { w: 1200, h: 1500 },
    titleBlock: { project: 'prédio', client: '', author: '', date: '', revision: '0' },
    viewports,
  };
  p.sheets = [sheet];
  return { p, sheetId: sheet.id };
}

const zera = (): void => {
  sheetCacheStats.clear();
  zerarEstatisticasLegendaPreventivo();
  zerarEstatisticasChamadaPreventivaPlanta();
  zerarEstatisticasSimboloPisoAntiderrapante();
};

describe('fluidez da prancha do preventivo com quadros, notas, detalhes e plano', () => {
  beforeEach(zera);

  it('18 vistas em projeto grande: primeiro desenho calcula uma vez; redesenhar não refaz tabela, chamada nem legenda', () => {
    const { p, sheetId } = cenario();
    const l1 = buildSheetLayers(p, sheetId, 'pt')!;
    expect(l1.layers).toHaveLength(18);
    expect(sheetCacheStats.parts()).toMatchObject({ misses: 18, hits: 0 });
    expect(estatisticasLegendaPreventivo()).toMatchObject({ calculos: 3, quantitativos: 1 });
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(N_ITENS);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(18);
    const planTexts = l1.layers[0]!.parts.texts.map((t) => t.text);
    expect(planTexts.some((t) => /^\d+$/.test(t))).toBe(true);
    const texts = l1.layers.flatMap((l) => l.parts.texts.map((t) => t.text));
    expect(texts).toContain('Quadro de especificação — Central de alarme');
    expect(texts).toContain('Notas gerais do preventivo');
    expect(texts.some((t) => t.startsWith('NI:') || t.includes('Classe'))).toBe(true);

    // Redesenhar o quadro inteiro: nenhuma vista, tabela, chamada ou legenda é refeita.
    const antes = sheetCacheStats.parts();
    const legend = estatisticasLegendaPreventivo();
    const chamada = estatisticasChamadaPreventivaPlanta();
    buildSheetLayers(p, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(antes.misses);
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(antes.hits + 18);
    expect(estatisticasLegendaPreventivo().calculos).toBe(legend.calculos);
    expect(estatisticasLegendaPreventivo().quantitativos).toBe(legend.quantitativos);
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(chamada.calculos);

    // Pan/zoom da tela não reconstrói as camadas: a mesma chamada devolve os mesmos objetos.
    const l2 = buildSheetLayers(p, sheetId, 'pt')!;
    expect(l2.layers[0]!.parts).toBe(l1.layers[0]!.parts);
    expect(l2.layers[1]!.parts).toBe(l1.layers[1]!.parts);
  });

  it('mover uma vista não recalcula nenhuma tabela, chamada ou legenda', () => {
    const { p, sheetId } = cenario();
    buildSheetLayers(p, sheetId, 'pt');
    const antes = sheetCacheStats.parts();
    const legend = estatisticasLegendaPreventivo();
    const chamada = estatisticasChamadaPreventivaPlanta();
    const sheet = p.sheets![0]!;
    const movida = sheet.viewports.map((v, i) => (i === 0 || i === 17 ? { ...v, at: { x: v.at.x + 17, y: v.at.y - 9 } } : v));
    const p2: Project = { ...p, sheets: [{ ...sheet, viewports: movida }] };
    const l = buildSheetLayers(p2, sheetId, 'pt')!;
    expect(l.layers).toHaveLength(18);
    expect(sheetCacheStats.parts().misses).toBe(antes.misses);
    expect(estatisticasLegendaPreventivo().calculos).toBe(legend.calculos);
    expect(estatisticasLegendaPreventivo().quantitativos).toBe(legend.quantitativos);
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(chamada.calculos);
  });

  it('editar uma especificação ou as notas recalcula só a vista editada', () => {
    const { p, sheetId } = cenario();
    buildSheetLayers(p, sheetId, 'pt');
    const s = new ProjectStore(p);
    s.exec({ type: 'setPreventivoEspecificacao', equipamento: 'central', campo: 'modelo', valor: 'Central editada' });
    let antes = sheetCacheStats.parts().misses;
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses - antes).toBe(1);
    let texts = buildSheetLayers(s.project, sheetId, 'pt')!.layers.flatMap((l) => l.parts.texts.map((t) => t.text));
    expect(texts).toContain('Central editada');

    s.exec({ type: 'setPreventivoNotasGerais', linhas: ['Nota nova'] });
    antes = sheetCacheStats.parts().misses;
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses - antes).toBe(1);
    texts = buildSheetLayers(s.project, sheetId, 'pt')!.layers.flatMap((l) => l.parts.texts.map((t) => t.text));
    expect(texts).toContain('Nota nova');
  });

  it('alterar um componente refaz só a chamada dele; piso, detalhes, quadros e notas não são refeitos', () => {
    const { p, sheetId } = cenario();
    buildSheetLayers(p, sheetId, 'pt');
    const s = new ProjectStore(p);
    const antes = sheetCacheStats.parts().misses;
    const legend = estatisticasLegendaPreventivo();
    const chamada = estatisticasChamadaPreventivaPlanta();
    const piso = estatisticasSimboloPisoAntiderrapante();
    s.exec({ type: 'updateComponent', id: 'c0', patch: { x: 1.4, y: 1.3 } });
    buildSheetLayers(s.project, sheetId, 'pt');
    // Planta, legenda, quantitativo e plano de emergência dependem do modelo; os demais ficam em cache.
    expect(sheetCacheStats.parts().misses - antes).toBe(4);
    expect(estatisticasChamadaPreventivaPlanta().calculos - chamada.calculos).toBe(1);
    expect(estatisticasLegendaPreventivo().calculos - legend.calculos).toBe(3);
    expect(estatisticasLegendaPreventivo().quantitativos - legend.quantitativos).toBe(1);
    expect(estatisticasSimboloPisoAntiderrapante()).toEqual(piso);
  });

  it('teto de tempo folgado para montar e redesenhar a prancha no cenário grande', () => {
    const { p, sheetId } = cenario();
    const t0 = performance.now();
    buildSheetLayers(p, sheetId, 'pt');
    const frio = performance.now() - t0;
    const t1 = performance.now();
    for (let i = 0; i < 5; i++) buildSheetLayers(p, sheetId, 'pt');
    const quente = (performance.now() - t1) / 5;
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] prancha preventivo 300 itens + vistas: frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(10000);
    expect(quente).toBeLessThan(300);
  }, 60_000);
});
