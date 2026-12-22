import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makeLevel,
  makePile,
  makeSlab,
  pileTypeMap,
  projectSheets,
  sheetOf,
  type ArmaduraDef,
  type Element,
  type Project,
  viewportIssue,
} from '@hestia/model';
import { editor } from './controller.ts';
import { colocarDetalheNaPrancha } from './detalhamentoAcoes.ts';
import { blocosDaPrancha, detalharElemento } from '@hestia/render';
import { layoutDetalheEmPapel } from './detalheLayout.ts';
import {
  estadoDetalhe,
  estatisticasDetalhamento,
  gerarDetalhe,
  listarDetalhamentos,
  marcaDoElementoDetalhavel,
  zerarEstatisticasDetalhamento,
  type TipoDetalhamento,
} from './detalhamentoEstrutural.ts';
import { I18N, t } from './i18n.ts';
import { activateView, tabOf } from './viewTabActions.ts';
import { useUi } from './state.ts';
import { DetalheView } from '../ui/detalhe/DetalheView.tsx';
import { DetalhamentosTree } from '../ui/browser/Detalhamentos.tsx';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (bitolaMm = 5): ArmaduraDef => ({ papel: 'estribo', bitolaMm, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });
const malha = (dir: 'x' | 'y', bitolaMm = 10): ArmaduraDef => ({ papel: 'malha', direcao: dir, face: 'inferior', bitolaMm, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' });

/** Projeto pequeno com as seis categorias detalháveis e armadura definida. */
function projetoPequeno(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Detalhamento'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [long(10, 2), estribo()] } });
  s.exec({ type: 'upsertFootingType', footingType: { ...s.project.footingTypes!['ft_iso_100x100']!, armadura: [malha('x'), malha('y')] } });
  s.exec({ type: 'upsertPileType', pileType: { ...pileTypeMap(s.project)['pt_conc_30']!, armadura: [long(12.5, 6), estribo(6.3)] } });
  s.exec({
    type: 'upsertSlabType',
    slabType: {
      ...s.project.slabTypes['ls_mac12']!,
      estrutural: true,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 15, gancho: 90 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 20, gancho: 90 },
      ],
    },
  });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, marca: 'V1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 's1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'S1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'b1', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 0, y: 6 }, marca: 'B1' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'e1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 4, y: 4 }, length: 4, marca: 'E1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 10 }, { x: 4, y: 10 }, { x: 4, y: 14 }, { x: 0, y: 14 }], marca: 'L1' }) });
  return s;
}

function projetoGrande(): ProjectStore {
  const p: Project = { ...createEmptyProject('Grande'), levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })], elements: {} };
  const el: Record<string, Element> = {};
  let ordem = 1;
  const add = (e: object): void => {
    const x = e as { id: string };
    el[x.id] = { ...(e as Element), order: ordem++ } as Element;
  };
  for (let i = 0; i < 100; i++) {
    // Todas diferentes entre si: o pior caso da árvore é não juntar nenhuma peça.
    add(makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: i % 10, y: Math.floor(i / 10) }, height: 3 + i * 0.01, marca: `P${i}` }));
    add(makeBeam({ id: `v${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i % 10, y: Math.floor(i / 10) }, b: { x: (i % 10) + 1 + i * 0.01, y: Math.floor(i / 10) }, marca: `V${i}` }));
  }
  for (let i = 0; i < 80; i++) add(makeFooting({ id: `s${i}`, typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: i % 10, y: 20 + Math.floor(i / 10) }, marca: `S${i}` }));
  for (let i = 0; i < 60; i++) add(makePile({ id: `e${i}`, typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: i % 10, y: 40 + Math.floor(i / 10) }, length: 4, marca: `E${i}` }));
  for (let i = 0; i < 60; i++) {
    add(makeSlab({
      id: `l${i}`,
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: [{ x: i % 10, y: 60 + Math.floor(i / 10) * 3 }, { x: (i % 10) + 2, y: 60 + Math.floor(i / 10) * 3 }, { x: (i % 10) + 2, y: 63 + Math.floor(i / 10) * 3 }, { x: i % 10, y: 63 + Math.floor(i / 10) * 3 }],
      marca: `L${i}`,
    }));
  }
  p.elements = el;
  return new ProjectStore(p);
}

beforeEach(() => {
  useUi.setState({ view: 'plan', levelId: 'lv_0', detalheElementId: null, sheetId: null, openViews: [{ kind: 'plan', levelId: 'lv_0' }] });
  zerarEstatisticasDetalhamento();
});

describe('detalhamento estrutural no app: lista, estado e aba', () => {
  it('lista um item por elemento detalhável, nas seis categorias, com a marca estrutural', () => {
    const s = projetoPequeno();
    const itens = listarDetalhamentos(s.project);
    expect(itens.map((i) => i.id)).toEqual(['c1', 'v1', 's1', 'b1', 'e1', 'l1']);
    expect(itens.map((i) => i.tipo)).toEqual(['pilar', 'viga', 'sapata', 'bloco', 'estaca', 'laje'] satisfies TipoDetalhamento[]);
    expect(itens.map((i) => i.marca)).toEqual(['P1', 'V1', 'S1', 'B1', 'E1', 'L1']);
    expect(marcaDoElementoDetalhavel(itens[1]!.elemento)).toBe('V1');
    expect(estatisticasDetalhamento().geracoes).toBe(0);
  });

  it('o indicador não acusa nada antes de gerar, fica atualizado depois e desatualiza quando o elemento muda', () => {
    const s = projetoPequeno();
    expect(estadoDetalhe(s.project, 'v1')).toBe('naoGerado');
    const detalhe = gerarDetalhe(s, 'v1', { lang: 'pt' });
    expect(detalhe?.desenhos.length).toBeGreaterThan(0);
    expect(estatisticasDetalhamento().geracoes).toBe(1);
    expect(estadoDetalhe(s.project, 'v1')).toBe('atualizado');
    expect(estatisticasDetalhamento().geracoes).toBe(1);
    s.exec({ type: 'updateElements', ids: ['v1'], patch: { marca: 'V9' } });
    expect(estadoDetalhe(s.project, 'v1')).toBe('desatualizado');
    expect(estatisticasDetalhamento().geracoes).toBe(1);
    const novo = gerarDetalhe(s, 'v1', { lang: 'pt' });
    expect(novo?.marca).toBe('V9');
    expect(estatisticasDetalhamento().geracoes).toBe(2);
    expect(estadoDetalhe(s.project, 'v1')).toBe('atualizado');
  });

  it('abre a aba do detalhamento pela mesma mecânica das vistas e pranchas', () => {
    const s = projetoPequeno();
    editor.load(s.project, 'detalhe.hestia.json');
    activateView({ kind: 'detalhe', elementId: 'v1' });
    expect(useUi.getState().view).toBe('detalhe');
    expect(useUi.getState().detalheElementId).toBe('v1');
    expect(useUi.getState().openViews.some((v) => v.kind === 'detalhe' && v.elementId === 'v1')).toBe(true);
    expect(tabOf(editor.project, { kind: 'detalhe', elementId: 'v1' })).toEqual({ icon: 'detail', label: 'Detalhamento · V1' });
  });

  it('a aba desenha cada DesenhoDetalhe em colunas/linhas com título e escala, sem recalcular em re-render', () => {
    const s = projetoPequeno();
    editor.load(s.project, 'detalhe.hestia.json');
    const d = gerarDetalhe(editor.store, 'v1', { lang: 'pt' })!;
    const folha = layoutDetalheEmPapel(d);
    expect(folha.desenhos).toHaveLength(d.desenhos.length);
    expect(folha.colunas).toBeGreaterThanOrEqual(1);
    expect(folha.linhas).toBeGreaterThanOrEqual(1);
    const textos = folha.partes.texts.map((x) => x.text);
    for (const desenho of d.desenhos) {
      // Na composição o título é o impresso no próprio desenho; as tabelas e os ganchos trazem o seu cabeçalho em maiúsculas.
      if (desenho.tipo !== 'tabela' && desenho.tipo !== 'simbologia' && desenho.tipo !== 'ganchos') expect(textos.join('|')).toContain(desenho.titulo.split(' ')[0]!);
      if (desenho.textoEscala && desenho.tipo !== 'tabela' && desenho.tipo !== 'ganchos') expect(textos).toContain(desenho.textoEscala);
    }
    expect(folha.partes.paths.length).toBeGreaterThan(0);
    expect(folha.partes.fills.length).toBeGreaterThan(0);
    // A lista de desenho do gerador é consumida pelo mesmo conversor de papel da prancha.
    expect(d.desenhos[0]!.lista.strokes.length).toBeGreaterThan(0);

    // Abrir a aba num projeto recém-carregado gera uma vez; o mesmo render de novo reutiliza o resultado.
    const s2 = projetoPequeno();
    editor.load(s2.project, 'detalhe2.hestia.json');
    zerarEstatisticasDetalhamento();
    const html = renderToStaticMarkup(createElement(DetalheView, { elementId: 'v1' }));
    expect(html).toContain('detalhe-svg');
    expect(html).toContain('detalhe-estado');
    expect(html).toContain('ESC 1:50');
    expect(estatisticasDetalhamento().geracoes).toBe(1);
    // Outro render da mesma aba (redesenho/pan/zoom não geram de novo) reutiliza o resultado.
    const html2 = renderToStaticMarkup(createElement(DetalheView, { elementId: 'v1' }));
    expect(html2).toBe(html);
    expect(estatisticasDetalhamento().geracoes).toBe(1);
  });

  it('mostra os avisos do gerador numa faixa discreta', () => {
    const s = projetoPequeno();
    s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [] } });
    editor.load(s.project, 'detalhe.hestia.json');
    const html = renderToStaticMarkup(createElement(DetalheView, { elementId: 'v1' }));
    expect(html).toContain('data-avisos="sem-armadura"');
    expect(html).toContain(t('pt', 'det031_aviso_sem_armadura'));
  });
});

describe('colocar o detalhamento na prancha', () => {
  const vistas = (s: ProjectStore, sheetId: string) => sheetOf(s.project, sheetId)!.viewports;

  it('cria a folha do tipo e do pavimento com a composição da aba, sem moldura e sem repetir', () => {
    const s = projetoPequeno();
    const r = colocarDetalheNaPrancha(s, 'v1');
    expect(r.criouPrancha).toBe(true);
    const sheet = sheetOf(s.project, r.sheetId)!;
    expect(sheet.name).toBe(`Vigas – ${s.project.levels.find((n) => n.id === 'lv_0')!.name}`);
    expect(sheet.size).toBe('A1');
    const det = detalharElemento(s.project, 'v1', { lang: 'pt', perfil: 'cor' })!;
    const desenhos = vistas(s, r.sheetId).map((v) => (v.view.kind === 'armaduraDetail' ? v.view.desenho : null));
    expect(desenhos).toEqual(blocosDaPrancha(det).map((b) => b.desenho));
    expect(vistas(s, r.sheetId).every((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === 'v1' && v.frame === false)).toBe(true);
    for (const v of vistas(s, r.sheetId)) expect(viewportIssue(sheet, v)).toBeNull();

    // Pedir de novo abre a folha que já tem o desenho, sem duplicar.
    const de_novo = colocarDetalheNaPrancha(s, 'v1');
    expect(de_novo.sheetId).toBe(r.sheetId);
    expect(de_novo.criouPrancha).toBe(false);
    expect(projectSheets(s.project)).toHaveLength(1);
    expect(vistas(s, r.sheetId)).toHaveLength(r.viewportIds.length);
    // Um único desfazer remove a prancha inteira (prancha + vistas).
    s.undo();
    expect(projectSheets(s.project)).toHaveLength(0);
  });

  it('separa pilares, vigas e fundação em folhas próprias e respeita a folha escolhida', () => {
    const s = projetoPequeno();
    const r1 = colocarDetalheNaPrancha(s, 'c1');
    expect(sheetOf(s.project, r1.sheetId)!.name.startsWith('Pilares – ')).toBe(true);
    const antes = vistas(s, r1.sheetId).length;
    const r2 = colocarDetalheNaPrancha(s, 'v1', { sheetId: r1.sheetId });
    expect(r2.criouPrancha).toBe(false);
    expect(r2.sheetId).toBe(r1.sheetId);
    expect(vistas(s, r1.sheetId)).toHaveLength(antes + r2.viewportIds.length);
    const r3 = colocarDetalheNaPrancha(s, 's1');
    expect(r3.criouPrancha).toBe(true);
    expect(sheetOf(s.project, r3.sheetId)!.name).toBe('Fundação');
    const r4 = colocarDetalheNaPrancha(s, 'e1');
    expect(r4.sheetId).toBe(r3.sheetId);
  });

  it('laje vai para a folha de lajes do pavimento', () => {
    const s = projetoPequeno();
    const r = colocarDetalheNaPrancha(s, 'l1');
    expect(sheetOf(s.project, r.sheetId)!.name.startsWith('Lajes – ')).toBe(true);
    expect(r.viewportIds.length).toBeGreaterThan(0);
  });
});

describe('categoria Detalhamentos: 400 elementos e marcação', () => {
  it('abrir a categoria num projeto grande não gera nenhum desenho e a lista é leve', () => {
    const s = projetoGrande();
    editor.load(s.project, 'grande.hestia.json');
    zerarEstatisticasDetalhamento();
    const t0 = performance.now();
    const itens = listarDetalhamentos(editor.project);
    const dtLista = performance.now() - t0;
    expect(itens).toHaveLength(400);
    expect(estatisticasDetalhamento().geracoes).toBe(0);
    const t1 = performance.now();
    const html = renderToStaticMarkup(createElement(DetalhamentosTree));
    const dtHtml = performance.now() - t1;
    expect(html).toContain('data-node="g:detalhamentos"');
    expect(html).toContain('Detalhamentos');
    // Grupos grandes começam fechados: só os cabeçalhos com contador são montados.
    for (const g of ['g:det:fundacao', 'g:det:pilar', 'g:det:pilar:lv_0', 'g:det:viga', 'g:det:laje', 'g:det:resumos']) expect(html).toContain(`data-node="${g}"`);
    // nada foi desenhado ainda: os cabeçalhos mostram só a contagem
    expect(html).not.toContain('desatualizados</span>');
    expect(estatisticasDetalhamento().geracoes).toBe(0);
    // Gerar um dos 400 (abrir a aba) conta uma geração só; selecionar ou editar outro não gera nem invalida os demais.
    gerarDetalhe(editor.store, 'v0', { lang: 'pt' });
    expect(estatisticasDetalhamento().geracoes).toBe(1);
    expect(estadoDetalhe(editor.project, 'v0')).toBe('atualizado');
    expect(estadoDetalhe(editor.project, 'v1')).toBe('naoGerado');
    useUi.setState({ selection: ['v0'] });
    expect(estatisticasDetalhamento().geracoes).toBe(1);
    editor.store.exec({ type: 'updateElements', ids: ['v1'], patch: { marca: 'VX' } });
    expect(estadoDetalhe(editor.project, 'v0')).toBe('atualizado');
    expect(estadoDetalhe(editor.project, 'v1')).toBe('naoGerado');
    expect(estatisticasDetalhamento().geracoes).toBe(1);
    console.log(`DETALHAMENTOS 400 itens: lista ${dtLista.toFixed(1)} ms, categoria ${dtHtml.toFixed(1)} ms, gerações ${estatisticasDetalhamento().geracoes}`);
    expect(dtLista).toBeLessThan(100);
    expect(dtHtml).toBeLessThan(400);
  });

  it('o item mostra marca, categoria e o indicador atualizado/desatualizado', () => {
    const s = projetoPequeno();
    editor.load(s.project, 'detalhe.hestia.json');
    let html = renderToStaticMarkup(createElement(DetalhamentosTree));
    expect(html).toContain('data-node="det:v1"');
    expect(html).toContain('V1');
    expect(html).toContain('Viga');
    expect(html).not.toContain('data-estado=');
    gerarDetalhe(editor.store, 'v1', { lang: 'pt' });
    html = renderToStaticMarkup(createElement(DetalhamentosTree));
    expect(html).toContain('data-estado="atualizado"');
    expect(html).toContain('Atualizado');
    editor.store.exec({ type: 'updateElements', ids: ['v1'], patch: { marca: 'V2' } });
    html = renderToStaticMarkup(createElement(DetalhamentosTree));
    expect(html).toContain('data-estado="desatualizado"');
    expect(html).toContain('Desatualizado');
    expect(html).toContain('V2');
  });

  it('os textos novos existem nos sete idiomas, sem vazio', () => {
    const chaves = Object.keys(I18N.pt).filter((k) => k.startsWith('det031_'));
    expect(chaves.length).toBeGreaterThanOrEqual(25);
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dic[k], `${lang} ${k}`).toBeTruthy();
    }
    expect(I18N.pt.det031_categoria).toBe('Detalhamentos');
    expect(I18N.en.det031_categoria).toBe('Detailing');
    expect(I18N.pt.det031_atualizado).toBe('Atualizado');
    expect(I18N.en.det031_desatualizado).toBe('Out of date');
  });
});
