import { beforeEach, describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, matrizDoComponente, pontoNoMundo, type Component, type Familia } from '@hestia/model';
import { diagnosticarRede, ligacaoNoMundo, malhaDosCorpos, resolverComponente } from '@hestia/engine';
import { opcoesDuto } from './dutoTool.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/*
 * Ficha duto-tracado 031: roda a FERRAMENTA REAL (`duto`, o mesmo motor do Tubo) e confere a geometria numérica:
 * (1) pose reta (largura na horizontal, altura na vertical), (2) curvas 90°/45° nas duas mãos, (3) tê nos dois lados,
 * (4) cada porta casa com a oposta da vizinha a < 1 mm e sentido oposto, (5) nenhum reto termina a < 0,15 m do centro do tê,
 * (6) divisão de trecho longo em partes iguais com luva, (7) redução automática na troca de seção e (8) duto não liga com água.
 */

type V3 = [number, number, number];
type Ctx = ReturnType<typeof makeEnv>;

const REDONDO = 'fam_duto_redondo';
const RETANGULAR = 'fam_duto_retangular';
const LUVAS = ['fam_duto_luva_redonda', 'fam_duto_luva_retangular'];
const REDUCOES = ['fam_duto_reducao', 'fam_duto_reducao_retangular'];

const dir = (c: Component, l: V3): V3 => {
  const o = pontoNoMundo(c, { x: 0, y: 0, z: 0 });
  const p = pontoNoMundo(c, { x: l[0], y: l[1], z: l[2] });
  return [p.x - o.x, p.y - o.y, p.z - o.z];
};

interface Porta { c: Component; id: string; pos: V3; dir: V3 }
function portas(ctx: Ctx, c: Component): Porta[] {
  return (resolverComponente(ctx.store.project, c).ligacoes ?? []).map((l) => {
    const w = ligacaoNoMundo(l, c);
    return { c, id: l.id, pos: [...w.posicaoMundo] as V3, dir: [...w.direcaoMundo] as V3 };
  });
}

const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

function todasAsPortas(ctx: Ctx, todos: Component[]): Porta[] {
  return todos.flatMap((c) => portas(ctx, c));
}

/** A porta `p` tem, em outro componente, uma porta a menos de 1 mm com o sentido oposto. */
function casaComOutra(ctx: Ctx, todos: Component[], p: Porta): boolean {
  return todasAsPortas(ctx, todos).some((q) => q.c.id !== p.c.id
    && Math.hypot(q.pos[0] - p.pos[0], q.pos[1] - p.pos[1], q.pos[2] - p.pos[2]) < 1e-3
    && q.dir[0] * p.dir[0] + q.dir[1] * p.dir[1] + q.dir[2] * p.dir[2] < -0.999);
}

/** Todas as portas de `peca` casam com a porta oposta de outra peça (a menos de 1 mm, sem desnível). */
function conferePortasDaPeca(ctx: Ctx, peca: Component, todos: Component[]): void {
  const ps = portas(ctx, peca);
  expect(ps.length, `${peca.familyId} portas`).toBeGreaterThanOrEqual(2);
  for (const p of ps) {
    expect(casaComOutra(ctx, todos, p), `${peca.familyId} porta ${p.id} em ${p.pos.map((v) => v.toFixed(4))} sem par`).toBe(true);
  }
}

/** Toda ligação feita (porta com `ligacoes`) casa com a porta oposta do outro componente a menos de 1 mm. */
function conferePortasConectadas(ctx: Ctx, todos: Component[]): void {
  for (const c of todos) {
    for (const p of portas(ctx, c)) {
      if (c.ligacoes?.[p.id] === undefined) continue;
      expect(casaComOutra(ctx, todos, p), `${c.familyId}.${p.id} ligada mas desencontrada`).toBe(true);
    }
  }
}

function problemasDeRede(ctx: Ctx): string[] {
  return diagnosticarRede(ctx.store.project).filter((d) => d.codigo !== 'ligacao_aberta' && d.codigo !== 'rede_sem_saida' && d.codigo !== 'inclinacao_fora_limite').map((d) => `${d.codigo}:${d.motivo ?? ''}`);
}

function ambiente(familia: string, z = 0.5) {
  const ctx = makeEnv();
  ctx.env.gridStep = () => 0.01;
  const msgs: string[] = [];
  ctx.env.say = (m: string) => { msgs.push(m); };
  ctx.env.options().componentFamilyId = familia;
  opcoesDuto.familiaId = familia;
  opcoesDuto.dn = 200;
  opcoesDuto.dutoLargura = 300;
  opcoesDuto.dutoAltura = 200;
  opcoesDuto.z = z;
  opcoesDuto.declividade = 0;
  opcoesDuto.modoCota = 'subir_primeiro';
  opcoesDuto.usarDeclividadePadrao = false;
  return { ctx, msgs };
}

function tracar(familia: string, cliques: ReadonlyArray<[number, number]>, base?: ReadonlyArray<[number, number]>) {
  const a = ambiente(familia);
  if (base) {
    const b = tool('duto', a.ctx.env);
    for (const [x, y] of base) clickAt(b, x, y);
    b.cancel();
  }
  const antes = new Set(Object.keys(a.ctx.store.project.elements));
  const t = tool('duto', a.ctx.env);
  for (const [x, y] of cliques) clickAt(t, x, y);
  const novos = comps(a.ctx).filter((e) => !antes.has(e.id));
  return { ...a, novos, todos: comps(a.ctx) };
}

beforeEach(() => {
  opcoesTubo.dn = 50;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  opcoesDuto.declividade = 0;
  opcoesDuto.modoCota = 'subir_primeiro';
  opcoesDuto.usarDeclividadePadrao = false;
});

describe('Duto: pose reta e seção', () => {
  it.each([
    ['redondo', REDONDO],
    ['retangular', RETANGULAR],
  ] as const)('trecho reto %s: portas nas pontas, cota z certa e seção com largura na horizontal e altura na vertical', (_nome, familia) => {
    const { ctx, novos, todos } = tracar(familia, [[0, 0], [2, 0]]);
    const reta = novos.find((c) => c.familyId === familia)!;
    expect(reta, 'trecho reto gerado').toBeDefined();
    const ps = portas(ctx, reta);
    expect(ps).toHaveLength(2);
    expect(ps[0]!.pos).toEqual(expect.arrayContaining([0]));
    const xs = ps.map((p) => p.pos[0]).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(0, 6);
    expect(xs[1]).toBeCloseTo(2, 6);
    for (const p of ps) expect(p.pos[2]).toBeCloseTo(0.5, 6);
    // Largura L na horizontal (local X sem componente Z); altura A na vertical (local Y = +Z no mundo).
    expect(dir(reta, [1, 0, 0])[2]).toBeCloseTo(0, 9);
    expect(dir(reta, [0, 1, 0])[2]).toBeCloseTo(1, 9);
    if (familia === RETANGULAR) {
      const res = resolverComponente(ctx.store.project, reta);
      expect(res.env.L).toBe(300);
      expect(res.env.A).toBe(200);
    }
    conferePortasConectadas(ctx, todos);
  });
});

describe('Duto: curvas 90° e 45° nas duas mãos', () => {
  const CASOS = [
    ['90° para a esquerda', [[0, 0], [1, 0], [1, 1]], 'curva_'],
    ['90° para a direita', [[0, 0], [1, 0], [1, -1]], 'curva_'],
    ['45° para a esquerda', [[0, 0], [1, 0], [2, 1]], 'curva45_'],
    ['45° para a direita', [[0, 0], [1, 0], [2, -1]], 'curva45_'],
  ] as const;
  for (const [rotulo, familia] of [['redondo', REDONDO], ['retangular', RETANGULAR]] as const) {
    it.each(CASOS)(`${rotulo}: %s — peça gerada, sem desnível e cada porta casa com o trecho`, (_n, cliques, sufixo) => {
      const { ctx, novos, todos } = tracar(familia, cliques as unknown as Array<[number, number]>);
      const curva = novos.find((c) => c.familyId.startsWith(`fam_duto_${sufixo}`))!;
      expect(curva, 'curva gerada').toBeDefined();
      conferePortasDaPeca(ctx, curva, todos);
      for (const p of portas(ctx, curva)) expect(p.pos[2]).toBeCloseTo(0.5, 6);
      const retos = novos.filter((c) => c.familyId === familia);
      expect(retos.length).toBe(2);
      for (const p of portas(ctx, curva)) {
        const par = todasAsPortas(ctx, todos).find((q) => q.c.id !== curva.id && Math.hypot(q.pos[0] - p.pos[0], q.pos[1] - p.pos[1], q.pos[2] - p.pos[2]) < 1e-3);
        expect(par, `porta ${p.id} da curva acha reto`).toBeDefined();
        expect(par!.c.familyId).toBe(familia);
      }
      conferePortasConectadas(ctx, todos);
      expect(problemasDeRede(ctx)).toEqual([]);
    });
  }
});

describe('Duto: tê nos dois lados', () => {
  for (const [rotulo, familia] of [['redondo', REDONDO], ['retangular', RETANGULAR]] as const) {
    it.each([
      ['ramal para +Y', [[1, 0.01], [1, 1]]],
      ['ramal para −Y', [[1, -0.01], [1, -1]]],
    ] as const)(`${rotulo}: tê com %s — todas as bocas casam e nenhum reto termina a < 0,15 m do centro`, (_n, cliques) => {
      const { ctx, novos, todos } = tracar(familia, cliques as unknown as Array<[number, number]>, [[0, 0], [2, 0]]);
      const te = novos.find((c) => c.familyId === `fam_duto_te_${rotulo === 'redondo' ? 'redondo' : 'retangular'}`)!;
      expect(te, 'tê gerado').toBeDefined();
      conferePortasDaPeca(ctx, te, todos);
      const ramal = portas(ctx, te).find((p) => p.id === 'c')!;
      expect(ramal.dir[0]).toBeCloseTo(0, 6);
      expect(Math.sign(ramal.dir[1])).toBe(Math.sign(cliques[1][1]));
      for (const p of portas(ctx, te)) expect(p.pos[2]).toBeCloseTo(0.5, 6);
      for (const reta of todos.filter((c) => c.familyId === familia)) {
        for (const p of portas(ctx, reta)) {
          const d = Math.hypot(p.pos[0] - te.x, p.pos[1] - te.y);
          expect(d, `${reta.id}.${p.id} a ${d.toFixed(3)} m do centro`).toBeGreaterThan(0.15);
        }
      }
      conferePortasConectadas(ctx, todos);
      expect(problemasDeRede(ctx)).toEqual([]);
    });
  }
});

describe('Duto: divisão igual de trecho longo com luva', () => {
  for (const [rotulo, familia, luva] of [['redondo', REDONDO, LUVAS[0]!], ['retangular', RETANGULAR, LUVAS[1]!]] as const) {
    it(`${rotulo}: 7 m viram 2 trechos iguais (≤ 6 m) com uma luva no meio`, () => {
      const { ctx, novos, todos } = tracar(familia, [[0, 0], [7, 0]]);
      const retos = novos.filter((c) => c.familyId === familia);
      expect(retos).toHaveLength(2);
      const comprimentos = retos.map((c) => Number(c.values?.P));
      expect(comprimentos[0]).toBeGreaterThan(0);
      expect(Math.abs(comprimentos[0]! - comprimentos[1]!)).toBeLessThan(0.5);
      for (const p of comprimentos) {
        expect(p).toBeLessThanOrEqual(6000);
        expect(p).toBeGreaterThan(1000);
      }
      const luvas = novos.filter((c) => c.familyId === luva);
      expect(luvas).toHaveLength(1);
      conferePortasDaPeca(ctx, luvas[0]!, todos);
      conferePortasConectadas(ctx, todos);
      expect(problemasDeRede(ctx)).toEqual([]);
    });
  }
});

describe('Duto: redução automática na mudança de seção', () => {
  it('redondo: DN 250 → 200 no meio da linha insere a redução e as bocas casam', () => {
    const { ctx, msgs } = ambiente(REDONDO);
    opcoesDuto.dn = 250;
    const t = tool('duto', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    opcoesDuto.dn = 200;
    clickAt(t, 4, 0);
    const todos = comps(ctx);
    const red = todos.filter((c) => c.familyId === 'fam_duto_reducao');
    expect(red, msgs.join(' ')).toHaveLength(1);
    expect(red[0]!.values?.L).toBe(250);
    expect(red[0]!.values?.A).toBe(200);
    conferePortasDaPeca(ctx, red[0]!, todos);
    conferePortasConectadas(ctx, todos);
    expect(problemasDeRede(ctx)).toEqual([]);
  });

  it('retangular: 400 × 250 → 300 × 200 no meio da linha insere a redução e as bocas casam', () => {
    const { ctx, msgs } = ambiente(RETANGULAR);
    opcoesDuto.dutoLargura = 400;
    opcoesDuto.dutoAltura = 250;
    const t = tool('duto', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    opcoesDuto.dutoLargura = 300;
    opcoesDuto.dutoAltura = 200;
    clickAt(t, 4, 0);
    const todos = comps(ctx);
    const red = todos.filter((c) => c.familyId === 'fam_duto_reducao_retangular');
    expect(red, msgs.join(' ')).toHaveLength(1);
    expect(red[0]!.values).toMatchObject({ L: 400, A: 250, L2: 300, A2: 200 });
    conferePortasDaPeca(ctx, red[0]!, todos);
    conferePortasConectadas(ctx, todos);
    expect(problemasDeRede(ctx)).toEqual([]);
  });
});

describe('Duto: só liga com duto do mesmo sistema', () => {
  it('duto não liga com tubulação de água: a ponta da água fica livre e o duto nasce solto', () => {
    const ctx = makeEnv();
    ctx.env.gridStep = () => 0.01;
    ctx.env.options().componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    const agua = tool('tubo', ctx.env);
    clickAt(agua, 0, 0);
    clickAt(agua, 2, 0);
    agua.cancel();
    ctx.env.options().componentFamilyId = REDONDO;
    opcoesDuto.familiaId = REDONDO;
    opcoesDuto.z = 0.5;
    const duto = tool('duto', ctx.env);
    clickAt(duto, 2, 0);
    clickAt(duto, 3, 0);
    duto.cancel();
    const aguaComp = comps(ctx).find((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte')!;
    const dutoComp = comps(ctx).find((c) => c.familyId === REDONDO)!;
    expect(dutoComp).toBeDefined();
    expect(aguaComp).toBeDefined();
    expect(aguaComp.ligacoes ?? {}).toEqual({});
    expect(dutoComp.ligacoes ?? {}).toEqual({});
    expect(diagnosticarRede(ctx.store.project).some((d) => d.codigo === 'incompativel' || d.codigo === 'conexao_invalida')).toBe(false);
  });

  it('a família da biblioteca tem luva e redução registradas no tipo de duto', () => {
    const red = familiaDaBiblioteca('fam_duto_redondo') as Familia;
    const ret = familiaDaBiblioteca('fam_duto_retangular') as Familia;
    expect(red.id).toBe(REDONDO);
    expect(ret.id).toBe(RETANGULAR);
    expect(familiaDaBiblioteca('fam_duto_luva_redonda')).toBeDefined();
    expect(familiaDaBiblioteca('fam_duto_luva_retangular')).toBeDefined();
    expect(REDUCOES.every((id) => familiaDaBiblioteca(id) !== undefined)).toBe(true);
  });
});

describe('Duto: corpo 3D na mesma cota e seção das portas (sem peça deslocada ou empilhada)', () => {
  const VERIFICA = [
    ['reto redondo', REDONDO, [[0, 0], [2, 0]]],
    ['reto retangular', RETANGULAR, [[0, 0], [2, 0]]],
    ['curva 90° redonda', REDONDO, [[0, 0], [1, 0], [1, 1]]],
    ['curva 90° retangular', RETANGULAR, [[0, 0], [1, 0], [1, 1]]],
    ['curva 45° redonda', REDONDO, [[0, 0], [1, 0], [2, 1]]],
    ['curva 45° retangular', RETANGULAR, [[0, 0], [1, 0], [2, 1]]],
    ['luva redonda', REDONDO, [[0, 0], [7, 0]]],
    ['luva retangular', RETANGULAR, [[0, 0], [7, 0]]],
  ] as const;
  const zMinMax = (projeto: Parameters<typeof resolverComponente>[0], c: Component): [number, number] => {
    const res = resolverComponente(projeto, c);
    const m = matrizDoComponente(c);
    const p = malhaDosCorpos(res.corpos ?? []).solidas.positions;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const z = m[2]! * p[i]! + m[6]! * p[i + 1]! + m[10]! * p[i + 2]! + m[14]!;
      if (z < min) min = z;
      if (z > max) max = z;
    }
    return [min, max];
  };
  const confereCorpos = (ctx: Ctx, novos: Component[]): void => {
    expect(novos.length).toBeGreaterThan(0);
    for (const c of novos) {
      const [min, max] = zMinMax(ctx.store.project, c);
      expect((min + max) / 2, `${c.familyId} centro z`).toBeCloseTo(0.5, 6);
      expect(max - min, `${c.familyId} altura`).toBeCloseTo(0.2, 6);
    }
  };
  it.each(VERIFICA)('%s: caixa da malha centrada em z=0,5 m e com altura da seção (0,2 m)', (_n, familia, cliques) => {
    const { ctx, novos } = tracar(familia, cliques as unknown as Array<[number, number]>);
    confereCorpos(ctx, novos);
  });

  it.each([['redondo', REDONDO], ['retangular', RETANGULAR]] as const)('tê %s: principal e ramal na mesma cota e seção, sem blocos empilhados', (_n, familia) => {
    const { ctx, novos } = tracar(familia, [[1, 0.01], [1, 1]], [[0, 0], [2, 0]]);
    confereCorpos(ctx, novos);
  });
});
