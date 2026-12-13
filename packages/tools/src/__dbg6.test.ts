import { describe, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { ligacoesAbertas } from './tuboApoio.ts';
import { makeEnv, tool, clickAt } from './testEnv.ts';
import { diagnosticarRede, ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { planejarUniao } from './tuboUnir.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { extremosDoTubo } from './tuboGeometria.ts';

const R = Math.PI / 180;
function colocar(ctx: ReturnType<typeof makeEnv>, familyId: string, id: string, x: number, y: number, z = 0.3, rot = 0): void {
  const fam = familiaDaBiblioteca(familyId)!;
  if (!ctx.store.project.componentFamilies?.[familyId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  ctx.store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId, typeId: fam.tipoPadrao ?? fam.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z, rotation: rot, mirrored: false, values: {}, mark: id } as unknown as Component });
}
const ERROS = ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'];
const dot = (u: readonly number[], v: readonly number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;

function conexoes(ctx: ReturnType<typeof makeEnv>): Array<{ id: string; fam: string; portas: string[] }> {
  const p = ctx.store.project;
  const out: Array<{ id: string; fam: string; portas: string[] }> = [];
  for (const c of Object.values(p.elements).filter(isComponent)) {
    const fam = p.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
    if (!fam || !/curva|luva|joelho|reducao/.test(fam.id)) continue;
    const res = resolverComponente(p, c);
    out.push({ id: c.id, fam: fam.id, portas: (res.ligacoes ?? []).map((l) => { const a = c.ligacoes?.[l.id]; return `${l.id}->${JSON.stringify(a)}`; }) });
    for (const l of res.ligacoes ?? []) {
      const alvo = c.ligacoes?.[l.id];
      if (!alvo) continue;
      const outro = p.elements[alvo.componentId];
      if (!isComponent(outro)) continue;
      const ext = extremosDoTubo(p, outro);
      if (!ext) continue;
      const lm = ligacaoNoMundo(l, c);
      const fim = alvo.ligacaoId === ext.idA ? ext.a : ext.b;
      const posOk = Math.hypot(lm.posicaoMundo[0] - fim[0], lm.posicaoMundo[1] - fim[1], lm.posicaoMundo[2] - fim[2]) < 1e-4;
      const dir = alvo.ligacaoId === ext.idA ? [ext.b[0] - ext.a[0], ext.b[1] - ext.a[1], ext.b[2] - ext.a[2]] : [ext.a[0] - ext.b[0], ext.a[1] - ext.b[1], ext.a[2] - ext.b[2]];
      const n = Math.hypot(dir[0]!, dir[1]!, dir[2]!) || 1;
      const d = dot(lm.direcaoMundo, [dir[0]! / n, dir[1]! / n, dir[2]! / n]);
      if (!posOk || d < 0.98) out.push({ id: c.id, fam: fam.id + ':ORIENT', portas: [`${l.id} posOk=${posOk} dot=${d.toFixed(2)}`] });
    }
  }
  return out;
}

function desenha(ctx: ReturnType<typeof makeEnv>, pontos: Array<[number, number, number]>): void {
  opcoesEletroduto.dn = 20; opcoesEletroduto.embutido = false;
  const t = tool('eletroduto', ctx.env);
  for (const p of pontos) { opcoesEletroduto.z = p[2]; clickAt(t, p[0], p[1]); }
  t.cancel();
}

describe('dbg6', () => {
  it('unir dois eletrodutos em canto', () => {
    const falhas: string[] = [];
    for (const [nome, p1, p2, c1, c2] of [
      ['NE', [0, 0, 0.3], [1.5, 0, 0.3], [1.5, 0, 0.3], [1.5, 1.5, 0.3]],
      ['NW', [0, 0, 0.3], [1.5, 0, 0.3], [1.5, 0, 0.3], [1.5, -1.5, 0.3]],
      ['SE', [0, 0, 0.3], [-1.5, 0, 0.3], [-1.5, 0, 0.3], [-1.5, 1.5, 0.3]],
      ['SW', [0, 0, 0.3], [-1.5, 0, 0.3], [-1.5, 0, 0.3], [-1.5, -1.5, 0.3]],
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
      const cs = conexoes(ctx);
      if (!cs.some((c) => c.fam.includes('curva'))) falhas.push(`${nome}: sem curva (${JSON.stringify(cs)})`);
      if (cs.some((c) => c.fam.includes('ORIENT'))) falhas.push(`${nome}: orient ${JSON.stringify(cs)}`);
    }
    console.log('FALHAS', falhas.length);
    for (const f of falhas) console.log(' -', f);
  }, 120000);

  it('desenhar de tomada ate trecho e unir outra tomada pela lateral', () => {
    const ctx = makeEnv();
    colocar(ctx, 'fam_tomada_2p_t', 'ta', 0, 0, 0.3);
    colocar(ctx, 'fam_tomada_2p_t', 'tb', 1.4, 1.2, 0.3);
    const p0 = ctx.store.project;
    const ab = ligacoesAbertas(p0);
    const pa = ab.find((l) => l.componentId === 'ta' && l.lig.id === 'eletroduto_dir')!;
    const pb = ab.find((l) => l.componentId === 'tb' && l.lig.id === 'eletroduto_esq')!;
    // desenha do ta até um ponto no meio do vazio
    desenha(ctx, [[pa.lig.posicaoMundo[0], pa.lig.posicaoMundo[1], pa.lig.posicaoMundo[2]], [1.0, 0, 0.3]]);
    console.log('apos A', Object.values(ctx.store.project.elements).filter(isComponent).map((c) => `${c.id}:${c.familyId}`));
    // desenha do tb até o fim do primeiro trecho
    desenha(ctx, [[pb.lig.posicaoMundo[0], pb.lig.posicaoMundo[1], pb.lig.posicaoMundo[2]], [1.0, 0, 0.3]]);
    console.log('apos B', Object.values(ctx.store.project.elements).filter(isComponent).map((c) => `${c.id}:${c.familyId}`));
    console.log('diag', diagnosticarRede(ctx.store.project).map((d) => `${d.codigo}:${d.motivo ?? ''}`));
    console.log('conex', conexoes(ctx));
  }, 120000);
});
