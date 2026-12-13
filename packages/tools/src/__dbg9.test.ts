import { describe, it } from 'vitest';
import { createEmptyProject, isComponent, makeWall, ProjectStore } from '@hestia/model';
import { caminhoEmbutidoViavel, comandosDoPlano, comandosDoQuadro, planejarPontoNaParede, planejarQuadroNaParede, resolverComponente, ligacaoNoMundo } from '@hestia/engine';

let n = 0;
const ids = (p: string) => `${p}_${++n}`;

describe('dbg9', () => {
  it('caminho embutido por porta', () => {
    for (const fam of ['fam_tomada_2p_t', 'fam_caixa_4x2', 'fam_caixa_4x4']) {
      for (const dist of [0.3, 1, 2]) {
        n = 0;
        const store = new ProjectStore(createEmptyProject('t'));
        store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
        const q = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.2, novoId: ids });
        store.transaction('q', () => comandosDoQuadro(q).forEach((c) => store.exec(c)));
        const t = planejarPontoNaParede(store.project, { familiaId: fam, paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.2 + dist / 4, altura: 300, agrupar: false, novoId: ids });
        store.transaction('t', () => comandosDoPlano(t).forEach((c) => store.exec(c)));
        const p = store.project;
        const qd = Object.values(p.elements).find((e) => isComponent(e) && e.familyId === 'fam_quadro_distribuicao_eletrico');
        const el = Object.values(p.elements).find((e) => isComponent(e) && e.familyId === fam);
        if (!qd || !el || !isComponent(qd) || !isComponent(el)) continue;
        const qres = resolverComponente(p, qd);
        const eres = resolverComponente(p, el);
        const qPorts = (qres.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').map((l) => { const m = ligacaoNoMundo(l, qd); return { id: l.id, xyz: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]] as [number, number, number], dir: [m.direcaoMundo[0], m.direcaoMundo[1], m.direcaoMundo[2]] as [number, number, number] }; });
        const ePorts = (eres.ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').map((l) => { const m = ligacaoNoMundo(l, el); return { id: l.id, xyz: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]] as [number, number, number], dir: [m.direcaoMundo[0], m.direcaoMundo[1], m.direcaoMundo[2]] as [number, number, number] }; });
        const res: string[] = [];
        for (const ep of ePorts) for (const qp of qPorts.slice(0, 4)) {
          const c = caminhoEmbutidoViavel(p, 'lv_0', { xyz: ep.xyz, direcao: ep.dir }, { xyz: qp.xyz, direcao: qp.dir });
          res.push(`${ep.id}->${qp.id}:${c ? 'ok(' + c.length + ')' : 'null'}`);
        }
        console.log(fam, dist, res.join(' '));
      }
    }
  }, 120000);
});
