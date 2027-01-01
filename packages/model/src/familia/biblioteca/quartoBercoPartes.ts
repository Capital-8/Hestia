import type { Peca, Usinagem } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { corpoLivre, FINO } from './eletroFormas.ts';
import { emPe, madeira, type Espessura, type PecaDeMadeira } from './moveisMadeira.ts';
import { bloco, contornoElipse, placaX, placaY } from './novosApoio.ts';

/*
 * Partes do berço de grades: quadros de cabeceira e peseira (montantes de 25 × 55 com travessas), grades laterais parafusadas
 * entre eles, varetas encaixadas nas travessas e estrado de ripas sobre quadro, preso nos montantes em três alturas. Tudo com
 * as bordas arredondadas e o topo rente, sem ponta onde a roupa prenda. Medidas em mm.
 */

export const ACAB_ESTRUTURA = 'acabEst';
export const ACAB_GRADE = 'acabGrade';
/** Espessura das réguas da estrutura e largura do montante. */
export const ESP = 25;
export const MONTANTE = 55;

const EST = ACAB_ESTRUTURA;
const ESTRADO = 'comp_madeira_clara';
const SUAVE = { raio: '9', aresta: '8' };
/** Peça do estrado, que só se vê por baixo: aresta quase viva, para a malha não pesar. */
const RETA = { raio: '1', aresta: '1' };
const PAINEL = 'cabeceira == "painel"';
/** Eixos dos parafusos da grade nas travessas de cima e de baixo, e do estrado em cada altura. */
const Z_GRADE = ['A - 25', 'zR + 35'] as const;
const Z_ESTRADO = ['zBaixo - 35', 'zMedio - 35', 'zAlto - 35'] as const;

/** Régua de madeira maciça com o veio no comprimento: `a` segue a primeira medida da peça e `b` a segunda. */
function regua(
  id: string, nome: string, esp: Espessura, origem: readonly [string, string, string], medida: readonly [string, string, string], veio: 'a' | 'b', material: string,
  extra: NonNullable<Parameters<typeof madeira>[10]> = {}, usinagens?: Usinagem[],
): PecaDeMadeira {
  const p = madeira(id, nome, esp, ...origem, ...medida, material, extra);
  return { ...p, peca: { ...p.peca, veio, ...(usinagens === undefined ? {} : { usinagens }) } };
}

/** Furos do montante: dois da grade lateral e três do estrado, contados da borda de fora. */
function furos(frente: boolean): Usinagem[] {
  const u = (d: number): string => String(frente ? d : MONTANTE - d);
  return [...Z_GRADE.map((z, k) => [`furoGrade${k + 1}`, 12.5, z] as const), ...Z_ESTRADO.map((z, k) => [`furoEstrado${k + 1}`, 42.5, z] as const)]
    .map(([id, y, z]): Usinagem => ({ id, tipo: 'furo', face: 'a', posicao: [u(y), `${z} - zP`], diametro: '7', profundidade: 'passante' }));
}

const QUADROS = [['C', 'cabeceira', '0'], ['P', 'peseira', `L - ${ESP}`]] as const;
const LADOS = [['F', 'frontal', '0', true], ['T', 'traseiro', `P - ${MONTANTE}`, false]] as const;

/** Cabeceira e peseira iguais: dois montantes, duas travessas e, na de painel, a chapa em canal. */
function quadro([s, nome, x]: (typeof QUADROS)[number]): PecaDeMadeira[] {
  const travessa = (id: string, qual: string, z: string, h: string): PecaDeMadeira =>
    regua(`${id}${s}`, `Travessa ${qual} da ${nome}`, 'x', [x, `${MONTANTE}`, z], [`${ESP}`, 'vC', h], 'a', EST, { ...SUAVE, espiga: { eixo: 'y', mm: 9 } });
  const chapa = regua(`painel${s}`, `Painel da ${nome} (corte com mais 8 mm por lado, para o canal)`, 'x', [`${x} + 5`, `${MONTANTE}`, 'zGr'], ['15', 'vC', 'hVar'], 'b', EST, {
    papel: 'painel', quando: PAINEL, raio: '0', aresta: '0', espiga: { eixo: 'y', mm: 4 },
  });
  return [
    ...LADOS.map(([l, lado, y, frente]) => emPe(regua(
      `montante${s}${l}`, `Montante ${lado} da ${nome}`, 'x', [x, y, 'zP'], [`${ESP}`, `${MONTANTE}`, 'A - zP'], 'b', EST, { papel: 'bloco', ...SUAVE }, furos(frente),
    ))),
    travessa('travCima', 'de cima', 'A - 50', '50'),
    travessa('travBaixo', 'de baixo', 'zR', '70'),
    emPe({ ...chapa, peca: { ...chapa.peca, chapa: 'mdf15' } }),
  ];
}

/** Travessas de uma grade lateral, entre a cabeceira e a peseira. */
function travessasDaGrade(s: string, nome: string, y: string, quando?: string): PecaDeMadeira[] {
  const t = (id: string, qual: string, z: string, h: string): PecaDeMadeira =>
    regua(`${id}${s}`, `Travessa ${qual} da grade ${nome}`, 'y', [`${ESP}`, y, z], ['vF', `${ESP}`, h], 'a', EST, {
      ...SUAVE, espiga: { eixo: 'x', mm: 9 }, ...(quando === undefined ? {} : { quando }),
    });
  return [t('gradeCima', 'de cima', 'A - 50', '50'), t('gradeBaixo', 'de baixo', 'zR', '70')];
}

/** Quadro do estrado (duas longarinas e três travessas) com as ripas por cima. */
const estrado: PecaDeMadeira[] = [
  regua('longarina', 'Longarina do estrado', 'y', [`${ESP}`, 'i == 1 ? 30 : P - 55', 'zEst - 55'], ['vF', '25', '40'], 'a', ESTRADO, { ...RETA, repetir: '2' }),
  regua('travEstrado', 'Travessa do estrado', 'x', [`${ESP + 15} + (i - 1) * (vF - 55) / 2`, '55', 'zEst - 55'], ['25', 'P - 110', '40'], 'a', ESTRADO, { ...RETA, repetir: '3' }),
  regua('ripaEstrado', 'Ripa do estrado', 'z', [`${ESP + 10} + (i - 1) * (60 + gR)`, '35', 'zEst - 15'], ['60', 'P - 70', '15'], 'b', ESTRADO, { ...RETA, repetir: 'nR' }),
];

export const madeirasDoBerco = (cama: string): PecaDeMadeira[] => [
  ...QUADROS.flatMap(quadro),
  ...travessasDaGrade('T', 'de trás', `P - ${ESP}`),
  ...travessasDaGrade('F', 'da frente', '0', `!(${cama})`),
  regua('barraCama', 'Barra da frente da mini cama', 'y', [`${ESP}`, '0', 'zR'], ['vF', `${ESP}`, '130'], 'a', EST, { ...SUAVE, quando: cama, espiga: { eixo: 'x', mm: 9 } }),
  ...estrado,
];

// ───────────────────────── varetas ─────────────────────────

/** Fileira de varetas: [sufixo, nome, condição, quantidade, posição da 1ª medida (x ou y), face fixa]. */
interface Fileira { s: string; nome: string; quando: string | null; n: string; passo: string; fixo: string; eixo: 'x' | 'y' }
const fileiras = (cama: string): Fileira[] => [
  { s: 'F', nome: 'grade da frente', quando: `!(${cama})`, n: 'nF', passo: `${ESP} + i * gF + (i - 1) * wV`, fixo: '0', eixo: 'x' },
  { s: 'T', nome: 'grade de trás', quando: null, n: 'nF', passo: `${ESP} + i * gF + (i - 1) * wV`, fixo: `P - ${ESP}`, eixo: 'x' },
  ...QUADROS.map(([s, nome, x]): Fileira => ({ s, nome, quando: `!(${PAINEL})`, n: 'nC', passo: `${MONTANTE} + i * gC + (i - 1) * wV`, fixo: x, eixo: 'y' })),
];
const e = (...c: Array<string | null>): string => c.filter((x) => x !== null).join(' && ');

/** Peças de corte: o furo na travessa leva mais 12 mm de vareta em cada ponta. */
export const varetasPeca = (cama: string): Peca[] => fileiras(cama).flatMap(({ s, nome, quando, n, passo, fixo, eixo }) => {
  const [x, y] = eixo === 'x' ? [passo, `${fixo} + 3.5`] : [`${fixo} + 3.5`, passo];
  const ripa = eixo === 'x' ? placaY : placaX;
  const [rx, ry] = eixo === 'x' ? [passo, `${fixo} + 6.5`] : [`${fixo} + 6.5`, passo];
  return [
    bloco(`vareta${s}`, `Vareta Ø 18 da ${nome} (corte com mais 12 mm por ponta, para o furo)`, x, y, 'zGr', '18', '18', 'hVar', ACAB_GRADE, { papel: 'generica', contorno: contornoElipse('18', '18', 16), quando: e(quando, 'grade == "vareta"'), repetir: n }),
    ripa(`ripa${s}`, `Ripa da ${nome} (corte com mais 12 mm por ponta, para o rasgo)`, 'generica', rx, ry, 'zGr', '25', 'hVar', '12', ACAB_GRADE, { quando: e(quando, 'grade == "ripa"'), repetir: n, veio: 'b' }),
  ];
});

const varetasCorpo = (cama: string): Corpo[] => fileiras(cama).flatMap(({ s, nome, quando, n, passo, fixo, eixo }): Corpo[] => {
  const c = `${passo} + wV / 2`;
  const meio = `${fixo} + ${ESP / 2}`;
  const quadro: Corpo['quadro'] = { origem: eixo === 'x' ? [c, meio, 'zGr - 8'] : [meio, c, 'zGr - 8'] };
  const comum = { papel: 'corpo' as const, quadro, material: ACAB_GRADE, repetir: n, variarVeio: 'cruzado' as const };
  const [w, d] = eixo === 'x' ? ['25', '12'] : ['12', '25'];
  return [
    { ...comum, id: `vareta${s}Corpo`, nome: `Vareta da ${nome}`, forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '18', segmentos: '20' }, comprimento: 'hVar + 16' }, quando: e(quando, 'grade == "vareta"') },
    { ...comum, id: `ripa${s}Corpo`, nome: `Ripa da ${nome}`, forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: w, altura: d, raioCanto: '4' }, comprimento: 'hVar + 16' }, quando: e(quando, 'grade == "ripa"') },
  ];
});

// ───────────────────────── ferragens à vista ─────────────────────────

/** Cabeça de parafuso ou tampa de furo nas faces de fora da cabeceira e da peseira, na frente (i = 1) e atrás (i = 2). */
function cabecas(id: string, nome: string, y: string, z: string, d: string, material: string): Corpo[] {
  const y2 = `i == 1 ? ${y} : P - ${y}`;
  const forma: Corpo['forma'] = { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '18' }, comprimento: '3' };
  return [
    corpoLivre(`${id}E`, nome, forma, ['-0.6', y2, z], material, ['0', '90', '0'], { ...FINO, repetir: '2' }),
    corpoLivre(`${id}D`, nome, forma, ['L - 2.4', y2, z], material, ['0', '90', '0'], { ...FINO, repetir: '2' }),
  ];
}

/** Rodízio de encaixe de 75 mm: duas rodas finas com a capa entre elas, bucha e pino que entra no montante. */
const RX = 'i <= 2 ? 12.5 : L - 12.5';
const RY = 'i == 1 || i == 3 ? 27 : P - 27';
const NOS_QUATRO = { quando: 'rodizios', repetir: '4' };
const CAPA: Array<[string, string]> = [['-29', '0'], ['-26.8', '11.1'], ['-20.5', '20.5'], ['-11.1', '26.8'], ['0', '29'], ['11.1', '26.8'], ['20.5', '20.5'], ['26.8', '11.1'], ['29', '0'], ['20', '-5'], ['-20', '-5']];
const discoRodizio = (id: string, nome: string, x: string, d: string, e: string, aresta: string, material: string): Corpo =>
  corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '28' }, comprimento: e, arredondarArestas: aresta }, [`(${RX}) + ${x}`, RY, '25'], material, ['0', '90', '0'], NOS_QUATRO);
const rodizios: Corpo[] = [
  discoRodizio('rodizioRodaA', 'Roda do rodízio', '-11.5', '50', '8', '2', 'comp_preto_fosco'),
  discoRodizio('rodizioRodaB', 'Roda do rodízio', '3.5', '50', '8', '2', 'comp_preto_fosco'),
  discoRodizio('rodizioCalotas', 'Calota do rodízio', '-12.2', '26', '24.4', '0.6', 'comp_inox_escovado'),
  corpoLivre('rodizioCapa', 'Capa do rodízio', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: CAPA }, comprimento: '6', arredondarArestas: '1' },
    [`(${RX}) - 3`, RY, '25'], 'comp_preto_fosco', ['90', '0', '90'], NOS_QUATRO),
  corpoLivre('rodizioBucha', 'Bucha do rodízio', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '20', segmentos: '18' }, comprimento: '24', arredondarArestas: '2' }, [RX, RY, '51'], 'comp_inox_escovado', undefined, NOS_QUATRO),
];

export const corposDoBerco = (cama: string): Corpo[] => [
  ...varetasCorpo(cama),
  ...cabecas('parafusoCima', 'Parafuso da grade, em cima', '12.5', Z_GRADE[0], '11', 'comp_inox_escovado'),
  ...cabecas('parafusoBaixo', 'Parafuso da grade, embaixo', '12.5', Z_GRADE[1], '11', 'comp_inox_escovado'),
  ...Z_ESTRADO.flatMap((z, k) => cabecas(`furoEstrado${k + 1}`, 'Tampa do furo de regulagem do estrado', '42.5', z, '10', EST)),
  ...cabecas('parafusoEstrado', 'Parafuso do estrado', '42.5', 'zEst - 35', '11.5', 'comp_inox_escovado'),
  ...rodizios,
];
