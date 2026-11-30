import { describe, expect, it } from 'vitest';
import { levelDimensions, type Command, type Dimension } from '@hestia/model';
import { dimElbowGripAt, dimLeaderPath } from './annotationPick.ts';
import { makeEnv, P, tool } from './testEnv.ts';

/**
 * Cotovelo da linha de chamada do valor (planta). Cota (0,0)-(4,0), afastamento 0,5; o texto puxado para (2; 3). O índice 1
 * do caminho da chamada é o cotovelo (o automático, sem `leaderElbow`; o do usuário, com ele).
 */
const A = { x: 0, y: 0 };
const B = { x: 4, y: 0 };

function cena(extra: Partial<Dimension> = {}) {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'addDimension', levelId: 'lv_0', dimension: { id: 'd1', a: A, b: B, offset: 0.5, textAt: { x: 2, y: 3 }, ...extra } });
  ctx.env.setSelection(['d1']);
  const cmds: Command[] = [];
  const exec = ctx.env.exec;
  ctx.env.exec = (c) => { cmds.push(c); exec(c); };
  const t = tool('select', ctx.env);
  const dim = (): Dimension => levelDimensions(ctx.store.project, 'lv_0')[0]!;
  const caminho = (d: Dimension = dim()) => dimLeaderPath(ctx.store.project, d, A, B, 100)!;
  return { ctx, t, cmds, dim, caminho };
}
const arrasta = (t: ReturnType<typeof tool>, de: { x: number; y: number }, para: { x: number; y: number }): void => {
  t.down!(P(de.x, de.y));
  t.drag!(P((de.x + para.x) / 2, (de.y + para.y) / 2));
  t.drag!(P(para.x, para.y));
  t.up!(P(para.x, para.y));
};
const atualizacoes = (cmds: Command[]) => cmds.filter((c) => c.type === 'updateDimension') as Array<Extract<Command, { type: 'updateDimension' }>>;

describe('cotovelo da linha de chamada (planta)', () => {
  it('sem cotovelo gravado, a chamada é reta (origem, início do trecho reto, borda) e a alça fica no índice 1', () => {
    const { ctx, caminho } = cena();
    const c = caminho();
    expect(c).toHaveLength(3);
    expect(c[0]).toEqual({ x: 2, y: 0.5 });
    expect(dimElbowGripAt(ctx.store.project, 'lv_0', ['d1'], c[1]!, 0.01)).toBe('d1');
    expect(dimElbowGripAt(ctx.store.project, 'lv_0', ['d1'], { x: 3.5, y: 3.5 }, 0.01)).toBeNull();
  });

  it('arrastar a alça cria o cotovelo: um comando, um desfazer, e o caminho passa a ter 4 pontos', () => {
    const { ctx, t, cmds, dim, caminho } = cena();
    const alca = caminho()[1]!;
    arrasta(t, alca, { x: 3, y: 1.5 });
    const u = atualizacoes(cmds);
    expect(u).toHaveLength(1);
    expect(Object.keys(u[0]!.patch)).toEqual(['leaderElbow']);
    expect(dim().leaderElbow).toEqual({ x: 3, y: 1.5 });
    expect(dim().textAt).toEqual({ x: 2, y: 3 });
    const c = caminho();
    expect(c).toHaveLength(4);
    expect(c[1]).toEqual({ x: 3, y: 1.5 });
    // Um passo de desfazer volta ao estado sem cotovelo.
    ctx.store.undo();
    expect(dim().leaderElbow).toBeUndefined();
    expect(dim().textAt).toEqual({ x: 2, y: 3 });
  });

  it('a origem fica no meio do trecho medido, na linha de cota, qualquer que seja o cotovelo', () => {
    const { caminho } = cena({ leaderElbow: { x: 3.5, y: 2 } });
    expect(caminho()[0]).toEqual({ x: 2, y: 0.5 });
  });

  it('arrastar o cotovelo existente move só o cotovelo; soltar sobre a chamada reta o remove', () => {
    const { t, cmds, dim, caminho } = cena({ leaderElbow: { x: 3.5, y: 2 } });
    arrasta(t, { x: 3.5, y: 2 }, { x: 3.8, y: 2.4 });
    expect(dim().leaderElbow).toEqual({ x: 3.8, y: 2.4 });
    expect(atualizacoes(cmds)).toHaveLength(1);
    const reta = dimLeaderPath(cena().ctx.store.project, { ...dim(), leaderElbow: undefined }, A, B, 100)!;
    const meio = { x: (reta[0]!.x + reta[1]!.x) / 2, y: (reta[0]!.y + reta[1]!.y) / 2 };
    arrasta(t, caminho()[1]!, meio);
    expect(dim().leaderElbow).toBeUndefined();
  });

  it('clique na alça sem arrastar não grava nada', () => {
    const { t, cmds, caminho } = cena();
    const alca = caminho()[1]!;
    t.down!(P(alca.x, alca.y));
    t.up!(P(alca.x, alca.y));
    expect(cmds).toHaveLength(0);
  });

  it('arrastar o texto continua gravando só o textAt (o cotovelo do usuário fica)', () => {
    const { t, cmds, dim } = cena({ leaderElbow: { x: 3.5, y: 2 } });
    arrasta(t, { x: 2, y: 3 }, { x: 1, y: 3.5 });
    const u = atualizacoes(cmds);
    expect(u).toHaveLength(1);
    expect(Object.keys(u[0]!.patch)).toEqual(['textAt']);
    expect(dim().leaderElbow).toEqual({ x: 3.5, y: 2 });
  });

  it('mudar o afastamento leva o texto e o cotovelo juntos, no mesmo comando', () => {
    const { t, cmds, dim } = cena({ leaderElbow: { x: 3.5, y: 2 } });
    arrasta(t, { x: 2, y: 0.5 }, { x: 2, y: 1.5 });
    const u = atualizacoes(cmds);
    expect(u).toHaveLength(1);
    expect(u[0]!.patch.offset).toBeCloseTo(1.5, 9);
    expect(dim().textAt!.y).toBeCloseTo(4, 9);
    expect(dim().leaderElbow!.y).toBeCloseTo(3, 9);
  });

  it('com leader: false não há chamada nem alça', () => {
    const { ctx } = cena({ leader: false });
    const d = levelDimensions(ctx.store.project, 'lv_0')[0]!;
    expect(dimLeaderPath(ctx.store.project, d, A, B, 100)).toBeNull();
  });

  it('persistência: ida e volta por JSON guarda o cotovelo e o flag; cota antiga (sem os campos) fica idêntica', () => {
    const { ctx } = cena({ leaderElbow: { x: 3.5, y: 2 }, leader: false });
    ctx.store.exec({ type: 'addDimension', levelId: 'lv_0', dimension: { id: 'antiga', a: A, b: B, offset: 0.5, textAt: { x: 1, y: 2 } } });
    const volta = JSON.parse(JSON.stringify(ctx.store.project)) as typeof ctx.store.project;
    const dims = levelDimensions(volta, 'lv_0');
    expect(dims.find((d) => d.id === 'd1')).toMatchObject({ leaderElbow: { x: 3.5, y: 2 }, leader: false });
    const antiga = dims.find((d) => d.id === 'antiga')!;
    expect(antiga).toEqual({ id: 'antiga', a: A, b: B, offset: 0.5, textAt: { x: 1, y: 2 } });
    expect('leaderElbow' in antiga || 'leader' in antiga).toBe(false);
    // A cota antiga ganha chamada reta, sem cotovelo.
    expect(dimLeaderPath(volta, antiga, A, B, 100)).toHaveLength(3);
  });
});
