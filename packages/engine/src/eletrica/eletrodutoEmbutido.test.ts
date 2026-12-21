import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverComponente } from '../componentes/instancia.ts';
import { ligacaoNoMundo } from '../componentes/ligacoesEncaixe.ts';
import { comandosDoPlano, planejarPontoNaParede } from './pontoNaParede.ts';
import { comandosDoQuadro, planejarQuadroNaParede } from './quadroEletrico.ts';
import { planejarLigacaoDoCircuito } from './ligarCircuitoAoQuadro.ts';
import { calcularCaminhoPelaLaje, type PortaDeEletroduto } from './rotaLaje.ts';
import {
  NOTA_RECOBRIMENTO_ELETRODUTO,
  planejarCaminhoEmbutido,
  recobrimentoDoEletroduto,
} from './eletrodutoEmbutido.ts';

/*
 * Eletroduto embutido na parede (ficha fix-embutido). Parede de alvenaria de 0,184 m (meia espessura 0,092 m, literal), face
 * esquerda em y = +0,092. Duas tomadas de 80 × 80 × 50 mm: as portas laterais ficam a 25 mm da face (0,067 m), dentro da parede.
 * O concreto do teste é o resultado esperado, não uma conta do código testado.
 */

const MEIA = 0.092;
const FACE = 0.067;
const PROFUNDIDADE = 0.025;
const RECOBRIMENTO = 0.02;

let contador = 0;
const ids = (prefixo: string): string => `${prefixo}_${++contador}`;

function cena(): { store: ProjectStore; tomadaA: Component; tomadaB: Component } {
  const store = new ProjectStore(createEmptyProject('t'));
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
  const criar = (along: number): void => {
    const plano = planejarPontoNaParede(store.project, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: along, agrupar: false, separado: true, novoId: ids });
    expect(plano.ok).toBe(true);
    store.transaction('Ponto elétrico', () => comandosDoPlano(plano).forEach((c) => store.exec(c)));
  };
  criar(1);
  criar(2);
  const tomadas = Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === 'fam_tomada_2p_t');
  return { store, tomadaA: tomadas[0]!, tomadaB: tomadas[1]! };
}

function porta(store: ProjectStore, c: Component, ligacaoId: string): PortaDeEletroduto {
  const l = (resolverComponente(store.project, c).ligacoes ?? []).find((x) => x.id === ligacaoId);
  if (!l) throw new Error(`porta ausente: ${c.id}.${ligacaoId}`);
  const m = ligacaoNoMundo(l, c);
  return { componentId: c.id, ligacaoId, xyz: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]], direcao: [m.direcaoMundo[0], m.direcaoMundo[1], m.direcaoMundo[2]] };
}

const dentroDaParede = (pontos: ReadonlyArray<readonly [number, number, number]>): boolean => pontos.every((q) => Math.abs(q[1]) <= MEIA + 1e-9);

describe('eletroduto embutido na parede', () => {
  it('tomada a tomada na mesma parede: a rota fica toda dentro da espessura e começa/termina nas portas', () => {
    const { store, tomadaA, tomadaB } = cena();
    const de = porta(store, tomadaA, 'eletroduto_esq');
    const para = porta(store, tomadaB, 'eletroduto_dir');
    const rota = planejarCaminhoEmbutido(store.project, 'lv_0', de, para);
    expect(rota).not.toBeNull();
    expect(rota!.pontos[0]).toEqual(de.xyz);
    expect(rota!.pontos.at(-1)).toEqual(para.xyz);
    expect(dentroDaParede(rota!.pontos)).toBe(true);
    expect(rota!.profundidadeM).toBeCloseTo(PROFUNDIDADE, 9);
    expect(rota!.recobrimentoM).toBeCloseTo(RECOBRIMENTO, 9);
    expect(rota!.pontos[0]?.[1]).toBeCloseTo(FACE, 9);
    // Nenhum vértice fica fora da face (nem um arranque mínimo para o lado livre).
    expect(rota!.pontos.every((q) => q[1] <= MEIA + 1e-9)).toBe(true);
  });

  it('a rota pela laje entre pontos da mesma parede usa a espessura e não sobe até a cota da laje', () => {
    const { store, tomadaA, tomadaB } = cena();
    const de = porta(store, tomadaA, 'eletroduto_esq');
    const para = porta(store, tomadaB, 'eletroduto_dir');
    const pontos = calcularCaminhoPelaLaje(store.project, 'lv_0', de, para, 2.75);
    expect(dentroDaParede(pontos)).toBe(true);
    expect(Math.max(...pontos.map((q) => q[2]))).toBeLessThan(1);
  });

  it('recobrimento é nota de projeto editável: 40 mm aparece na rota e vale como mínimo de capa', () => {
    const { store } = cena();
    store.exec({ type: 'setNotaProjeto', chave: NOTA_RECOBRIMENTO_ELETRODUTO, valor: 40 });
    expect(recobrimentoDoEletroduto(store.project)).toBeCloseTo(0.04, 9);
    const de = porta(store, Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === 'fam_tomada_2p_t')[0]!, 'eletroduto_esq');
    const para = porta(store, Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === 'fam_tomada_2p_t')[1]!, 'eletroduto_dir');
    const rota = planejarCaminhoEmbutido(store.project, 'lv_0', de, para);
    expect(rota!.recobrimentoM).toBeCloseTo(0.04, 9);
    expect(rota!.profundidadeM).toBeGreaterThanOrEqual(0.04);
  });

  it('ligar circuito ao quadro com quadro e tomadas na mesma parede: os trechos planejados ficam dentro da espessura', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, height: 2.8 }) });
    const quadro = planejarQuadroNaParede(store.project, { paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 0.5, novoId: ids });
    expect(quadro.ok).toBe(true);
    store.transaction('Quadro', () => comandosDoQuadro(quadro).forEach((c) => store.exec(c)));
    const tomadas: string[] = [];
    for (const along of [1.5, 2.5]) {
      const plano = planejarPontoNaParede(store.project, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: along, agrupar: false, separado: true, novoId: ids });
      expect(plano.ok).toBe(true);
      store.transaction('Ponto elétrico', () => comandosDoPlano(plano).forEach((c) => store.exec(c)));
      tomadas.push(plano.dispositivoId!);
    }
    store.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: quadro.quadroId, tensao: 127, cor: '#1c7ed6', pontos: tomadas.map((componenteId) => ({ componenteId, potenciaVA: 100 })) },
    });
    const plano = planejarLigacaoDoCircuito(store.project, 'C1');
    expect(plano.semLigacao).toEqual([]);
    expect(plano.rotas).toHaveLength(2);
    for (const r of plano.rotas) {
      expect(r.pontos).toBeTruthy();
      expect(dentroDaParede(r.pontos!)).toBe(true);
      expect(Math.max(...r.pontos!.map((q) => q[2]))).toBeLessThan(2);
    }
  });

  it('pontos em paredes diferentes não usam a rota embutida (devolve null)', () => {
    const { store, tomadaA } = cena();
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 3 }, b: { x: 4, y: 3 }, height: 2.8 }) });
    const de = porta(store, tomadaA, 'eletroduto_esq');
    const outra: PortaDeEletroduto = { componentId: 'x', ligacaoId: 'a', xyz: [1, MEIA + 3, 0.3], direcao: [0, -1, 0] };
    expect(planejarCaminhoEmbutido(store.project, 'lv_0', de, outra)).toBeNull();
  });

  it('família de eletroduto continua a mesma: a rota embutida não troca nem cria peça', () => {
    const { store, tomadaA, tomadaB } = cena();
    const antes = JSON.stringify(store.project);
    planejarCaminhoEmbutido(store.project, 'lv_0', porta(store, tomadaA, 'eletroduto_esq'), porta(store, tomadaB, 'eletroduto_dir'));
    expect(JSON.stringify(store.project)).toBe(antes);
    expect(familiaDaBiblioteca('fam_eletrica_tubo_corte')).toBeTruthy();
  });
});
