import { describe, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { makeEnv, tool, clickAt } from './testEnv.ts';
import { diagnosticarRede, ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { planejarUniao } from './tuboUnir.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { extremosDoTubo } from './tuboGeometria.ts';

function desenha(ctx: ReturnType<typeof makeEnv>, pontos: Array<[number, number, number]>): void {
  opcoesEletroduto.dn = 20; opcoesEletroduto.embutido = false;
  const t = tool('eletroduto', ctx.env);
  for (const p of pontos) { opcoesEletroduto.z = p[2]; clickAt(t, p[0], p[1]); }
  t.cancel();
}
const dot = (u: readonly number[], v: readonly number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
function checa(ctx: ReturnType<typeof makeEnv>): string[] {
  const p = ctx.store.project;
  const erros: string[] = [];
  for (const c of Object.values(p.elements).filter(isComponent)) {
    const fam = p.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
    if (!fam || !/curva|luva|joelho|reducao/.test(fam.id)) continue;
    const res = resolverComponente(p, c);
    for (const l of res.ligacoes ?? []) {
      const alvo = c.ligacoes?.[l.id];
      if (!alvo) { erros.push(`${c.id}.${l.id} sem vizinho`); continue; }
      const outro = p.elements[alvo.componenteId];
      if (!isComponent(outro)) continue;
      const ext = extremosDoTubo(p, outro);
      if (!ext) continue;
      const lm = ligacaoNoMundo(l, c);
      const end = alvo.ligacaoId === ext.idA ? ext.a : ext.b;
      const other = alvo.ligacaoId === ext.idA ? ext.b : ext.a;
      const u = [other[0] - end[0], other[1] - end[1], other[2] - end[2]];
      const n = Math.hypot(u[0]!, u[1]!, u[2]!) || 1;
      const un = [u[0]! / n, u[1]! / n, u[2]! / n];
      const d = dot(lm.direcaoMundo, un);
      const v = [lm.posicaoMundo[0] - end[0], lm.posicaoMundo[1] - end[1], lm.posicaoMundo[2] - end[2]];
      const along = dot(v, un);
      const lat = Math.hypot(v[0]! - along * un[0]!, v[1]! - along * un[1]!, v[2]! - along * un[2]!);
      if (d < 0.98 || lat > 1e-4 || along < -0.2 || along > 0.2) erros.push(`${c.id}(${fam.id}) ${l.id} dot=${d.toFixed(2)} lat=${lat.toFixed(4)} along=${along.toFixed(3)}`);
    }
  }
  return erros;
}
const ERROS = ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'];

describe('dbg8', () => {
  it('unir dois eletrodutos em canto — orientacao', () => {
    const falhas: string[] = [];
    for (const [nome, p1, p2, c1, c2] of [
      ['NE', [0, 0, 0.3], [1.5, 0, 0.3], [1.5, 0, 0.3], [1.5, 1.5, 0.3]],
      ['NW', [0, 0, 0.3], [1.5, 0, 0.3], [1.5, 0, 0.3], [1.5, -1.5, 0.3]],
      ['SE', [0, 0, 0.3], [-1.5, 0, 0.3], [-1.5, 0, 0.3], [-1.5, 1.5, 0.3]],
      ['SW', [0, 0, 0.3], [-1.5, 0, 0.3], [-1.5, 0, 0.3], [-1.5, -1.5, 0.3]],
      ['LadoCima', [0, 0, 0.3], [1.5, 0, 0.3], [0, 0, 0.3], [0, 0, 1.3]],
    ] as const) {
      const ctx = makeEnv();
      desenha(ctx, [p1, p2]);
      desenha(ctx, [c1, c2]);
      const tubes = Object.values(ctx.store.project.elements).filter(isComponent).filter((c) => c.familyId.includes('tubo_corte'));
      const tA = tubes[0]!; const tB = tubes[1]!;
      const plano = planejarUniao(ctx.store.project, { id: tA.id, at: { x: p2[0], y: p2[1] } }, { id: tB.id, at: { x: c1[0], y: c1[1] } });
      if (plano.bloqueado) { falhas.push(`${nome}: unir bloqueado ${plano.bloqueado}`); continue; }
      const res = aplicarPlanoTrecho(ctx.env, plano, 'unir');
      if (!res.ok) { falhas.push(`${nome}: apply ${res.motivo}`); continue; }
      const dg = diagnosticarRede(ctx.store.project).filter((d) => ERROS.includes(d.codigo));
      if (dg.length) { falhas.push(`${nome}: diag ${dg.map((d) => d.codigo + ':' + (d.motivo ?? ''))}`); continue; }
      const er = checa(ctx);
      if (er.length) falhas.push(`${nome}: ${er.join(' ; ')}`);
    }
    console.log('FALHAS', falhas.length);
    for (const f of falhas) console.log(' -', f);
  }, 120000);
});
