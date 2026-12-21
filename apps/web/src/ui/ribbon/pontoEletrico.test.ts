import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, isComponent, makeLevel, makeWall, ProjectStore, type Id, type Project } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { pontoDeInsercao3d } from '../../editor/tresDPlanoTrabalho.ts';
import { ACTIONS, type RibbonCtx } from './actions.ts';
import { txt, type RibbonItem } from './model.ts';
import { TABS } from './tabs.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, moverInsercaoBloco, useInsercaoBloco } from '../viewport/inserirBloco.ts';
import { ITENS_PONTO_ELETRICO, iniciarPontoEletrico, opcoesDasTeclas, gravarPontoEletrico, definicaoDoPonto, previaDoPontoEletrico } from './pontoEletrico.ts';

/*
 * Ficha M51: "Sistemas > Elétrico > Ponto elétrico" põe o ponto na parede dentro de uma caixa, pelo caminho da inserção
 * ao vivo. Aqui: o menu, as teclas e a gravação (um só Ctrl+Z desfaz caixa e dispositivo).
 */

const folhas = (items: RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? folhas(it.items) : it.kind === 'split' ? [it.main, ...folhas(it.menu)] : [it]));

const componentes = (p: Project) => Object.values(p.elements).filter(isComponent);

const ctx = (view: string): RibbonCtx => ({ view } as unknown as RibbonCtx);

function projetoComParede(): { store: ProjectStore; levelId: Id; paredeId: Id } {
  const store = new ProjectStore(createEmptyProject('ponto'));
  const levelId = store.project.levels[0]!.id;
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
  useUi.setState({ levelId, selection: [], view: 'plan' });
  return { store, levelId, paredeId: 'w1' };
}

describe('faixa: Ponto elétrico (M51)', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('o painel Elétrico tem o botão dividido com os nove tipos de ponto', () => {
    const eletrico = TABS.flatMap((tb) => tb.panels).find((pn) => pn.id === 'sis-eletrico');
    const acoes = folhas(eletrico!.items).flatMap((it) => (it.kind === 'action' ? [it.action] : []));
    for (const d of ITENS_PONTO_ELETRICO) expect(acoes, d.id).toContain(d.id);
    expect(ITENS_PONTO_ELETRICO).toHaveLength(9);
  });

  it('cada ação tem rótulo em PT e EN e só roda em planta ou 3D', () => {
    expect(txt(ACTIONS.pontoTomada.label, 'pt')).toBe('Tomada');
    expect(txt(ACTIONS.pontoTomada.label, 'en')).toBe('Outlet');
    expect(ACTIONS.pontoTomada.disabled?.(ctx('sheet'))).toBeTruthy();
    expect(ACTIONS.pontoTomada.disabled?.(ctx('plan'))).toBe(false);
  });

  it('teclas: Ctrl não agrupa, Alt bancada, Alt+Shift alta, Shift empilha', () => {
    expect(opcoesDasTeclas({ ctrl: false, alt: false, shift: false })).toEqual({ agrupar: true, nivelAltura: 'padrao', empilhar: false });
    expect(opcoesDasTeclas({ ctrl: true, alt: false, shift: false }).agrupar).toBe(false);
    expect(opcoesDasTeclas({ ctrl: false, alt: true, shift: false }).nivelAltura).toBe('media');
    expect(opcoesDasTeclas({ ctrl: false, alt: true, shift: true })).toMatchObject({ nivelAltura: 'alta', empilhar: false });
    expect(opcoesDasTeclas({ ctrl: false, alt: false, shift: true }).empilhar).toBe(true);
  });

  it('clicar na parede grava tomada com caixa embutida num elemento só e um undo desfaz tudo', () => {
    const { store } = projetoComParede();
    const antes = componentes(store.project).length;
    expect(iniciarPontoEletrico('pontoTomada', store)).toBe(true);
    moverInsercaoBloco({ x: 2, y: 0.05 }, { semEncaixe: true });
    const id = confirmarInsercaoBloco(false, store);
    expect(id).not.toBeNull();
    const comps = componentes(store.project);
    expect(comps.length).toBe(antes + 1);
    const disp = comps.find((c) => c.id === id)!;
    expect(isComponent(disp)).toBe(true);
    expect(disp.caixaEmbutida).toBe(true);
    expect(disp.caixaId).toBeUndefined();
    expect(useInsercaoBloco.getState().ativo).toBeNull();
    store.undo();
    expect(componentes(store.project).length).toBe(antes);
  });

  it('fora de qualquer parede não grava nada e a inserção continua ativa', () => {
    const { store } = projetoComParede();
    iniciarPontoEletrico('pontoTomada', store);
    moverInsercaoBloco({ x: 2, y: 5 }, { semEncaixe: true });
    const antes = componentes(store.project).length;
    expect(confirmarInsercaoBloco(false, store)).toBeNull();
    expect(componentes(store.project).length).toBe(antes);
    expect(useInsercaoBloco.getState().ativo).not.toBeNull();
  });

  it('gravarPontoEletrico com Ctrl cria outro conjunto (tomada com caixa) ao lado do existente', () => {
    const { store, levelId } = projetoComParede();
    iniciarPontoEletrico('pontoTomada', store);
    moverInsercaoBloco({ x: 2, y: 0.05 }, { semEncaixe: true });
    confirmarInsercaoBloco(false, store);
    iniciarPontoEletrico('pontoTomada', store);
    moverInsercaoBloco({ x: 2.02, y: 0.05 }, { semEncaixe: true });
    const a = useInsercaoBloco.getState().ativo!;
    const id = gravarPontoEletrico(definicaoDoPonto('pontoTomada'), { ponto: { x: 2.02, y: 0.05 }, rascunho: a.rascunho, levelId, store, familia: a.familia }, { ctrl: true, alt: false, shift: false });
    expect(id).not.toBeNull();
    const conjuntos = componentes(store.project).filter((c) => c.familyId === 'fam_tomada_2p_t' && c.caixaEmbutida === true);
    expect(conjuntos).toHaveLength(2);
  });
});

describe('Onda 1: a prévia do ponto elétrico mostra a pose que o clique grava', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('tomada: a prévia já traz a altura da nota de projeto (não o piso) e o clique grava a mesma altura e posição', () => {
    const { store } = projetoComParede();
    expect(iniciarPontoEletrico('pontoTomada', store)).toBe(true);
    moverInsercaoBloco({ x: 2, y: 0.05 }, { semEncaixe: true });
    const previa = useInsercaoBloco.getState().ativo!.rascunho;
    const hPrevia = Number(previa.values?.hInst);
    expect(hPrevia).toBeGreaterThan(200); // mm; antes: sem altura na prévia (peça no piso)
    const id = confirmarInsercaoBloco(false, store)!;
    const gravado = store.project.elements[id] as ReturnType<typeof componentes>[number];
    expect(Number(gravado.values?.hInst)).toBeCloseTo(hPrevia, 6);
    expect(gravado.x).toBeCloseTo(previa.x, 9);
    expect(gravado.y).toBeCloseTo(previa.y, 9);
    expect(gravado.z).toBeCloseTo(previa.z, 9);
    expect(gravado.rotation).toBeCloseTo(previa.rotation, 9);
  });

  it('as teclas mudam a pose da prévia (Alt = bancada) com o mesmo planejador que grava', () => {
    const { store } = projetoComParede();
    iniciarPontoEletrico('pontoTomada', store);
    moverInsercaoBloco({ x: 2, y: 0.05 }, { semEncaixe: true });
    const a = useInsercaoBloco.getState().ativo!;
    const ctx = { ponto: a.ultimoPonto!, rascunho: a.rascunho, levelId: a.levelId, store, familia: a.familia };
    const def = definicaoDoPonto('pontoTomada');
    const padrao = previaDoPontoEletrico(def, ctx, { ctrl: false, alt: false, shift: false })!;
    const bancada = previaDoPontoEletrico(def, ctx, { ctrl: false, alt: true, shift: false })!;
    expect(Number(bancada.values?.hInst)).toBeGreaterThan(Number(padrao.values?.hInst));
    const id = gravarPontoEletrico(def, { ...ctx }, { ctrl: false, alt: true, shift: false })!;
    expect(Number((store.project.elements[id] as { values?: { hInst?: number } }).values?.hInst)).toBeCloseTo(Number(bancada.values?.hInst), 6);
  });

  it('parede de OUTRO pavimento é aceita: o nível do plano é o da parede e a prévia/gravação ficam lá', () => {
    const store = new ProjectStore(createEmptyProject('ponto'));
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
    useUi.setState({ levelId: 'lv_0', selection: [], view: '3d' });
    iniciarPontoEletrico('pontoTomada', store);
    const pt = pontoDeInsercao3d(store.project, 'lv_0', { raw: { x: 2, y: 0 }, shift: false, ctrl: false, alt: false, superficies3d: [{ elementId: 'w2', ponto: [2, 0.07, 4.1], distancia: 3 }] }, { modo: 'nivel' }, true);
    expect(pt.nivelId).toBe('lv_1');
    moverInsercaoBloco(pt.ponto, { semEncaixe: true, ...(pt.pontoNaParede ? { pontoNaParede: pt.pontoNaParede } : {}), nivelId: pt.nivelId, zRel: pt.zRel, ...(pt.alturaCliqueMm !== undefined ? { alturaCliqueMm: pt.alturaCliqueMm } : {}) });
    expect(useInsercaoBloco.getState().ativo!.levelId).toBe('lv_1');
    const id = confirmarInsercaoBloco(false, store)!;
    const disp = store.project.elements[id] as { levelId: string; z: number };
    expect(disp.levelId).toBe('lv_1');
    expect(disp.z).toBeLessThan(2); // relativa ao pavimento 2 (antes: recusado "leve o cursor até uma parede")
  });
});
