import { beforeEach, describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, makeWall, type Component } from '@hestia/model';
import { ligacoesAbertas } from './tuboApoio.ts';
import { ArrastoComponentes, textoStatusArrastoComponentes } from './componentDrag.ts';
import { alcaDePortaEm, alcasDePortas, portasComAlca, previaDasAlcasDePortas } from './mepPortaAlcas.ts';
import { makeEnv, P, tool } from './testEnv.ts';
import type { OrigemDoTraco } from './tuboOrigem.ts';

/*
 * Vistoria elétrica 11/12, G5: a peça MEP selecionada mostra um "+" em cada porta livre; clicar ou arrastar a alça começa o
 * Eletroduto naquele ponto, com o DN e a cota da porta, sem mover a peça. O corpo continua movendo, mas peça de parede não sai
 * da parede sem aviso.
 */

type Ctx = ReturnType<typeof makeEnv>;
const QUADRO = 'fam_quadro_distribuicao_eletrico';

function colocar(ctx: Ctx, familyId: string, id: string, x: number, y: number, z = 0.3, typeId: string | null = null, values: Record<string, unknown> = {}, rotation = 0): void {
  const fam = familiaDaBiblioteca(familyId);
  if (!fam) throw new Error(`família ausente: ${familyId}`);
  if (!ctx.store.project.componentFamilies?.[familyId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id,
      kind: 'component',
      familyId,
      typeId: typeId ?? fam.tipoPadrao ?? fam.tipos[0]?.id ?? null,
      levelId: 'lv_0',
      x,
      y,
      z,
      rotation,
      mirrored: false,
      values,
      mark: id,
    } as unknown as Component,
  });
}

function quadro(ctx: Ctx, id = 'qd1', x = 1, y = 0.07): void {
  colocar(ctx, QUADRO, id, x, y, 0.3, 'dn20', { DN: 20, L: 400, A: 500, P: 120, posicoes: 12 });
}

const pose = (ctx: Ctx, id: string) => {
  const c = ctx.store.project.elements[id];
  if (!isComponent(c)) throw new Error('não é componente: ' + id);
  return { x: c.x, y: c.y, z: c.z };
};

const porta = (ctx: Ctx, id: string, ligacaoId: string) =>
  ligacoesAbertas(ctx.store.project).find((l) => l.componentId === id && l.lig.id === ligacaoId)!;

describe('alça "+" nas portas livres da peça MEP', () => {
  let ctx: Ctx;
  let origem: OrigemDoTraco | null;
  beforeEach(() => {
    ctx = makeEnv();
    origem = null;
    ctx.env.say = () => {};
    ctx.env.iniciarTracadoEm = (o) => { origem = o; };
  });

  it('a peça selecionada desenha um círculo vazado e uma alça de ponta aberta em cada porta livre', () => {
    quadro(ctx);
    ctx.env.setSelection(['qd1']);
    const livres = portasComAlca(ctx.store.project, ['qd1'], 'lv_0');
    // O quadro genérico tem uma entrada de eletroduto por posição de disjuntor (12 no tipo padrão, `a` a `l`).
    expect(livres).toHaveLength(12);
    const itens = previaDasAlcasDePortas(ctx.env);
    expect(itens.filter((i) => i.kind === 'polygon')).toHaveLength(livres.length);
    expect(itens.filter((i) => i.kind === 'line')).toHaveLength(3 * livres.length);
  });

  it('sem seleção (ou com trecho de tubo selecionado) não há alça de porta', () => {
    quadro(ctx);
    expect(previaDasAlcasDePortas(ctx.env)).toEqual([]);
    expect(portasComAlca(ctx.store.project, [], 'lv_0')).toEqual([]);
  });

  it('a alça é achada na porta exata e o clique inicia o Eletroduto com o DN e a cota da porta, sem mover a peça', () => {
    quadro(ctx);
    ctx.env.setSelection(['qd1']);
    const p = porta(ctx, 'qd1', 'a');
    const alca = alcasDePortas(ctx.store.project, ['qd1'], 'lv_0', 0.01).find((a) => a.aberta.lig.id === 'a')!;
    const at = alca.at;
    expect(alcaDePortaEm(ctx.store.project, ['qd1'], 'lv_0', at, 0.01)?.lig.id).toBe('a');
    const antes = pose(ctx, 'qd1');
    const s = tool('select', ctx.env);
    s.move(P(at.x, at.y));
    s.down!(P(at.x, at.y));
    s.up!(P(at.x, at.y));
    expect(origem?.ferramenta).toBe('eletroduto');
    expect(origem?.dn).toBe(20);
    expect(origem?.origem.xyz[2]).toBeCloseTo(p.lig.posicaoMundo[2], 6);
    expect(pose(ctx, 'qd1')).toEqual(antes);
  });

  it('arrastar a alça também inicia o traçado e não move a peça', () => {
    quadro(ctx);
    ctx.env.setSelection(['qd1']);
    const at = alcasDePortas(ctx.store.project, ['qd1'], 'lv_0', 0.01).find((a) => a.aberta.lig.id === 'b')!.at;
    const antes = pose(ctx, 'qd1');
    const s = tool('select', ctx.env);
    s.move(P(at.x, at.y));
    s.down!(P(at.x, at.y));
    s.drag!(P(at.x + 0.8, at.y + 0.4));
    s.up!(P(at.x + 0.8, at.y + 0.4));
    expect(origem).not.toBeNull();
    expect(pose(ctx, 'qd1')).toEqual(antes);
  });

  it('clicar no corpo (longe das portas) continua movendo a peça', () => {
    quadro(ctx);
    ctx.env.setSelection(['qd1']);
    const antes = pose(ctx, 'qd1');
    const s = tool('select', ctx.env);
    // Centro do quadro (400 × 500): as alças ficam 14 px para fora de cada porta, longe do centro.
    const centro = { x: 1.2, y: 0.13 };
    s.move(P(centro.x, centro.y));
    s.down!(P(centro.x, centro.y));
    s.drag!(P(centro.x + 0.3, centro.y + 0.3));
    s.up!(P(centro.x + 0.3, centro.y + 0.3));
    expect(origem).toBeNull();
    expect(pose(ctx, 'qd1').x).toBeGreaterThan(antes.x + 0.2);
  });

  it('peça de parede encostada não sai da parede no arrasto sem aviso: o passo marca a saída e a barra explica', () => {
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, locationLine: 'finishInterior' }) });
    colocar(ctx, QUADRO, 'qd1', 1, 0.212, 0.3, 'dn20', { DN: 20, L: 400, A: 500, P: 120, posicoes: 12 }, Math.PI);
    const arrasto = new ArrastoComponentes(ctx.store.project, 'lv_0', ['qd1'], 'qd1');
    const r = arrasto.mover({ x: 0.2, y: 1.2 }, false);
    expect(r.saiuDaParede).toBe(true);
    expect(textoStatusArrastoComponentes(ctx.store.project, r)).toMatch(/parede/i);
  });

  it('peça de parede que não estava encostada (sem parede perto) continua livre', () => {
    quadro(ctx);
    ctx.env.setSelection(['qd1']);
    const s = tool('select', ctx.env);
    s.move(P(1.2, 0.13));
    s.down!(P(1.2, 0.13));
    s.drag!(P(2.2, 0.63));
    s.up!(P(2.2, 0.63));
    expect(pose(ctx, 'qd1').x).toBeGreaterThan(1.5);
  });
});
