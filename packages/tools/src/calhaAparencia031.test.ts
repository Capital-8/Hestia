import { describe, expect, it } from 'vitest';
import { isComponent, pontoNoMundo, type Component } from '@hestia/model';
import { ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/*
 * Aparência da eletrocalha, da eletrocalha perfilada e do leito de cabos NO TRAÇADO REAL (ferramenta Tubo): a ferramenta põe o
 * trecho reto com `inclinacao = [π/2, 0]` (giro 0) e escolhe a pose das peças pelas bocas. O teste roda a ferramenta de verdade
 * e confere (1) o aberto sempre para cima, (2) a largura na horizontal, (3) as bocas das peças encaixando nas pontas dos trechos
 * (posição e sentido oposto) e (4) o ramal do tê na direção certa, com os trechos parando na boca do tê.
 */

const LINHAS: ReadonlyArray<readonly [string, string]> = [
  ['eletrocalha', 'fam_eletrocalha_reta'],
  ['eletrocalha perfilada', 'fam_eletrocalha_perfurada_reta'],
  ['leito de cabos', 'fam_leito_cabos_reta'],
];

type V3 = [number, number, number];
const dir = (c: Component, l: V3): V3 => {
  const o = pontoNoMundo(c, { x: 0, y: 0, z: 0 });
  const p = pontoNoMundo(c, { x: l[0], y: l[1], z: l[2] });
  return [p.x - o.x, p.y - o.y, p.z - o.z];
};

function tracar(fam: string, cliques: ReadonlyArray<[number, number]>, base?: ReadonlyArray<[number, number]>) {
  const ctx = makeEnv();
  ctx.env.gridStep = () => 0.01;
  ctx.env.options().componentFamilyId = fam;
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  opcoesTubo.usarDeclividadePadrao = false;
  if (base) {
    const b = tool('tubo', ctx.env);
    for (const [x, y] of base) clickAt(b, x, y);
    b.cancel();
  }
  const antes = new Set(Object.keys(ctx.store.project.elements));
  const t = tool('tubo', ctx.env);
  for (const [x, y] of cliques) clickAt(t, x, y);
  const novos = Object.values(ctx.store.project.elements).filter((e): e is Component => isComponent(e) && !antes.has(e.id));
  return { ctx, novos, todos: Object.values(ctx.store.project.elements).filter(isComponent) };
}

interface Porta { c: Component; id: string; pos: V3; dir: V3 }
function portas(ctx: ReturnType<typeof tracar>['ctx'], c: Component): Porta[] {
  return (resolverComponente(ctx.store.project, c).ligacoes ?? []).map((l) => {
    const w = ligacaoNoMundo(l, c);
    return { c, id: l.id, pos: [...w.posicaoMundo] as V3, dir: [...w.direcaoMundo] as V3 };
  });
}

/** Toda boca da peça tem, em outro componente, uma boca na mesma posição e com o sentido oposto. */
function bocasEncaixadas(ctx: ReturnType<typeof tracar>['ctx'], peca: Component, todos: Component[]): void {
  const outras = todos.filter((c) => c.id !== peca.id).flatMap((c) => portas(ctx, c));
  for (const p of portas(ctx, peca)) {
    const par = outras.find((q) => Math.hypot(q.pos[0] - p.pos[0], q.pos[1] - p.pos[1], q.pos[2] - p.pos[2]) < 1e-3
      && q.dir[0] * p.dir[0] + q.dir[1] * p.dir[1] + q.dir[2] * p.dir[2] < -0.999);
    expect(par, `${peca.familyId} boca ${p.id} em ${p.pos.map((v) => v.toFixed(3))}`).toBeDefined();
  }
}

describe.each(LINHAS)('%s no traçado real da ferramenta Tubo', (_rotulo, fam) => {
  it('trecho reto horizontal: largura na horizontal e aberto para cima (a pose é [π/2, 0])', () => {
    const { novos } = tracar(fam, [[0, 0], [1.2, 0]]);
    const reta = novos.find((c) => c.familyId === fam)!;
    expect(reta.inclinacao?.[0]).toBeCloseTo(Math.PI / 2, 9);
    expect(reta.inclinacao?.[1]).toBeCloseTo(0, 9);
    expect(dir(reta, [0, 1, 0])[2]).toBeCloseTo(0, 9); // largura (Y local) na horizontal
    expect(dir(reta, [-1, 0, 0])[2]).toBeCloseTo(1, 9); // aberto (−X local) para cima
  });

  it.each([
    ['curva de 90° para a esquerda', [[0, 0], [1, 0], [1, 1]], 'curva'],
    ['curva de 90° para a direita', [[0, 0], [1, 0], [1, -1]], 'curva'],
    ['curva de 45° para a esquerda', [[0, 0], [1, 0], [2, 1]], 'curva45'],
    ['curva de 45° para a direita', [[0, 0], [1, 0], [2, -1]], 'curva45'],
  ] as const)('%s: a peça abre para cima e as bocas encaixam nos trechos', (_nome, cliques, sufixo) => {
    const { ctx, novos, todos } = tracar(fam, cliques as unknown as Array<[number, number]>);
    const peca = novos.find((c) => c.familyId.endsWith(`_${sufixo}`));
    expect(peca, 'curva gerada').toBeDefined();
    expect(dir(peca!, [0, 1, 0])[2]).toBeCloseTo(1, 6);
    bocasEncaixadas(ctx, peca!, todos);
  });

  it.each([
    ['ramal para +Y', [[1, 0.01], [1, 1]]],
    ['ramal para −Y', [[1, -0.01], [1, -1]]],
  ] as const)('tê com %s: abre para cima, o ramal sai na direção certa e os trechos param na boca', (_nome, cliques) => {
    const { ctx, novos, todos } = tracar(fam, cliques as unknown as Array<[number, number]>, [[0, 0], [2, 0]]);
    const te = novos.find((c) => c.familyId.endsWith('_te'))!;
    expect(te, 'tê gerado').toBeDefined();
    expect(dir(te, [0, 1, 0])[2]).toBeCloseTo(1, 6);
    bocasEncaixadas(ctx, te, todos);
    const ramal = portas(ctx, te).find((p) => p.id === 'c')!;
    expect(ramal.dir[0]).toBeCloseTo(0, 6);
    expect(Math.sign(ramal.dir[1])).toBe(Math.sign(cliques[1][1]));
    // Nenhum trecho reto invade o tê: o centro do tê fica fora de todo trecho reto, que termina nas bocas (recuo = Ce).
    for (const reta of todos.filter((c) => c.familyId === fam)) {
      for (const p of portas(ctx, reta)) {
        const d = Math.hypot(p.pos[0] - te.x, p.pos[1] - te.y);
        expect(d, `${reta.id} boca ${p.id} a ${d.toFixed(3)} m do centro`).toBeGreaterThan(0.15);
      }
    }
  });
});
