import type { Familia } from '../tipos.ts';
import { corpo } from './mepCorposComum.ts';
import { bloco, comprimento, derivado, material, nova } from './novosApoio.ts';

/*
 * Espreguiçadeira de prainha (para dentro d'água, deck molhado): peça inteiriça moldada em resina ou polietileno, sem almofada.
 * Base plana no fundo (z = 0..40) e corpo moldado por cima, com perfil ergonômico em curva: assento levemente côncavo que sobe
 * do pé (A, altura do assento na frente) até o eixo do encosto, transição arredondada e encosto reclinado pelo ângulo (padrão 38 graus),
 * topo arredondado. Apoio de pés com leve elevação: a borda da frente fica um pouco acima da base. A FRENTE fica em y = 0 e a cabeça em y = P.
 * O perfil é uma poligonal amostrada (com cantos arredondados) extrudada na largura. Medidas em mm e ângulo em graus; valor típico de mercado (conferir).
 */

const ALTURA_BASE = 40;
const ALTURA_ASSENTO_EIXO_ACIMA = 120;
const PASSOS_ASSENTO = [0.2, 0.4, 0.6, 0.8, 1];
const PASSOS_ENCOSTO = [0.2, 0.4, 0.6, 0.8];
const CONCAVO_ASSENTO = 70;
const CURVA_ENCOSTO = 80;

/** Assento: do pé (z = A) até o eixo, em bacia com côncavo central de ~70 mm (`sin` da linguagem de fórmulas usa graus). */
const pontosAssento: Array<[string, string]> = PASSOS_ASSENTO.map((s) => [
  `A + ${ALTURA_ASSENTO_EIXO_ACIMA} * ${s} - ${CONCAVO_ASSENTO} * sin(${(180 * s).toFixed(6)})`, // units-ok: número dentro de fórmula paramétrica da família
  `vEixo * ${s}`,
]);

/** Encosto: do eixo até a cabeça, com leve curva côncava (lombar) no sentido do corpo; os cantos são arredondados pelo perfil. */
const pontosEncosto: Array<[string, string]> = PASSOS_ENCOSTO.map((t) => [
  `zEixo + ${t} * lEncosto * sin(ang)`,
  `vEixo + ${t} * lEncosto * cos(ang) + ${CURVA_ENCOSTO} * sin(${(180 * t).toFixed(6)})`, // units-ok: número dentro de fórmula paramétrica da família
]);

export const FAMILIA_ESPREGUICADEIRA_PRAINHA: Familia = nova({
  id: 'fam_espreguicadeira_prainha',
  nome: 'Espreguiçadeira de prainha',
  categoria: 'mobiliario',
  disciplina: 'arquitetura',
  descricao:
    "Espreguiçadeira de prainha para dentro d'água: peça inteiriça moldada em resina, base apoiada no fundo, assento côncavo e encosto reclinável por ângulo. Sem almofada.",
  parametros: [
    comprimento('L', 'Largura', 650, 580, 750, 10),
    comprimento('P', 'Comprimento', 1800, 1650, 1950, 10),
    comprimento('A', 'Altura do assento (frente)', 110, 80, 200, 5),
    { id: 'ang', nome: 'Inclinação do encosto', tipo: 'angulo', escopo: 'instancia', padrao: 38, min: 30, max: 45, passo: 1, grupo: 'Dimensões' },
    derivado('lEncosto', 'Comprimento do encosto', 'P * 0.46'),
    derivado('zEixo', 'Altura do eixo do encosto', `A + ${ALTURA_ASSENTO_EIXO_ACIMA}`),
    derivado('vEixo', 'Posição do eixo do encosto', 'P - lEncosto * cos(ang)'),
    derivado('zTopo', 'Altura do topo do encosto', 'zEixo + lEncosto * sin(ang)'),
    material('matCorpo', 'Resina do corpo', 'comp_branco_eletrico'),
    material('matBase', 'Base', 'comp_aco_preto_fosco'),
  ],
  pecas: [bloco('base', 'Base contínua', '0', '0', '0', 'L', 'P', `${ALTURA_BASE}`, 'matBase')],
  corpos: [
    corpo(
      'corpo',
      'Corpo moldado (assento e encosto)',
      'generico',
      {
        tipo: 'extrusao',
        // Perfil lateral: u = altura (z), v = comprimento (y). A rotação de -90 graus em Y leva a extrusão de x = L para x = 0.
        perfil: {
          tipo: 'poligono',
          pontos: [
            // Apoio de pés: frente levemente elevada sobre a base, borda arredondada.
            ['60', '0'],
            ['A', '0'],
            ...pontosAssento,
            ...pontosEncosto,
            ['zTopo', 'P'],
            [`${ALTURA_BASE}`, 'P'],
            [`${ALTURA_BASE}`, 'P * 0.35'],
            ['52', 'P * 0.12'],
          ],
          raioCanto: '40',
        },
        comprimento: 'L',
        arredondarArestas: '40',
      },
      ['L', '0', '0'],
      'matCorpo',
      ['0', '-90', '0'],
    ),
  ],
  tipos: [
    { id: 'padrao', nome: 'Espreguiçadeira de prainha 0,65 × 1,80 m (38°)', valores: { L: 650, P: 1800, A: 110, ang: 38 } },
    { id: 'larga', nome: 'Espreguiçadeira de prainha 0,75 × 1,95 m (35°)', valores: { L: 750, P: 1950, A: 120, ang: 35 } },
  ],
  tipoPadrao: 'padrao',
});

/** Espreguiçadeiras de prainha da Biblioteca base (para dentro d'água). */
export const ESPREGUICADEIRAS_PRAINHA: Familia[] = [FAMILIA_ESPREGUICADEIRA_PRAINHA];
