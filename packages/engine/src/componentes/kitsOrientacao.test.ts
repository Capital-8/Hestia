import { createEmptyProject, makeRoom, makeWall, ProjectStore, type Kit } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { describe, expect, it } from 'vitest';
import { planejarKit } from './kits.ts';

/*
 * Orientação dos kits (vistoria hidro 029, G2): as famílias de aparelho têm a FRENTE em y = 0 e a PAREDE em y = P, então a
 * pose do kit precisa de 180° (parede de fundo/canto/centro) ou 90° (parede lateral) para as costas ficarem na parede e a
 * frente para dentro do ambiente. Valores de referência literais (L, P e afastamento padrão de 20 mm).
 */

const ring = (pts: Array<[number, number]>): Vec2[] => pts.map(([x, y]) => ({ x, y }));

function ambiente(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('kits-orientacao'));
  const pts = ring([[0, 0], [0, 2.4], [2, 2.4], [2, 0]]);
  pts.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: pts[(i + 1) % pts.length]!, locationLine: 'finishInterior' }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r', levelId: 'lv_0', name: 'Banho', number: '1', point: { x: 1, y: 1.2 } }) });
  return s;
}

const kitDe = (familiaId: string, ancora: Kit['itens'][number]['ancora'], deslocamentoMm: [number, number], valoresDeNotas?: Record<string, string>): Kit => ({
  id: `kit_${familiaId}`,
  nome: 'Kit de orientação',
  ambiente: 'banho',
  larguraMinMm: 1000,
  profundidadeMinMm: 1000,
  itens: [{ familiaId, ancora, deslocamentoMm, rotacaoRelativa: 0, ...(valoresDeNotas ? { valoresDeNotas } : {}) }],
});

/** Ponto local (mm) do aparelho no mundo, com a pose do item planejado. */
function noMundo(item: { x: number; y: number; rotation: number }, lx: number, ly: number): Vec2 {
  const cos = Math.cos(item.rotation);
  const sen = Math.sin(item.rotation);
  return { x: item.x + lx * cos - ly * sen, y: item.y + lx * sen + ly * cos };
}

/** Menor distância (m) do ponto às quatro paredes do retângulo 2,0 × 2,4. */
const distanciaDaParede = (q: Vec2): number => Math.min(q.x, 2 - q.x, q.y, 2.4 - q.y);

describe('orientação dos kits: costas na parede, frente para dentro', () => {
  it('parede de fundo: o fundo do vaso fica a 20 mm da parede e a frente a 700 mm (P = 680; premissa atualizada: liberado pelo dono 12/12)', () => {
    const s = ambiente();
    const item = planejarKit(s.project, kitDe('fam_vaso_sanitario', 'parede_fundo', [700, 0]), 'r').itens[0]!;
    const fundo = noMundo(item, 360 / 2000, 680 / 1000);
    const frente = noMundo(item, 360 / 2000, 0);
    expect(distanciaDaParede(fundo)).toBeCloseTo(0.02, 6);
    expect(distanciaDaParede(frente)).toBeCloseTo(0.70, 6);
    expect(distanciaDaParede(frente)).toBeGreaterThan(distanciaDaParede(fundo));
  });

  it('parede lateral: o fundo do lavatório fica a 20 mm da parede e a frente a 420 mm (P = 400)', () => {
    const s = ambiente();
    const item = planejarKit(s.project, kitDe('fam_lavatorio', 'parede_lateral', [500, 0]), 'r').itens[0]!;
    const fundo = noMundo(item, 500 / 2000, 400 / 1000);
    const frente = noMundo(item, 500 / 2000, 0);
    expect(distanciaDaParede(fundo)).toBeCloseTo(0.02, 6);
    expect(distanciaDaParede(frente)).toBeCloseTo(0.42, 6);
  });

  it('canto: o fundo do chuveiro fica a 20 mm da parede e a frente a 320 mm (P = 300)', () => {
    const s = ambiente();
    const item = planejarKit(s.project, kitDe('fam_chuveiro_misturador', 'canto', [450, 0]), 'r').itens[0]!;
    const fundo = noMundo(item, 160 / 2000, 300 / 1000);
    const frente = noMundo(item, 160 / 2000, 0);
    expect(distanciaDaParede(fundo)).toBeCloseTo(0.02, 6);
    expect(distanciaDaParede(frente)).toBeCloseTo(0.32, 6);
  });
});

describe('alturas do kit: parâmetro sem equivalente na família não é ignorado em silêncio', () => {
  it('o lavatório recebe hEsg/hAF na altura real da família (hInst = 500 do esgoto)', () => {
    const s = ambiente();
    const plano = planejarKit(
      s.project,
      kitDe('fam_lavatorio', 'parede_fundo', [700, 0], { hAF: 'altura.aguaLavatorio', hEsg: 'altura.esgotoLavatorio' }),
      'r',
    );
    expect(plano.itens[0]!.values).toEqual({ hInst: 500 });
    expect(plano.avisos.filter((a) => a.codigo === 'parametro_ignorado')).toEqual([]);
  });

  it('um parâmetro sem equivalente vira aviso e não entra nos valores', () => {
    const s = ambiente();
    const plano = planejarKit(
      s.project,
      kitDe('fam_vaso_sanitario', 'parede_fundo', [700, 0], { hFantasma: 'altura.aguaVasoCaixa' }),
      'r',
    );
    expect(plano.itens[0]!.values).toEqual({});
    const aviso = plano.avisos.find((a) => a.codigo === 'parametro_ignorado');
    expect(aviso?.indice).toBe(0);
    expect(aviso?.mensagem).toContain('hFantasma');
  });

  it('parâmetro que a família tem continua sendo aplicado direto (hInst do chuveiro)', () => {
    const s = ambiente();
    const plano = planejarKit(s.project, kitDe('fam_chuveiro_misturador', 'canto', [450, 0], { hInst: 'altura.aguaChuveiro' }), 'r');
    expect(plano.itens[0]!.values).toEqual({ hInst: 2100 });
  });
});
