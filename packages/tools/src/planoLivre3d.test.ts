import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeLevel, makeSlab, makeWall, ProjectStore } from '@hestia/model';
import { calcularPonto3d } from './calculadorPosicao3d.ts';
import {
  coordenadasNoPlano,
  eixosDoPlanoLivre,
  encaixarNaGradeDoPlano,
  inclinacaoGraus,
  planoDaFace,
  planoDoEixo,
  planoEmPe,
  planoPorTresPontos,
  pontoNoPlanoSemSalto,
  segmentosDoPlanoLivre,
  vistaDeFrenteDoPlano,
} from './planoLivre3d.ts';
import { ponteiroSobrePonto3d, registrarNoPlano, resolverPlanoTrabalho, rotuloDoPlano } from './planoTrabalho3d.ts';
import { makeEnv } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Plano de trabalho livre: o plano que o usuário põe em qualquer lugar do 3D (em pé, 3 pontos, eixo, face fixada).
 * Pavimentos do projeto de teste: térreo lv_0 (0 m), lv_1 = 3,0 m, lv_2 = 5,8 m.
 */

function ambiente(levelId = 'lv_0') {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3.0 }) });
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pav. 3', elevation: 5.8 }) });
  store.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], heightOffset: 0 }) });
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w_p2', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, height: 2.8 }) });
  return makeEnv(store, { levelId });
}

const perto = (a: readonly number[], b: readonly number[], casas = 6): void => {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, casas));
};

describe('planos livres: como nascem', () => {
  it('em pé: vertical pelo ponto, de frente para a câmera; perto de um eixo, encaixa nele', () => {
    // Olhando para +Y (de frente para a fachada), um pouco de lado: encaixa no plano XZ com a normal para a câmera (-Y).
    const pl = planoEmPe([2, 3, 0], [0.1, 1, -0.4]);
    expect(pl.origem).toBe('emPe');
    expect(pl.eixo).toBe('y');
    perto(pl.normal, [0, -1, 0]);
    perto(pl.ponto, [2, 3, 0]);
    // Olhando na diagonal: não encaixa, fica de frente exata.
    const diag = planoEmPe([0, 0, 0], [1, 1, -0.5]);
    expect(diag.eixo).toBeUndefined();
    perto(diag.normal, [-Math.SQRT1_2, -Math.SQRT1_2, 0]);
    expect(inclinacaoGraus(diag.normal)).toBeCloseTo(90, 6);
  });

  it('em pé olhando reto de cima não quebra: usa o plano XZ', () => {
    const pl = planoEmPe([1, 1, 0], [0, 0, -1]);
    perto(pl.normal, [0, 1, 0]);
  });

  it('por 3 pontos: plano inclinado de um telhado a 45°, normal para cima', () => {
    const pl = planoPorTresPontos([0, 0, 3], [4, 0, 3], [0, 2, 5]);
    expect(pl).not.toBeNull();
    perto(pl!.normal, [0, -Math.SQRT1_2, Math.SQRT1_2]);
    expect(inclinacaoGraus(pl!.normal)).toBeCloseTo(45, 6);
  });

  it('por 3 pontos: pontos em linha ou repetidos não formam plano', () => {
    expect(planoPorTresPontos([0, 0, 0], [1, 0, 0], [2, 0, 0])).toBeNull();
    expect(planoPorTresPontos([0, 0, 0], [0, 0, 0], [0, 1, 0])).toBeNull();
  });

  it('por 3 pontos em pé: a normal fica do lado de quem olha', () => {
    const pl = planoPorTresPontos([0, 0, 0], [1, 0, 0], [0, 0, 1], [0.5, -5, 1]);
    perto(pl!.normal, [0, -1, 0]);
  });

  it('eixo: X dá o plano YZ, Y o XZ e Z o horizontal, pelo ponto', () => {
    perto(planoDoEixo('x', [1, 2, 3]).normal, [1, 0, 0]);
    perto(planoDoEixo('y', [1, 2, 3]).normal, [0, 1, 0]);
    const z = planoDoEixo('z', [1, 2, 0.9]);
    perto(z.normal, [0, 0, 1]);
    perto(z.ponto, [1, 2, 0.9]);
  });

  it('face fixada guarda ponto e normal (normalizada)', () => {
    const pl = planoDaFace([0, 0, 1], [0, 0, 2]);
    perto(pl.normal, [0, 0, 1]);
    expect(pl.origem).toBe('face');
  });
});

describe('planos livres: geometria', () => {
  it('eixos do plano em pé: u no chão e v para cima', () => {
    const { u, v } = eixosDoPlanoLivre([0, -1, 0]);
    expect(Math.abs(u[2])).toBeLessThan(1e-9);
    perto(v, [0, 0, 1]);
  });

  it('eixos do plano inclinado: u na linha de nível, v sobe a rampa', () => {
    const { u, v } = eixosDoPlanoLivre([0, -Math.SQRT1_2, Math.SQRT1_2]);
    expect(Math.abs(u[2])).toBeLessThan(1e-9);
    expect(v[2]).toBeGreaterThan(0);
  });

  it('ponto sem salto: raio de frente dá a interseção; de raspão não vai para a câmera', () => {
    const pl = planoEmPe([0, 0, 0], [0, 1, 0]); // plano XZ em y = 0
    const frente = pontoNoPlanoSemSalto({ origem: [1, -5, 1.2], direcao: [0, 1, 0] }, pl);
    expect(frente.raspao).toBe(false);
    perto(frente.ponto, [1, 0, 1.2]);
    // Raio quase paralelo ao plano (de lado): a interseção comum iria a centenas de metros.
    const raspao = pontoNoPlanoSemSalto({ origem: [-10, -0.5, 1], direcao: [1, 0.001, 0] }, pl);
    expect(raspao.raspao).toBe(true);
    expect(Math.abs(raspao.ponto[1])).toBeLessThan(1e-9);
    expect(Math.abs(raspao.ponto[0])).toBeLessThan(0.01); // ponto do raio mais perto do apoio (x = 0)
    // Plano atrás da câmera: também não salta para a posição da câmera.
    const atras = pontoNoPlanoSemSalto({ origem: [0, 5, 1], direcao: [0, 1, 0] }, pl);
    expect(atras.raspao).toBe(true);
    expect(Math.abs(atras.ponto[1])).toBeLessThan(1e-9);
  });

  it('grade: encaixa no passo, ancorada no apoio, nas coordenadas do plano', () => {
    const pl = planoEmPe([0.02, 0, 0], [0, 1, 0]);
    const p = encaixarNaGradeDoPlano(pl, [0.33, 0, 1.27], 0.1);
    const c = coordenadasNoPlano(pl, p);
    expect(Math.abs(c.u * 10 - Math.round(c.u * 10))).toBeLessThan(1e-9);
    expect(c.v).toBeCloseTo(1.3, 9);
    // passo 0: não mexe
    perto(encaixarNaGradeDoPlano(pl, [0.33, 0, 1.27], 0), [0.33, 0, 1.27]);
  });

  it('o plano aparece: quadro tracejado, grade só perto do cursor e o rótulo', () => {
    const pl = planoEmPe([0, 0, 0], [0, 1, 0]);
    const segs = segmentosDoPlanoLivre(pl, [0.5, 0, 1], { meioLado: 1, passoGrade: 0.1, raioGrade: 0.3, rotulo: 'Plano' });
    expect(segs.filter((s) => s.dashed)).toHaveLength(4);
    const grade = segs.filter((s) => s.grade);
    expect(grade.length).toBeGreaterThan(0);
    for (const s of grade) {
      for (const q of [s.a, s.b]) expect(Math.hypot(q[0] - 0.5, q[1], q[2] - 1)).toBeLessThanOrEqual(0.3 * Math.SQRT2 + 1e-6);
      expect(Math.abs(s.a[1])).toBeLessThan(1e-9); // tudo dentro do plano y = 0
    }
    expect(segs.some((s) => s.label === 'Plano')).toBe(true);
    expect(segmentosDoPlanoLivre(pl, [0, 0, 0]).filter((s) => s.grade)).toHaveLength(0);
  });

  it('vista de frente: a câmera vai para o lado da normal', () => {
    const v = vistaDeFrenteDoPlano({ normal: [0, -1, 0] });
    expect(v.elevacao).toBeCloseTo(0, 9);
    expect(v.azimute).toBeCloseTo(-Math.PI / 2, 9);
    const topo = vistaDeFrenteDoPlano({ normal: [0, 0, 1] });
    expect(topo.elevacao).toBeCloseTo(Math.PI / 2, 9);
  });
});

describe('modo livre no plano de trabalho e no calculador único', () => {
  it('resolve o plano livre guardado, com a normal para quem olha, e grava no nível escolhido', () => {
    const ctx = ambiente();
    const p = ctx.store.project;
    const livre = planoEmPe([2, 1, 0], [0, 1, 0]);
    const raio = { origem: [2, 5, 1] as const, direcao: [0, -1, 0] as const }; // olhando do outro lado
    const pl = resolverPlanoTrabalho(p, { modo: 'livre', livre, nivelId: 'lv_0' }, 'lv_0', { raw: { x: 0, y: 0 }, ray3d: raio });
    expect(pl.modo).toBe('livre');
    expect(pl.nivelId).toBe('lv_0');
    perto(pl.normal, [0, 1, 0]);
    expect(rotuloDoPlano(p, pl)).toBe('Plano livre em pé Y (90°) · Térreo');
    expect(registrarNoPlano(p, pl, [2, 1, 1.5])).toMatchObject({ levelId: 'lv_0', z: 1.5 });
  });

  it('sem nível escolhido, o plano livre grava no nível da cota do apoio', () => {
    const ctx = ambiente();
    const livre = planoDoEixo('z', [0, 0, 3.0]);
    const pl = resolverPlanoTrabalho(ctx.store.project, { modo: 'livre', livre }, 'lv_0', { raw: { x: 0, y: 0 } });
    expect(pl.nivelId).toBe('lv_1');
  });

  it('modo livre sem plano criado ainda vale como o nível ativo', () => {
    const ctx = ambiente('lv_1');
    const pl = resolverPlanoTrabalho(ctx.store.project, { modo: 'livre' }, 'lv_1', { raw: { x: 1, y: 1 }, ray3d: { origem: [1, 1, 10], direcao: [0, 0, -1] } });
    expect(pl).toMatchObject({ modo: 'nivel', nivelId: 'lv_1', elevacao: 3 });
  });

  it('desenhando no vazio num plano em pé: o ponto sobe no plano, não cai no chão', () => {
    const ctx = ambiente('lv_0');
    const livre = planoEmPe([0, 2, 0], [0, 1, -0.2]); // plano XZ em y = 2
    const ptr: PointerInfo = { raw: { x: 0, y: 0 }, shift: false, ctrl: false, alt: false, ray3d: { origem: [1, -6, 1.4], direcao: [0, 1, 0] } };
    const r = calcularPonto3d(ctx.env, ptr, { plano: { modo: 'livre', livre, nivelId: 'lv_0' }, semSnaps: true });
    expect(r.origem).toBe('plano');
    perto(r.ponto, [1, 2, 1.4]);
    expect(r.levelId).toBe('lv_0');
    expect(r.z).toBeCloseTo(1.4, 9);
  });

  it('o plano livre não deixa a parede ou a laje atrás roubar o ponto, e encaixa na grade', () => {
    const ctx = ambiente('lv_0');
    const livre = planoEmPe([0, -1, 0], [0, 1, 0]); // plano em y = -1, na frente da parede do pavimento 2
    const ptr: PointerInfo = {
      raw: { x: 0, y: 0 }, shift: false, ctrl: false, alt: false,
      ray3d: { origem: [2.03, -6, 4.18], direcao: [0, 1, 0] },
      superficies3d: [{ elementId: 'w_p2', ponto: [2.03, -0.07, 4.18], distancia: 5.9 }],
    };
    const r = calcularPonto3d(ctx.env, ptr, { plano: { modo: 'livre', livre, nivelId: 'lv_0', gradeM: 0.05 }, semSnaps: true });
    expect(r.origem).toBe('plano');
    perto(r.ponto, [2.05, -1, 4.2]);
  });

  it('digitar a medida no plano livre: o ponteiro sintético cai exatamente no ponto', () => {
    const ctx = ambiente('lv_0');
    const livre = planoEmPe([0, 2, 0], [0, 1, 0]);
    const cfg = { modo: 'livre' as const, livre, nivelId: 'lv_0' };
    const pl = resolverPlanoTrabalho(ctx.store.project, cfg, 'lv_0', { raw: { x: 0, y: 0 } });
    const ptr = ponteiroSobrePonto3d(pl, [0.6, 2, 0.9]);
    const r = calcularPonto3d(ctx.env, ptr, { plano: cfg, semSnaps: true });
    perto(r.ponto, [0.6, 2, 0.9]);
  });
});

describe('ferramentas usando o plano livre', () => {
  it('viga no ar: com o plano em pé, o clique no vazio dá a altura da viga (não cai no chão)', async () => {
    const { isBeam } = await import('@hestia/model');
    const { tool } = await import('./testEnv.ts');
    const store = new ProjectStore(createEmptyProject());
    const ctx = makeEnv(store, { levelId: 'lv_0' });
    // Plano em pé em y = 3, olhando para +Y; nada no projeto sob o cursor.
    ctx.env.options().plano3d = { modo: 'livre', livre: planoEmPe([0, 3, 0], [0, 1, 0]), nivelId: 'lv_0' };
    const t = tool('beam', ctx.env);
    const noAr = (x: number, z: number): PointerInfo => ({ raw: { x, y: 0 }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, -8, z], direcao: [0, 1, 0] } });
    t.move(noAr(1, 2.5));
    t.click(noAr(1, 2.5));
    t.move(noAr(4, 2.5));
    t.click(noAr(4, 2.5));
    const v = Object.values(store.project.elements).find(isBeam);
    expect(v).toBeDefined();
    expect(v!.a.y).toBeCloseTo(3, 6);
    expect(v!.b.x - v!.a.x).toBeCloseTo(3, 6);
    expect(v!.levelId).toBe('lv_0');
    expect(v!.zOffset).toBeCloseTo(2.5, 6);
  });
});
