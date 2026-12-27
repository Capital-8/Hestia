/**
 * Implantação da casa vitrine: árvores, maciços baixos e vasos, com as ferramentas de vegetação do programa.
 * Poucas plantas e cada uma com um papel: o ipê marca a entrada, a palmeira fecha os fundos, os maciços correm junto às
 * divisas e abaixo da piscina, as árvores de rua ficam fora do acesso. Os vasos são as espécies de vaso do catálogo.
 */
import { makeEspalhamento, makePlanta, type Command, type ItemMisturaVegetacao } from '@hestia/model';

const T = 'lv_0';
export const PREFIXO_VEGETACAO = 'VG-';

/** [id, espécie, x, y, altura, copa, semente] no terreno. */
const ARVORES: ReadonlyArray<readonly [string, string, number, number, number, number, number]> = [
  ['IPE', 'ipe_amarelo', 16.9, 2.0, 5.8, 3.8, 3],
  ['PALMEIRA', 'jeriva', 2.6, 36.8, 8.5, 4.2, 5],
  ['FUNDOS', 'quaresmeira', 17.4, 36.8, 5.0, 3.8, 7],
  ['RUA-1', 'oiti', -3.0, -2.38, 5.5, 3.6, 11],
  ['RUA-2', 'oiti', 22.9, -2.38, 5.5, 3.6, 13],
  ['RUA-3', 'oiti', -3.0, -9.6, 5.0, 3.4, 17],
  ['RUA-4', 'oiti', 22.9, -9.6, 5.0, 3.4, 19],
  ['VIZ-1', 'mangueira', -2.6, 36.0, 6.0, 4.2, 23],
  ['VIZ-2', 'sibipiruna', 22.5, 34.0, 6.5, 4.2, 29],
];

/** [id, x, y, piso, espécie, altura, copa]: vasos da própria biblioteca de vegetação, fora da circulação e das portas. */
const VASOS: ReadonlyArray<readonly [string, number, number, string, string, number, number]> = [
  ['ESTAR', 17.85, 16.95, 'F-SOCIAL', 'costela_de_adao', 1.3, 0.9],
  ['ENTRADA', 13.95, 6.45, 'F-SOCIAL', 'espada_de_sao_jorge', 1.0, 0.45],
  ['ESCRITORIO', 17.95, 9.45, 'F-SOCIAL', 'espada_de_sao_jorge', 1.35, 0.55],
  ['VARANDA-1', 10.38, 22.45, 'F-VARANDA', 'espada_de_sao_jorge', 0.9, 0.45],
  ['VARANDA-2', 3.4, 25.45, 'F-VARANDA', 'samambaia', 0.7, 0.8],
];

const item = (especieId: string, altura: number, copa: number, peso = 1): ItemMisturaVegetacao => ({ especieId, altura, copa, peso });

interface Macico {
  id: string;
  ret: readonly [number, number, number, number];
  densidade: number;
  mistura: ItemMisturaVegetacao[];
}

/** Maciços baixos: retângulos [x0, y0, x1, y1] preenchidos pela ferramenta de região. */
const MACICOS: readonly Macico[] = [
  { id: 'FRENTE-L', ret: [18.85, 0.5, 19.75, 5.4], densidade: 5, mistura: [item('ixora', 0.6, 0.6), item('barba_de_serpente', 0.3, 0.4, 2)] },
  { id: 'FRENTE-O', ret: [0.3, 0.5, 1.15, 5.4], densidade: 5, mistura: [item('barba_de_serpente', 0.34, 0.42)] },
  { id: 'FACHADA', ret: [14.5, 5.15, 18.4, 5.8], densidade: 6, mistura: [item('barba_de_serpente', 0.3, 0.4)] },
  { id: 'PISCINA', ret: [8.0, 32.35, 18.2, 33.5], densidade: 4, mistura: [item('barba_de_serpente', 0.34, 0.42, 2), item('ixora', 0.55, 0.55)] },
  { id: 'FUNDOS', ret: [5.0, 38.4, 15.0, 39.6], densidade: 1.6, mistura: [item('clusia', 1.3, 0.9), item('ixora', 0.8, 0.7)] },
];

export function comandosVerde(): Command[] {
  const out: Command[] = [];
  for (const [id, especieId, x, y, altura, copa, semente] of ARVORES) {
    out.push({ type: 'addPlanta', planta: makePlanta({ id: `${PREFIXO_VEGETACAO}${id}`, levelId: T, especieId, at: { x, y }, altura, copa, semente }) } as unknown as Command);
  }
  for (const m of MACICOS) {
    const [x0, y0, x1, y1] = m.ret;
    out.push({
      type: 'addEspalhamento',
      espalhamento: makeEspalhamento({
        id: `${PREFIXO_VEGETACAO}M-${m.id}`, levelId: T, forma: 'regiao', densidade: m.densidade, distanciaMinima: 0.28, mistura: m.mistura,
        tracado: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
      }),
    } as unknown as Command);
  }
  for (const [id, x, y, piso, especieId, altura, copa] of VASOS) {
    out.push({ type: 'addPlanta', planta: makePlanta({ id: `${PREFIXO_VEGETACAO}VASO-${id}`, levelId: T, especieId, at: { x, y }, altura, copa, hospedeiro: 'laje', hospedeiroId: piso }) } as unknown as Command);
  }
  return out;
}

/** Plantas do lado de fora (saem das plantas baixas; os vasos ficam). */
export const IDS_EXTERNOS: readonly string[] = [
  ...ARVORES.map(([id]) => `${PREFIXO_VEGETACAO}${id}`),
  ...MACICOS.map((m) => `${PREFIXO_VEGETACAO}M-${m.id}`),
];
