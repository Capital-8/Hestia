import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeCeiling, makeWall, ProjectStore, type Component, type Familia } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, iniciarInsercaoBloco, moverInsercaoBloco } from './inserirBloco.ts';
import { reposicionarPlacaMontagem } from '../placaPropriedades.ts';

const familia = (id: string): Familia => structuredClone(familiaDaBiblioteca(id) as Familia);

function cena(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('placa-pos'));
  const levelId = store.project.levels[0]!.id;
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId, a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
  useUi.setState({ levelId, selection: [], view: '3d' });
  return store;
}

const el = (store: ProjectStore, id: string): Component => store.project.elements[id] as Component;

function inserir(store: ProjectStore, familiaId: string, ponto: { x: number; y: number }, values?: Component['values']): Component {
  iniciarInsercaoBloco(familiaId, 'clique', store, values ? { values } : {});
  moverInsercaoBloco(ponto, { semEncaixe: false, cameraPos: { x: ponto.x, y: ponto.y + 1 } });
  const id = confirmarInsercaoBloco(false, store);
  expect(id).not.toBeNull();
  return el(store, id!);
}

describe('inserção de placa: posicionamento', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('placa nova grava o modo de fábrica da família; o modo escolhido é respeitado', () => {
    const store = cena();
    expect(inserir(store, 'fam_inc_placa_saida', { x: 2, y: 2.5 }).values?.modo).toBe('figura_texto');
    expect(inserir(store, 'fam_inc_placa_alarme', { x: 1, y: 2.5 }).values?.modo).toBe('figura_texto');
    expect(inserir(store, 'fam_inc_placa_seta', { x: 3, y: 2.5 }).values?.modo).toBe('figura');
    expect(inserir(store, 'fam_inc_placa_extintor', { x: 3.5, y: 2.5 }, { modo: 'texto' }).values?.modo).toBe('texto');
  });

  it('parede reta: gruda na face do lado do cursor, fora da parede, base 1800 do tipo/nota e acompanha a parede', () => {
    const store = cena();
    const c = inserir(store, 'fam_inc_placa_saida', { x: 2, y: 2.5 });
    // Parede centrada em y = 2, espessura 0,184: face esquerda em y = 2,092; placa fotoluminescente de 3 mm.
    expect(c.x).toBeCloseTo(2.15, 5);
    expect(c.y).toBeCloseTo(2.095, 5);
    expect(c.rotation).toBeCloseTo(Math.PI, 6);
    expect(c.values).toMatchObject({ hInst: 1800, montagem: 'parede', L: 300, A: 150 });
    expect(c.hospedeiro).toEqual({ tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: -3 });
    // O corpo da placa fica no lado livre (a face da parede é y = 2,092), nunca dentro dela.
    expect(c.y).toBeGreaterThan(2.092);
    store.exec({ type: 'transform', ids: ['w1'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    const depois = el(store, c.id);
    expect(depois.x).toBeCloseTo(3.15, 5);
    expect(depois.y).toBeCloseTo(2.095, 5);
  });

  it('base editável na nota incendio.placa.altura: 1,50 m é usada na inserção', () => {
    const store = cena();
    store.exec({ type: 'setNotaProjeto', chave: 'incendio.placa.altura', valor: 1500 });
    const c = inserir(store, 'fam_inc_placa_extintor', { x: 2, y: 2.5 });
    expect(c.values?.hInst).toBe(1500);
  });

  it('sobre porta: centralizada no vão, base 100 mm acima da verga (2,20 m) e acompanha a porta', () => {
    const store = cena();
    store.exec({ type: 'addOpening', opening: { id: 'o1', kind: 'door', typeId: 'ot_p90', hostId: 'w1', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    const c = inserir(store, 'fam_inc_placa_saida', { x: 2, y: 2.5 }, { montagem: 'sobre_porta' });
    expect(c.values).toMatchObject({ hInst: 2200, montagem: 'sobre_porta' });
    expect(c.hospedeiro).toEqual({ tipo: 'abertura', id: 'o1', lado: 'esquerda', posicao: 'sobre', deslocamentoAoLongo: 0, profundidadeMm: -3 });
    // Centro da placa no eixo da porta (x = 2): origem a 150 mm ao longo da parede e 3 mm à frente da face.
    expect(c.x).toBeCloseTo(2.15, 5);
    expect(c.y).toBeCloseTo(2.095, 5);
    store.exec({ type: 'updateElements', ids: ['o1'], patch: { offset: 2.5 } });
    const depois = el(store, c.id);
    expect(depois.x).toBeCloseTo(2.65, 5);
    expect(depois.values?.hInst).toBe(2200);
  });

  it('sobre porta com teto baixo: não cabe sob o teto e oferece na folha, centralizada, base entre 1,60 e 2,00 m', () => {
    const store = cena();
    store.exec({ type: 'addOpening', opening: { id: 'o1', kind: 'door', typeId: 'ot_p90', hostId: 'w1', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    store.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], heightOffset: 2.2 }) });
    const c = inserir(store, 'fam_inc_placa_saida', { x: 2, y: 2.5 }, { montagem: 'sobre_porta' });
    expect(c.values?.hInst).toBe(1800);
    expect(c.values?.hInst ?? 0).toBeGreaterThanOrEqual(1600);
    expect(c.values?.hInst ?? 0).toBeLessThanOrEqual(2000);
    expect(c.hospedeiro).toMatchObject({ tipo: 'abertura', id: 'o1', posicao: 'folha' });
    expect(c.x).toBeCloseTo(2.15, 5);
  });

  it('suspensa: no teto/forro, topo na face inferior, no ponto do clique', () => {
    const store = cena();
    store.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] }) });
    const c = inserir(store, 'fam_inc_placa_saida', { x: 2, y: 2 }, { montagem: 'suspensa' });
    expect(c.values?.hInst).toBeCloseTo(2407.5, 4);
    expect(c.x).toBeCloseTo(1.85, 5);
    expect(c.y).toBeCloseTo(1.9985, 5);
    expect(c.hospedeiro).toBeUndefined();
  });

  it('bandeira: perpendicular à parede, origem na face e acompanha a parede', () => {
    const store = cena();
    const c = inserir(store, 'fam_inc_placa_saida', { x: 2, y: 2.5 }, { montagem: 'bandeira' });
    expect(c.values?.montagem).toBe('bandeira');
    expect(c.x).toBeCloseTo(2, 5);
    expect(c.y).toBeCloseTo(2.092, 5);
    expect(c.rotation).toBeCloseTo(Math.PI, 6);
    expect(c.hospedeiro).toEqual({ tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: 0 });
    store.exec({ type: 'transform', ids: ['w1'], transform: { kind: 'translate', d: { x: 0, y: 1 } } });
    expect(el(store, c.id).y).toBeCloseTo(3.092, 5);
  });

  it('placa de extintor sobre o equipamento acompanha o equipamento quando ele é movido', () => {
    const store = cena();
    store.exec({ type: 'upsertFamily', family: familia('fam_inc_extintor_pqs') });
    store.exec({
      type: 'addComponent',
      component: { id: 'ext1', kind: 'component', familyId: 'fam_inc_extintor_pqs', typeId: null, levelId: 'lv_0', x: 2, y: 1.8, z: 0, rotation: 0, mirrored: false, mark: '' },
    });
    const c = inserir(store, 'fam_inc_placa_extintor', { x: 2, y: 2 });
    expect(c.hospedeiro).toMatchObject({ tipo: 'componente', id: 'ext1' });
    store.exec({ type: 'transform', ids: ['ext1'], transform: { kind: 'translate', d: { x: 0.5, y: 0 } } });
    const depois = el(store, c.id);
    expect(depois.x).toBeCloseTo(c.x + 0.5, 5);
    expect(depois.y).toBeCloseTo(c.y, 5);
  });

  it('placa de hidrante sobre o abrigo acompanha o abrigo quando ele é movido', () => {
    const store = cena();
    store.exec({ type: 'upsertFamily', family: familia('fam_inc_hidrante_abrigo') });
    store.exec({
      type: 'addComponent',
      component: { id: 'ab1', kind: 'component', familyId: 'fam_inc_hidrante_abrigo', typeId: 'hid_65', levelId: 'lv_0', x: 1.7, y: 1.91, z: 0, rotation: 0, mirrored: false, mark: '' },
    });
    const c = inserir(store, 'fam_inc_placa_hidrante', { x: 2, y: 2 });
    expect(c.hospedeiro).toMatchObject({ tipo: 'componente', id: 'ab1' });
    store.exec({ type: 'transform', ids: ['ab1'], transform: { kind: 'translate', d: { x: 0.5, y: 0 } } });
    expect(el(store, c.id).x).toBeCloseTo(c.x + 0.5, 5);
  });

  it('trocar a montagem no painel reposiciona a placa selecionada (sobre porta e bandeira)', () => {
    const store = cena();
    store.exec({ type: 'addOpening', opening: { id: 'o1', kind: 'door', typeId: 'ot_p90', hostId: 'w1', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    const c = inserir(store, 'fam_inc_placa_saida', { x: 2.15, y: 2.5 });
    expect(reposicionarPlacaMontagem(store, c.id, 'sobre_porta')).toBe(true);
    const sobre = el(store, c.id);
    expect(sobre.values).toMatchObject({ montagem: 'sobre_porta', hInst: 2200 });
    expect(sobre.hospedeiro).toMatchObject({ tipo: 'abertura', id: 'o1', posicao: 'sobre' });
    expect(reposicionarPlacaMontagem(store, c.id, 'bandeira')).toBe(true);
    const band = el(store, c.id);
    expect(band.values?.montagem).toBe('bandeira');
    expect(band.hospedeiro).toMatchObject({ tipo: 'parede', id: 'w1', profundidadeMm: 0 });
  });

  it('a placa não deixa de ser componente nem some ao mover o equipamento', () => {
    const store = cena();
    store.exec({ type: 'upsertFamily', family: familia('fam_inc_extintor_pqs') });
    store.exec({
      type: 'addComponent',
      component: { id: 'ext1', kind: 'component', familyId: 'fam_inc_extintor_pqs', typeId: null, levelId: 'lv_0', x: 2, y: 1.8, z: 0, rotation: 0, mirrored: false, mark: '' },
    });
    const c = inserir(store, 'fam_inc_placa_extintor', { x: 2, y: 2 });
    store.exec({ type: 'transform', ids: ['ext1'], transform: { kind: 'translate', d: { x: 0, y: 0.2 } } });
    expect(isComponent(store.project.elements[c.id])).toBe(true);
  });
});
