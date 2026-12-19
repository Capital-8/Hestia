import { describe, expect, it } from 'vitest';
import { makeCeiling } from './ceiling.ts';
import { createEmptyProject } from './defaults.ts';
import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import { ProjectStore } from './history.ts';
import { makeWall } from './wall.ts';
import { validateProject } from './validate.ts';
import { isComponent, type Component, type Project } from './types.ts';
import {
  pecasHospedadasIssues,
  pecasSoltasNaExclusao,
  planejarTrocaDeFace,
  poseDaPecaHospedada,
  temPecaHospedada,
} from './pecasHospedadas.ts';

/*
 * Peças hospedadas (0.2.9): tomada, interruptor, caixa, luminária e terminal seguem a parede/laje/forro quando o
 * hospedeiro é movido, engrossado/afinado, dividido ou aparado; ao apagar o hospedeiro, ficam soltas no lugar.
 * Parede w1 de (0, 0) a (4, 0), alvenaria de 14 cm com acabamento (0,184 m no total): face esquerda a y = +0,092.
 * A peça de 80 mm tem a origem no canto; o centro fica em aoLongo ± 0,04 conforme a face.
 */

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('hospedadas'));
  s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_tomada_2p_t')!) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
  return s;
}

function peca(id: string, over: Partial<Component> = {}): Component {
  return {
    id,
    kind: 'component',
    familyId: 'fam_tomada_2p_t',
    typeId: null,
    levelId: 'lv_0',
    order: 1,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: '',
    values: { L: 80 },
    hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 1.5, profundidadeMm: 0 },
    ...over,
  };
}

const ler = (p: Project, id: string): Component => p.elements[id] as Component;
const perto = (a: number, b: number): void => expect(a).toBeCloseTo(b, 6);

describe('peça hospedada na parede', () => {
  it('ao criar, a pose vem do vínculo: centro em 1,5 m na face esquerda (y = 0,092)', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1') });
    const c = ler(s.project, 'c1');
    expect(temPecaHospedada(s.project)).toBe(true);
    expect(c.hospedeiro).toEqual({ tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 1.5, profundidadeMm: 0 });
    perto(c.x, 1.54);
    perto(c.y, 0.092);
    perto(c.rotation, Math.PI);
  });

  it('mover a parede leva a peça junto, mantendo a face e a profundidade de embutir', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1') });
    s.exec({ type: 'transform', ids: ['w1'], transform: { kind: 'translate', d: { x: 2, y: 0 } } });
    const c = ler(s.project, 'c1');
    perto(c.x, 3.54);
    perto(c.y, 0.092);
    expect(c.hospedeiro).toMatchObject({ aoLongo: 1.5, profundidadeMm: 0, lado: 'esquerda' });
  });

  it('girar a parede gira a peça e mantém a face escolhida', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1') });
    s.exec({ type: 'transform', ids: ['w1'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } });
    const c = ler(s.project, 'c1');
    perto(c.x, -0.092);
    perto(c.y, 1.54);
    perto(c.rotation, -Math.PI / 2);
  });

  it('engrossar o tipo da parede afasta a peça para a face nova; afinar traz de volta', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1') });
    const grosso = structuredClone(s.project.wallTypes.wt_alv14!);
    grosso.layers = grosso.layers.map((l) => (l.function === 'structure' ? { ...l, thickness: 0.24 } : l));
    s.exec({ type: 'upsertWallType', wallType: grosso });
    perto(ler(s.project, 'c1').y, 0.142);
    const fino = structuredClone(s.project.wallTypes.wt_alv14!);
    fino.layers = fino.layers.map((l) => (l.function === 'structure' ? { ...l, thickness: 0.09 } : l));
    s.exec({ type: 'upsertWallType', wallType: fino });
    perto(ler(s.project, 'c1').y, 0.067);
  });

  it('a profundidade de embutir é mantida quando a parede engrossa: frente 20 mm dentro da face', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1', { hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 1.5, profundidadeMm: 20 } }) });
    perto(ler(s.project, 'c1').y, 0.072);
    const grosso = structuredClone(s.project.wallTypes.wt_alv14!);
    grosso.layers = grosso.layers.map((l) => (l.function === 'structure' ? { ...l, thickness: 0.24 } : l));
    s.exec({ type: 'upsertWallType', wallType: grosso });
    perto(ler(s.project, 'c1').y, 0.122);
    expect(ler(s.project, 'c1').hospedeiro).toMatchObject({ profundidadeMm: 20 });
  });

  it('a profundidade de embutir é mantida quando a parede engrossa', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('fundo', { hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 1.5, profundidadeMm: 20 } }) });
    perto(ler(s.project, 'fundo').y, 0.072);
    const grosso = structuredClone(s.project.wallTypes.wt_alv14!);
    grosso.layers = grosso.layers.map((l) => (l.function === 'structure' ? { ...l, thickness: 0.24 } : l));
    s.exec({ type: 'upsertWallType', wallType: grosso });
    perto(ler(s.project, 'fundo').y, 0.122);
    expect(ler(s.project, 'fundo').hospedeiro).toMatchObject({ profundidadeMm: 20 });
  });

  it('aparar/estender não move a peça no mundo: a distância à ponta fixa é preservada', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1') });
    s.exec({ type: 'setWallEnds', id: 'w1', a: { x: -2, y: 0 } });
    let c = ler(s.project, 'c1');
    perto(c.x, 1.54);
    perto(c.y, 0.092);
    expect(c.hospedeiro).toMatchObject({ aoLongo: 3.5 });
    // Encurtar pela ponta b além da peça: ela fica solta, no lugar.
    s.exec({ type: 'setWallEnds', id: 'w1', b: { x: 1, y: 0 } });
    c = ler(s.project, 'c1');
    expect(c.hospedeiro).toBeUndefined();
    perto(c.x, 1.54);
    perto(c.y, 0.092);
  });

  it('dividir a parede manda cada peça para o trecho certo; a da lacuna fica solta', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('esq', { hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 1.5, profundidadeMm: 0 } }) });
    s.exec({ type: 'addComponent', component: peca('lacuna', { hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: 0 } }) });
    s.exec({ type: 'addComponent', component: peca('dir', { hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 3, profundidadeMm: 0 } }) });
    s.exec({ type: 'splitWall', id: 'w1', t: 2, gap: 0.5, newId: 'w2' });
    expect(ler(s.project, 'esq').hospedeiro).toMatchObject({ id: 'w1', aoLongo: 1.5 });
    perto(ler(s.project, 'esq').x, 1.54);
    expect(ler(s.project, 'lacuna').hospedeiro).toBeUndefined();
    perto(ler(s.project, 'lacuna').x, 2.04);
    expect(ler(s.project, 'dir').hospedeiro).toMatchObject({ id: 'w2', aoLongo: 0.75 });
    perto(ler(s.project, 'dir').x, 3.04);
    perto(ler(s.project, 'dir').y, 0.092);
  });

  it('apagar o hospedeiro solta a peça no lugar e avisa pela lista de peças soltas', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1') });
    expect(pecasSoltasNaExclusao(s.project, ['w1'])).toEqual(['c1']);
    s.exec({ type: 'deleteElements', ids: ['w1'] });
    const c = ler(s.project, 'c1');
    expect(c.hospedeiro).toBeUndefined();
    perto(c.x, 1.54);
    perto(c.y, 0.092);
  });

  it('trocar de face move a peça para o outro lado da parede, no mesmo ponto ao longo do eixo', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1') });
    const plano = planejarTrocaDeFace(s.project, 'c1');
    expect(plano.ok).toBe(true);
    s.exec({ type: 'updateComponent', id: 'c1', patch: plano.patch! });
    const c = ler(s.project, 'c1');
    expect(c.hospedeiro).toMatchObject({ lado: 'direita', aoLongo: 1.5 });
    perto(c.x, 1.46);
    perto(c.y, -0.092);
    perto(c.rotation, 0);
  });

  it('peça solta não tem face para trocar', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1', { hospedeiro: undefined }) });
    expect(planejarTrocaDeFace(s.project, 'c1')).toEqual({ ok: false, motivo: 'A peça não está hospedada.' });
  });
});

describe('peça hospedada na laje/forro', () => {
  it('a cota segue a face do forro e a troca de face usa a face oposta', () => {
    const s = cena();
    s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_luz_plafon')!) });
    s.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] }) });
    s.exec({
      type: 'addComponent',
      component: peca('luz', {
        familyId: 'fam_luz_plafon',
        values: { L: 300 },
        z: 0,
        hospedeiro: { tipo: 'forro', id: 'cf1', face: 'baixo', x: 2, y: 2, rotacao: 0, profundidadeMm: 0 },
      }),
    });
    // Forro: face inferior em 2,6 − 0,0425 = 2,5575 m; plafon de 80 mm encosta o topo nela => origem em 2,4775 m.
    perto(ler(s.project, 'luz').z, 2.4775);
    const plano = planejarTrocaDeFace(s.project, 'luz');
    expect(plano.ok).toBe(true);
    s.exec({ type: 'updateComponent', id: 'luz', patch: plano.patch! });
    expect(ler(s.project, 'luz').hospedeiro).toMatchObject({ face: 'cima' });
    perto(ler(s.project, 'luz').z, 2.6);
  });

  it('mover a laje no plano leva a peça junto e mantém a cota da face', () => {
    const s = cena();
    s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_difusor_quadrado')!) });
    s.exec({ type: 'addSlab', slab: { id: 'lj1', kind: 'slab', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], holes: [], heightOffset: 3, slope: null, mark: '', comments: '' } });
    s.exec({
      type: 'addComponent',
      component: peca('term', {
        familyId: 'fam_difusor_quadrado',
        values: { L: 600 },
        z: 0,
        hospedeiro: { tipo: 'laje', id: 'lj1', face: 'baixo', x: 2, y: 2, rotacao: 0, profundidadeMm: 0 },
      }),
    });
    perto(ler(s.project, 'term').z, 2.88);
    s.exec({ type: 'transform', ids: ['lj1'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    const c = ler(s.project, 'term');
    perto(c.x, 3);
    perto(c.y, 2);
    perto(c.z, 2.88);
    expect(c.hospedeiro).toMatchObject({ x: 3, y: 2 });
  });
});

describe('problemas da hospedagem', () => {
  it('hospedeiro ausente e posição fora da parede viram avisos no projeto', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('solto', { hospedeiro: undefined }) });
    s.exec({ type: 'addComponent', component: peca('fora', { hospedeiro: undefined }) });
    // Projeto vindo de arquivo/edição antiga: o vínculo existe, mas o hospedeiro não (ou a posição passou da parede).
    const p = structuredClone(s.project);
    (p.elements.solto as Component).hospedeiro = { tipo: 'parede', id: 'w_nao_existe', lado: 'esquerda', aoLongo: 1, profundidadeMm: 0 };
    (p.elements.fora as Component).hospedeiro = { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 9, profundidadeMm: 0 };
    const issues = pecasHospedadasIssues(p);
    expect(issues.map((i) => i.code)).toEqual(['peca-hospedeiro-ausente', 'peca-fora-do-hospedeiro']);
    expect(issues[0]!.message).toContain('w_nao_existe');
    expect(validateProject(p).some((i) => i.code === 'peca-hospedeiro-ausente')).toBe(true);
  });

  it('a pose derivada confere com o vínculo', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: peca('c1') });
    const c = ler(s.project, 'c1');
    expect(isComponent(c)).toBe(true);
    const pose = poseDaPecaHospedada(s.project, c)!;
    perto(pose.x, 1.54);
    perto(pose.y, 0.092);
    perto(pose.rotation, Math.PI);
  });
});
