import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { definirComprimentoBarra, definirEmendaDeBarra } from '@hestia/engine';
import { comps, pecasDe, preparar, problemas, SOL, tubosDe } from './modificarMepTestUtil.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt } from './testEnv.ts';
import {
  alturaPadraoPecaLinha,
  aplicarRemoverPecaEmLinha,
  pecasDeLinhaCompativeis,
  planejarPecaEmLinha,
  planejarRemoverPecaEmLinha,
  podeRemoverPecaEmLinha,
  resolverDistanciaPecaLinha,
} from './pecaLinhaPlano.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';

const GAV = 'fam_agua_fria_registro_gaveta';
const PRESSAO = 'fam_agua_fria_registro_pressao';
const porSufixo = (ctx: Parameters<typeof comps>[0], suf: string) => comps(ctx).filter((c) => c.familyId.endsWith(suf));

describe('M15 — Peça em linha: plano, divisão e remoção', () => {
  beforeEach(() => {
    opcoesTubo.declividade = 0;
  });

  afterEach(() => {
    definirComprimentoBarra(SOL, undefined);
    definirEmendaDeBarra(SOL, undefined);
  });

  it('divide tubo único em dois trechos com recuos de bolsa reais e rede limpa', () => {
    const { ctx, t } = preparar(SOL, 25, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();

    const tubo = tubosDe(ctx, SOL)[0]!;
    expect(pecasDeLinhaCompativeis(ctx.store.project, tubo.id).some((x) => x.familyId === GAV)).toBe(true);

    const plano = planejarPecaEmLinha(ctx.store.project, tubo.id, GAV, { distancia: 0.45, ref: 'pontaA' });
    expect(plano.bloqueado).toBeUndefined();
    const res = aplicarPlanoTrecho(ctx.env, plano, 'Inserir registro');
    expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
    expect(tubosDe(ctx, SOL)).toHaveLength(2);
    expect(porSufixo(ctx, 'gaveta')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);

    const parts = tubosDe(ctx, SOL).sort((a, b) => a.a[0] - b.a[0]);
    expect(Number(parts[0]!.tubo.c.values?.L)).toBeLessThan(450);
    expect(Number(parts[1]!.tubo.c.values?.L)).toBeLessThan(1550);
  });

  it('divide sequência de barras e renormaliza as emendas em 1 passo', () => {
    const { ctx, t } = preparar(SOL, 25, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 8, 0);
    t.cancel();

    const seqAntes = tubosDe(ctx, SOL);
    expect(seqAntes.length).toBeGreaterThanOrEqual(2);
    const antes = structuredClone(ctx.store.project);

    const plano = planejarPecaEmLinha(ctx.store.project, seqAntes[0]!.id, GAV, { s: 4 });
    expect(plano.bloqueado).toBeUndefined();
    expect(aplicarPlanoTrecho(ctx.env, plano, 'Inserir em sequência').ok).toBe(true);
    expect(porSufixo(ctx, 'gaveta')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);

    ctx.store.undo();
    expect(ctx.store.project).toEqual(antes);
  });

  it('calcula distância para as 4 referências (pontaA, pontaB, centro, ultimaConexao)', () => {
    const { ctx, t } = preparar(SOL, 25, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();
    const T = tubosDe(ctx, SOL)[0]!;
    expect(resolverDistanciaPecaLinha(ctx.store.project, T, 'pontaA', 0.45)).toBeCloseTo(0.45, 6);
    expect(resolverDistanciaPecaLinha(ctx.store.project, T, 'pontaB', 0.45)).toBeCloseTo(1.55, 6);
    expect(resolverDistanciaPecaLinha(ctx.store.project, T, 'centro', 0.1)).toBeCloseTo(1.1, 6);
    expect(resolverDistanciaPecaLinha(ctx.store.project, T, 'ultimaConexao', 0.5)).toBeCloseTo(0.5, 6);
  });

  it('recusa por trecho mínimo, domínio incompatível e DN diferente sem redução; aceita com redução', () => {
    const { ctx, t } = preparar(SOL, 50, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();
    const T50 = tubosDe(ctx, SOL)[0]!;

    const curto = planejarPecaEmLinha(ctx.store.project, T50.id, GAV, { s: 0.01 });
    expect(curto.bloqueado).toMatch(/trecho mínimo|não cabe/i);

    const dnComRed = planejarPecaEmLinha(ctx.store.project, T50.id, GAV, { s: 1, dnPeca: 25 });
    expect(dnComRed.bloqueado).toBeUndefined();
    expect(aplicarPlanoTrecho(ctx.env, dnComRed, 'Registro com redução').ok).toBe(true);
    expect(pecasDe(ctx, 'reducao')).toHaveLength(2);
    expect(porSufixo(ctx, 'gaveta')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);

    // Recusa por DN diferente quando tipo não tem redução (tira a redução do tipo em memória).
    const { ctx: c2, t: t2 } = preparar(SOL, 50, 0.5);
    clickAt(t2, 0, 0);
    clickAt(t2, 2, 0);
    t2.cancel();
    c2.store.exec({ type: 'setTipoTubulacaoEdicao', tipoId: 'pvc_soldavel', edicao: { regras: { reducao: '' } } });
    const bloqDn = planejarPecaEmLinha(c2.store.project, tubosDe(c2, SOL)[0]!.id, GAV, { s: 1, dnPeca: 90 });
    expect(bloqDn.bloqueado).toMatch(/DN diferente/i);
  });

  it('lê altura padrão de registro vertical das notas do projeto e remove peça fundindo o tubo de volta', () => {
    const { ctx, t } = preparar(SOL, 25, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();

    const snapInicial = structuredClone(ctx.store.project);
    const pl = planejarPecaEmLinha(ctx.store.project, tubosDe(ctx, SOL)[0]!.id, GAV, { s: 1 });
    expect(aplicarPlanoTrecho(ctx.env, pl, 'Inserir').ok).toBe(true);
    const reg = porSufixo(ctx, 'gaveta')[0]!;
    expect(podeRemoverPecaEmLinha(ctx.store.project, reg.id)).toBe(true);
    expect(planejarRemoverPecaEmLinha(ctx.store.project, reg.id).bloqueado).toBeUndefined();

    const rem = aplicarRemoverPecaEmLinha(ctx.env, reg.id);
    expect(rem.ok).toBe(true);
    expect(porSufixo(ctx, 'gaveta')).toHaveLength(0);
    expect(tubosDe(ctx, SOL)).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);

    ctx.store.undo();
    expect(porSufixo(ctx, 'gaveta')).toHaveLength(1);
    ctx.store.undo();
    expect(ctx.store.project).toEqual(snapInicial);

    // Nota de altura para registro de pressão
    ctx.store.exec({ type: 'setNotaProjeto', chave: 'altura.registroPressao', valor: 1150 });
    const vert = { ...tubosDe(ctx, SOL)[0]!, a: [0, 0, 0] as [number, number, number], b: [0, 0, 2.8] as [number, number, number] };
    expect(alturaPadraoPecaLinha(ctx.store.project, vert, PRESSAO)).toBeCloseTo(1.15, 3);
  });
});
