import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, ILUMINACAO, isComponent, ProjectStore } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { ACTIONS, type RibbonCtx } from './actions.ts';
import { txt, type RibbonItem, type RibbonPanel, type Txt } from './model.ts';
import { TABS } from './tabs.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, girarInsercaoBloco, moverInsercaoBloco, useInsercaoBloco } from '../viewport/inserirBloco.ts';
import { familiaDeLuminariaParaInserir, iniciarInsercaoDeLuminaria } from './lightFixture.ts';

/*
 * Ficha L4 (`LUMINARIA §1` e §4): "Sistemas ▸ Elétrico ▸ Luminária" deixa de ser "em breve" e coloca uma instância da
 * categoria Iluminação pelo caminho da Biblioteca (inserção ao vivo de `inserirBloco`). Números literais do catálogo.
 */

const folhas = (items: RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? folhas(it.items) : it.kind === 'split' ? [it.main, ...folhas(it.menu)] : [it]));

const painel = (id: string): RibbonPanel | undefined =>
  TABS.flatMap((tb) => tb.panels).find((pn) => pn.id === id);

const ctx = (view: string): RibbonCtx => ({ view } as unknown as RibbonCtx);

/** Projeto vazio com o nível ativo escolhido e a vista em planta (o que a inserção ao vivo exige). */
function projetoDeTeste(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('luminaria'));
  useUi.setState({
    levelId: store.project.levels[0]!.id,
    selection: [],
    view: 'plan',
    options: { ...useUi.getState().options, componentFamilyId: undefined },
  });
  return store;
}

/** Coloca a instância no ponto informado e devolve o id gravado. */
function inserirNoPonto(store: ProjectStore, x: number, y: number): string {
  moverInsercaoBloco({ x, y }, { semEncaixe: true });
  const id = confirmarInsercaoBloco(false, store);
  expect(id).not.toBeNull();
  return id!;
}

describe('faixa: Sistemas ▸ Elétrico ▸ Luminária (L4)', () => {
  it('o painel Elétrico tem a ação lightFixture e "Luminária" não é mais "em breve"', () => {
    const eletrico = painel('sis-eletrico');
    expect(eletrico).toBeDefined();
    const itens = folhas(eletrico!.items);
    expect(itens.some((it) => it.kind === 'action' && it.action === 'lightFixture')).toBe(true);
    const emBreve = itens.filter((it) => it.kind === 'soon' && txt(it.label, 'pt') === 'Luminária');
    expect(emBreve).toHaveLength(0);
    // Os outros botões do painel continuam no roteiro.
    expect(itens.filter((it) => it.kind === 'soon').map((it) => txt(it.label, 'pt'))).toEqual(['Eletroduto', 'Bandeja']);
  });

  it('o rótulo da ação é Luminária/Lighting e ela não vale na prancha', () => {
    expect(txt(ACTIONS.lightFixture.label, 'pt')).toBe('Luminária');
    expect(txt(ACTIONS.lightFixture.label, 'en')).toBe('Lighting');
    expect(ACTIONS.lightFixture.disabled?.(ctx('plan'))).toBe(false);
    expect(ACTIONS.lightFixture.disabled?.(ctx('3d'))).toBe(false);
    const prancha = ACTIONS.lightFixture.disabled?.(ctx('sheet'));
    const corte = ACTIONS.lightFixture.disabled?.(ctx('section'));
    expect(prancha).not.toBe(false);
    expect(txt(prancha as Txt, 'pt')).toBe('Só em planta ou 3D.');
    expect(txt(corte as Txt, 'en')).toBe('Plan or 3D views only.');
  });
});

describe('a ferramenta insere uma instância com a família certa', () => {
  beforeEach(() => {
    cancelarInsercaoBloco();
  });

  it('entra na inserção ao vivo com o spot de embutir (primeira família da categoria)', () => {
    const store = projetoDeTeste();
    expect(iniciarInsercaoDeLuminaria(store)).toBe(true);
    expect(useInsercaoBloco.getState().ativo?.familia.id).toBe('fam_luz_spot_embutir');
    expect(useInsercaoBloco.getState().ativo?.origem).toBe('clique');

    const id = inserirNoPonto(store, 1, 1);
    const componente = store.project.elements[id];
    expect(isComponent(componente)).toBe(true);
    expect(componente).toMatchObject({ kind: 'component', familyId: 'fam_luz_spot_embutir', x: 1, y: 1 });
    expect(store.project.componentFamilies?.fam_luz_spot_embutir).toBeDefined();
    expect(useUi.getState().selection).toEqual([id]);
  });

  it('R gira 90° e a instância é gravada girada', () => {
    const store = projetoDeTeste();
    iniciarInsercaoDeLuminaria(store);
    moverInsercaoBloco({ x: 2, y: 2 }, { semEncaixe: true });
    girarInsercaoBloco(Math.PI / 2);
    const id = inserirNoPonto(store, 2, 2);
    // 90° em radianos (valor literal; a pose do componente é em radianos).
    expect(store.project.elements[id]).toMatchObject({ kind: 'component', rotation: 1.5707963267948966 });
  });

  it('Esc (cancelar) não grava nada', () => {
    const store = projetoDeTeste();
    iniciarInsercaoDeLuminaria(store);
    moverInsercaoBloco({ x: 2, y: 2 }, { semEncaixe: true });
    expect(store.project.componentFamilies?.fam_luz_spot_embutir).toBeUndefined();
    cancelarInsercaoBloco();
    expect(useInsercaoBloco.getState().ativo).toBeNull();
    expect(store.project.componentFamilies?.fam_luz_spot_embutir).toBeUndefined();
    expect(Object.values(store.project.elements).filter(isComponent)).toHaveLength(0);
  });

  it('usa a família de Iluminação escolhida nas opções e ignora família de outra categoria', () => {
    const store = projetoDeTeste();
    useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: 'fam_luz_pendente' } }));
    iniciarInsercaoDeLuminaria(store);
    expect(useInsercaoBloco.getState().ativo?.familia.id).toBe('fam_luz_pendente');
    cancelarInsercaoBloco();

    useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: 'fam_comoda' } }));
    iniciarInsercaoDeLuminaria(store);
    expect(useInsercaoBloco.getState().ativo?.familia.id).toBe('fam_luz_spot_embutir');
  });

  it('a família de projeto da categoria tem precedência sobre a da biblioteca com o mesmo id', () => {
    const base = createEmptyProject('luminaria');
    const doProjeto = { ...ILUMINACAO[1]!, nome: 'Plafon do escritório' };
    const p = { ...base, componentFamilies: { [doProjeto.id]: doProjeto } };
    expect(familiaDeLuminariaParaInserir(p, doProjeto.id)?.nome).toBe('Plafon do escritório');
    expect(familiaDeLuminariaParaInserir(p, null)?.id).toBe('fam_luz_spot_embutir');
  });
});
