import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  makeCeiling,
  makeWall,
  ProjectStore,
  type Component,
  type Familia,
} from '@hestia/model';
import { planejarPlacaNaParede, planejarPlacaNoPonto, planejarPlacaSuspensa } from './placaPosicionamento.ts';

const familia = (id = 'fam_inc_placa_saida'): Familia => structuredClone(familiaDaBiblioteca(id) as Familia);

const rascunho = (familyId = 'fam_inc_placa_saida', values?: Component['values']): Component => ({
  id: 'r', kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '',
  ...(values ? { values } : {}),
});

function paredeSala(extra: Parameters<typeof makeWall>[0] extends infer W ? Partial<W> : never = {}): ProjectStore {
  const s = new ProjectStore(createEmptyProject('pos'));
  s.exec({ type: 'upsertFamily', family: familia() });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 4, y: 2 }, ...extra }) });
  return s;
}

describe('posicionamento das placas: planejador', () => {
  it('parede reta: gruda na face do lado do cursor, fora da parede, voltada para o lado livre, base 1800', () => {
    const s = paredeSala();
    const pos = planejarPlacaNoPonto(s.project, 'lv_0', familia(), rascunho(), { x: 2, y: 2.5 })!;
    expect(pos).not.toBeNull();
    // Parede de 0,184 m centrada em y = 2: face esquerda (lado do cursor) em y = 2,092.
    // Placa de 300 × 150 fotoluminescente (3 mm): origem a 150 mm ao longo e 3 mm à frente da face.
    expect(pos.x).toBeCloseTo(2.15, 5);
    expect(pos.y).toBeCloseTo(2.095, 5);
    expect(pos.rotation).toBeCloseTo(Math.PI, 6);
    expect(pos.hInstMm).toBe(1800);
    expect(pos.montagem).toBe('parede');
    expect(pos.hospedeiro).toEqual({ tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: -3 });
    // A frente local (−Y) aponta para +Y (lado do cursor).
    expect(Math.sin(pos.rotation)).toBeCloseTo(0, 6);
    expect(-Math.cos(pos.rotation)).toBeCloseTo(1, 6);
  });

  it('parede reta: o cursor do outro lado escolhe a face oposta e a placa olha para −Y', () => {
    const s = paredeSala();
    const pos = planejarPlacaNoPonto(s.project, 'lv_0', familia(), rascunho(), { x: 2, y: 1.5 })!;
    expect(pos.x).toBeCloseTo(1.85, 5);
    expect(pos.y).toBeCloseTo(1.905, 5);
    expect(pos.rotation).toBeCloseTo(0, 6);
    expect(pos.hospedeiro).toEqual({ tipo: 'parede', id: 'w1', lado: 'direita', aoLongo: 2, profundidadeMm: -3 });
    expect(-Math.cos(pos.rotation)).toBeCloseTo(-1, 6);
  });

  it('parede inclinada em planta (45°): usa a face e a normal reais, nunca o interior da parede', () => {
    const s = new ProjectStore(createEmptyProject('pos'));
    s.exec({ type: 'upsertFamily', family: familia() });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wd', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 2, y: 2 } }) });
    const pos = planejarPlacaNoPonto(s.project, 'lv_0', familia(), rascunho(), { x: 0, y: 2 })!;
    // d = n = (√2/2, √2/2) e normal esquerda (−√2/2, √2/2); face a 0,092 m do eixo.
    expect(pos.x).toBeCloseTo(1.039, 3);
    expect(pos.y).toBeCloseTo(1.173, 3);
    expect(pos.rotation).toBeCloseTo((-3 * Math.PI) / 4, 6);
    expect(pos.hospedeiro).toMatchObject({ tipo: 'parede', id: 'wd', lado: 'esquerda' });
    // O corpo fica do lado livre: a origem está a 0,095 m do eixo na normal (face a 0,092 + espessura 0,003).
    const n = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
    const frente = pos.x * -n.x + pos.y * n.y;
    expect(frente).toBeCloseTo(0.095, 3);
    expect(frente).toBeGreaterThan(0.092);
  });

  it('bandeira: perpendicular à parede, origem na própria face e avançando para dentro da sala', () => {
    const s = paredeSala();
    const pos = planejarPlacaNoPonto(s.project, 'lv_0', familia(), rascunho('fam_inc_placa_saida', { montagem: 'bandeira' }), { x: 2, y: 2.5 })!;
    expect(pos.montagem).toBe('bandeira');
    expect(pos.x).toBeCloseTo(2, 5);
    expect(pos.y).toBeCloseTo(2.092, 5);
    expect(pos.rotation).toBeCloseTo(Math.PI, 6);
    expect(pos.hospedeiro).toEqual({ tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: 0 });
  });

  it('suspensa: no teto/forro, topo na face inferior, centro no cursor e aviso de montagem suspensa', () => {
    const s = paredeSala();
    s.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] }) });
    const pos = planejarPlacaNoPonto(s.project, 'lv_0', familia(), rascunho('fam_inc_placa_saida', { montagem: 'suspensa' }), { x: 2, y: 2 })!;
    // Forro de gesso: topo em 2,60 m, espessura 0,0425 m -> face inferior em 2,5575 m = 2557,5 mm.
    // Base = 2557,5 − 150 = 2407,5 mm; centro da placa no ponto (2; 2): origem no canto (1,85; 1,9985).
    expect(pos.montagem).toBe('suspensa');
    expect(pos.hInstMm).toBeCloseTo(2407.5, 4);
    expect(pos.x).toBeCloseTo(1.85, 5);
    expect(pos.y).toBeCloseTo(1.9985, 5);
    expect(pos.hospedeiro).toBeUndefined();
    expect(pos.avisos).toContain('placa_suspensa');
  });

  it('parede curta: a placa fica centrada e não sai do trecho da parede', () => {
    const s = new ProjectStore(createEmptyProject('pos'));
    s.exec({ type: 'upsertFamily', family: familia() });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wc', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 0.2, y: 2 } }) });
    const pos = planejarPlacaNaParede(s.project, 'lv_0', familia(), rascunho(), { x: 0.1, y: 2.5 })!;
    expect(pos.aoLongo).toBeCloseTo(0.1, 6);
  });

  it('sem paredes no nível não há posição de parede; suspensa ainda posiciona pelo teto do nível', () => {
    const s = new ProjectStore(createEmptyProject('pos'));
    expect(planejarPlacaNoPonto(s.project, 'lv_0', familia(), rascunho(), { x: 2, y: 2 })).toBeNull();
    const susp = planejarPlacaSuspensa(s.project, 'lv_0', familia(), rascunho('fam_inc_placa_saida', { montagem: 'suspensa' }), { x: 2, y: 2 });
    // Sem forro, usa o pé-direito do nível (3,00 m até o nível de cima); topo em 3000, base 2850 mm.
    expect(susp.hInstMm).toBeCloseTo(2850, 4);
  });
});
