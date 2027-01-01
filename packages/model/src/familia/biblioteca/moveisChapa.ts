import { ACABAMENTOS_MOVEIS } from '../acabamentos.ts';
import type { Parametro, Peca, Usinagem } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { opcao } from './geradoresApoio.ts';
import { madeira, veioEmPe, type Espessura, type PecaDeMadeira } from './moveisMadeira.ts';

/*
 * Peças de chapa e ferragens à vista dos móveis de caixa (gaveteiro, aparador): o painel entra na lista de corte com fita, veio
 * e canal do fundo, e no 3D com o acabamento escolhido no painel de propriedades. Só dados e fórmulas em mm.
 */

export const ACAB_CORPO = 'acabCorpo';
export const ACAB_PORTA = 'acabPorta';
export const ACAB_PUXADOR = 'acabPuxador';

/** Material da chapa na lista de corte, acabamento dela no 3D e, quando o material não é um parâmetro de chapa, a chapa de onde sai o corte. */
export interface Acabada { corte: string; visual: string; chapa?: string }
export const DO_CORPO: Acabada = { corte: 'corpo', visual: ACAB_CORPO };
export const DA_FRENTE: Acabada = { corte: 'mat_porta', visual: ACAB_PORTA, chapa: 'mdf18' };

const lista = (padrao: string, nome: string): ReadonlyArray<readonly [string, string]> =>
  [[padrao, nome], ...ACABAMENTOS_MOVEIS.map((a): readonly [string, string] => [a.id, a.nome])];

/** Mesmas chaves que as propriedades dos móveis já gravam no projeto; o padrão é a aparência que cada peça sempre teve. */
export const parametroAcabCorpo = (): Parametro => opcao(ACAB_CORPO, 'Acabamento do corpo', 'comp_corpo', lista('comp_corpo', 'Da chapa do corpo'));
export const parametroAcabPorta = (nome: string): Parametro => opcao(ACAB_PORTA, nome, 'comp_porta', lista('comp_porta', 'Laca clara'));
/** Tampo ou assento de chapa: laminado de carvalho, trocável. */
export const parametroAcabChapa = (id: string, nome: string): Parametro => opcao(id, nome, 'comp_carvalho', ACABAMENTOS_MOVEIS.map((a) => [a.id, a.nome] as const));
export const parametroAcabPuxador = (): Parametro => opcao(ACAB_PUXADOR, 'Acabamento do puxador', 'comp_aco_preto_fosco', [
  ['comp_aco_preto_fosco', 'Preto fosco'], ['comp_inox_escovado', 'Inox escovado'], ['comp_laton', 'Latão'], ['comp_aluminio', 'Alumínio'],
]);

type Extra = Pick<Peca, 'papel'> & Partial<Pick<Peca, 'quando' | 'repetir' | 'fita' | 'veio' | 'usinagens'>> & { aresta?: string; raio?: string; emPe?: boolean };

/** Painel de chapa: a menor medida (`esp`) é a espessura, como em `madeira`. */
export function painel(id: string, nome: string, esp: Espessura, [x, y, z]: readonly [string, string, string], [dx, dy, dz]: readonly [string, string, string], m: Acabada, extra: Extra): PecaDeMadeira {
  const { papel, quando, repetir, fita, veio = 'a', usinagens, aresta = '0.8', raio = '1', emPe = false } = extra;
  const p = madeira(id, nome, esp, x, y, z, dx, dy, dz, m.corte, {
    papel, raio, aresta, ...(quando === undefined ? {} : { quando }), ...(repetir === undefined ? {} : { repetir }),
  });
  const corpo: Corpo = { ...p.corpo, material: m.visual };
  return {
    peca: { ...p.peca, veio, ...(m.chapa === undefined ? {} : { chapa: m.chapa }), ...(fita === undefined ? {} : { fita }), ...(usinagens === undefined ? {} : { usinagens }) },
    corpo: emPe ? veioEmPe(corpo) : corpo,
  };
}

/** Canal de 7 × 8 mm que recebe o fundo de 6 mm; `comprimento` corre no primeiro eixo da chapa e `largura` no segundo. */
export const canalDoFundo = (face: 'a' | 'b', u: string, v: string, comprimento: string, largura: string): Usinagem[] => [
  { id: 'canalFundo', tipo: 'rasgo', face, posicao: [u, v], comprimento, largura, profundidade: '8' },
];

/** Puxador de barra redonda dobrada (furos a 128 mm), saindo 20 mm da frente em `y`; `eixo` é a direção da barra. */
export function puxadorBarra(eixo: 'x' | 'z', x: string, y: string, z: string, repetir: string): Corpo {
  const ponto = (s: number, d: string): [string, string, string] => (eixo === 'x' ? [String(s), d, '0'] : ['0', d, String(s)]);
  return {
    id: 'puxadorCorpo', nome: 'Puxador de barra 128 mm', papel: 'corpo',
    forma: {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '10', segmentos: '14' },
      caminho: { pontos: [ponto(-64, '0'), ponto(-64, '-20'), ponto(64, '-20'), ponto(64, '0')], raios: ['9', '9'], segmentosPorCurva: '5' },
    },
    quadro: { origem: [x, y, z] }, material: ACAB_PUXADOR, repetir,
  };
}
