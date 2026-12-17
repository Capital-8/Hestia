import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, type Project } from '@hestia/model';
import { diagnosticarRede, trechoDeTubo } from '@hestia/engine';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { makeEnv } from './testEnv.ts';

/*
 * Ligar com tubo da família tipada (Krona) até a porta do vaso: a rota escolhe a bitola pelo DN nominal. O tubo DN 100 da
 * Krona tem diâmetro externo 101,6 mm; a porta do vaso declara DN 100. Antes, a comparação pelo externo bloqueava a ligação.
 */

const KRONA = 'fam_pvc_esgoto_tubo_corte';
const VASO = 'fam_vaso_sanitario';

const problemasEstruturais = (p: Project): string[] =>
  diagnosticarRede(p)
    .filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas'].includes(d.codigo))
    .map((d) => `${d.codigo}:${d.elementId}`);

describe('Ligar: tubo Krona DN 100 até a porta DN 100 do vaso', () => {
  it('planeja e grava a ligação sem bloqueio nem diagnóstico de bitola', () => {
    const ctx = makeEnv();
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(VASO)!) });
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(KRONA)!) });
    const levelId = ctx.store.project.levels[0]?.id ?? 'lv_0';
    const tubo = trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], { id: KRONA }, 100, { id: 't0', levelId });
    if (!tubo) throw new Error('falha ao criar o tubo');
    ctx.store.exec({ type: 'addComponent', component: tubo });
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'vaso_1',
        kind: 'component',
        familyId: VASO,
        typeId: 'vaso360',
        levelId,
        x: 3.5,
        y: 1.5,
        z: 0.6,
        rotation: 0,
        mirrored: false,
        values: { L: 360, P: 700, A: 400, hB: 200 },
        mark: 'VS-1',
      },
    });

    const p = ctx.store.project;
    const abertas = ligacoesAbertas(p);
    const orig = abertas.find((l) => l.componentId === 't0' && Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1]) < 0.05);
    const dest = abertas.find((l) => l.componentId === 'vaso_1' && l.lig.dominio === 'esgoto');
    if (!orig || !dest) throw new Error('pontas do fixture não encontradas');

    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    expect(alts[0]?.bloqueado).toBeUndefined();
    const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar vaso');
    expect(res.ok).toBe(true);
    expect(problemasEstruturais(ctx.store.project)).toEqual([]);
  });
});
