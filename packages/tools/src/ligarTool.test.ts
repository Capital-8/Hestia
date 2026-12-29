import { beforeEach, describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { diagnosticarRede } from '@hestia/engine';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const ESG = 'fam_tubo_esgoto';
const ESG_KRONA = 'fam_pvc_esgoto_tubo_corte';

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const semErrosRede = (ctx: ReturnType<typeof makeEnv>) =>
  diagnosticarRede(ctx.store.project).filter((d) =>
    ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'].includes(d.codigo),
  );

function criaTubo(ctx: ReturnType<typeof makeEnv>, fam: string, dn: number, x0: number, y0: number, x1: number, y1: number, z = 0.5) {
  ctx.env.options().componentFamilyId = fam;
  opcoesTubo.dn = dn;
  opcoesTubo.z = z;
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
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.z = 0.5;
  opcoesEletroduto.declividade = 0;
});

describe('ferramenta LigarTool', () => {
  it('2 cliques + Tab + Enter ligam ponta a ponta em uma única transação e Ctrl+Z desfaz por igualdade profunda', () => {
    const ctx = makeEnv();
    criaTubo(ctx, ESG, 100, 0, 0, 2, 0, 0.2);
    criaTubo(ctx, ESG, 100, 4, 2, 5.5, 2, 0.8);
    const snapAntes = structuredClone(ctx.store.project);
    const msgs: string[] = [];
    ctx.env.say = (m: string) => { msgs.push(m); };

    const t = tool('ligar', ctx.env);
    clickAt(t, 2, 0);
    t.move(P(4, 2));
    clickAt(t, 4, 2);
    const prev1 = JSON.stringify(t.preview());
    expect(msgs.some((m) => /Opção 1 de \d+/.test(m))).toBe(true);
    t.tab();
    const prev2 = JSON.stringify(t.preview());
    expect(prev2).not.toEqual(prev1);
    expect(msgs.some((m) => /Opção 2 de \d+/.test(m))).toBe(true);
    t.confirm();

    expect(comps(ctx).length).toBeGreaterThan(2);
    expect(semErrosRede(ctx)).toEqual([]);

    ctx.store.undo();
    expect(ctx.store.project).toEqual(snapAntes);
  });

  it('clicar no meio de um tubo como destino cria derivação (Tê 90°) e exibe Ramal/Tê na barra', () => {
    const ctx = makeEnv();
    criaTubo(ctx, ESG_KRONA, 100, 0, 0, 4, 0, 0.5);
    criaTubo(ctx, ESG_KRONA, 100, 2, 2, 2, 4, 0.5);
    const msgs: string[] = [];
    ctx.env.say = (m: string) => { msgs.push(m); };

    const t = tool('ligar', ctx.env);
    clickAt(t, 2, 2);
    clickAt(t, 2, 0);
    expect(msgs.some((m) => m.includes('Ramal') && /Tê 90°|Junção 45°/.test(m))).toBe(true);
    t.confirm();
    expect(comps(ctx).some((c) => c.familyId === 'fam_pvc_esgoto_te')).toBe(true);
    expect(semErrosRede(ctx)).toEqual([]);
  });

  it('Esc volta para a espera do 1º clique sem gravar nada', () => {
    const ctx = makeEnv();
    criaTubo(ctx, ESG, 100, 0, 0, 2, 0, 0.5);
    criaTubo(ctx, ESG, 100, 4, 2, 5.5, 2, 0.5);
    const antes = comps(ctx).length;

    const t = tool('ligar', ctx.env);
    clickAt(t, 2, 0);
    clickAt(t, 4, 2);
    expect(t.preview().length).toBeGreaterThan(0);
    t.cancel();
    expect(t.preview()).toEqual([]);
    expect(comps(ctx).length).toBe(antes);
  });

  // Decisão do dono (0.2.9, liberada 10/12): DN diferente não bloqueia mais; o tubo mantém o DN e o encaixe
  // com reduções entra junto da porta do aparelho.
  it('pontos de DN diferente ligam com reduções encaixadas junto da porta (sem bloqueio)', () => {
    const ctx = makeEnv();
    const vaso = familiaDaBiblioteca('fam_vaso_sanitario')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(vaso) });
    criaTubo(ctx, ESG, 50, 0, 0, 2, 0, 0.2);
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'vaso_incomp',
        kind: 'component',
        familyId: 'fam_vaso_sanitario',
        typeId: 'vaso360',
        levelId: 'lv_0',
        x: 3,
        y: 2,
        z: 0.6,
        rotation: 0,
        mirrored: false,
        values: { L: 360, P: 700, A: 400, hB: 200 },
        mark: 'VS-2',
      },
    });
    const t = tool('ligar', ctx.env);
    clickAt(t, 2, 0);
    clickAt(t, 3 + 0.18, 2 + 0.245);
    expect(t.blocked?.()).toBe(false);
    t.confirm();
    // Além do tubo e do vaso, a ligação grava ao menos uma redução.
    expect(comps(ctx).length).toBeGreaterThan(2);
  });

  it('tecla L dentro de Tubo e Eletroduto aciona Ligar por atalho contextual', () => {
    const ctx = makeEnv();
    const trocou: string[] = [];
    ctx.env.trocarFerramenta = (id) => trocou.push(id);
    const tubo = tool('tubo', ctx.env);
    expect(tubo.key?.('l')).toBe(true);
    const eletroduto = tool('eletroduto', ctx.env);
    expect(eletroduto.key?.('L')).toBe(true);
    expect(trocou).toEqual(['ligar', 'ligar']);
  });
});
