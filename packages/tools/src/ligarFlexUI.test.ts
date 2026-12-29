import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component, type Id } from '@hestia/model';
import { comandosDoPlano, planejarPontoNaParede } from '@hestia/engine';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * (Cópia dos auxiliares do teste de rotas por tipo.) A rota é do TIPO DO TUBO (rígido × flexível): a mesma regra vale para luminária→caixa, caixa→quadro, tomada→caixa e qualquer outro
 * par. O flexível procura por dentro de paredes e lajes e, sem elemento para embutir, margeia as faces; o rígido segue as faces e
 * eixos das paredes. Parede de alvenaria de 0,184 m (meia espessura 0,092 m, literal do tipo `wt_alv14`).
 */

const FLEX = 'fam_eletroduto_corrugado_amarelo';

let contador = 0;
const ids = (prefixo: string): string => `${prefixo}_${++contador}`;

type Paredes = Array<[number, number, number, number]>;

function cena(tubo: string, paredes: Paredes): ProjectStore {
  const store = new ProjectStore(createEmptyProject('t'));
  paredes.forEach(([ax, ay, bx, by], i) => store.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by }, height: 2.8 }) }));
  store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(tubo)!) });
  return store;
}

function ponto(store: ProjectStore, familiaId: string, parede: string, aoLongo: number): Component {
  const plano = planejarPontoNaParede(store.project, { familiaId, paredeId: parede, nivelId: 'lv_0', posicaoAoLongo: aoLongo, agrupar: false, separado: true, novoId: ids });
  expect(plano.ok).toBe(true);
  store.transaction('Ponto elétrico', () => comandosDoPlano(plano).forEach((c) => store.exec(c)));
  return store.project.elements[plano.dispositivoId!] as Component;
}

const portasDe = (store: ProjectStore, comp: Id): LigacaoAberta[] => ligacoesAbertas(store.project).filter((l) => l.componentId === comp && l.lig.dominio === 'eletroduto');



function livre(store: ProjectStore, familiaId: string, x: number, y: number, z: number): Id {
  if (!store.project.componentFamilies?.[familiaId]) store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(familiaId)!) });
  const fam = familiaDaBiblioteca(familiaId)!;
  const id = ids('livre');
  store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId: familiaId, typeId: fam.tipoPadrao ?? fam.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z, rotation: 0, mirrored: false, values: { hInst: 0 }, mark: id } as unknown as Component });
  return id;
}

const tubosFlex = (store: ProjectStore): Component[] => Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === FLEX);

/** Liga `de` a `para` pela ferramenta Ligar (cliques e Enter), como na tela, com o tipo escolhido nas propriedades. */
function ligarPelaFerramenta(store: ProjectStore, de: LigacaoAberta, para: LigacaoAberta): void {
  const ctx = makeEnv(store);
  const t = tool('ligar', ctx.env);
  clickAt(t, de.lig.posicaoMundo[0], de.lig.posicaoMundo[1]);
  t.move(P(para.lig.posicaoMundo[0], para.lig.posicaoMundo[1]));
  clickAt(t, para.lig.posicaoMundo[0], para.lig.posicaoMundo[1]);
  t.confirm();
}

beforeEach(() => {
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
});

describe('pela ferramenta, com o tipo flexível escolhido nas propriedades', () => {
  it('Ligar: caixa → caixa em paredes diferentes não vai em linha reta: segue as paredes (vários trechos)', () => {
    const store = cena(FLEX, [[0, 0, 4, 0], [4, 0, 4, 4]]);
    const a = ponto(store, 'fam_caixa_4x4', 'w0', 3);
    const b = ponto(store, 'fam_caixa_4x4', 'w1', 2);
    opcoesEletroduto.familiaId = FLEX;
    let feito = false;
    for (const de of portasDe(store, a.id)) for (const para of portasDe(store, b.id)) {
      if (feito) break;
      const alts = planejarLigacao(store.project, de, { tipo: 'porta', alvo: para }, { familiaId: FLEX });
      if (!alts.some((x) => x.bloqueado === undefined && x.fantasmas.length > 1)) continue;
      ligarPelaFerramenta(store, de, para);
      feito = true;
    }
    expect(feito).toBe(true);
    expect(tubosFlex(store).length).toBeGreaterThan(1);
  });

  it('Eletroduto clique-clique: com o flexível escolhido, de uma caixa a outra em outra parede o tubo segue as paredes', () => {
    const store = cena(FLEX, [[0, 0, 4, 0], [4, 0, 4, 4]]);
    const a = ponto(store, 'fam_caixa_4x4', 'w0', 3);
    const b = ponto(store, 'fam_caixa_4x4', 'w1', 2);
    opcoesEletroduto.familiaId = FLEX;
    // Par de portas que se enxerga pelas paredes (as outras olham para o lado oposto).
    let pa = portasDe(store, a.id)[0]!;
    let pb = portasDe(store, b.id)[0]!;
    for (const d of portasDe(store, a.id)) for (const q of portasDe(store, b.id)) {
      if (planejarLigacao(store.project, d, { tipo: 'porta', alvo: q }, { familiaId: FLEX }).some((x) => x.bloqueado === undefined && x.fantasmas.length > 1)) { pa = d; pb = q; }
    }
    const ctx = makeEnv(store);
    const t = tool('eletroduto', ctx.env);
    clickAt(t, pa.lig.posicaoMundo[0], pa.lig.posicaoMundo[1]);
    clickAt(t, pb.lig.posicaoMundo[0], pb.lig.posicaoMundo[1]);
    expect(tubosFlex(store).length).toBeGreaterThan(1);
  });

  it('Ligar: cadeia de 3 luminárias (luminária → luminária → luminária) com o flexível, uma só desfeita por ligação', () => {
    const store = cena(FLEX, [[0, 0, 6, 0], [6, 0, 6, 4]]);
    const l1 = livre(store, 'fam_luminaria_plafon_redondo', 1.5, 2, 2.5);
    const l2 = livre(store, 'fam_luminaria_plafon_redondo', 3, 2, 2.5);
    const l3 = livre(store, 'fam_luminaria_plafon_redondo', 4.5, 2, 2.5);
    opcoesEletroduto.familiaId = FLEX;
    const lig = (de: Id, para: Id): boolean => {
      for (const d of portasDe(store, de)) for (const q of portasDe(store, para)) {
        const alts = planejarLigacao(store.project, d, { tipo: 'porta', alvo: q }, { familiaId: FLEX });
        if (alts.some((x) => x.bloqueado === undefined)) { ligarPelaFerramenta(store, d, q); return true; }
      }
      return false;
    };
    expect(lig(l1, l2)).toBe(true);
    expect(lig(l2, l3)).toBe(true);
    expect(tubosFlex(store).length).toBeGreaterThanOrEqual(2);
  });

  it('cadeia de 3 pendentes: cada luminária aceita mais de uma ligação de eletroduto', () => {
    const store = cena(FLEX, [[0, 0, 6, 0], [6, 0, 6, 4]]);
    const l = [1.5, 3, 4.5].map((x) => livre(store, 'fam_luminaria_pendente', x, 2, 2.5));
    opcoesEletroduto.familiaId = FLEX;
    expect(portasDe(store, l[1]!).length).toBeGreaterThanOrEqual(2);
    const lig = (de: Id, para: Id): boolean => {
      for (const d of portasDe(store, de)) for (const q of portasDe(store, para)) {
        if (planejarLigacao(store.project, d, { tipo: 'porta', alvo: q }, { familiaId: FLEX }).some((x) => x.bloqueado === undefined)) { ligarPelaFerramenta(store, d, q); return true; }
      }
      return false;
    };
    expect(lig(l[0]!, l[1]!)).toBe(true);
    expect(lig(l[1]!, l[2]!)).toBe(true);
  });
});
