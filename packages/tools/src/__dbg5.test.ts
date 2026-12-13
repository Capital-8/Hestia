import { describe, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { diagnosticarRede, planejarLigacaoDoCircuito, planejarPontoNaParede, planejarQuadroNaParede, comandosDoPlano, comandosDoQuadro, resolverComponente, ligacaoNoMundo } from '@hestia/engine';
import { gravarLigacoes } from './ligarQuadro.ts';
import { extremosDoTubo } from './tuboGeometria.ts';

const ERROS = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida']);
let n = 0;
const ids = (p: string) => `${p}_${++n}`;

function cena(parede: 'x' | 'y', dist: number, altura: number): { store: ProjectStore; plano: ReturnType<typeof planejarLigacaoDoCircuito>; tomada: string } {
  const store = new ProjectStore(createEmptyProject('t'));
  const a = parede === 'x' ? { x: 0, y: 0 } : { x: 0, y: 0 };
  const b = parede === 'x' ? { x: 4, y: 0 } : { x: 0, y: 4 };
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a, b, height: 2.8 }) });
  const q = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.2, novoId: ids });
  if (!q.ok) throw new Error('quadro ' + JSON.stringify(q));
  store.transaction('q', () => comandosDoQuadro(q).forEach((c) => store.exec(c)));
  const t = planejarPontoNaParede(store.project, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.2 + dist / 4, altura, agrupar: false, novoId: ids });
  if (!t.ok) throw new Error('tomada ' + JSON.stringify(t));
  store.transaction('t', () => comandosDoPlano(t).forEach((c) => store.exec(c)));
  store.exec({ type: 'addCircuitoEletrico', circuito: { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: q.quadroId!, tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: t.dispositivoId!, potenciaVA: 600 }] } });
  return { store, plano: planejarLigacaoDoCircuito(store.project, 'C1'), tomada: t.dispositivoId! };
}

describe('dbg5', () => {
  it('ligar ao quadro em cena real', () => {
    const falhas: string[] = [];
    for (const parede of ['x', 'y'] as const) {
      for (const dist of [0.3, 0.6, 1, 1.5, 2, 3]) {
        for (const altura of [300, 600, 1300]) {
          n = 0;
          const { store, plano } = cena(parede, dist, altura);
          if (plano.rotas.length === 0) { falhas.push(`${parede} d=${dist} h=${altura}: sem rota (${JSON.stringify(plano.semLigacao)})`); continue; }
          const r = plano.rotas[0]!;
          const res = gravarLigacoes(store, 'lv_0', [plano]);
          if (res.recusados.length) { falhas.push(`${parede} d=${dist} h=${altura}: recusado ${JSON.stringify(res.recusados)}`); continue; }
          const erros = diagnosticarRede(store.project).filter((d) => ERROS.has(d.codigo));
          if (erros.length) { falhas.push(`${parede} d=${dist} h=${altura}: diag ${erros.map((e) => e.codigo + ':' + (e.motivo ?? '')).join('|')}`); continue; }
          const portas = `${r.de.ligacaoId}->${r.para.ligacaoId}`;
          console.log('OK', parede, dist, altura, 'portas', portas, 'motivoLaje', r.motivoLaje ?? '-', 'pontos', r.pontos?.length);
          // orientação das conexões
          for (const c of Object.values(store.project.elements).filter(isComponent)) {
            const fam = store.project.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
            if (!fam || !/curva|luva/.test(fam.id)) continue;
            const resC = resolverComponente(store.project, c);
            for (const l of resC.ligacoes ?? []) {
              const alvo = c.ligacoes?.[l.id];
              if (!alvo) continue;
              const outro = store.project.elements[alvo.componentId];
              if (!isComponent(outro)) continue;
              const ext = extremosDoTubo(store.project, outro);
              if (!ext) continue;
              const lm = ligacaoNoMundo(l, c);
              const fim = alvo.ligacaoId === ext.idA ? ext.a : ext.b;
              const posOk = Math.hypot(lm.posicaoMundo[0] - fim[0], lm.posicaoMundo[1] - fim[1], lm.posicaoMundo[2] - fim[2]) < 1e-4;
              if (!posOk) falhas.push(`${parede} d=${dist} h=${altura}: conexao ${c.id} pos errada`);
            }
          }
        }
      }
    }
    console.log('FALHAS', falhas.length);
    for (const f of falhas) console.log(' -', f);
  }, 600000);
});
