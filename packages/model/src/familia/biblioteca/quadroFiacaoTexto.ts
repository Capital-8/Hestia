/*
 * Letras impressas nas etiquetas e anilhas do quadro em 3D: os contornos da fonte vetorial própria, triangulados uma vez
 * por texto e reaproveitados em todas as peças e quadros. Só a face da frente (olhando para -Y), em mm.
 */
import { triangulate } from '@hestia/geom';
import { formasDoTexto, larguraTextoPlaca } from './placaFaceFonte.ts';
import type { PontoFace } from './placaFaceTipos.ts';

interface Desenho {
  /** x,z em unidades de fonte (altura de maiúscula = 1), com a origem no canto inferior esquerdo. */
  pontos: number[];
  indices: number[];
  largura: number;
}

const VAO_ENTRE_LETRAS = 0.14;
const ESPACO_PALAVRA = 0.36;
const TRACO = 0.17;
const ALTURA_MINUSCULA = 0.7;

const ret = (x0: number, x1: number, z0: number, z1: number): PontoFace[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** As minúsculas das unidades: a fonte das placas só tem maiúsculas, e "MA" seria outra unidade. */
const MINUSCULAS: Readonly<Record<string, { largura: number; contornos: PontoFace[][] }>> = {
  m: {
    largura: 0.83,
    contornos: [
      ret(0, TRACO, 0, ALTURA_MINUSCULA), ret(0.33, 0.33 + TRACO, 0, ALTURA_MINUSCULA - TRACO),
      ret(0.66, 0.66 + TRACO, 0, ALTURA_MINUSCULA - TRACO), ret(TRACO, 0.66 + TRACO, ALTURA_MINUSCULA - TRACO, ALTURA_MINUSCULA),
    ],
  },
  k: {
    largura: 0.56,
    contornos: [
      ret(0, TRACO, 0, 1),
      [[TRACO, 0.2], [0.35, ALTURA_MINUSCULA], [0.56, ALTURA_MINUSCULA], [TRACO, 0.42]],
      [[0.21, 0.42], [0.34, 0.55], [0.56, 0], [0.36, 0]],
    ],
  },
};

const DESENHOS = new Map<string, Desenho>();
const TETO_DE_DESENHOS = 512;

function juntar(d: Desenho, contorno: readonly PontoFace[], furos: readonly PontoFace[][], x: number): void {
  const aneis = [contorno, ...furos].map((anel) => anel.map(([px, pz]) => ({ x: px + x, y: pz })));
  const malha = triangulate(aneis);
  const base = d.pontos.length / 2;
  d.pontos.push(...malha.positions);
  for (let i = 0; i < malha.indices.length; i += 3) {
    const [a, b, c] = [malha.indices[i]!, malha.indices[i + 1]!, malha.indices[i + 2]!];
    const p = (k: number, eixo: 0 | 1): number => malha.positions[k * 2 + eixo]!;
    const area = (p(b, 0) - p(a, 0)) * (p(c, 1) - p(a, 1)) - (p(c, 0) - p(a, 0)) * (p(b, 1) - p(a, 1));
    // Anti-horário em (x, z) deixa a face virada para a frente da caixa.
    d.indices.push(base + a, base + (area >= 0 ? b : c), base + (area >= 0 ? c : b));
  }
}

export function desenhoDoTexto(texto: string): Desenho {
  const guardado = DESENHOS.get(texto);
  if (guardado) return guardado;
  const d: Desenho = { pontos: [], indices: [], largura: 0 };
  let x = 0;
  for (const letra of texto) {
    if (letra === ' ') { x += ESPACO_PALAVRA; continue; }
    if (x > 0) x += VAO_ENTRE_LETRAS;
    const propria = MINUSCULAS[letra];
    if (propria) {
      for (const c of propria.contornos) juntar(d, c, [], x);
      x += propria.largura;
    } else {
      for (const f of formasDoTexto(letra, '')) juntar(d, f.pontos, f.furos ?? [], x);
      x += larguraTextoPlaca(letra);
    }
  }
  d.largura = x;
  if (DESENHOS.size >= TETO_DE_DESENHOS) DESENHOS.clear();
  DESENHOS.set(texto, d);
  return d;
}

/** Escreve o texto centrado em (x, z) na face `y`, encolhendo para caber em `largura`. */
export function textoNaFace(
  m: { posicoes: number[]; indices: number[] },
  texto: string, x: number, y: number, z: number, largura: number, altura: number,
): void {
  const d = desenhoDoTexto(texto);
  if (d.largura <= 0) return;
  const h = Math.min(altura, largura / d.largura);
  const base = m.posicoes.length / 3;
  for (let i = 0; i < d.pontos.length; i += 2) m.posicoes.push(x + (d.pontos[i]! - d.largura / 2) * h, y, z + (d.pontos[i + 1]! - 0.5) * h);
  for (const i of d.indices) m.indices.push(base + i);
}
