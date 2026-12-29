import { familiaDaBiblioteca, isComponent, makeLevel, makeSlab, makeWall, type Component, type Id, type Project, type SlabType } from '@hestia/model';
import { comandosDoPlano, comandosDoQuadro, planejarCaixaDeTeto, planejarPontoNaParede, planejarQuadroNaParede } from '@hestia/engine';
import { makeEnv } from './testEnv.ts';

/* Sala 6 × 4 m com laje de concreto em cima: quadro numa parede, um ponto de luz no teto e uma tomada na parede oposta. */

export interface OpcoesDaCena {
  /** Camadas da laje: espessura estrutural e o que vai por cima dela (m). */
  estrutura?: number;
  cobertura?: number;
  forro?: boolean;
}

export const PISO_DE_CIMA_M = 3.1;

export function montarCenaLaje(o: OpcoesDaCena = {}) {
  const { store } = makeEnv();
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Superior', elevation: PISO_DE_CIMA_M }) });
  const camada = (fn: 'finish1' | 'structure' | 'finish2', thickness: number) => ({ function: fn, materialId: 'mat_concreto_armado', thickness, wraps: false });
  const tipo: SlabType = {
    id: 'ls_t', name: 'Laje de teste', code: 'LT', description: '', cost: 0,
    layers: [camada('finish1', o.cobertura ?? 0.05), camada('structure', o.estrutura ?? 0.145), camada('finish2', 0.005)],
  };
  store.exec({ type: 'upsertSlabType', slabType: tipo });
  const cantos = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
  store.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: tipo.id, levelId: 'lv_1', boundary: cantos }) });
  // Sentido horário: a face externa fica à esquerda de a→b.
  [[0, 3], [3, 2], [2, 1], [1, 0]].forEach(([i, j], k) => {
    store.exec({ type: 'addWall', wall: makeWall({ id: `w${k}`, typeId: 'wt_alv14', levelId: 'lv_0', a: cantos[i!]!, b: cantos[j!]! }) });
  });
  if (o.forro) store.exec({ type: 'addCeiling', ceiling: { id: 'forro', kind: 'ceiling', typeId: Object.keys(store.project.ceilingTypes)[0]!, levelId: 'lv_0', boundary: cantos, holes: [], heightOffset: 2.7, mark: '', comments: '' } as never });

  const exec = (cs: Parameters<typeof store.exec>[0][]) => cs.forEach((c) => store.exec(c));
  const quadro = planejarQuadroNaParede(store.project, { paredeId: 'w0', posicaoAoLongo: 2, nivelId: 'lv_0', lado: 'direita', posicoes: 12 });
  if (!quadro.ok) throw new Error(quadro.motivo);
  exec(comandosDoQuadro(quadro));
  const tomada = planejarPontoNaParede(store.project, { paredeId: 'w2', posicaoAoLongo: 2, nivelId: 'lv_0', lado: 'direita', familiaId: 'fam_tomada_2p_t', agrupar: false });
  if (!tomada.ok) throw new Error(tomada.motivo);
  exec(comandosDoPlano(tomada));
  store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_luz_plafon')!) });
  store.exec({ type: 'addComponent', component: { id: 'luz', kind: 'component', familyId: 'fam_luz_plafon', typeId: null, levelId: 'lv_0', x: 3, y: 2, z: 2.65, rotation: 0, mirrored: false, mark: '' } });
  const caixa = planejarCaixaDeTeto(store.project, store.project.elements.luz as Component);
  if (!caixa) throw new Error('sem caixa de teto');
  exec(caixa.comandos);
  const circuito = (id: Id, componenteId: Id) => {
    store.exec({ type: 'addCircuitoEletrico', circuito: { id, nome: id, tipo: 'iluminacao', quadroId: quadro.quadroId!, tensao: 127, cor: '#1c7ed6', pontos: [] } });
    store.exec({ type: 'assignPontoCircuito', circuitoId: id, ponto: { componenteId, potenciaVA: 100 } });
  };
  circuito('C1', 'luz');
  circuito('C2', tomada.dispositivoId!);
  return { store, caixaId: caixa.caixaId, planoDaCaixa: caixa };
}

/** Peças de eletroduto (tubos, curvas e luvas) do projeto. */
export const eletrodutos = (p: Project): Component[] => Object.values(p.elements).filter(isComponent).filter((c) => /^fam_eletr(ica|oduto)_(tubo|curva|luva|corrugado)/.test(c.familyId));
