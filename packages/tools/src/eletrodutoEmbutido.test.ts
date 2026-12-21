import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { comandosDoPlano, ligacaoNoMundo, planejarPontoNaParede, resolverComponente } from '@hestia/engine';
import { EletrodutoTool, FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { clickAt, makeEnv } from './testEnv.ts';

/*
 * Eletroduto embutido na parede (ficha fix-embutido). Parede de alvenaria de 0,184 m (meia espessura 0,092 m, literal): as
 * portas laterais das tomadas ficam em y = 0,067, dentro da espessura. Nenhum trecho pode sair da face (nem um arranque mínimo).
 */

const MEIA = 0.092;
const FACE = 0.067;
const TUBO = FAMILIA_ELETRODUTO;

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

function porta(store: ProjectStore, c: Component, ligacaoId: string): { x: number; y: number; z: number; direcao: [number, number, number] } {
  const l = (resolverComponente(store.project, c).ligacoes ?? []).find((x) => x.id === ligacaoId);
  if (!l) throw new Error(`porta ausente: ${c.id}.${ligacaoId}`);
  const m = ligacaoNoMundo(l, c);
  return { x: m.posicaoMundo[0], y: m.posicaoMundo[1], z: m.posicaoMundo[2], direcao: [m.direcaoMundo[0], m.direcaoMundo[1], m.direcaoMundo[2]] };
}

beforeEach(() => {
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.z = 0;
  opcoesEletroduto.declividade = 0;
  opcoesEletroduto.modoCota = 'subir_primeiro';
  opcoesEletroduto.familiaId = TUBO;
  opcoesEletroduto.embutido = true;
});

describe('Eletroduto: ponto na parede até outro ponto da mesma parede', () => {
  it('a opção padrão é seguir embutido na parede', () => {
    expect(opcoesEletroduto.embutido).toBe(true);
  });

  it('os trechos ficam todos dentro da espessura, sem arranque para fora da face', () => {
    const { store, tomadaA, tomadaB } = cena();
    const ctx = makeEnv(store);
    ctx.env.gridStep = () => 1e-6; // o clique tem de pegar a porta, não a grade
    const t = new EletrodutoTool(ctx.env);
    t.start();
    const a = porta(store, tomadaA, 'eletroduto_esq');
    const b = porta(store, tomadaB, 'eletroduto_dir');
    opcoesEletroduto.z = a.z;
    clickAt(t, a.x, a.y);
    opcoesEletroduto.z = b.z;
    clickAt(t, b.x, b.y);

    const tubos = Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === TUBO);
    expect(tubos.length).toBeGreaterThan(0);
    const pontos = tubos.flatMap((c) => {
      const ext = extremosDoTubo(store.project, c)!;
      return [ext.a, ext.b];
    });
    expect(pontos.every((q) => q[1] >= -MEIA - 1e-9 && q[1] <= MEIA + 1e-9)).toBe(true);
    expect(pontos.every((q) => Math.abs(q[1] - FACE) < 1e-6)).toBe(true);
    // As duas portas continuam sendo o começo e o fim do traçado (o recuo das peças só encurta a ponta do tubo).
    expect(pontos.some((q) => Math.hypot(q[0] - a.x, q[1] - a.y, q[2] - a.z) < 0.15)).toBe(true);
    expect(pontos.some((q) => Math.hypot(q[0] - b.x, q[1] - b.y, q[2] - b.z) < 0.15)).toBe(true);
  });

  it('a rota automática da ferramenta Ligar também fica embutida e é a primeira opção', () => {
    const { store, tomadaA, tomadaB } = cena();
    const abertas = ligacoesAbertas(store.project);
    const a = abertas.find((l) => l.componentId === tomadaA.id && l.lig.id === 'eletroduto_esq');
    const b = abertas.find((l) => l.componentId === tomadaB.id && l.lig.id === 'eletroduto_dir');
    expect(a && b).toBeTruthy();
    const alts = planejarLigacao(store.project, a!, { tipo: 'porta', alvo: b! });
    expect(alts[0]?.bloqueado).toBeUndefined();
    const pontos = alts[0]!.fantasmas.flatMap((f) => [f.a, f.b]);
    expect(pontos.every((q) => q[1] >= -MEIA - 1e-9 && q[1] <= MEIA + 1e-9)).toBe(true);
    expect(pontos.every((q) => Math.abs(q[1] - FACE) < 1e-6)).toBe(true);
    expect(alts[0]!.trechos).toBe(1);
  });

});
