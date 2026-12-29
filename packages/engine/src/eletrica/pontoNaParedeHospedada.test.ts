import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, ProjectStore, type Component, type Id, type Project } from '@hestia/model';
import { comandosDoPlano, planejarPontoNaParede } from './pontoNaParede.ts';

/*
 * Ponto elétrico na parede hospedado (0.2.9): o dispositivo e a caixa que a M51 cria ficam ligados à parede e seguem o
 * hospedeiro quando ele é movido, engrossado/afinado ou apagado. Parede w1 de (0, 0) a (4, 0), alvenaria de 14 cm com
 * acabamento: face esquerda em y = +0,092.
 */

const el = (p: Project, id: Id | undefined): Component => p.elements[id ?? ''] as Component;

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('t'));
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
  return s;
}

function colocar(s: ProjectStore, posicaoAoLongo: number): { dispositivoId: Id; caixaId: Id } {
  let n = 0;
  const plano = planejarPontoNaParede(s.project, {
    familiaId: 'fam_tomada_2p_t',
    paredeId: 'w1',
    nivelId: 'lv_0',
    posicaoAoLongo,
    agrupar: false,
    separado: true,
    novoId: (prefixo) => `${prefixo}_h${++n}`,
  });
  expect(plano.ok).toBe(true);
  s.transaction('Ponto elétrico', () => comandosDoPlano(plano).forEach((c) => s.exec(c)));
  return { dispositivoId: plano.dispositivoId!, caixaId: plano.caixaId! };
}

describe('ponto elétrico na parede hospedado', () => {
  it('a tomada e a caixa nascem ligadas à parede, na face e no ponto do clique', () => {
    const s = cena();
    const { dispositivoId, caixaId } = colocar(s, 1);
    const tomada = el(s.project, dispositivoId);
    const caixa = el(s.project, caixaId);
    expect(tomada.hospedeiro).toEqual({ tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 1, profundidadeMm: 0 });
    expect(caixa.hospedeiro).toEqual({ tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 1, profundidadeMm: 0 });
    // Ficha elet-fix-placa-aparencia: placa 4×2 retrato com L = 76 mm → centro a 38 mm do ponto ao longo da parede.
    expect(tomada.x).toBeCloseTo(1.038, 6);
    expect(tomada.y).toBeCloseTo(0.092, 6);
  });

  it('mover a parede leva tomada e caixa junto', () => {
    const s = cena();
    const { dispositivoId, caixaId } = colocar(s, 1);
    s.exec({ type: 'transform', ids: ['w1'], transform: { kind: 'translate', d: { x: 2, y: 0 } } });
    for (const id of [dispositivoId, caixaId]) {
      const c = el(s.project, id);
      expect(c.x).toBeCloseTo(id === caixaId ? 3.025 : 3.038, 6);
      expect(c.y).toBeCloseTo(0.092, 6);
      expect(c.hospedeiro).toMatchObject({ id: 'w1', aoLongo: 1, lado: 'esquerda' });
    }
  });

  it('engrossar a parede mantém a frente da tomada na face nova', () => {
    const s = cena();
    const { dispositivoId } = colocar(s, 1);
    const grosso = structuredClone(s.project.wallTypes.wt_alv14!);
    grosso.layers = grosso.layers.map((l) => (l.function === 'structure' ? { ...l, thickness: 0.24 } : l));
    s.exec({ type: 'upsertWallType', wallType: grosso });
    // Total 0,284 m: face em 0,142 m.
    expect(el(s.project, dispositivoId).y).toBeCloseTo(0.142, 6);
  });

  it('apagar a parede solta a tomada e a caixa, mantendo-as no lugar', () => {
    const s = cena();
    const { dispositivoId, caixaId } = colocar(s, 1);
    s.exec({ type: 'deleteElements', ids: ['w1'] });
    for (const id of [dispositivoId, caixaId]) {
      const c = el(s.project, id);
      expect(c).toBeDefined();
      expect(c.hospedeiro).toBeUndefined();
      expect(c.x).toBeCloseTo(id === caixaId ? 1.025 : 1.038, 6);
      expect(c.y).toBeCloseTo(0.092, 6);
    }
  });
});
