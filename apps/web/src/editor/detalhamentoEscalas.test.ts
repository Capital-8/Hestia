import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  SCHEMA_VERSION,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makeLevel,
  makePile,
  makeSlab,
  migrateProject,
  pileTypeMap,
  projectSheets,
  serializeProject,
  sheetInnerBox,
  sheetOf,
  type ArmaduraDef,
  type Element,
  type Project,
  type SheetViewport,
} from '@hestia/model';
import {
  armaduraDetailContentMm,
  armaduraDetailPartsOf,
  blocosDaPrancha,
  buildSheetDrawList,
  configuracaoEscalasDaPeca,
  detalharElemento,
  tamanhoDaVista,
  tipoEscalaDoDesenho,
} from '@hestia/render';
import { editor } from './controller.ts';
import { zerarEstatisticasDetalhamento, estatisticasDetalhamento, gerarDetalhe } from './detalhamentoEstrutural.ts';
import { colocarDetalheNaPrancha } from './detalhamentoAcoes.ts';
import {
  definirEscalaDetalhamentoElemento,
  definirEscalaDetalhamentoProjeto,
} from './detalhamentoEscalasAcoes.ts';
import { setViewportScaleAction } from './sheetActions.ts';
import { useI18n } from './i18n.ts';
import { useUi } from './state.ts';
import { DetalheView } from '../ui/detalhe/DetalheView.tsx';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (bitolaMm = 5): ArmaduraDef => ({ papel: 'estribo', bitolaMm, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });
const malha = (dir: 'x' | 'y', bitolaMm = 10): ArmaduraDef => ({ papel: 'malha', direcao: dir, face: 'inferior', bitolaMm, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' });

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Escalas'));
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
  s.exec({ type: 'addPile', pile: makePile({ id: 'e1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 4, y: 4 }, length: 4, marca: 'E1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 10 }, { x: 4, y: 10 }, { x: 4, y: 14 }, { x: 0, y: 14 }], marca: 'L1' }) });
  return s;
}

const centro = (v: SheetViewport): { x: number; y: number } => ({ x: v.at.x + v.size.w / 2, y: v.at.y + v.size.h / 2 });

function textosDaPrancha(s: ProjectStore, sheetId: string): string[] {
  const list = buildSheetDrawList(s.project, sheetId, 'pt')!;
  return list.groups.flatMap((g) => g.texts.map((x) => x.text));
}

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useUi.setState({ view: 'plan', levelId: 'lv_0', detalheElementId: null, sheetId: null, selection: [], openViews: [{ kind: 'plan', levelId: 'lv_0' }] });
  zerarEstatisticasDetalhamento();
});

describe('escalas dos desenhos de detalhamento: padrão do projeto', () => {
  it('aplica a escala por tipo (elevação, corte, barras desdobradas, ganchos e planta) sem esticar textos, cotas nem espessuras', () => {
    const s = projeto();
    const antes = {
      viga: detalharElemento(s.project, 'v1', { lang: 'pt', perfil: 'cor' })!,
      sapata: detalharElemento(s.project, 's1', { lang: 'pt', perfil: 'cor' })!,
      laje: detalharElemento(s.project, 'l1', { lang: 'pt', perfil: 'cor' })!,
    };
    expect(definirEscalaDetalhamentoProjeto(s, 'elevacao', 100)).toBeNull();
    expect(definirEscalaDetalhamentoProjeto(s, 'corte', 50)).toBeNull();
    expect(definirEscalaDetalhamentoProjeto(s, 'forma', 40)).toBeNull();
    expect(definirEscalaDetalhamentoProjeto(s, 'ganchos', 10)).toBeNull();
    expect(definirEscalaDetalhamentoProjeto(s, 'planta', 20)).toBeNull();
    const cfg = s.project.detalhamentoEscalas;
    expect(cfg).toEqual({ elevacao: 100, corte: 50, forma: 40, ganchos: 10, planta: 20 });

    const viga = detalharElemento(s.project, 'v1', { lang: 'pt', perfil: 'cor' })!;
    const des = <T extends { id: string; escala: number; textoEscala: string }>(d: { desenhos: T[] }, id: string): T => d.desenhos.find((x) => x.id === id)!;
    const elev = des(viga, 'elevacao');
    expect(elev.escala).toBe(100);
    expect(elev.textoEscala).toBe('ESC 1:100');
    expect(des(viga, 'corte-A').escala).toBe(50);
    expect(des(viga, 'corte-A').textoEscala).toBe('ESC 1:50');
    expect(des(viga, 'ganchos').escala).toBe(10);
    expect(des(viga, 'ganchos').textoEscala).toBe('ESC 1:10');
    const forma = viga.desenhos.find((d) => d.id.startsWith('forma-'))!;
    expect(forma.escala).toBe(40);
    expect(forma.textoEscala).toBe('ESC 1:40');

    const sapata = detalharElemento(s.project, 's1', { lang: 'pt', perfil: 'cor' })!;
    expect(des(sapata, 'planta').escala).toBe(20);
    expect(des(sapata, 'corte-A').escala).toBe(50);
    const laje = detalharElemento(s.project, 'l1', { lang: 'pt', perfil: 'cor' })!;
    expect(laje.desenhos.filter((d) => d.id.startsWith('planta-')).every((d) => d.escala === 20)).toBe(true);
    expect(des(laje, 'corte-A').escala).toBe(50);

    // O tamanho no papel acompanha a escala (desenho dividido pelo denominador), mas texto e espessura de linha são os mesmos mm.
    const elevAntes = des(antes.viga, 'elevacao');
    const formaAntes = antes.viga.desenhos.find((d) => d.id.startsWith('forma-'))!;
    const larguraMm = (d: { caixa: { minX: number; maxX: number }; escala: number }): number => ((d.caixa.maxX - d.caixa.minX) * 1000) / d.escala;
    expect(larguraMm(elev)).toBeLessThan(larguraMm(elevAntes) * 0.75);
    expect(larguraMm(forma)).not.toBeCloseTo(larguraMm(formaAntes), 3);
    const fontes = (d: { lista: { labels: { papel?: { fontMm?: number } }[] } }): number[] => [...new Set(d.lista.labels.map((l) => l.papel?.fontMm ?? 0))].sort((a, b) => a - b);
    expect(fontes(elev)).toEqual(fontes(elevAntes));
    expect(fontes(forma)).toEqual(fontes(formaAntes));
    const espessuras = (d: { lista: { strokes: { papel?: { mm?: number } }[] } }): number[] => [...new Set(d.lista.strokes.map((s) => s.papel?.mm ?? 0))].sort((a, b) => a - b);
    expect(espessuras(elev)).toEqual(espessuras(elevAntes));
    expect(espessuras(des(viga, 'corte-A'))).toEqual(espessuras(des(antes.viga, 'corte-A')));
  });

  it('a aba mostra a escala por tipo com "usar padrão do projeto" e o título acompanha a escolha', () => {
    const s = projeto();
    editor.load(s.project, 'escalas.hestia.json');
    let html = renderToStaticMarkup(createElement(DetalheView, { elementId: 'v1' }));
    expect(html).toContain('Escalas dos desenhos');
    expect(html).toContain('Usar padrão do projeto');
    expect(html).toContain('ESC 1:50');
    expect(definirEscalaDetalhamentoProjeto(s, 'elevacao', 100)).toBeNull();
    s.exec({ type: 'setEscalasDetalhamento', escalas: { ...(s.project.detalhamentoEscalas ?? {}), corte: 50 } }, 'projeto');
    editor.load(s.project, 'escalas2.hestia.json');
    html = renderToStaticMarkup(createElement(DetalheView, { elementId: 'v1' }));
    expect(html).toContain('ESC 1:100');
    expect(html).toContain('ESC 1:50');
  });

  it('projeto antigo sem os campos novos abre com as escalas de hoje e mantém SCHEMA_VERSION', () => {
    const s = projeto();
    const velho = JSON.parse(JSON.stringify(s.project)) as Record<string, unknown>;
    delete velho.detalhamentoEscalas;
    delete velho.detalhamentoEscalasPorElemento;
    const aberto = migrateProject(velho);
    expect(aberto.schemaVersion).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(37);
    expect(aberto.detalhamentoEscalas).toBeUndefined();
    expect(aberto.detalhamentoEscalasPorElemento).toBeUndefined();
    editor.load(aberto, 'antigo.hestia.json');
    expect(editor.project.detalhamentoEscalas).toBeUndefined();
    const store = new ProjectStore(aberto);
    const viga = detalharElemento(store.project, 'v1', { lang: 'pt', perfil: 'cor' })!;
    expect(viga.desenhos.find((d) => d.id === 'elevacao')!.escala).toBe(50);
    expect(viga.desenhos.find((d) => d.id === 'corte-A')!.escala).toBe(25);
    expect(viga.desenhos.find((d) => d.id === 'ganchos')!.escala).toBe(5);
    expect(detalharElemento(store.project, 's1', { lang: 'pt', perfil: 'cor' })!.desenhos.find((d) => d.id === 'planta')!.escala).toBe(25);
    expect(detalharElemento(store.project, 'l1', { lang: 'pt', perfil: 'cor' })!.desenhos.find((d) => d.id.startsWith('planta-'))!.escala).toBe(50);
    expect(detalharElemento(store.project, 'l1', { lang: 'pt', perfil: 'cor' })!.desenhos.find((d) => d.id === 'corte-A')!.escala).toBe(10);

    // Gravar os campos novos e reabrir preserva tudo sem mudar a versão do esquema.
    expect(definirEscalaDetalhamentoProjeto(store, 'elevacao', 100)).toBeNull();
    expect(definirEscalaDetalhamentoElemento(store, 'v1', 'corte', 50)).toBeNull();
    const reaberto = migrateProject(JSON.parse(serializeProject(store.project)));
    expect(reaberto.schemaVersion).toBe(SCHEMA_VERSION);
    expect(reaberto.detalhamentoEscalas).toEqual({ elevacao: 100 });
    expect(reaberto.detalhamentoEscalasPorElemento).toEqual({ v1: { corte: 50 } });
  });
});

describe('escalas por peça, grupo e prancha', () => {
  it('escala própria da peça sobrepõe o projeto, "usar padrão" volta, e um passo de desfazer restaura', () => {
    const s = projeto();
    expect(definirEscalaDetalhamentoProjeto(s, 'corte', 50)).toBeNull();
    expect(definirEscalaDetalhamentoElemento(s, 'v1', 'corte', 25)).toBeNull();
    let viga = detalharElemento(s.project, 'v1', { lang: 'pt', perfil: 'cor' })!;
    expect(viga.desenhos.find((d) => d.id === 'corte-A')!.escala).toBe(25);
    expect(viga.desenhos.find((d) => d.id === 'corte-A')!.textoEscala).toBe('ESC 1:25');
    // Atualizar (forçar geração) preserva a escolha.
    expect(gerarDetalhe(s, 'v1', { lang: 'pt' }, true)!.desenhos.find((d) => d.id === 'corte-A')!.escala).toBe(25);
    // Mudar o padrão do projeto não afeta o corte escolhido da peça.
    expect(definirEscalaDetalhamentoProjeto(s, 'corte', 100)).toBeNull();
    expect(detalharElemento(s.project, 'v1', { lang: 'pt', perfil: 'cor' })!.desenhos.find((d) => d.id === 'corte-A')!.escala).toBe(25);
    // Usar padrão do projeto volta a acompanhar o projeto.
    expect(definirEscalaDetalhamentoElemento(s, 'v1', 'corte', undefined)).toBeNull();
    viga = detalharElemento(s.project, 'v1', { lang: 'pt', perfil: 'cor' })!;
    expect(viga.desenhos.find((d) => d.id === 'corte-A')!.escala).toBe(100);
    // Desfazer um passo volta à escolha anterior.
    s.undo();
    expect(detalharElemento(s.project, 'v1', { lang: 'pt', perfil: 'cor' })!.desenhos.find((d) => d.id === 'corte-A')!.escala).toBe(25);
    s.undo();
    expect(s.project.detalhamentoEscalasPorElemento?.v1?.corte).toBe(25);
  });

  it('grupo de peças iguais usa a mesma escala, inclusive peça nova que entra depois', () => {
    const s = projeto();
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v2', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, marca: 'V2' }) });
    expect(definirEscalaDetalhamentoElemento(s, 'v1', 'elevacao', 100)).toBeNull();
    expect(detalharElemento(s.project, 'v2', { lang: 'pt', perfil: 'cor' })!.desenhos.find((d) => d.id === 'elevacao')!.escala).toBe(100);
    // Peça nova idêntica, com marca menor, vira a representante e herda a escala do grupo.
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v0', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, marca: 'V0' }) });
    expect(detalharElemento(s.project, 'v0', { lang: 'pt', perfil: 'cor' })!.desenhos.find((d) => d.id === 'elevacao')!.escala).toBe(100);
    expect(s.project.detalhamentoEscalasPorElemento?.v1?.elevacao).toBe(100);
    expect(s.project.detalhamentoEscalasPorElemento?.v2?.elevacao).toBe(100);
  });

  it('na prancha, o campo de escala muda o desenho e o quadro mantendo o centro; opção aplica a todos do mesmo tipo; desfazer é um passo', () => {
    const s = projeto();
    // Duas seções diferentes (uma barra só no meio do vão): a viga de seção constante tem um corte apenas.
    s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [long(10, 2), { ...long(16, 2), inicioParcial: 0.3, fimParcial: 0.7 }, estribo()] } });
    const r = colocarDetalheNaPrancha(s, 'v1');
    const sheetId = r.sheetId;
    const sheet0 = sheetOf(s.project, sheetId)!;
    const vpElev = sheet0.viewports.find((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'elevacao')!;
    const vpA = sheet0.viewports.find((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'corte-A')!;
    const vpB = sheet0.viewports.find((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'corte-B')!;
    const centroElev = centro(vpElev);
    const centroA = centro(vpA);
    const centroB = centro(vpB);
    const sizeElev = { ...vpElev.size };

    // Só o desenho selecionado: grava na configuração da peça e atualiza o quadro sem mover o centro.
    expect(setViewportScaleAction(s, sheetId, vpElev.id, 100)).toBeNull();
    let sheet = sheetOf(s.project, sheetId)!;
    let vp = sheet.viewports.find((v) => v.id === vpElev.id)!;
    expect(vp.scale).toBe(100);
    if (vp.view.kind !== 'armaduraDetail') throw new Error('vista de detalhe esperada');
    expect(vp.view.desenho).toBe('elevacao');
    expect(centro(vp).x).toBeCloseTo(centroElev.x, 6);
    expect(centro(vp).y).toBeCloseTo(centroElev.y, 6);
    expect(vp.size.w).not.toBeCloseTo(sizeElev.w, 3);
    expect(configuracaoEscalasDaPeca(s.project, 'v1').desenhos?.elevacao).toBe(100);
    expect(s.project.detalhamentoEscalasPorElemento?.v1?.desenhos?.elevacao).toBe(100);
    expect(gerarDetalhe(s, 'v1', { lang: 'pt' }, true)!.desenhos.find((d) => d.id === 'elevacao')!.escala).toBe(100);
    expect(gerarDetalhe(s, 'v1', { lang: 'pt' }, true)!.desenhos.find((d) => d.id === 'corte-A')!.escala).toBe(25);
    expect(sheet.viewports.find((v) => v.id === vpA.id)!.scale).toBe(25);
    // Título e selo listam a escala nova.
    const list = buildSheetDrawList(s.project, sheetId, 'pt')!;
    const idxElev = sheet.viewports.findIndex((v) => v.id === vpElev.id);
    expect(list.groups[idxElev]!.texts.map((x) => x.text)).toContain('ESC 1:100');
    expect(textosDaPrancha(s, sheetId).some((x) => x.includes('1:100'))).toBe(true);
    // Vetorial na tela e no PDF (lista de papel): preenchimentos, traços e textos, sem imagens raster.
    expect(list.groups[idxElev]!.paths.length).toBeGreaterThan(0);
    expect(list.groups[idxElev]!.fills.length).toBeGreaterThan(0);
    expect(list.groups[idxElev]!.images).toBeUndefined();
    const viewElev = vp.view;
    if (viewElev.kind !== 'armaduraDetail') throw new Error('vista de detalhe esperada');
    const parts = armaduraDetailPartsOf(s.project, vp, 'pt');
    expect(parts.paths.length).toBeGreaterThan(0);
    expect(parts.fills.length).toBeGreaterThan(0);
    expect(armaduraDetailContentMm(s.project, viewElev, 100).w).toBeGreaterThan(5);
    s.undo();
    sheet = sheetOf(s.project, sheetId)!;
    vp = sheet.viewports.find((v) => v.id === vpElev.id)!;
    expect(vp.scale).toBe(50);
    expect(vp.size).toEqual(sizeElev);
    expect(s.project.detalhamentoEscalasPorElemento).toBeUndefined();

    // Sem "aplicar a todos": só o corte selecionado muda.
    expect(setViewportScaleAction(s, sheetId, vpA.id, 40, true, false)).toBeNull();
    sheet = sheetOf(s.project, sheetId)!;
    expect(sheet.viewports.find((v) => v.id === vpA.id)!.scale).toBe(40);
    expect(sheet.viewports.find((v) => v.id === vpB.id)!.scale).toBe(25);
    expect(configuracaoEscalasDaPeca(s.project, 'v1').desenhos?.['corte-A']).toBe(40);
    expect(centro(sheet.viewports.find((v) => v.id === vpA.id)!).x).toBeCloseTo(centroA.x, 6);
    s.undo();

    // Com "aplicar a todos os desenhos do mesmo tipo": todos os cortes e a configuração do tipo mudam juntos.
    expect(setViewportScaleAction(s, sheetId, vpA.id, 50, true, true)).toBeNull();
    sheet = sheetOf(s.project, sheetId)!;
    expect(sheet.viewports.find((v) => v.id === vpA.id)!.scale).toBe(50);
    expect(sheet.viewports.find((v) => v.id === vpB.id)!.scale).toBe(50);
    expect(configuracaoEscalasDaPeca(s.project, 'v1').corte).toBe(50);
    expect(configuracaoEscalasDaPeca(s.project, 'v1').desenhos?.corte).toBeUndefined();
    expect(centro(sheet.viewports.find((v) => v.id === vpA.id)!).x).toBeCloseTo(centroA.x, 6);
    expect(centro(sheet.viewports.find((v) => v.id === vpB.id)!).x).toBeCloseTo(centroB.x, 6);
    expect(textosDaPrancha(s, sheetId)).toContain('ESC 1:50');
    // Um único desfazer reverte as duas vistas e a configuração.
    s.undo();
    sheet = sheetOf(s.project, sheetId)!;
    expect(sheet.viewports.find((v) => v.id === vpA.id)!.scale).toBe(25);
    expect(sheet.viewports.find((v) => v.id === vpB.id)!.scale).toBe(25);
    expect(s.project.detalhamentoEscalasPorElemento).toBeUndefined();
  });

  it('mudar o padrão do projeto também ajusta as vistas já colocadas na prancha', () => {
    const s = projeto();
    const r = colocarDetalheNaPrancha(s, 's1');
    const sheet = sheetOf(s.project, r.sheetId)!;
    const vpPlanta = sheet.viewports.find((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'planta')!;
    const vpCorte = sheet.viewports.find((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'corte-A')!;
    const cPlanta = centro(vpPlanta);
    const wCorte = vpCorte.size.w;
    expect(definirEscalaDetalhamentoProjeto(s, 'planta', 50)).toBeNull();
    const depois = sheetOf(s.project, r.sheetId)!;
    const novaPlanta = depois.viewports.find((v) => v.id === vpPlanta.id)!;
    expect(novaPlanta.scale).toBe(50);
    expect(centro(novaPlanta).x).toBeCloseTo(cPlanta.x, 6);
    expect(depois.viewports.find((v) => v.id === vpCorte.id)!.size.w).toBeCloseTo(wCorte, 6);
    const inner = sheetInnerBox(depois);
    expect(novaPlanta.at.x + novaPlanta.size.w).toBeLessThanOrEqual(inner.x1 + 1e-6);
    expect(novaPlanta.at.y + novaPlanta.size.h).toBeLessThanOrEqual(inner.y1 + 1e-6);
  });

  it('400 peças: mudar a escala de uma só regera aquela peça, na escala nova, e voltar reusa o cache por escala', () => {
    const base = createEmptyProject('Fluidez escalas');
    const p: Project = { ...base, levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })], elements: {} };
    p.beamTypes!['bt_f'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_f', armadura: [long(10, 2), estribo()] };
    const el: Record<string, Element> = {};
    const ids: string[] = [];
    let ordem = 1;
    for (let i = 0; i < 400; i++) {
      const x = (i % 20) * 6;
      const y = Math.floor(i / 20) * 6;
      const id = `v${i}`;
      ids.push(id);
      el[id] = { ...makeBeam({ id, typeId: 'bt_f', levelId: 'lv_0', a: { x, y }, b: { x: x + 3.6 + i * 0.01, y }, zOffset: 3, marca: `V${i}`, estrutural: true }), order: ordem++ } as Element;
    }
    p.elements = el;
    const store = new ProjectStore(p);
    const t0 = performance.now();
    for (const id of ids) expect(gerarDetalhe(store, id, { lang: 'pt' })).not.toBeNull();
    const dtFrio = performance.now() - t0;
    expect(estatisticasDetalhamento().geracoes).toBe(400);

    // Mudar a escala de uma peça não recalcula as outras 399.
    expect(definirEscalaDetalhamentoElemento(store, 'v0', 'elevacao', 100)).toBeNull();
    const t1 = performance.now();
    for (const id of ids) gerarDetalhe(store, id, { lang: 'pt' });
    const dtQuente = performance.now() - t1;
    expect(estatisticasDetalhamento().geracoes).toBe(401);
    expect(gerarDetalhe(store, 'v0', { lang: 'pt' })!.desenhos.find((d) => d.id === 'elevacao')!.escala).toBe(100);
    expect(gerarDetalhe(store, 'v1', { lang: 'pt' })!.desenhos.find((d) => d.id === 'elevacao')!.escala).toBe(50);

    // Voltar à escala anterior usa o cache daquela escala (não refaz o desenho).
    expect(definirEscalaDetalhamentoElemento(store, 'v0', 'elevacao', undefined)).toBeNull();
    for (const id of ids) gerarDetalhe(store, id, { lang: 'pt' });
    expect(estatisticasDetalhamento().geracoes).toBe(401);
    expect(dtQuente).toBeLessThan(1200);
    console.log(`[fluidez escalas 400 peças] frio ${dtFrio.toFixed(0)} ms; quente (1 mudou) ${dtQuente.toFixed(1)} ms; gerações ${estatisticasDetalhamento().geracoes}`);
  }, 120_000);

  it('classifica os desenhos nos cinco tipos de escala e as tabelas ficam fora', () => {
    expect(tipoEscalaDoDesenho('elevacao')).toBe('elevacao');
    expect(tipoEscalaDoDesenho('corte-A')).toBe('corte');
    expect(tipoEscalaDoDesenho('forma-N1')).toBe('forma');
    expect(tipoEscalaDoDesenho('ganchos')).toBe('ganchos');
    expect(tipoEscalaDoDesenho('planta-positiva-u')).toBe('planta');
    expect(tipoEscalaDoDesenho('planta')).toBe('planta');
    expect(tipoEscalaDoDesenho('nivel-negativa')).toBe('planta');
    expect(tipoEscalaDoDesenho('tabela-ferros')).toBeNull();
    expect(tipoEscalaDoDesenho('simbologia')).toBeNull();
    expect(tipoEscalaDoDesenho('quadro-lances')).toBeNull();
  });

  it('projetoSheets não muda com a configuração e o desenho colocado continua no mesmo lugar', () => {
    const s = projeto();
    const antes = projectSheets(s.project).length;
    expect(definirEscalaDetalhamentoProjeto(s, 'corte', 50)).toBeNull();
    expect(projectSheets(s.project).length).toBe(antes);
    const r = colocarDetalheNaPrancha(s, 'v1');
    const sheet = sheetOf(s.project, r.sheetId)!;
    const vp = sheet.viewports.find((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'corte-A')!;
    const bloco = blocosDaPrancha(detalharElemento(s.project, 'v1', { lang: 'pt', perfil: 'cor' })!).find((b) => b.desenho === 'corte-A')!;
    expect(bloco.escala).toBe(50);
    expect(tamanhoDaVista(s.project, { elementId: 'v1', desenho: 'corte-A' }, 'pt')!.w).toBeCloseTo(bloco.w, 6);
    expect(vp.size.w).toBeGreaterThan(0);
  });
});
