import type { Vec2 } from '@hestia/geom';
import type { LabelOp, PapelRotulo } from './types.ts';

/** Retângulo alinhado aos eixos em coordenadas do modelo (m) ou do papel (mm). */
export interface RetanguloRotulo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Caixa de uma linha do rótulo em mm de papel: largura, altura e deslocamento vertical no referencial sem giro. */
export interface LinhaCaixaRotulo {
  larguraMm: number;
  alturaMm: number;
  /** Deslocamento em y do modelo/papel (para cima) a partir do ponto comum do rótulo, sem o giro. */
  dyMm: number;
}

const zeroPequeno = (v: number): number => (Math.abs(v) < 1e-12 ? 0 : v);

/**
 * Desvio de uma linha que fica acima (`uy = -1`) ou abaixo (`uy = +1`) do ponto do rótulo, girado junto com o grupo.
 * `rotation` é o ângulo do rótulo em graus, anti-horário no modelo (y para cima); `desvio` usa x para a direita e y para
 * baixo, como o `resolverRotulo`/folha o leem. Sem giro o formato antigo é preservado (`{mm, uy}` sem `ux`).
 */
export function desvioVerticalGirado(mm: number, uy: -1 | 1, rotation: number): NonNullable<PapelRotulo['desvio']> {
  if (!rotation) return { mm, uy };
  const t = (rotation * Math.PI) / 180;
  const sin = zeroPequeno(Math.sin(t));
  const cos = zeroPequeno(Math.cos(t));
  return { mm, ux: zeroPequeno(uy * sin), uy: zeroPequeno(uy * cos) };
}

/** Gira um ponto em coordenadas do modelo/papel (y para cima) em torno da origem, no sentido anti-horário. */
export function girarPontoModelo(x: number, y: number, rotation: number): Vec2 {
  if (!rotation) return { x, y };
  const t = (rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { x: x * c - y * s, y: x * s + y * c };
}

/**
 * Caixa inteira de todas as linhas do rótulo em mm de papel, em relação ao ponto comum de âncora: cada linha é ancorada à
 * esquerda e centrada na vertical no seu deslocamento; o grupo inteiro gira em torno do ponto comum. É a mesma geometria
 * que a tela, a captura e a folha desenham.
 */
export function caixaDasLinhasDoRotulo(linhas: readonly LinhaCaixaRotulo[], rotation: number): RetanguloRotulo {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const l of linhas) {
    const yBase = l.dyMm - l.alturaMm / 2;
    const yTopo = l.dyMm + l.alturaMm / 2;
    const cantos: Array<[number, number]> = [
      [0, yBase],
      [l.larguraMm, yBase],
      [l.larguraMm, yTopo],
      [0, yTopo],
    ];
    for (const [x, y] of cantos) {
      const p = girarPontoModelo(x, y, rotation);
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
  }
  return { x0, y0, x1, y1 };
}

/** Caixa das linhas já em metros do modelo, ancorada no ponto `at`. */
export function caixaDasLinhasDoRotuloEmModelo(
  at: Vec2,
  linhas: readonly LinhaCaixaRotulo[],
  rotation: number,
  mPerMm: number,
): RetanguloRotulo {
  const c = caixaDasLinhasDoRotulo(linhas, rotation);
  return { x0: at.x + c.x0 * mPerMm, y0: at.y + c.y0 * mPerMm, x1: at.x + c.x1 * mPerMm, y1: at.y + c.y1 * mPerMm };
}

/** Ponto dentro da caixa alinhada aos eixos com folga opcional (m). */
export function pontoNaCaixaDoRotulo(caixa: RetanguloRotulo, p: Vec2, folga = 0): boolean {
  return p.x >= caixa.x0 - folga && p.x <= caixa.x1 + folga && p.y >= caixa.y0 - folga && p.y <= caixa.y1 + folga;
}

/**
 * Ponto dentro de um retângulo centrado em `centro`, com largura/altura antes do giro, girado por `rotation` (graus,
 * anti-horário no modelo). Usado pela seleção das etiquetas de área, cuja caixa é centrada no ponto.
 */
export function pontoNaCaixaGirada(centro: Vec2, largura: number, altura: number, rotation: number, p: Vec2, folga = 0): boolean {
  const dx = p.x - centro.x;
  const dy = p.y - centro.y;
  const t = (rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  // Gira o ponto pelo inverso (−rotation) para o referencial da caixa.
  const lx = dx * c + dy * s;
  const ly = -dx * s + dy * c;
  return Math.abs(lx) <= largura / 2 + folga && Math.abs(ly) <= altura / 2 + folga;
}

/** Retângulo (polígono) centrado em `at`, com largura/altura girado por `rotation` — contorno tracejado do fantasma. */
export function retanguloGirado(centro: Vec2, largura: number, altura: number, rotation: number): Vec2[] {
  const hw = largura / 2;
  const hh = altura / 2;
  const cantos: Array<[number, number]> = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
  return cantos.map(([x, y]) => {
    const p = girarPontoModelo(x, y, rotation);
    return { x: centro.x + p.x, y: centro.y + p.y };
  });
}

/**
 * Caixa (m do modelo) de uma linha de nome de ambiente como ela é desenhada: ancorada à esquerda (ou centrada), centrada na
 * vertical, já com o desvio da linha e o giro do rótulo. É o que os balões e as etiquetas precisam contornar.
 */
export function caixaDoNomeDeAmbiente(l: LabelOp): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const pp = l.papel;
  if (!pp || pp.fontMm === undefined) return null;
  const mPerMm = pp.escala / 1000;
  const d = pp.desvio;
  const at = { x: l.at.x + (d?.ux ?? 0) * (d?.mm ?? 0) * mPerMm, y: l.at.y - (d?.uy ?? 0) * (d?.mm ?? 0) * mPerMm };
  const largura = l.text.length * pp.fontMm * 0.62;
  const x = l.center ? -largura / 2 : 0;
  const cantos = [[x, -pp.fontMm * 0.6], [x + largura, -pp.fontMm * 0.6], [x + largura, pp.fontMm * 0.6], [x, pp.fontMm * 0.6]].map(([px, py]) => girarPontoModelo(px! * mPerMm, py! * mPerMm, l.rotation ?? 0));
  const xs = cantos.map((q) => at.x + q.x);
  const ys = cantos.map((q) => at.y + q.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}
