import { describe, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { comandosDoPlano, comandosDoQuadro, planejarPontoNaParede, planejarQuadroNaParede, resolverComponente, ligacaoNoMundo } from '@hestia/engine';
import { makeEnv, tool, clickAt } from './testEnv.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';

let n = 0;
const ids = (p: string) => `${p}_${++n}`;

describe('dbg12', () => {
  it('porque falha a lateral', () => {
    for (const [fam, porta, qpn] of [['fam_tomada_2p_t', 'eletroduto_esq', 'a'], ['fam_tomada_2p_t', 'eletroduto_dir', 'a'], ['fam_caixa_4x2', 'c', 'b']] as const) {
      n = 0;
      const store = new ProjectStore(createEmptyProject('t'));
      store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 2.8 }) });
      const q = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.1, novoId: ids });
      store.transaction('q', () => comandosDoQuadro(q).forEach((c) => store.exec(c)));
      const t = planejarPontoNaParede(store.project, { familiaId: fam, paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.1 + 1 / 6, altura: 300, agrupar: false, novoId: ids });
      store.transaction('t', () => comandosDoPlano(t).forEach((c) => store.exec(c)));
      const ctx = makeEnv(store);
      const msgs: string[] = [];
      ctx.env.say = (m) => msgs.push(m);
      const el = Object.values(store.project.elements).find((e) => isComponent(e) && e.familyId === fam)! as Component;
      const qd = Object.values(store.project.elements).find((e) => isComponent(e) && e.familyId === 'fam_quadro_distribuicao_eletrico')! as Component;
      const por = (c: Component, id: string) => (resolverComponente(store.project, c).ligacoes ?? []).find((l) => l.id === id)!;
      const me = ligacaoNoMundo(por(el, porta), el);
      const mq = ligacaoNoMundo(por(qd, qpn), qd);
      console.log('===', fam, porta, '->', qpn, 'pos', me.posicaoMundo, me.direcaoMundo, '->', mq.posicaoMundo, mq.direcaoMundo);
      opcoesEletroduto.dn = 20; opcoesEletroduto.z = me.posicaoMundo[2]; opcoesEletroduto.embutido = false; opcoesEletroduto.declividade = 0;
      const tt = tool('eletroduto', ctx.env);
      clickAt(tt, me.posicaoMundo[0], me.posicaoMundo[1]);
      console.log('apos 1o clique inicio', JSON.stringify((tt as unknown as { inicio?: unknown }).inicio));
      tt.move({ raw: { x: mq.posicaoMundo[0], y: mq.posicaoMundo[1] } } as never);
      console.log('preview bloqueio', JSON.stringify((tt as unknown as { bloqueio?: unknown }).bloqueio));
      clickAt(tt, mq.posicaoMundo[0], mq.posicaoMundo[1]);
      tt.cancel();
      console.log('msgs', msgs);
      console.log('novos', Object.keys(store.project.elements).filter((id) => !store.project.elements[id]));
    }
  }, 60000);
});
