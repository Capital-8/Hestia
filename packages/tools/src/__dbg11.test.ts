import { describe, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { comandosDoPlano, comandosDoQuadro, diagnosticarRede, ligacaoNoMundo, planejarPontoNaParede, planejarQuadroNaParede, resolverComponente } from '@hestia/engine';
import { makeEnv, tool, clickAt } from './testEnv.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';

let n = 0;
const ids = (p: string) => `${p}_${++n}`;
const ERROS = ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'];

function cena(fam: string, dist: number, altura: number): { ctx: ReturnType<typeof makeEnv>; el: Component; qd: Component } {
  const store = new ProjectStore(createEmptyProject('t'));
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 2.8 }) });
  const q = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.1, novoId: ids });
  store.transaction('q', () => comandosDoQuadro(q).forEach((c) => store.exec(c)));
  const t = planejarPontoNaParede(store.project, { familiaId: fam, paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.1 + dist / 6, altura, agrupar: false, novoId: ids });
  store.transaction('t', () => comandosDoPlano(t).forEach((c) => store.exec(c)));
  const ctx = makeEnv(store);
  const el = Object.values(store.project.elements).find((e) => isComponent(e) && e.familyId === fam)! as Component;
  const qd = Object.values(store.project.elements).find((e) => isComponent(e) && e.familyId === 'fam_quadro_distribuicao_eletrico')! as Component;
  return { ctx, el, qd };
}

function portas(ctx: ReturnType<typeof makeEnv>, c: Component): Array<{ id: string; pos: [number, number, number] }> {
  const res = resolverComponente(ctx.store.project, c);
  return (res.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').map((l) => {
    const m = ligacaoNoMundo(l, c);
    return { id: l.id, pos: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]] as [number, number, number] };
  });
}

describe('dbg11', () => {
  it('eletroduto a mao em cena real', () => {
    const falhas: string[] = [];
    for (const fam of ['fam_tomada_2p_t', 'fam_caixa_4x2', 'fam_caixa_4x4']) {
      for (const dist of [0.3, 0.6, 1, 2]) {
        for (const altura of [300, 900, 1300]) {
          n = 0;
          const { ctx, el, qd } = cena(fam, dist, altura);
          const pe = portas(ctx, el);
          const pq = portas(ctx, qd).slice(0, 4);
          for (const ep of pe) {
            for (const qp of pq.slice(0, 2)) {
              const ctx2 = makeEnv(new ProjectStore(ctx.store.project));
              opcoesEletroduto.dn = 20; opcoesEletroduto.z = ep.pos[2]; opcoesEletroduto.embutido = true; opcoesEletroduto.declinidade = 0;
              const antes = Object.keys(ctx2.store.project.elements).length;
              const t = tool('eletroduto', ctx2.env);
              clickAt(t, ep.pos[0], ep.pos[1]);
              clickAt(t, qp.pos[0], qp.pos[1]);
              t.cancel();
              const depois = Object.keys(ctx2.store.project.elements).length;
              if (depois <= antes) { falhas.push(`${fam} d=${dist} h=${altura} ${ep.id}->${qp.id}: nada criado`); continue; }
              const dg = diagnosticarRede(ctx2.store.project).filter((d) => ERROS.includes(d.codigo));
              if (dg.length) falhas.push(`${fam} d=${dist} h=${altura} ${ep.id}->${qp.id}: diag ${dg.map((d) => d.codigo + ':' + (d.motivo ?? ''))}`);
            }
          }
        }
      }
    }
    console.log('FALHAS', falhas.length);
    for (const f of falhas.slice(0, 60)) console.log(' -', f);
  }, 600000);
});
