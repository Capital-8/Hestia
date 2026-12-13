import { describe, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas, dnDaPortaNoMundo } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { makeEnv } from './testEnv.ts';
import { diagnosticarRede, ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { extremosDoTubo } from './tuboGeometria.ts';

const R = Math.PI / 180;
function colocar(ctx: ReturnType<typeof makeEnv>, familyId: string, id: string, x: number, y: number, z = 0.3, rot = 0, typeId: string | null = null): void {
  const fam = familiaDaBiblioteca(familyId);
  if (!fam) throw new Error('ausente ' + familyId);
  if (!ctx.store.project.componentFamilies?.[familyId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId,
      typeId: typeId ?? fam.tipoPadrao ?? fam.tipos[0]?.id ?? null,
      levelId: 'lv_0', x, y, z, rotation: rot, mirrored: false,
      values: {}, mark: id,
    } as unknown as Component,
  });
}

const dot = (u: readonly number[], v: readonly number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;

function orientacao(ctx: ReturnType<typeof makeEnv>): string[] {
  const p = ctx.store.project;
  const erros: string[] = [];
  for (const c of Object.values(p.elements).filter(isComponent)) {
    const fam = p.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
    if (!fam || fam.id.includes('tubo') || fam.id.includes('tubo_corte')) continue;
    if (!/curva|luva|joelho|reducao/.test(fam.id)) continue;
    const res = resolverComponente(p, c);
    const ligs = res.ligacoes ?? [];
    for (const l of ligs) {
      const alvo = c.ligacoes?.[l.id];
      if (!alvo) { erros.push(`${c.id}.${l.id} sem vizinho`); continue; }
      const outro = p.elements[alvo.componentId];
      if (!isComponent(outro)) continue;
      const ext = extremosDoTubo(p, outro);
      if (!ext) continue;
      const lm = ligacaoNoMundo(l, c);
      const fim = alvo.ligacaoId === ext.idA ? ext.a : ext.b;
      const posOk = Math.hypot(lm.posicaoMundo[0] - fim[0], lm.posicaoMundo[1] - fim[1], lm.posicaoMundo[2] - fim[2]) < 1e-4;
      // direção do tubo no fim aponta para fora do tubo; a da conexão aponta para o tubo: dot ~ -1
      const dir = alvo.ligacaoId === ext.idA
        ? [ext.a[0] - ext.b[0], ext.a[1] - ext.b[1], ext.a[2] - ext.b[2]]
        : [ext.b[0] - ext.a[0], ext.b[1] - ext.a[1], ext.b[2] - ext.a[2]];
      const n = Math.hypot(dir[0]!, dir[1]!, dir[2]!) || 1;
      const d = dot(lm.direcaoMundo, [dir[0]! / n, dir[1]! / n, dir[2]! / n]);
      if (!posOk || d < 0.98) erros.push(`${c.id}(${fam.id}) ${l.id} posOk=${posOk} dot=${d.toFixed(2)} rot=${((c.rotation ?? 0) / R).toFixed(0)} inc=${JSON.stringify((c.inclinacao ?? [0, 0]).map((v) => (v / R).toFixed(0)))}`);
    }
  }
  return erros;
}

const ERROS = ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'];

const ELEMENTOS = [
  ['caixa4x2', 'fam_caixa_4x2', ['a', 'b', 'c', 'd', 'e']],
  ['caixa4x4', 'fam_caixa_4x4', ['a', 'b', 'c', 'd', 'e']],
  ['octo', 'fam_caixa_octogonal', ['a', 'b', 'c', 'd', 'e']],
  ['tomada', 'fam_tomada_2p_t', ['eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base', 'eletroduto']],
  ['interruptor', 'fam_interruptor_simples', ['eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base', 'eletroduto']],
  ['lum', 'fam_luminaria_plafon_redondo', ['eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base', 'eletroduto']],
] as const;

describe('dbg2', () => {
  it('matriz para o quadro', () => {
    const falhas: string[] = [];
    for (const [nome, fam, portas] of ELEMENTOS) {
      for (const rot of [0, 90, 180, 270]) {
        for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0.8, 0.6], [0.8, -0.4]] as const) {
          for (const porta of portas) {
            for (const pn of ['a', 'c', 'e', 'i']) {
              const ctx = makeEnv();
              colocar(ctx, fam, 'el', 0, 0, 0.3, rot * R);
              colocar(ctx, 'fam_quadro_distribuicao_eletrico', 'qd', dx, 0, Math.max(0.05, 0.3 + dz));
              const p = ctx.store.project;
              const ab = ligacoesAbertas(p);
              const orig = ab.find((l) => l.componentId === 'el' && l.lig.id === porta);
              const dest = ab.find((l) => l.componentId === 'qd' && l.lig.id === pn);
              if (!orig || !dest) { falhas.push(`${nome} rot${rot} porta ${porta} -> ${pn}: porta nao encontrada`); continue; }
              const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
              if (alts[0]!.bloqueado) { falhas.push(`${nome} rot${rot} (${dx},${dz}) ${porta} -> qd.${pn}: ${alts[0]!.bloqueado}`); continue; }
              const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'dbg');
              if (!res.ok) { falhas.push(`${nome} rot${rot} (${dx},${dz}) ${porta} -> qd.${pn}: apply ${res.motivo}`); continue; }
              const dg = diagnosticarRede(ctx.store.project).filter((d) => ERROS.includes(d.codigo)).map((d) => d.codigo);
              if (dg.length) { falhas.push(`${nome} rot${rot} (${dx},${dz}) ${porta} -> qd.${pn}: diag ${dg}`); continue; }
              const or = orientacao(ctx);
              if (or.length) falhas.push(`${nome} rot${rot} (${dx},${dz}) ${porta} -> qd.${pn}: orient ${or.join(' ; ')}`);
            }
          }
        }
      }
    }
    console.log('FALHAS', falhas.length);
    for (const f of falhas.slice(0, 60)) console.log(' -', f);
  }, 600000);
});
