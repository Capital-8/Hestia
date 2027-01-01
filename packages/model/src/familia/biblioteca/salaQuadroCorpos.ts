import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { corpoLivre, disco, FINO, frente, MEDIO, moldura as quadroVazado } from './eletroFormas.ts';

/*
 * Corpos do quadro de parede: réguas da moldura com os cantos em meia-esquadria, vidro, passe-partout, fundo, tela em chassi e
 * pendurador. As cotas de profundidade (`d`) são contadas da frente do quadro para a parede, em mm. As fórmulas usam os
 * derivados da família (`wQ`, `wF`, `wL`, `D`, `tL`...), todos em `salaQuadro.ts`.
 */

type Ex = string;
type Extra = Partial<Corpo>;

/** Plano da parede na família: as peças ficam à frente dele, de `PAREDE - P` a `PAREDE`. */
export const PAREDE = '0';
export const MOLDURADO = '(modelo == "filete" || modelo == "reta")';
const EM_TELA = '(modelo == "tela" || modelo == "canaleta")';
/** Pinus do chassi e MDF cru do fundo. */
const PINUS = 'comp_madeira_clara';

/** Centro do quadro `i` da fila e da altura. */
export const XQ: Ex = '((i - 1) * (wQ + vao) + wQ / 2)';
export const ZQ: Ex = '(zB + A / 2)';
/** Cota y da profundidade `d`. */
export const yEm = (d: Ex): Ex => `(${PAREDE} - P + ${d})`;

const fila = (quando: Ex, extra: Extra = {}): Extra => ({ repetir: 'nQ', quando, ...extra });

/** Fatia de uma régua: profundidades da frente e de trás, bordas de fora e de dentro e chanfro das quinas. */
type Fatia = readonly [id: string, frente: Ex, tras: Ex, fora: Ex, dentro: Ex, chanfro?: Ex];

/**
 * Quatro réguas de um quadro `wQ` × `A`, cortadas a 45° nas pontas: cada fatia é um trapézio que encurta dos dois lados o mesmo
 * que avança para dentro. `recuo` afasta o conjunto da borda do quadro.
 */
function reguas(id: Ex, nome: Ex, recuo: Ex, fatias: readonly Fatia[], material: Ex, extra: Extra): Corpo[] {
  const trapezio = (comp: Ex, fora: Ex, dentro: Ex): Perfil => {
    const a = `${comp} / 2 - ${recuo} - (${fora})`;
    const b = `${comp} / 2 - ${recuo} - (${dentro})`;
    return { tipo: 'poligono', pontos: [[`0 - (${a})`, fora], [a, fora], [b, dentro], [`0 - (${b})`, dentro]] };
  };
  const lados: ReadonlyArray<readonly [Ex, Ex, Ex, Ex, Ex, Ex, Extra]> = [
    ['Inf', 'de baixo', 'wQ', XQ, `zB + ${recuo}`, '0', {}],
    ['Sup', 'de cima', 'wQ', XQ, `zB + A - ${recuo}`, '180', {}],
    ['Esq', 'esquerda', 'A', `${XQ} - wQ / 2 + ${recuo}`, ZQ, '90', { variarVeio: 'cruzado' }],
    ['Dir', 'direita', 'A', `${XQ} + wQ / 2 - ${recuo}`, ZQ, '-90', { variarVeio: 'cruzado' }],
  ];
  return lados.flatMap(([k, lado, comp, x, z, giro, veio]) => fatias.map(([parte, d0, d1, fora, dentro, chanfro]): Corpo => corpoLivre(
    `${id}${k}${parte}`, `${nome} ${lado}`,
    { tipo: 'extrusao', perfil: trapezio(comp, fora, dentro), comprimento: `(${d1}) - (${d0})`, ...(chanfro === undefined ? {} : { chanfrarArestas: chanfro }) },
    [x, yEm(d1), z], material, ['90', giro, '0'], { ...extra, ...veio },
  )));
}

/** Parte de trás da régua, 0,05 mm para dentro: deixa o rebaixo `rb` que recebe vidro, arte e fundo. */
const ATRAS: Fatia = ['Atras', '0.6', 'D', '0.05', 'wL'];
/** Perfil com filete: faixa de fora alta e, junto da gravura, um filete 2 mm mais baixo. */
const PERFIL_FILETE: readonly Fatia[] = [
  ['Faixa', '0', 'tL', '0', 'wF * 0.62', '0.4'],
  ['Filete', '2', 'tL + 0.02', 'wF * 0.6', 'wF', '0.4'],
  ['Atras', '0.6', 'D', '0.05', 'min(wL, wF * 0.6)'],
  ['Encosto', 'tL - 0.5', 'D', 'wF * 0.3', 'wL'],
];
/** Perfil reto (caixa alta ou filete de metal): face lisa com a quina quebrada. */
const PERFIL_RETO: readonly Fatia[] = [['Aba', '0', 'tL', '0', 'wF', '0.4'], ATRAS];
/** Canaleta: aba fina por fora e, atrás, a base onde o chassi da tela é parafusado. */
const PERFIL_CANALETA: readonly Fatia[] = [
  ['Aba', '0', 'D', '0', 'wF', '0.4'],
  ['Base', 'D - 6', 'D - 0.1', 'wF - 0.5', 'wF + FR + bCh * 0.6'],
];

export function corposMoldura(): Corpo[] {
  return [
    ...reguas('filete', 'Régua da moldura', '0', PERFIL_FILETE, 'moldura', fila('modelo == "filete"')),
    ...reguas('reta', 'Régua da moldura', '0', PERFIL_RETO, 'moldura', fila('modelo == "reta"')),
    ...reguas('canaleta', 'Canaleta', '0', PERFIL_CANALETA, 'moldura', fila('modelo == "canaleta"')),
  ];
}

/** Recheio da moldura, da frente para trás: vidro de 2 mm, passe-partout de 3 mm, papel da gravura e fundo de MDF de 3 mm. */
export function corposRecheio(): Corpo[] {
  const folha = (id: Ex, nome: Ex, d: Ex, esp: Ex, material: Ex, quando: Ex): Corpo =>
    frente(id, nome, `${XQ} - wR / 2`, `${ZQ} - hR / 2`, 'wR', 'hR', yEm(`${d} + ${esp}`), esp, '0', '0', material, fila(quando));
  return [
    folha('vidro', 'Vidro de 2 mm', 'tL', '2', 'comp_vidro_incolor', `${MOLDURADO} && vidro`),
    corpoLivre('passePartout', 'Passe-partout com a janela chanfrada', {
      tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'wR', altura: 'hR', espessura: 'rb + pas' }, comprimento: '3', chanfrarArestas: '1.4',
    }, [XQ, yEm('tL + 5'), ZQ], 'corPasse', ['90', '0', '0'], fila(`${MOLDURADO} && pas >= 1`)),
    folha('papel', 'Papel da gravura', 'tL + 5', '0.3', 'corFundo', MOLDURADO),
    folha('fundo', 'Fundo de MDF de 3 mm', 'tL + 5.3', '3', PINUS, MOLDURADO),
  ];
}

/** Tela esticada: pano de 1 mm que cobre a frente e vira pelas bordas do chassi de pinus. */
export function corposTela(): Corpo[] {
  return [
    frente('tela', 'Tela esticada', `${XQ} - wT / 2`, `${ZQ} - hT / 2`, 'wT', 'hT', yEm('dT + 1.8'), '1.8', '1.5', '0.8', 'corFundo', fila(EM_TELA)),
    quadroVazado('dobraTela', 'Tela virada nas bordas do chassi', `${XQ} - wT / 2`, `${ZQ} - hT / 2`, 'wT', 'hT', '1', yEm('dC - 1'), 'dC - dT - 2.2', '1.5', '0', 'corFundo', fila(EM_TELA)),
    ...reguas('chassi', 'Sarrafo do chassi', '(FR + FM + 1.05)', [['', 'dT + 1.85', 'dC', '0', 'bCh']], PINUS, fila(EM_TELA, MEDIO)),
  ];
}

/** O que segura o quadro: dente de serra (ou sarrafo) no alto, prego na parede e dois apoios de feltro embaixo. */
export function corposPendurador(): Corpo[] {
  const quieto = (quando?: Ex): Extra => (quando === undefined ? { repetir: 'nQ', ...FINO } : fila(quando, FINO));
  const zPrego = 'zB + A - zG';
  return [
    frente('dente', 'Pendurador dente de serra', `${XQ} - 22`, `${zPrego} - 1`, '44', '9', yEm('dG + 1.2'), '1.2', '0.5', '0', 'comp_aco_galv', quieto(MOLDURADO)),
    disco('prego', 'Prego na parede', XQ, `${zPrego} - 2.2`, PAREDE, '2.4', 'P - dG', '0', 'comp_aco', quieto()),
    ...(['-1', '1'] as const).map((lado, k) => disco(
      `apoio${k + 1}`, 'Apoio de feltro', `${XQ} + ${lado} * (wQ / 2 - uA)`, 'zB + uA', PAREDE, 'dA', 'af', '0.5', 'comp_preto_fosco', quieto(),
    )),
  ];
}
