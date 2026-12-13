import { describe, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { makeEnv } from './testEnv.ts';
import { ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { extremosDoTubo } from './tuboGeometria.ts';

function colocar(ctx: ReturnType<typeof makeEnv>, familyId: string, id: string, x: number, y: number, z = 0.3): void {
  const fam = familiaDaBiblioteca(familyId)!;
  if (!ctx.store.project.componentFamilies?.[familyId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  ctx.store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId, typeId: fam.tipoPadrao ?? fam.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z, rotation: 0, mirrored: false, values: {}, mark: id } as unknown as Component });
}
const dot = (u: readonly number[], v: readonly number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;

describe('dbg10', () => {
  it('detalhe posicoes', () => {
    const ctx = makeEnv();
    colocar(ctx, 'fam_caixa_4x2', 'el', 0, 0, 0.3);
    colocar(ctx, 'fam_quadro_distribuicao_eletrico', 'qd', 1.2, 0, 0.3);
    const p = ctx.store.project;
    const ab = ligacoesAbertas(p);
    const orig = ab.find((l) => l.componentId === 'el' && l.lig.id === 'a')!;
    const dest = ab.find((l) => l.componentId === 'qd' && l.lig.id === 'a')!;
    const alt = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest })[0]!;
    console.log('plano pts', JSON.stringify(alt.fantasmas));
    aplicarPlanoTrecho(ctx.env, alt, 'dbg');
    const pr = ctx.store.project;
    for (const c of Object.values(pr.elements).filter(isComponent)) {
      const fam = pr.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
      if (!fam || !/curva|luva/.test(fam.id)) continue;
      const res = resolverComponente(pr, c);
      for (const l of res.ligacoes ?? []) {
        const alvo = c.ligacoes?.[l.id];
        if (!alvo) { console.log('SEM VIZINHO', c.id, l.id); continue; }
        const outro = pr.elements[alvo.componenteId];
        if (!isComponent(outro)) continue;
        const ext = extremosDoTubo(pr, outro);
        if (!ext) { console.log('alvo nao tubo', c.id, l.id, outro.familyId); continue; }
        const lm = ligacaoNoMundo(l, c);
        const end = alvo.ligacaoId === ext.idA ? ext.a : ext.b;
        const other = alvo.ligacaoId === ext.idA ? ext.b : ext.a;
        const u = [other[0] - end[0], other[1] - end[1], other[2] - end[2]];
        const n = Math.hypot(u[0]!, u[1]!, u[2]!) || 1;
        const un = [u[0]! / n, u[1]! / n, u[2]! / n];
        const v = [lm.posicaoMundo[0] - end[0], lm.posicaoMundo[1] - end[1], lm.posicaoMundo[2] - end[2]];
        const along = dot(v, un);
        const lat = Math.hypot(v[0]! - along * un[0]!, v[1]! - along * un[1]!, v[2]! - along * un[2]!);
        console.log('CONEX', c.id, fam.id, 'porta', l.id, 'dot', dot(lm.direcaoMundo, un).toFixed(3), 'lat', lat.toFixed(5), 'along', along.toFixed(4), 'portaPos', lm.posicaoMundo.map((x) => x.toFixed(3)).join(','), 'fim', end.map((x) => x.toFixed(3)).join(','));
      }
    }
  }, 60000);
});
