import { describe, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { ligacoesAbertas } from './tuboApoio.ts';
import { makeEnv, tool, clickAt, P } from './testEnv.ts';
import { diagnosticarRede } from '@hestia/engine';
import { opcoesEletroduto } from './eletrodutoTool.ts';

const R = Math.PI / 180;
function colocar(ctx: ReturnType<typeof makeEnv>, familyId: string, id: string, x: number, y: number, z = 0.3, rot = 0): void {
  const fam = familiaDaBiblioteca(familyId)!;
  if (!ctx.store.project.componentFamilies?.[familyId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  ctx.store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId, typeId: fam.tipoPadrao ?? fam.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z, rotation: rot, mirrored: false, values: {}, mark: id } as unknown as Component });
}
const ERROS = ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'];

describe('dbg4', () => {
  it('ferramentas Ligar e Eletroduto em portas laterais', () => {
    const falhas: string[] = [];
    for (const [nome, fam] of [['caixa4x2', 'fam_caixa_4x2'], ['caixa4x4', 'fam_caixa_4x4'], ['tomada', 'fam_tomada_2p_t'], ['interruptor', 'fam_interruptor_simples']] as const) {
      const portas = nome.startsWith('caixa') ? ['a', 'b', 'c', 'd', 'e'] : ['eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base', 'eletroduto'];
      for (const porta of portas) {
        for (const ferramenta of ['ligar', 'eletroduto'] as const) {
          for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0.8, 0.6]] as const) {
            const ctx = makeEnv();
            colocar(ctx, fam, 'el', 0, 0, 0.3);
            colocar(ctx, 'fam_quadro_distribuicao_eletrico', 'qd', dx, 0, Math.max(0.05, 0.3 + dz));
            opcoesEletroduto.dn = 20; opcoesEletroduto.z = 0.3; opcoesEletroduto.declinidade = 0; opcoesEletroduto.declinidade = 0; opcoesEletroduto.embutido = true;
            const p = ctx.store.project;
            const ab = ligacoesAbertas(p);
            const orig = ab.find((l) => l.componentId === 'el' && l.lig.id === porta);
            const dest = ab.find((l) => l.componentId === 'qd' && (l.lig.id === 'a' || l.lig.id === 'c'));
            if (!orig || !dest) { falhas.push(`${nome}.${porta} ${ferramenta}: porta nao achada`); continue; }
            const t = tool(ferramenta, ctx.env);
            clickAt(t, orig.lig.posicaoMundo[0], orig.lig.posicaoMundo[1]);
            clickAt(t, dest.lig.posicaoMundo[0], dest.lig.posicaoMundo[1]);
            if (ferramenta === 'ligar') t.confirm();
            t.cancel();
            const dg = diagnosticarRede(ctx.store.project).filter((d) => ERROS.includes(d.codigo));
            const novos = Object.values(ctx.store.project.elements).filter(isComponent).filter((c) => !p.elements[c.id]);
            if (novos.length === 0) falhas.push(`${nome}.${porta} ${ferramenta} (${dx},${dz}): nada criado`);
            else if (dg.length) falhas.push(`${nome}.${porta} ${ferramenta} (${dx},${dz}): diag ${dg.map((d) => d.codigo)}`);
          }
        }
      }
    }
    console.log('FALHAS', falhas.length);
    for (const f of falhas) console.log(' -', f);
  }, 600000);
});
