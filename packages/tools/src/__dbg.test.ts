import { describe, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas, dnDaPortaNoMundo } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { makeEnv } from './testEnv.ts';
import { diagnosticarRede, resolverComponente } from '@hestia/engine';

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

const QUEBRA = (s: string) => s.replace(/\n/g, ' ');

describe('dbg', () => {
  it('tomada -> quadro', () => {
    for (const [comFam, comPorta] of [['fam_caixa_4x2', 'a'], ['fam_caixa_4x2', 'c'], ['fam_caixa_4x4', 'a'], ['fam_caixa_4x4', 'c']] as const) {
      const ctx = makeEnv();
      colocar(ctx, comFam, 'cx', 0, 0, 0.3);
      colocar(ctx, 'fam_quadro_distribuicao_eletrico', 'qd', 1.2, 0, 0.3);
      const p = ctx.store.project;
      const ab = ligacoesAbertas(p);
      const orig = ab.find((l) => l.componentId === 'cx' && l.lig.id === comPorta)!;
      const dests = ab.filter((l) => l.componentId === 'qd');
      console.log('CASE', comFam, comPorta, 'orig', orig?.lig.posicaoMundo, orig?.lig.direcaoMundo, 'dn', orig && dnDaPortaNoMundo(orig.lig));
      for (const dest of dests) {
        const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
        console.log('  dest', dest.lig.id, dest.lig.posicaoMundo, dest.lig.direcaoMundo, '=>', alts[0]?.bloqueado ?? `OK trechos=${alts[0]?.trechos} len=${alts[0]?.comprimento?.toFixed(2)}`);
      }
      // grava a melhor
      const dest = dests.find((d) => planejarLigacao(p, orig, { tipo: 'porta', alvo: d })[0]?.bloqueado === undefined);
      if (dest) {
        const alt = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest })[0]!;
        const res = aplicarPlanoTrecho(ctx.env, alt, 'dbg');
        console.log('  apply', res.ok, res.motivo ?? '');
        console.log('  diag', diagnosticarRede(ctx.store.project).map((d) => `${d.codigo}:${QUEBRA(d.motivo ?? '')}`).slice(0, 8));
      }
    }
  }, 120000);

  it('caixa 4x4 lado a lado, portas laterais', () => {
    const ctx = makeEnv();
    colocar(ctx, 'fam_caixa_4x4', 'c1', 0, 0, 0.3);
    colocar(ctx, 'fam_caixa_4x4', 'c2', 1.5, 0, 0.3);
    const p = ctx.store.project;
    const ab = ligacoesAbertas(p);
    const orig = ab.find((l) => l.componentId === 'c1' && l.lig.id === 'b')!;
    const dest = ab.find((l) => l.componentId === 'c2' && l.lig.id === 'a')!;
    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    console.log('LADO A LADO', alts.map((a) => a.bloqueado ?? `OK ${a.trechos}`));
    if (alts[0]!.bloqueado === undefined) {
      const r = aplicarPlanoTrecho(ctx.env, alts[0]!, 'dbg');
      console.log('apply', r.ok, r.motivo);
      console.log('diag', diagnosticarRede(ctx.store.project).map((d) => `${d.codigo}:${QUEBRA(d.motivo ?? '')}`));
      for (const c of Object.values(ctx.store.project.elements).filter(isComponent)) {
        if (ctx.store.project.componentFamilies?.[c.familyId]?.categoria !== 'conexao_tubo') continue;
        const res = resolverComponente(ctx.store.project, c);
        console.log('CONEX', c.familyId, 'rot', c.rotation.toFixed(3), 'inc', JSON.stringify(c.inclinacao), res.ligacoes?.map((l) => `${l.id}@${l.posicao.map((v) => v.toFixed(3))}->${l.direcao.map((v) => v.toFixed(2))}`).join(' | '));
      }
    }
  }, 120000);
});
