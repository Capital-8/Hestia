import { createEmptyProject, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  comandosDoPlano,
  comandosDoQuadro,
  diagnosticarRede,
  planejarLigacaoDeTodos,
  planejarLigacaoDoCircuito,
  planejarPontoNaParede,
  planejarQuadroNaParede,
} from '@hestia/engine';
import { gravarLigacoes } from './ligarQuadro.ts';
import { extremosDoTubo } from './tuboGeometria.ts';

/*
 * Decisão do dono (11/12): tomada e quadro na MESMA parede ligam com o eletroduto 100% embutido, abaixo de 2 m. Parede de
 * alvenaria de 0,184 m (meia espessura 0,092 m, literal). O teste confere a GRAVAÇÃO pela rota M12, não só o plano.
 */

const MEIA = 0.092;
const ERROS_CRITICOS = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida']);

let contador = 0;
const ids = (prefixo: string): string => `${prefixo}_${++contador}`;

function cena(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('t'));
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, height: 2.8 }) });
  const quadro = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.5, novoId: ids });
  expect(quadro.ok).toBe(true);
  store.transaction('Quadro', () => comandosDoQuadro(quadro).forEach((c) => store.exec(c)));
  const tomada = planejarPontoNaParede(store.project, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 1.5, agrupar: false, separado: true, novoId: ids });
  expect(tomada.ok).toBe(true);
  store.transaction('Ponto elétrico', () => comandosDoPlano(tomada).forEach((c) => store.exec(c)));
  store.exec({
    type: 'addCircuitoEletrico',
    circuito: { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: quadro.quadroId, tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: tomada.dispositivoId!, potenciaVA: 100 }] },
  });
  return store;
}

describe('Ligar ao quadro embutido na parede (gravação M12)', () => {
  it('grava a rota embutida da tomada ao quadro, sem subir à laje e sem erros críticos', () => {
    const store = cena();
    const plano = planejarLigacaoDoCircuito(store.project, 'C1');
    expect(plano.semLigacao).toEqual([]);
    expect(plano.rotas).toHaveLength(1);
    const pontos = plano.rotas[0]!.pontos!;
    expect(pontos.every((q) => Math.abs(q[1]) <= MEIA + 1e-9)).toBe(true);
    expect(Math.max(...pontos.map((q) => q[2]))).toBeLessThan(2);

    const resultado = gravarLigacoes(store, 'lv_0', [plano]);
    expect(resultado.recusados).toEqual([]);
    expect(resultado.gravados).toBeGreaterThanOrEqual(1);

    const trechos = Object.values(store.project.elements)
      .filter((e): e is Component => isComponent(e) && e.familyId === 'fam_eletrica_tubo_corte')
      .map((c) => extremosDoTubo(store.project, c)!)
      .filter(Boolean);
    expect(trechos.length).toBeGreaterThanOrEqual(1);
    for (const t of trechos) {
      expect(Math.abs(t.a[1])).toBeLessThanOrEqual(MEIA + 1e-6);
      expect(Math.abs(t.b[1])).toBeLessThanOrEqual(MEIA + 1e-6);
      expect(Math.max(t.a[2], t.b[2])).toBeLessThan(2);
    }
    expect(diagnosticarRede(store.project).filter((d) => ERROS_CRITICOS.has(d.codigo))).toEqual([]);
  });

  it('grava a ligação das tomadas de costas pelo fundo, atravessando a parede', () => {
    const store = cena();
    const costas = planejarPontoNaParede(store.project, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 1.5, lado: 'direita', agrupar: false, separado: true, novoId: ids });
    expect(costas.ok).toBe(true);
    store.transaction('Ponto elétrico', () => comandosDoPlano(costas).forEach((c) => store.exec(c)));
    const quadroId = Object.values(store.project.circuitosEletricos ?? {})[0]!.quadroId!;
    store.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'C2', nome: 'C2', tipo: 'tomadas_uso_geral', quadroId, tensao: 127, cor: '#e8590c', pontos: [{ componenteId: costas.dispositivoId!, potenciaVA: 100 }] },
    });
    const planos = planejarLigacaoDeTodos(store.project);
    const c2 = planos.find((p) => p.circuitoId === 'C2')!;
    expect(c2.rotas).toHaveLength(1);
    expect(c2.rotas[0]!.de.ligacaoId).toBe('e');
    expect(c2.rotas[0]!.para.ligacaoId).toBe('e');

    const resultado = gravarLigacoes(store, 'lv_0', planos);
    expect(resultado.recusados).toEqual([]);
    const trechos = Object.values(store.project.elements)
      .filter((e): e is Component => isComponent(e) && e.familyId === 'fam_eletrica_tubo_corte')
      .map((c) => extremosDoTubo(store.project, c)!)
      .filter(Boolean);
    expect(trechos.length).toBeGreaterThanOrEqual(2);
    expect(trechos.every((t) => Math.abs(t.a[1]) <= MEIA + 1e-6 && Math.abs(t.b[1]) <= MEIA + 1e-6)).toBe(true);
    expect(diagnosticarRede(store.project).filter((d) => ERROS_CRITICOS.has(d.codigo))).toEqual([]);
  });
});
