import { describe, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { comandosDoPlano, comandosDoQuadro, diagnosticarRede, ligacaoNoMundo, planejarPontoNaParede, planejarQuadroNaParede, planejarCaminhoEmbutido, resolverComponente } from '@hestia/engine';
import { makeEnv, tool, clickAt } from './testEnv.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { extremosDoTubo } from './tuboGeometria.ts';

let n = 0;
const ids = (p: string) => `${p}_${++n}`;

describe('dbg13', () => {
  it('caso restante', () => {
    for (const [porta, qpn] of [['eletroduto_esq', 'b'], ['eletroduto_dir', 'a'], ['eletroduto_topo', 'b']] as const) {
      n = 0;
      const store = new ProjectStore(createEmptyProject('t'));
      store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 2.8 }) });
      const q = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.1, novoId: ids });
      store.transaction('q', () => comandosDoQuadro(q).forEach((c) => store.exec(c)));
      const t = planejarPontoNaParede(store.project, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.1 + 0.6 / 6, altura: 300, agrupar: false, novoId: ids });
      store.transaction('t', () => comandosDoPlano(t).forEach((c) => store.exec(c)));
      const el = Object.values(store.project.elements).find((e) => isComponent(e) && e.familyId === 'fam_tomada_2p_t')! as Component;
      const qd = Object.values(store.project.elements).find((e) => isComponent(e) && e.familyId === 'fam_quadro_distribuicao_eletrico')! as Component;
      const pl = (c: Component, id: string) => { const l = (resolverComponente(store.project, c).ligacoes ?? []).find((x) => x.id === id)!; const m = ligacaoNoMundo(l, c); return { xyz: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]] as [number, number, number], dir: [m.direcaoMundo[0], m.direcaoMundo[1], m.direcaoMundo[2]] as [number, number, number] }; };
      const de = pl(el, porta); const para = pl(qd, qpn);
      const rota = planejarCaminhoEmbutido(store.project, "lv_0", { xyz: de.xyz, direcao: de.dir }, { xyz: para.xyz, direcao: para.dir });
      console.log('===', porta, qpn, 'de', de.xyz, de.dir, 'para', para.xyz, para.dir, 'rota', rota ? JSON.stringify(rota.pontos.map((p) => p.map((v) => +v.toFixed(3)))) : null);
      const ctx = makeEnv(store);
      opcoesEletroduto.dn = 20; opcoesEletroduto.z = de.xyz[2]; opcoesEletroduto.embutido = true; opcoesEletroduto.declividade = 0;
      const tt = tool('eletroduto', ctx.env);
      clickAt(tt, de.xyz[0], de.xyz[1]);
      clickAt(tt, para.xyz[0], para.xyz[1]);
      tt.cancel();
      const tubos = Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === 'fam_krona_eletrica_tubo_corte');
      console.log('tubos', tubos.map((c) => { const x = extremosDoTubo(store.project, c)!; return `${c.id}:${x.a.map((v) => +v.toFixed(3))}->${x.b.map((v) => +v.toFixed(3))}`; }));
      console.log('diag', diagnosticarRede(store.project).filter((d) => ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo)).map((d) => `${d.codigo}:${d.motivo ?? ''}:${d.elementId ?? ''}:${d.ligacaoId ?? ''}`));
    }
  }, 60000);
});
