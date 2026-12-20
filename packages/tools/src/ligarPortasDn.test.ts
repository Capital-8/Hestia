import { describe, expect, it } from 'vitest';
import { diagnosticarRede, dnNominalDaPorta, posicionarConexao, resolverFamilia } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { dnDaPortaNoMundo, ligacaoProxima, ligacoesAbertas, podeEncaixeDnNaPorta } from './tuboApoio.ts';
import { planejarLigacao } from './ligarRota.ts';
import { portaSobCursor } from './ligarTool.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { makeEnv } from './testEnv.ts';

/*
 * Vistoria elétrica 11/12, G3(b): portas de DN diferente no mesmo ponto (interruptor dentro da caixa 4×2). O clique prefere a porta
 * do DN/sistema da ferramenta ativa, e o Ligar aceita DN diferente encaixando a redução de eletroduto em vez de bloquear.
 */

type Ctx = ReturnType<typeof makeEnv>;
const CAIXA = 'fam_caixa_4x2';
const CAIXA_4X4 = 'fam_caixa_4x4';
const INTERRUPTOR = 'fam_interruptor_simples';

function colocar(ctx: Ctx, familyId: string, id: string, x: number, y: number, z = 0.3, typeId: string | null = null, values: Record<string, unknown> = {}): void {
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
      rotation: 0,
      mirrored: false,
      values,
      mark: id,
    } as unknown as Component,
  });
}

const componentes = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

const problemas = (ctx: Ctx): string[] =>
  diagnosticarRede(ctx.store.project)
    .filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'].includes(d.codigo))
    .map((d) => `${d.codigo}:${d.motivo ?? ''}`);

describe('portas de DN diferente no mesmo ponto (interruptor dentro da caixa)', () => {
  it('a porta do componente sob o cursor vence a porta da caixa sobreposta', () => {
    const ctx = makeEnv();
    colocar(ctx, CAIXA, 'cx', 0, 0, 0.3, 'dn25', { DN: 25, L: 100, A: 50, P: 50 });
    // O interruptor (DN 20) fica com a entrada de topo exatamente no mesmo ponto da "Entrada superior" da caixa 4×2.
    colocar(ctx, INTERRUPTOR, 'it', 0.01, 0, 0.3, 'simples', { DN: 20, L: 80, A: 80, P: 50, hInst: 1300 });
    const p = ctx.store.project;
    const abertas = ligacoesAbertas(p);
    const topoCaixa = abertas.find((l) => l.componentId === 'cx' && l.lig.id === 'c')!;
    const topoInterruptor = abertas.find((l) => l.componentId === 'it' && l.lig.id === 'eletroduto_topo')!;
    expect(topoCaixa.lig.posicaoMundo[0]).toBeCloseTo(topoInterruptor.lig.posicaoMundo[0], 6);
    expect(topoCaixa.lig.posicaoMundo[1]).toBeCloseTo(topoInterruptor.lig.posicaoMundo[1], 6);
    expect(dnDaPortaNoMundo(topoCaixa.lig)).toBe(25);
    expect(dnDaPortaNoMundo(topoInterruptor.lig)).toBe(20);

    const at = { x: topoCaixa.lig.posicaoMundo[0], y: topoCaixa.lig.posicaoMundo[1] };
    expect(portaSobCursor(p, at, 'lv_0', 0.15, undefined, { componentId: 'it' })?.componentId).toBe('it');
    expect(portaSobCursor(p, at, 'lv_0', 0.15, undefined, { dn: 20 })?.componentId).toBe('it');
  });

  it('a captura do Tubo/Eletroduto prefere a porta de mesmo DN quando duas ficam no mesmo ponto', () => {
    const ctx = makeEnv();
    colocar(ctx, CAIXA, 'cx', 0, 0, 0.3, 'dn25', { DN: 25, L: 100, A: 50, P: 50 });
    colocar(ctx, INTERRUPTOR, 'it', 0.01, 0, 0.3, 'simples', { DN: 20, L: 80, A: 80, P: 50, hInst: 1300 });
    const p = ctx.store.project;
    const abertas = ligacoesAbertas(p);
    const topoInterruptor = abertas.find((l) => l.componentId === 'it' && l.lig.id === 'eletroduto_topo')!;
    const at = { x: topoInterruptor.lig.posicaoMundo[0], y: topoInterruptor.lig.posicaoMundo[1] };
    // `bitolaLivre` deixa as duas compatíveis (há redução no projeto); o desempate tem de escolher o DN 20 da ferramenta.
    const achada = ligacaoProxima(at.x, at.y, topoInterruptor.lig, abertas, 0.15, true);
    expect(achada?.componentId).toBe('it');
    expect(dnDaPortaNoMundo(achada!.lig)).toBe(20);
  });
});

describe('Ligar aceita DN diferente encaixando a redução', () => {
  it('a família de redução de eletroduto declara o DN maior e o menor nas duas bocas', () => {
    const fam = familiaDaBiblioteca('fam_eletroduto_reducao')!;
    const res = resolverFamilia(fam, { tipoId: 'r25_20', valores: { DN: 25, DN2: 20 } });
    const a = res.ligacoes!.find((l) => l.id === 'a')!;
    const b = res.ligacoes!.find((l) => l.id === 'b')!;
    expect(dnNominalDaPorta(res, a)).toBe(25);
    expect(dnNominalDaPorta(res, b)).toBe(20);
    const pos = posicionarConexao(fam, [0, 0, 0], { tipo: 'reducao', familiaId: fam.id, direcoes: [[1, 0, 0], [-1, 0, 0]], diametros: [25, 20] });
    expect(pos?.ligacoes).toEqual(['a', 'b']);
  });

  it('caixa DN 25 para caixa DN 20: planeja, grava a redução de eletroduto e deixa a rede limpa', () => {
    const ctx = makeEnv();
    colocar(ctx, CAIXA_4X4, 'c1', 0, 0, 0.3, 'dn25', { DN: 25, L: 100, A: 100, P: 50 });
    colocar(ctx, CAIXA_4X4, 'c2', 2, 0, 0.3, 'dn20', { DN: 20, L: 100, A: 100, P: 50 });
    const p = ctx.store.project;
    expect(podeEncaixeDnNaPorta(p, 'c1')).toBe(true);
    const abertas = ligacoesAbertas(p);
    const orig = abertas.find((l) => l.componentId === 'c1' && l.lig.id === 'd')!;
    const dest = abertas.find((l) => l.componentId === 'c2' && l.lig.id === 'a')!;
    expect(dnDaPortaNoMundo(orig.lig)).toBe(25);
    expect(dnDaPortaNoMundo(dest.lig)).toBe(20);

    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    expect(alts[0]!.bloqueado, JSON.stringify(alts[0])).toBeUndefined();
    const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar DN diferente');
    expect(res.ok, JSON.stringify(res)).toBe(true);

    expect(componentes(ctx).filter((c) => c.familyId === 'fam_eletroduto_reducao_real').length).toBeGreaterThan(0);
    const restantes = ligacoesAbertas(ctx.store.project).filter(
      (l) => (l.componentId === 'c1' && l.lig.id === 'd') || (l.componentId === 'c2' && l.lig.id === 'a'),
    );
    expect(restantes).toEqual([]);
    expect(problemas(ctx)).toEqual([]);
  });

  it('a ferramenta Ligar aceita a porta do interruptor DN 20 na caixa 4×2 DN 25 e grava a redução', () => {
    const ctx = makeEnv();
    colocar(ctx, INTERRUPTOR, 'it', 0, 0, 0.3, 'simples', { DN: 20, L: 80, A: 80, P: 50, hInst: 1300 });
    colocar(ctx, CAIXA, 'cx', 2, 0, 0.3, 'dn25', { DN: 25, L: 100, A: 50, P: 50 });
    const p = ctx.store.project;
    const orig = ligacoesAbertas(p).find((l) => l.componentId === 'it' && l.lig.id === 'eletroduto_esq')!;
    const dest = ligacoesAbertas(p).find((l) => l.componentId === 'cx' && l.lig.id === 'a')!;
    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    expect(alts[0]!.bloqueado, JSON.stringify(alts[0])).toBeUndefined();
    const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar interruptor na caixa');
    expect(res.ok, JSON.stringify(res)).toBe(true);
    expect(componentes(ctx).map((c) => c.familyId), JSON.stringify(res)).toContain('fam_eletroduto_reducao_real');
    expect(problemas(ctx)).toEqual([]);
  });

  it('o mesmo DN continua ligando direto, sem redução', () => {
    const ctx = makeEnv();
    colocar(ctx, CAIXA_4X4, 'c1', 0, 0, 0.3, 'dn20', { DN: 20, L: 100, A: 100, P: 50 });
    colocar(ctx, CAIXA_4X4, 'c2', 2, 0, 0.3, 'dn20', { DN: 20, L: 100, A: 100, P: 50 });
    const abertas = ligacoesAbertas(ctx.store.project);
    const orig = abertas.find((l) => l.componentId === 'c1' && l.lig.id === 'd')!;
    const dest = abertas.find((l) => l.componentId === 'c2' && l.lig.id === 'a')!;
    const alts = planejarLigacao(ctx.store.project, orig, { tipo: 'porta', alvo: dest });
    expect(alts[0]!.bloqueado).toBeUndefined();
    expect(aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar mesmo DN').ok).toBe(true);
    expect(componentes(ctx).filter((c) => c.familyId === 'fam_eletroduto_reducao_real' || c.familyId === 'fam_eletroduto_reducao')).toHaveLength(0);
  });
});
