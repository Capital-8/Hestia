import { Desenho, PAPEL, TINTA, TRACO_FINO, VERDE, VERMELHO } from './desenho.ts';

/*
 * Pictogramas do plano de emergência, em milímetros de PAPEL (tamanho fixo, independente da escala da planta). Cada um é
 * centrado no ponto dado e cabe num quadrado de `s` mm. São desenhos próprios do programa, na mesma linguagem visual:
 * quadrado colorido com figura branca (vermelho = combate, verde = saída e encontro).
 */

export type TipoPictograma = 'extintor' | 'hidrante' | 'recalque' | 'acionador' | 'saida' | 'voceAqui' | 'encontro';

/** Pincel em papel: 1 unidade local = 1 mm de papel, origem em (cx, cy). */
export const pincelDePapel = (cx: number, cy: number, dec: ',' | '.' = ','): Desenho => new Desenho(1, dec, { x: cx, y: cy });

function quadrado(d: Desenho, s: number, cor: string): void {
  d.retArredondado(-s / 2, -s / 2, s, s, s * 0.14, cor, { w: TRACO_FINO, cor: TINTA });
}

/** Extintor branco de frente: corpo, cabeça com alavanca e mangueira. */
function figuraExtintor(d: Desenho, s: number): void {
  d.retArredondado(-s * 0.15, -s * 0.34, s * 0.3, s * 0.5, s * 0.12, PAPEL, false);
  d.ret(-s * 0.07, s * 0.14, s * 0.14, s * 0.1, PAPEL, false);
  d.ret(-s * 0.1, s * 0.22, s * 0.3, s * 0.05, PAPEL, false);
  d.poli([[s * 0.12, s * 0.2], [s * 0.3, s * 0.12], [s * 0.3, -s * 0.18]], false, { w: 0.35, cor: PAPEL });
}

function figuraAcionador(d: Desenho, s: number): void {
  d.ret(-s * 0.26, -s * 0.26, s * 0.52, s * 0.52, PAPEL, false);
  d.ret(-s * 0.16, -s * 0.12, s * 0.32, s * 0.24, VERMELHO, false);
  d.circulo(0, s * 0.19, s * 0.04, VERMELHO, false);
}

function figuraSaida(d: Desenho, s: number): void {
  // porta e seta de entrada
  d.ret(s * 0.02, -s * 0.28, s * 0.26, s * 0.56, undefined, { w: 0.45, cor: PAPEL });
  d.area([[-s * 0.3, -s * 0.05], [-s * 0.06, -s * 0.05], [-s * 0.06, -s * 0.16], [s * 0.12, 0], [-s * 0.06, s * 0.16], [-s * 0.06, s * 0.05], [-s * 0.3, s * 0.05]], PAPEL, false);
}

/** Pessoa: cabeça e corpo em triângulo (três juntas formam o ponto de encontro). */
function pessoa(d: Desenho, x: number, y: number, r: number, cor: string): void {
  d.circulo(x, y + r * 1.9, r * 0.75, cor, false);
  d.area([[x - r, y], [x + r, y], [x, y + r * 1.5]], cor, false);
}

/** Desenha o pictograma centrado no pincel (origem local). `s` é o lado em mm de papel. */
export function desenharPictograma(d: Desenho, tipo: TipoPictograma, s: number): void {
  switch (tipo) {
    case 'extintor':
      quadrado(d, s, VERMELHO);
      figuraExtintor(d, s);
      return;
    case 'hidrante':
    case 'recalque':
      quadrado(d, s, VERMELHO);
      d.texto(0, -s * 0.2, tipo === 'hidrante' ? 'H' : 'R', { alinhar: 'c', tamanho: s * 0.62, cor: PAPEL });
      return;
    case 'acionador':
      quadrado(d, s, VERMELHO);
      figuraAcionador(d, s);
      return;
    case 'saida':
      quadrado(d, s, VERDE);
      figuraSaida(d, s);
      return;
    case 'voceAqui':
      d.circulo(0, 0, s * 0.62, '#f6d3cf', { w: TRACO_FINO, cor: VERMELHO });
      d.circulo(0, 0, s * 0.4, VERMELHO, { w: TRACO_FINO, cor: PAPEL });
      d.circulo(0, 0, s * 0.12, PAPEL, false);
      return;
    case 'encontro':
      d.area([[-s * 0.72, -s * 0.55], [s * 0.72, -s * 0.55], [0, s * 0.75]], VERDE, { w: TRACO_FINO, cor: TINTA });
      pessoa(d, -s * 0.28, -s * 0.38, s * 0.1, PAPEL);
      pessoa(d, 0, -s * 0.38, s * 0.1, PAPEL);
      pessoa(d, s * 0.28, -s * 0.38, s * 0.1, PAPEL);
      return;
  }
}

/** Amostra do traço do caminho de saída (legenda): linha tracejada verde com ponta de seta. */
export function amostraDoCaminho(d: Desenho, comprimento: number): void {
  d.linha(-comprimento / 2, 0, comprimento / 2 - 1.2, 0, { w: 0.6, cor: VERDE, tracejado: [2.2, 1.1] });
  d.seta(comprimento / 2, 0, 0, VERDE, 2.4, 1);
}

