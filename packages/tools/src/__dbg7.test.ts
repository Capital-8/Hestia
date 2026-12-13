import { describe, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { makeEnv, tool, clickAt } from './testEnv.ts';
import { diagnosticarRede, ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { extremosDoTubo } from './tuboGeometria.ts';

const R = Math.PI / 180;
function colocar(ctx: ReturnType<typeof makeEnv>, familyId: string, id: string, x: number, y: number, z = 0.3, rot = 0): void {
  const fam = familiaDaBiblioteca(familyId)!;
  if (!ctx.store.project.componentFamilies?.[familyId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  ctx.store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId, typeId: fam.tipoPadrao ?? fam.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z, rotation: rot, mirrored: false, values: {}, mark: id } as unknown as Component });
}
const ERROS = ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'];
const dot = (u: readonly number[], v: readonly number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;

function orientacao(ctx: ReturnType<typeof makeEnv>): string[] {
  const p = ctx.store.project;
  const erros: string[] = [];
  for (const c of Object.values(p.elements).filter(isComponent)) {
    const fam = p.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
    if (!fam || !/curva|luva|joelho|reducao/.test(fam.id)) continue;
    const res = resolverComponente(p, c);
    for (const l of res.ligacoes ?? []) {
      const alvo = c.ligacoes?.[l.id];
      if (!alvo) { erros.push(`${c.id}.${l.id} sem vizinho (${fam.id})`); continue; }
      const outro = p.elements[alvo.componenteId];
      if (!isComponent(outro)) continue;
      const ext = extremosDoTubo(p, outro);
      if (!ext) continue;
      const lm = ligacaoNoMundo(l, c);
      const fim = alvo.ligacaoId === ext.idA ? ext.a : ext.b;
      const posOk = Math.hypot(lm.posicaoMundo[0] - fim[0], lm.posicaoMundo[1] - fim[1], lm.posicaoMundo[2] - fim[2]) < 1e-4;
      const dir = alvo.ligacaoId === ext.idA ? [ext.b[0] - ext.a[0], ext.b[1] - ext.a[1], ext.b[2] - ext.a[2]] : [ext.a[0] - ext.b[0], ext.a[1] - ext.b[1], ext.a[2] - ext.b[2]];
      const n = Math.hypot(dir[0]!, dir[1]!, dir[2]!) || 1;
      const d = dot(lm.direcaoMundo, [dir[0]! / n, dir[1]! / n, dir[2]! / n]);
      if (!posOk || d < 0.98) erros.push(`${c.id}(${fam.id}) ${l.id} posOk=${posOk} dot=${d.toFixed(2)} rot=${Math.round((c.rotation ?? 0) / R)} inc=${JSON.stringify((c.inclinacao ?? [0, 0]).map((v) => Math.round(v / R)))}`);
    }
  }
  return erros;
}

function desenha(ctx: ReturnType<typeof makeEnv>, pontos: Array<[number, number, number]>): void {
  opcoesEletroduto.dn = 20; opcoesEletroduto.embutido = false;
  const t = tool('eletroduto', ctx.env);
  for (const p of pontos) { opcoesEletroduto.z = p[2]; clickAt(t, p[0], p[1]); }
  t.cancel();
}

describe('dbg7', () => {
  it('orientacao das conexoes na rota Ligar', () => {
    const falhas: string[] = [];
    for (const [nome, fam] of [['caixa4x2', 'fam_caixa_4x2'], ['caixa4x4', 'fam_caixa_4x4'], ['tomada', 'fam_tomada_2p_t'], ['arandela', 'fam_luminaria_arandela']] as const) {
      const portas = nome.startsWith('caixa') ? ['a', 'b', 'c', 'd', 'e'] : ['eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base', 'eletroduto'];
      for (const rot of [0, 90, 180, 270]) {
        for (const porta of portas) {
          for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0.8, 0.6]] as const) {
            const ctx = makeEnv();
            colocar(ctx, fam, 'el', 0, 0, 0.3, rot * R);
            colocar(ctx, 'fam_quadro_distribuicao_eletrico', 'qd', dx, 0, Math.max(0.05, 0.3 + dz));
            const p = ctx.store.project;
            const ab = ligacoesAbertas(p);
            const orig = ab.find((l) => l.componentId === 'el' && l.lig.id === porta);
            const dest = ab.find((l) => l.componentId === 'qd' && l.lig.id === 'a');
            if (!orig || !dest) continue;
            const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
            if (alts[0]!.bloqueado) continue;
            const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'dbg');
            if (!res.ok) { falhas.push(`APPLY ${nome} rot${rot} ${porta}: ${res.motivo}`); continue; }
            const dg = diagnosticarRede(ctx.store.project).filter((d) => ERROS.includes(d.codigo));
            if (dg.length) { falhas.push(`DIAG ${nome} rot${rot} ${porta}: ${dg.map((d) => d.codigo)}`); continue; }
            const or = orientacao(ctx);
            if (or.length) falhas.push(`ORIENT ${nome} rot${rot} ${porta}: ${or.join(' ; ')}`);
          }
        }
      }
    }
    console.log('FALHAS', falhas.length);
    for (const f of falhas.slice(0, 30)) console.log(' -', f);
  }, 600000);

  it('orientacao em desenho manual de porta lateral', () => {
    const falhas: string[] = [];
    for (const [nome, fam] of [['caixa4x2', 'fam_caixa_4x2'], ['tomada', 'fam_tomada_2p_t']] as const) {
      const portas = nome.startsWith('caixa') ? ['a', 'b', 'c', 'd', 'e'] : ['eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base', 'eletroduto'];
      for (const porta of portas) {
        for (const [dx, dz] of [[1.2, 0], [1.2, 0.6]] as const) {
          const ctx = makeEnv();
          colocar(ctx, fam, 'el', 0, 0, 0.3);
          colocar(ctx, 'fam_quadro_distribuicao_eletrico', 'qd', dx, 0, 0.3 + dz);
          const ab = ligacoesAbertas(ctx.store.project);
          const orig = ab.find((l) => l.componentId === 'el' && l.lig.id === porta)!;
          const dest = ab.find((l) => l.componentId === 'qd' && l.lig.id === 'a')!;
          desenha(ctx, [[orig.lig.posicaoMundo[0], orig.lig.posicaoMundo[1], orig.lig.posicaoMundo[2]], [dest.lig.posicaoMundo[0], dest.lig.posicaoMundo[1], dest.lig.posicaoMundo[2]]]);
          const dg = diagnosticarRede(ctx.store.project).filter((d) => ERROS.includes(d.codigo));
          if (dg.length) { falhas.push(`DIAG-M ${nome} ${porta} (${dx},${dz}): ${dg.map((d) => d.codigo)}`); continue; }
          const or = orientacao(ctx);
          if (or.length) falhas.push(`ORIENT-M ${nome} ${porta} (${dx},${dz}): ${or.join(' ; ')}`);
        }
      }
    }
    console.log('FALHAS-M', falhas.length);
    for (const f of falhas.slice(0, 30)) console.log(' -', f);
  }, 600000);
});
