import { createEmptyProject, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverComponente } from '../componentes/instancia.ts';
import { ligacaoNoMundo } from '../componentes/ligacoesEncaixe.ts';
import { planejarCaminhoEmbutido, type PontoDeEletroduto } from './eletrodutoEmbutido.ts';
import { planejarLigacaoDeTodos, planejarLigacaoDoCircuito } from './ligarCircuitoAoQuadro.ts';
import { comandosDoPlano, planejarPontoNaParede } from './pontoNaParede.ts';
import { comandosDoQuadro, planejarQuadroNaParede } from './quadroEletrico.ts';

/*
 * Decisão do dono (11/12): as caixas de embutir têm furos em todas as faces e o eletroduto corre embutido na parede. Parede de
 * alvenaria de 0,184 m (meia espessura 0,092 m, literal). O concreto do teste é o resultado esperado, não uma conta do código testado.
 */

const MEIA = 0.092;

let contador = 0;
const ids = (prefixo: string): string => `${prefixo}_${++contador}`;

function parede(store: ProjectStore): void {
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, height: 2.8 }) });
}

function ponto(store: ProjectStore, along: number, lado: 'esquerda' | 'direita' = 'esquerda'): string {
  const plano = planejarPontoNaParede(store.project, {
    familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: along, lado, agrupar: false, separado: true, novoId: ids,
  });
  expect(plano.ok).toBe(true);
  store.transaction('Ponto elétrico', () => comandosDoPlano(plano).forEach((c) => store.exec(c)));
  return plano.dispositivoId!;
}

function porta(store: ProjectStore, c: Component, ligacaoId: string): PontoDeEletroduto {
  const l = (resolverComponente(store.project, c).ligacoes ?? []).find((x) => x.id === ligacaoId);
  if (!l) throw new Error(`porta ausente: ${c.id}.${ligacaoId}`);
  const m = ligacaoNoMundo(l, c);
  return { xyz: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]], direcao: [m.direcaoMundo[0], m.direcaoMundo[1], m.direcaoMundo[2]] };
}

const caixas = (store: ProjectStore): Component[] =>
  Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === 'fam_caixa_4x2');

const dentroDaParede = (pontos: ReadonlyArray<readonly [number, number, number]>): boolean =>
  pontos.every((q) => Math.abs(q[1]) <= MEIA + 1e-9);

describe('eletroduto embutido nas caixas com todas as faces', () => {
  it('tomada e quadro na mesma parede ligam 100% embutidos, abaixo de 2 m e sem passar pela laje', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    parede(store);
    const quadro = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.5, novoId: ids });
    expect(quadro.ok).toBe(true);
    store.transaction('Quadro', () => comandosDoQuadro(quadro).forEach((c) => store.exec(c)));
    const tomada = ponto(store, 1.5);
    store.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: quadro.quadroId, tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: tomada, potenciaVA: 100 }] },
    });

    const plano = planejarLigacaoDoCircuito(store.project, 'C1');
    expect(plano.semLigacao).toEqual([]);
    expect(plano.rotas).toHaveLength(1);
    const rota = plano.rotas[0]!;
    const pontos = rota.pontos!;
    expect(dentroDaParede(pontos)).toBe(true);
    expect(Math.max(...pontos.map((q) => q[2]))).toBeLessThan(2);
    expect(Math.max(...pontos.map((q) => q[2]))).toBeLessThan(plano.cotaM - 0.5);
  });

  it('tomadas de costas na mesma parede ligam pelo fundo, atravessando a espessura', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    parede(store);
    ponto(store, 2, 'esquerda');
    ponto(store, 2, 'direita');
    const duas = caixas(store);
    expect(duas).toHaveLength(2);
    const esquerda = duas.find((c) => c.y > 0)!;
    const direita = duas.find((c) => c.y < 0)!;
    const de = porta(store, esquerda, 'e');
    const para = porta(store, direita, 'e');
    expect(de.xyz[1]).toBeGreaterThan(0);
    expect(para.xyz[1]).toBeLessThan(0);

    const rota = planejarCaminhoEmbutido(store.project, 'lv_0', de, para);
    expect(rota).not.toBeNull();
    expect(rota!.pontos[0]).toEqual(de.xyz);
    expect(rota!.pontos.at(-1)).toEqual(para.xyz);
    expect(rota!.pontos).toHaveLength(2);
    expect(dentroDaParede(rota!.pontos)).toBe(true);
  });

  it('a rota automática prefere as duas saídas de fundo das tomadas de costas', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    parede(store);
    const quadro = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.5, novoId: ids });
    expect(quadro.ok).toBe(true);
    store.transaction('Quadro', () => comandosDoQuadro(quadro).forEach((c) => store.exec(c)));
    const frente = ponto(store, 2, 'esquerda');
    const costas = ponto(store, 2, 'direita');
    const caixaDe = (id: string): string | undefined => {
      const c = store.project.elements[id];
      return isComponent(c) ? c.caixaId : undefined;
    };
    expect(caixaDe(frente)).toBeTruthy();
    expect(caixaDe(frente)).not.toBe(caixaDe(costas));
    store.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: quadro.quadroId, tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: frente, potenciaVA: 100 }] },
    });
    store.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'C2', nome: 'C2', tipo: 'tomadas_uso_geral', quadroId: quadro.quadroId, tensao: 127, cor: '#e8590c', pontos: [{ componenteId: costas, potenciaVA: 100 }] },
    });
    const planos = planejarLigacaoDeTodos(store.project);
    const c2 = planos.find((p) => p.circuitoId === 'C2')!;
    expect(c2.rotas).toHaveLength(1);
    expect(c2.rotas[0]!.de.ligacaoId).toBe('e');
    expect(c2.rotas[0]!.para.ligacaoId).toBe('e');
    expect(dentroDaParede(c2.rotas[0]!.pontos!)).toBe(true);
  });

  it('caixa antiga ligada pelas portas a/b continua com a rota de sempre na mesma parede', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    parede(store);
    ponto(store, 1);
    ponto(store, 2);
    const duas = caixas(store).sort((a, b) => a.x - b.x);
    const de = porta(store, duas[0]!, 'a');
    const para = porta(store, duas[1]!, 'b');
    const rota = planejarCaminhoEmbutido(store.project, 'lv_0', de, para);
    expect(rota).not.toBeNull();
    expect(rota!.pontos[0]).toEqual(de.xyz);
    expect(rota!.pontos.at(-1)).toEqual(para.xyz);
    expect(dentroDaParede(rota!.pontos)).toBe(true);
    expect(rota!.pontos).toHaveLength(2);
  });
});
