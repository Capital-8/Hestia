import { beforeEach, describe, expect, it } from 'vitest';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/* Ligar casado com o catálogo (ficha catálogo): sem peça na série, o bloqueio diz qual peça faltou, não uma frase genérica. */

const TUBO_ESGOTO = 'fam_pvc_esgoto_tubo_corte';

function criaTubo(ctx: ReturnType<typeof makeEnv>, dn: number, x0: number, y0: number, x1: number, y1: number): void {
  ctx.env.options().componentFamilyId = TUBO_ESGOTO;
  opcoesTubo.dn = dn;
  opcoesTubo.z = 0.5;
  const t = tool('tubo', ctx.env);
  clickAt(t, x0, y0);
  clickAt(t, x1, y1);
  t.cancel();
}

beforeEach(() => {
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('Ligar com catálogo', () => {
  it('joelho de DN 250 fora da série: o aviso do Ligar nomeia a peça que faltou', () => {
    const ctx = makeEnv();
    criaTubo(ctx, 250, 0, 0, 2, 0);
    criaTubo(ctx, 250, 2, 2, 4, 2);
    const p = ctx.store.project;
    const abertas = ligacoesAbertas(p);
    const orig = abertas.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1] - 0) < 0.05)!;
    const dest = abertas.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1] - 2) < 0.05)!;
    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar catálogo');
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error('rota deveria ter sido aplicada');
    const aviso = res.avisos.join(' ');
    expect(aviso).toContain('DN 250');
    expect(aviso).toContain('não vende');
  });

  it('DN 100 na mesma série: a rota sai sem bloqueio', () => {
    const ctx = makeEnv();
    criaTubo(ctx, 100, 0, 0, 2, 0);
    criaTubo(ctx, 100, 2, 2, 4, 2);
    const p = ctx.store.project;
    const abertas = ligacoesAbertas(p);
    const orig = abertas.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1] - 0) < 0.05)!;
    const dest = abertas.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1] - 2) < 0.05)!;
    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    expect(alts[0]?.bloqueado).toBeUndefined();
  });
});
