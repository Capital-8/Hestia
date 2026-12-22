import { createEmptyProject, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  comandosDoPlano,
  comandosDoQuadro,
  diagnosticarRede,
  planejarLigacaoDoCircuito,
  planejarPontoNaParede,
  planejarQuadroNaParede,
} from '@hestia/engine';
import { gravarLigacoes } from './ligarQuadro.ts';

/*
 * P1-3 da auditoria MEP 029: tomada e quadro na MESMA parede, perto (0,3 m e 1 m), é a ligação mais comum. A caixa da
 * tomada e o quadro ficam a profundidades diferentes na parede, e o desvio de 35 mm entre os centros não comporta as
 * conexões (juntas de 138,4 mm). A rota tem de subir da caixa, correr pela laje e descer ao quadro em vez de recusar.
 */

let contador = 0;
const ids = (prefixo: string): string => `${prefixo}_${++contador}`;

const ERROS_CRITICOS = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida']);

function cena(distanciaM: number): ProjectStore {
  const store = new ProjectStore(createEmptyProject('t'));
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
  const quadro = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.5, novoId: ids });
  expect(quadro.ok).toBe(true);
  store.transaction('Quadro', () => comandosDoQuadro(quadro).forEach((c) => store.exec(c)));
  const tomada = planejarPontoNaParede(store.project, {
    familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.5 + distanciaM, agrupar: false, separado: true, novoId: ids,
  });
  expect(tomada.ok).toBe(true);
  store.transaction('Ponto elétrico', () => comandosDoPlano(tomada).forEach((c) => store.exec(c)));
  store.exec({
    type: 'addCircuitoEletrico',
    circuito: { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: quadro.quadroId, tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: tomada.dispositivoId!, potenciaVA: 600 }] },
  });
  return store;
}

describe('P1-3: ligar ao quadro com tomada e quadro na mesma parede', () => {
  for (const d of [0.3, 1]) {
    it(`tomada a ${d} m do quadro: planeja e grava 100% embutido na parede, sem recusar`, () => {
      const store = cena(d);
      const plano = planejarLigacaoDoCircuito(store.project, 'C1');
      expect(plano.semLigacao).toEqual([]);
      expect(plano.rotas).toHaveLength(1);

      // premissa atualizada: liberado pelo dono 11/12 — a rota fica embutida na parede (saídas em todas as faces da caixa),
      // sem subir à laje e sem sair da espessura da parede.
      const pontos = plano.rotas[0]!.pontos!;
      const zMax = Math.max(...pontos.map((q) => q[2]));
      expect(zMax).toBeLessThanOrEqual(Math.max(pontos[0]![2], pontos.at(-1)![2]) + 0.5);
      expect(pontos.every((q) => Math.abs(q[1]) <= 0.092)).toBe(true);

      const r = gravarLigacoes(store, 'lv_0', [plano]);
      expect(r.recusados).toEqual([]);
      expect(r.gravados).toBeGreaterThanOrEqual(1);

      const erros = diagnosticarRede(store.project).filter((x) => ERROS_CRITICOS.has(x.codigo));
      expect(erros).toEqual([]);
      const tubos = Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === 'fam_eletrica_tubo_corte');
      expect(tubos.length).toBeGreaterThanOrEqual(2);
    });
  }
});
