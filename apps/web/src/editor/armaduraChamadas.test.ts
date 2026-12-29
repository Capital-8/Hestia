import { beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  chamadasDoElemento,
  createEmptyProject,
  estatisticasTabelaFerros,
  zerarEstatisticasTabelaFerros,
  elementTagText,
  isColumn,
  makeColumn,
  makeLevel,
  posicoesDoElemento,
  sectionAnnotationsOf,
  type ArmaduraDef,
} from '@hestia/model';
import { elementTagOps } from '@hestia/render/src/plan/tags.ts';
import { defaultPaint } from '@hestia/render/src/plan/style.ts';
import { editor } from './controller.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';
import { etiquetarArmaduras } from './armaduraChamadas.ts';
import { tagAllNotTagged } from './tagActions.ts';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (): ArmaduraDef => ({ papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function projetoComPilares(n = 4): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Chamadas'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  for (let i = 0; i < n; i++) {
    s.exec({
      type: 'addColumn',
      column: makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: (i % 2) * 2, y: Math.floor(i / 2) * 2 }, height: 3, marca: `P${i + 1}` }),
    });
  }
  return s;
}

function iniciarPlanta(s: ProjectStore): void {
  editor.load(s.project, 'teste.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null, options: DEFAULT_OPTIONS });
}

describe('Etiquetar armaduras na vista', () => {
  beforeEach(() => { useUi.setState({ options: DEFAULT_OPTIONS, selection: [] }); });

  it('cria chamadas N com líder e cotas na planta; repetir não duplica', () => {
    const s = projetoComPilares(1);
    iniciarPlanta(s);
    const r = etiquetarArmaduras();
    expect(r.tags).toBe(2); // 4 N1 longitudinal + 16 N2 estribo
    expect(r.cotas).toBeGreaterThan(0);
    const tags = editor.project.levels[0]!.tags ?? [];
    expect(tags).toHaveLength(2);
    expect(tags.every((t) => t.armadura?.chave && t.leader === true)).toBe(true);
    expect(tags.map((t) => elementTagText(editor.project, t)).sort()).toEqual(['16 N2 ø5,0 c/20 C=112', '4 N1 ø12,5 C=294']);
    const dims = editor.project.levels[0]!.dimensions ?? [];
    expect(dims.length).toBe(r.cotas);
    expect(dims.every((d) => d.unit === 'cm' && d.showUnit === false)).toBe(true);
    // Idempotente: nada novo entra e nada é recalculado à toa.
    const versao = editor.store.version;
    expect(etiquetarArmaduras()).toMatchObject({ tags: 0, cotas: 0 });
    expect(editor.store.version).toBe(versao);
    // Desfazer/refazer em um passo devolve/remove tag e cotas juntos.
    editor.undo();
    expect((editor.project.levels[0]!.tags ?? []).length).toBe(0);
    editor.redo();
    expect((editor.project.levels[0]!.tags ?? []).length).toBe(2);
  });

  it('etiqueta só os selecionados quando há seleção estrutural', () => {
    const s = projetoComPilares(2);
    iniciarPlanta(s);
    useUi.setState({ selection: ['c1'] });
    const r = etiquetarArmaduras();
    expect(r.elementos).toBe(1);
    const tags = editor.project.levels[0]!.tags ?? [];
    expect(tags.map((t) => t.hostId)).toEqual(['c1', 'c1']);
    // Depois, sem seleção, etiqueta as armaduras restantes da vista.
    useUi.setState({ selection: [] });
    const r2 = etiquetarArmaduras();
    expect(r2.tags).toBe(2);
    expect(new Set((editor.project.levels[0]!.tags ?? []).map((t) => t.hostId))).toEqual(new Set(['c0', 'c1']));
  });

  it('cria as chamadas e os cotas na vista de corte/elevação, gravando em view.annotations', () => {
    const s = projetoComPilares(1);
    s.exec({ type: 'addView', view: { id: 'v1', name: 'Elevação Sul', kind: 'elevation', a: { x: -2, y: -2 }, b: { x: 4, y: -2 }, depth: 10 } });
    editor.load(s.project, 'teste.hestia.json');
    useUi.setState({ view: 'section', sectionId: 'v1', levelId: 'lv_0', selection: [], hover: null, options: DEFAULT_OPTIONS });
    const r = etiquetarArmaduras();
    expect(r.tags).toBe(2);
    const a = sectionAnnotationsOf(editor.project.views.find((v) => v.id === 'v1'));
    expect(a.tags).toHaveLength(2);
    expect(a.dimensions.length).toBe(r.cotas);
    expect(a.tags.every((t) => t.armadura)).toBe(true);
  });

  it('a propriedade de visibilidade "Chamadas" oculta só as chamadas, sem apagar as anotações', () => {
    const s = projetoComPilares(1);
    iniciarPlanta(s);
    etiquetarArmaduras();
    const p = editor.project;
    const on = elementTagOps(p, 'lv_0', defaultPaint('annotation', 100), 100, { selection: [] });
    expect(on.labels.some((l) => l.text.includes('N1'))).toBe(true);
    const off = elementTagOps(p, 'lv_0', defaultPaint('annotation', 100), 100, { selection: [], mostrarArmaduraChamadas: false });
    expect(off.labels.some((l) => l.text.includes('N1'))).toBe(false);
    // A opção entra nos gráficos da vista e é validada pelo comando de gráficos.
    editor.store.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { showArmaduraChamadas: false } });
    expect(editor.project.levels[0]!.graphics?.showArmaduraChamadas).toBe(false);
    expect(() => editor.store.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { showArmaduraChamadas: 'no' as unknown as boolean } })).toThrow();
  });
});

describe('Etiquetar todos: marca estrutural e espalhamento', () => {
  it('usa a marca estrutural (não o código do tipo) e não empilha as etiquetas no mesmo ponto', () => {
    const s = projetoComPilares(4);
    iniciarPlanta(s);
    const n = tagAllNotTagged({ categories: new Set(['column']) });
    expect(n).toBe(4);
    const tags = editor.project.levels[0]!.tags ?? [];
    expect(tags).toHaveLength(4);
    const textos = tags.map((t) => elementTagText(editor.project, t));
    expect(textos.sort()).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(textos.some((t) => t.includes('PL-01'))).toBe(false);
    // Posições distintas e caixas sem sobreposição (o afastamento espalha).
    expect(new Set(tags.map((t) => `${t.at.x.toFixed(3)},${t.at.y.toFixed(3)}`)).size).toBe(4);
    for (let i = 0; i < tags.length; i++) {
      for (let j = i + 1; j < tags.length; j++) {
        const a = tags[i]!, b = tags[j]!;
        const dx = Math.abs(a.at.x - b.at.x);
        const dy = Math.abs(a.at.y - b.at.y);
        expect(dx > 0.15 || dy > 0.15).toBe(true);
      }
    }
  });
});

describe('fluidez: projeto grande (10 pavimentos, 400 elementos com armadura)', () => {
  function cenarioGrande(): ProjectStore {
    const s = new ProjectStore(createEmptyProject('Grande'));
    s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
    for (let pav = 1; pav <= 9; pav++) {
      s.exec({ type: 'upsertLevel', level: makeLevel({ id: `lv_${pav}`, name: `Pavimento ${pav + 1}`, elevation: pav * 3 }) });
    }
    for (let lv = 0; lv <= 9; lv++) {
      for (let i = 0; i < 40; i++) {
        const id = `c_${lv}_${i}`;
        s.exec({
          type: 'addColumn',
          column: makeColumn({ id, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x: (i % 10) * 2, y: Math.floor(i / 10) * 2 }, height: 3, marca: `P${lv}_${i + 1}` }),
        });
      }
    }
    return s;
  }

  beforeEach(() => { useUi.setState({ options: DEFAULT_OPTIONS, selection: [] }); });

  it('etiquetar, redesenhar, selecionar e mover um elemento não recalcula os outros (com teto de tempo)', () => {
    const s = cenarioGrande();
    zerarEstatisticasTabelaFerros();
    expect(Object.keys(s.project.elements)).toHaveLength(400);
    editor.load(s.project, 'grande.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null, options: DEFAULT_OPTIONS });
    const t0 = performance.now();
    for (let lv = 0; lv <= 9; lv++) {
      useUi.setState({ levelId: `lv_${lv}` });
      etiquetarArmaduras();
    }
    const tempoEtiquetar = performance.now() - t0;
    const p = editor.project;
    const totalTags = p.levels.reduce((n, l) => n + (l.tags ?? []).length, 0);
    expect(totalTags).toBe(800); // 400 pilares × 2 posições
    expect(p.levels.reduce((n, l) => n + (l.dimensions ?? []).length, 0)).toBeGreaterThan(400);
    // Geração de armadura: cada elemento uma vez; cotas e chamadas reutilizam o cache do mesmo elemento.
    expect(estatisticasTabelaFerros().geracoes).toBe(400);

    // Redesenhar as chamadas e selecionar/arrastar uma etiqueta (updateTag) não gera armadura de novo.
    const antesDesenho = estatisticasTabelaFerros();
    const tag0 = p.levels[0]!.tags![0]!;
    for (const l of p.levels) {
      elementTagOps(p, l.id, defaultPaint('annotation', 100), 100, { selection: [tag0.id] });
    }
    const depoisDesenho = estatisticasTabelaFerros();
    expect(depoisDesenho.geracoes - antesDesenho.geracoes).toBe(0);
    expect(depoisDesenho.reusos).toBeGreaterThan(antesDesenho.reusos);

    // Arrastar a chamada (updateTag) é anotação: não recalcula armadura de ninguém.
    const versao = editor.store.version;
    const t1 = performance.now();
    editor.store.exec({ type: 'updateTag', levelId: 'lv_0', id: tag0.id, patch: { at: { x: tag0.at.x + 0.1, y: tag0.at.y + 0.1 }, armadura: { ...tag0.armadura!, manual: true } } });
    expect(performance.now() - t1).toBeLessThan(200);
    expect(estatisticasTabelaFerros().geracoes).toBe(400);
    expect(editor.store.version).toBeGreaterThan(versao);
    editor.undo();
    expect((editor.project.levels[0]!.tags!.find((t) => t.id === tag0.id)!.armadura as { manual?: boolean }).manual).not.toBe(true);

    // Mover um pilar recalcula só ele; os demais 399 seguem em cache.
    const antesMover = estatisticasTabelaFerros();
    const t2 = performance.now();
    editor.store.exec({ type: 'transform', ids: ['c_0_0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    chamadasDoElemento(editor.project, 'c_0_0');
    expect(performance.now() - t2).toBeLessThan(1000);
    const depoisMover = estatisticasTabelaFerros();
    expect(depoisMover.geracoes - antesMover.geracoes).toBe(1);
    expect(depoisMover.reusos).toBeGreaterThanOrEqual(antesMover.reusos);

    // Inserir um elemento novo gera só o novo; apagar/desfazer não mexe na numeração dos outros.
    const antesInserir = estatisticasTabelaFerros();
    editor.store.exec({ type: 'addColumn', column: makeColumn({ id: 'c_novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 99, y: 99 }, height: 3, marca: 'PNOVO' }) });
    const novos = chamadasDoElemento(editor.project, 'c_novo');
    expect(novos).toHaveLength(2);
    expect(estatisticasTabelaFerros().geracoes - antesInserir.geracoes).toBe(1);
    // Numeração das posições de um pilar antigo não mudou.
    expect(posicoesDoElemento(editor.project, 'c_0_1').map((x) => x.posicao)).toEqual(['N1', 'N2']);

    // Ferramentas de Modificar nos elementos estruturais com as chamadas presentes: só o alvo é tocado.
    const alvos = (id: string): boolean => isColumn(editor.project.elements[id]);
    for (const cmd of [
      { type: 'transform' as const, ids: ['c_0_1'], transform: { kind: 'rotate' as const, about: { x: 0, y: 0 }, angle: Math.PI / 2 } },
      { type: 'transform' as const, ids: ['c_0_2'], transform: { kind: 'mirror' as const, a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } },
      { type: 'transform' as const, ids: ['c_0_3'], transform: { kind: 'translate' as const, d: { x: 0.2, y: 0 } }, copy: { idMap: { c_0_3: 'c_0_3_copia' } } },
    ]) {
      const antes = editor.project;
      const tb = performance.now();
      editor.store.exec(cmd);
      expect(performance.now() - tb).toBeLessThan(1000);
      const ids = new Set(cmd.ids);
      const alterados = [...new Set([...Object.keys(antes.elements), ...Object.keys(editor.project.elements)])]
        .filter((id) => antes.elements[id] !== editor.project.elements[id]);
      expect(alterados.every((id) => ids.has(id) || id === 'c_0_3_copia')).toBe(true);
    }
    expect(alvos('c_0_1')).toBe(true);

    // Teto de tempo folgado para o cenário grande (10 pavimentos, 400 elementos, 800 chamadas).
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] etiquetar armaduras 400 elementos / 800 chamadas: ${tempoEtiquetar.toFixed(0)} ms`);
    expect(tempoEtiquetar).toBeLessThan(15000);
  }, 120_000);
});
