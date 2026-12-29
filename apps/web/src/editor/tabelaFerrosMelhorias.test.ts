import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasTabelaFerros,
  makeBeam,
  makeColumn,
  projectSheets,
  sheetInnerBox,
  sheetOf,
  stampBoxOf,
  tabelaFerrosDoProjeto,
  zerarEstatisticasTabelaFerros,
  type ArmaduraDef,
} from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { alternarEscopoElemento, escopoInicialTabelaFerros, numerarMarcasAoTabelaFerros } from './tabelaFerrosAcoes.ts';
import { gruposDeVistas } from './sheetInsertSources.ts';
import { colocarTabelaFerrosNaPrancha } from './tabelaFerrosSheet.ts';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (): ArmaduraDef => ({ papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function projetoBase(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Tabela de ferros'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [long(10, 2), estribo()] } });
  return s;
}

function cenarioPilares(n: number): ProjectStore {
  const s = projetoBase();
  for (let i = 0; i < n; i++) {
    s.exec({ type: 'addColumn', column: makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: (i % 10) * 1.2, y: Math.floor(i / 10) * 1.2 }, height: 3, marca: `P${i + 1}` }) });
  }
  return s;
}

describe('tabela de ferros: escopo por seleção e escolha por elemento', () => {
  it('com elementos selecionados gera só deles; sem seleção gera a tabela geral', () => {
    const s = projetoBase();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P2' }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, marca: 'V1' }) });
    const p = s.project;
    expect(escopoInicialTabelaFerros(p, undefined)).toBeNull();
    expect(escopoInicialTabelaFerros(p, [])).toBeNull();
    expect(escopoInicialTabelaFerros(p, ['nao-existe'])).toBeNull();
    expect(escopoInicialTabelaFerros(p, ['c1'])).toEqual(['c1']);
    expect(escopoInicialTabelaFerros(p, ['b1', 'nao-existe', 'c2', 'c2'])).toEqual(['b1', 'c2']);

    const geral = tabelaFerrosDoProjeto(p);
    expect(geral.grupos.map((g) => g.marca)).toEqual(['P1', 'P2', 'V1']);
    const soC1 = tabelaFerrosDoProjeto(p, { elementoIds: ['c1'] });
    expect(soC1.grupos.map((g) => g.marca)).toEqual(['P1']);
    expect(soC1.grupos[0]!.pecas).toBe(1);
    expect(soC1.linhas.every((l) => l.marca === 'P1')).toBe(true);
    const vigaEP2 = tabelaFerrosDoProjeto(p, { elementoIds: ['b1', 'c2'] });
    expect(vigaEP2.grupos.map((g) => g.marca).sort()).toEqual(['P2', 'V1']);
  });

  it('marca e desmarca cada elemento no painel, voltando à tabela geral quando todos ficam marcados', () => {
    const todos = ['a', 'b', 'c'];
    expect(alternarEscopoElemento(null, todos, 'b')).toEqual(['a', 'c']);
    expect(alternarEscopoElemento(['a', 'c'], todos, 'b')).toBeNull();
    expect(alternarEscopoElemento(['a'], todos, 'c')).toEqual(['a', 'c']);
    expect(alternarEscopoElemento(['a'], todos, 'a')).toEqual([]);
    expect(alternarEscopoElemento([], todos, 'a')).toEqual(['a']);
  });
});

describe('tabela de ferros: numeração automática das marcas ao abrir', () => {
  it('numera só os elementos com armadura sem marca e desfaz tudo em um passo', () => {
    const s = projetoBase();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3 }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 } }) });
    // Elemento sem armadura não entra na numeração da tabela.
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, height: 3, armadura: [] }) });

    expect(tabelaFerrosDoProjeto(s.project).grupos).toHaveLength(0);
    const assignments = numerarMarcasAoTabelaFerros(s, 'pt');
    expect(assignments).toEqual([
      { id: 'c1', marca: 'P1' },
      { id: 'c2', marca: 'P2' },
      { id: 'b1', marca: 'V1' },
    ]);
    expect(s.project.elements.c1).toMatchObject({ marca: 'P1' });
    expect(s.project.elements.b1).toMatchObject({ marca: 'V1' });
    expect((s.project.elements.c3 as { marca?: string }).marca).toBeUndefined();
    expect(tabelaFerrosDoProjeto(s.project).grupos.map((g) => g.marca).sort()).toEqual(['P1', 'P2', 'V1']);
    expect(numerarMarcasAoTabelaFerros(s, 'pt')).toEqual([]);

    // Um único desfazer remove as três marcas atribuídas.
    s.undo();
    expect((s.project.elements.c1 as { marca?: string }).marca).toBeUndefined();
    expect((s.project.elements.c2 as { marca?: string }).marca).toBeUndefined();
    expect((s.project.elements.b1 as { marca?: string }).marca).toBeUndefined();
    expect(tabelaFerrosDoProjeto(s.project).grupos).toHaveLength(0);
  });
});

describe('tabela de ferros: quebra automática na prancha e tabela dos pesos', () => {
  it('quebra em blocos lado a lado, cria novas folhas quando necessário, repete cabeçalho e mantém o total no fim', () => {
    const s = cenarioPilares(30);
    const r = colocarTabelaFerrosNaPrancha(s, null, { tabela: 'ferros' });
    expect(r.criouPrancha).toBe(true);
    expect(r.paginas).toBe(2);
    expect(r.blocos).toBe(4);
    expect(r.sheetIds).toHaveLength(2);
    expect(r.viewportIds).toHaveLength(2);
    expect(projectSheets(s.project)).toHaveLength(2);
    let cabecalhos = 0;
    let titulos = 0;
    let n1 = 0;
    for (const sheetId of r.sheetIds) {
      const sheet = sheetOf(s.project, sheetId)!;
      const inner = sheetInnerBox(sheet);
      const stamp = stampBoxOf(s.project, sheet);
      expect(sheet.viewports).toHaveLength(1);
      const vp = sheet.viewports[0]!;
      expect(vp.view.kind).toBe('scheduleTable');
      if (vp.view.kind === 'scheduleTable') expect(vp.view.blocos).toHaveLength(2);
      expect(vp.size.w).toBeLessThanOrEqual(inner.x1 - inner.x0 + 1e-6);
      expect(vp.size.h).toBeLessThanOrEqual(inner.y1 - inner.y0 + 1e-6);
      expect(vp.at.x).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
      expect(vp.at.y).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
      expect(vp.at.x + vp.size.w).toBeLessThanOrEqual(inner.x1 + 1e-6);
      expect(vp.at.y + vp.size.h).toBeLessThanOrEqual(inner.y1 + 1e-6);
      const encostaCarimbo = vp.at.x < stamp.x + stamp.w && stamp.x < vp.at.x + vp.size.w && vp.at.y < stamp.y + stamp.h && stamp.y < vp.at.y + vp.size.h;
      expect(encostaCarimbo).toBe(false);
      const lista = buildSheetDrawList(s.project, sheetId, 'pt')!;
      const textos = lista.groups.flatMap((g) => g.texts.map((t) => t.text));
      cabecalhos += textos.filter((t) => t === 'COMP. UNIT. (cm)').length;
      titulos += textos.filter((t) => t === 'Tabela de ferros').length;
      n1 += textos.filter((t) => t === 'N1').length;
    }
    expect(cabecalhos).toBe(4);
    // 4 blocos da tabela + 2 legendas de vista das duas folhas.
    expect(titulos).toBe(6);
    expect(n1).toBe(30);
  });

  it('coloca a tabela dos pesos como quadro próprio e a lista nas vistas do projeto', () => {
    const s = projetoBase();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
    const fontes = gruposDeVistas(s.project, 'pt').find((g) => g.tipo === 'schedule')?.fontes ?? [];
    expect(fontes.some((f) => f.key === 'sched:tabelaPesos')).toBe(true);
    const r = colocarTabelaFerrosNaPrancha(s, null, { tabela: 'tabelaPesos', perdaPct: 10 });
    expect(r.paginas).toBe(1);
    const sheet = sheetOf(s.project, r.sheetId)!;
    const vp = sheet.viewports[0]!;
    expect(vp.view).toMatchObject({ kind: 'scheduleTable', table: 'tabelaPesos', perdaPct: 10 });
    const textos = buildSheetDrawList(s.project, r.sheetId, 'pt')!.groups.flatMap((g) => g.texts.map((t) => t.text));
    expect(textos).toContain('Tabela dos pesos');
    expect(textos).toContain('PESO (kg) +10,00%');
  });
});

describe('fluidez da tabela de ferros com escopo e paginação em cenário grande', () => {
  it('selecionar, escolher elementos ou mover outro elemento não recalcula os demais; fica no teto de tempo', () => {
    const n = 120;
    const s = cenarioPilares(n);
    zerarEstatisticasTabelaFerros();
    const t0 = performance.now();
    const cheia = tabelaFerrosDoProjeto(s.project);
    const frio = performance.now() - t0;
    expect(cheia.linhas.length).toBe(n * 2);
    expect(estatisticasTabelaFerros()).toEqual({ geracoes: n, reusos: 0 });

    // Consultar de novo ou restringir a seleção reaproveita o cache por elemento.
    const antesEscopo = estatisticasTabelaFerros();
    expect(tabelaFerrosDoProjeto(s.project, { elementoIds: ['c0', 'c1'] }).linhas).toHaveLength(4);
    expect(estatisticasTabelaFerros().geracoes).toBe(antesEscopo.geracoes);
    expect(estatisticasTabelaFerros().reusos).toBe(antesEscopo.reusos + 2);

    // Mover um elemento fora do escopo não recalcula nada no escopo.
    let antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['c5'], transform: { kind: 'translate', d: { x: 0.5, y: 0.5 } } });
    tabelaFerrosDoProjeto(s.project, { elementoIds: ['c0', 'c1'] });
    expect(estatisticasTabelaFerros().geracoes).toBe(antes.geracoes);
    // Aquece a tabela cheia (o elemento fora do escopo foi invalidado uma vez).
    tabelaFerrosDoProjeto(s.project);

    // Mover um do escopo recalcula só ele.
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    tabelaFerrosDoProjeto(s.project, { elementoIds: ['c0', 'c1'] });
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(1);

    // Cada ferramenta de Modificar no cenário grande recalcula só o elemento afetado.
    for (const passo of [
      () => s.exec({ type: 'transform', ids: ['c1'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } }),
      () => s.exec({ type: 'transform', ids: ['c2'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } }),
      () => s.exec({ type: 'transform', ids: ['c3'], transform: { kind: 'translate', d: { x: 2, y: 0 } }, copy: { idMap: { c3: 'c3copy' } } }),
    ]) {
      antes = estatisticasTabelaFerros();
      passo();
      tabelaFerrosDoProjeto(s.project);
      expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(1);
    }
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'updateElements', ids: ['c4'], patch: { height: 3.2 } });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'cNovo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 40, y: 0 }, height: 3, marca: 'PNOVO' }) });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(2);

    const t1 = performance.now();
    for (let i = 0; i < 10; i++) tabelaFerrosDoProjeto(s.project);
    const quente = (performance.now() - t1) / 10;
    const r = colocarTabelaFerrosNaPrancha(s, null);
    const tTabela = performance.now() - t1;
    expect(r.paginas).toBeGreaterThanOrEqual(1);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] tabela de ferros melhorias (120 pilares): frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(2)} ms, prancha ${tTabela.toFixed(0)} ms`);
    expect(frio).toBeLessThan(8000);
    expect(quente).toBeLessThan(100);
    expect(tTabela).toBeLessThan(3000);
  }, 120_000);
});
