import { describe, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { comandosDoPlano, comandosDoQuadro, diagnosticarRede, ligacaoNoMundo, planejarPontoNaParede, planejarQuadroNaParede, resolverComponente } from '@hestia/engine';
import { makeEnv, tool, clickAt } from './testEnv.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { extremosDoTubo } from './tuboGeometria.ts';

let n = 0;
const ids = (p: string) => `${p}_${++n}`;
const dot = (u: readonly number[], v: readonly number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;

describe('dbg14', () => {
  it('detalhe', () => {
    n = 0;
    const store = new ProjectStore(createEmptyProject('t'));
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 2.8 }) });
    const q = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.1, novoId: ids });
    store.transaction('q', () => comandosDoQuadro(q).forEach((c) => store.exec(c)));
    const t = planejarPontoNaParede(store.project, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.1 + 0.6 / 6, altura: 300, agrupar: false, novoId: ids });
    store.transaction('t', () => comandosDoPlano(t).forEach((c) => store.exec(c)));
    const el = Object.values(store.project.elements).find((e) => isComponent(e) && e.familyId === 'fam_tomada_2p_t')! as Component;
    const qd = Object.values(store.project.elements).find((e) => isComponent(e) && e.familyId === 'fam_quadro_distribuicao_eletrico')! as Component;
    const pl = (c: Component, id: string) => { const l = (resolverComponente(store.project, c).ligacoes ?? []).find((x) => x.id === id)!; const m = ligacaoNoMundo(l, c); return { xyz: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]] as [number, number, number] }; };
    const de = pl(el, 'eletroduto_dir'); const para = pl(qd, 'a');
    const ctx = makeEnv(store);
    opcoesEletroduto.dn = 20; opcoesEletroduto.z = de.xyz[2]; opcoesEletroduto.embutido = true; opcoesEletroduto.declividade = 0;
    const tt = tool('eletroduto', ctx.env);
    clickAt(tt, de.xyz[0], de.xyz[1]);
    clickAt(tt, para.xyz[0], para.xyz[1]);
    tt.cancel();
    const pr = store.project;
    for (const c of Object.values(pr.elements).filter(isComponent)) {
      const fam = pr.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
      if (!fam || !/curva|luva/.test(fam.id)) continue;
      const res = resolverComponente(pr, c);
      for (const l of res.ligacoes ?? []) {
        const alvo = c.ligacoes?.[l.id];
        const lm = ligacaoNoMundo(l, c);
        let extra = '';
        if (alvo) {
          const outro = pr.elements[alvo.componenteId];
          if (isComponent(outro)) {
            const ext = extremosDoTubo(pr, outro);
            if (ext) {
              const end = alvo.ligacaoId === ext.idA ? ext.a : ext.b;
              const other = alvo.ligacaoId === ext.idA ? ext.b : ext.a;
              const u = [other[0] - end[0], other[1] - end[1], other[2] - end[2]];
              const nn = Math.hypot(u[0]!, u[1]!, u[2]!) || 1;
              const un = [u[0]! / nn, u[1]! / nn, u[2]! / nn];
              const v = [lm.posicaoMundo[0] - end[0], lm.posicaoMundo[1] - end[1], lm.posicaoMundo[2] - end[2]];
              const along = dot(v, un);
              const lat = Math.hypot(v[0]! - along * un[0]!, v[1]! - along * un[1]!, v[2]! - along * un[2]!);
              extra = ` alvo=${outro.id} end=${end.map((x) => +x.toFixed(4))} u=${un.map((x) => +x.toFixed(3))} dot=${dot(lm.direcaoMundo, un).toFixed(3)} lat=${lat.toFixed(4)} along=${along.toFixed(4)} len=${Math.hypot(...[other[0]-end[0],other[1]-end[1],other[2]-end[2]]).toFixed(4)}`;
            }
          }
        }
        console.log('C', c.id, fam.id, l.id, 'pos', lm.posicaoMundo.map((x) => +x.toFixed(4)), 'dir', lm.direcaoMundo.map((x) => +x.toFixed(3)), 'rot', +c.rotation.toFixed(3), 'inc', c.inclinacao?.map((x) => +x.toFixed(3)), extra);
      }
    }
    console.log('diag', diagnosticarRede(pr).filter((d) => ['conexao_afastada', 'incompativel', 'ligacao_incompativel'].includes(d.codigo)).map((d) => `${d.codigo}:${d.motivo}:${d.elementId}:${d.ligacaoId}`));
  }, 60000);
});
