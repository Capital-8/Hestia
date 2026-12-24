import { meiaAlturaLetraMm } from '@hestia/model';
import type { SimboloResolvido } from '@hestia/engine';
import { caixaDoSimbolo } from '@hestia/engine';
import type { SheetPoint, ViewportParts } from './types.ts';

/*
 * Símbolo 2D dentro de uma caixa da prancha (legenda): o desenho vem em METROS e é ajustado à caixa em MILÍMETROS de
 * papel. A caixa manda no tamanho, então o mesmo símbolo serve à legenda em qualquer escala. Sem preenchimento: a
 * legenda desenha traços e textos na cor da tabela.
 */

const COR = '#16181c';
const TRACO_MM = 0.15;
const MARGEM_MM = 0.8;
const TEXTO_MIN_MM = 0.7;
const TEXTO_MAX_MM = 2.2;
const PONTOS_CIRCULO = 36;

export interface CaixaSimbolo {
  x: number;
  y: number;
  w: number;
  h: number;
}

function pontosDoArco(cx: number, cy: number, raio: number, ini: number, fim: number): Array<[number, number]> {
  const varrido = Math.abs(fim - ini);
  const passos = Math.max(2, Math.ceil(varrido / (Math.PI / 18)));
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= passos; i++) {
    const a = ini + ((fim - ini) * i) / passos;
    out.push([cx + raio * Math.cos(a), cy + raio * Math.sin(a)]);
  }
  return out;
}

/** Desenha o símbolo centralizado na caixa; nada quando o símbolo não tem primitivos válidos. */
export function desenharSimboloNaCaixa(out: ViewportParts, simbolo: SimboloResolvido, caixa: CaixaSimbolo, cor = COR): void {
  const bb = caixaDoSimbolo(simbolo);
  if (!bb) return;
  const largura = Math.max(bb.maxX - bb.minX, 1e-9);
  const altura = Math.max(bb.maxY - bb.minY, 1e-9);
  const dispW = Math.max(caixa.w - MARGEM_MM * 2, 0.1);
  const dispH = Math.max(caixa.h - MARGEM_MM * 2, 0.1);
  // Milímetros de papel por metro de modelo: o menor dos dois eixos para o símbolo caber inteiro.
  const mmPorM = Math.min(dispW / largura, dispH / altura);
  const cx = caixa.x + caixa.w / 2;
  const cy = caixa.y + caixa.h / 2;
  const mx = (bb.minX + bb.maxX) / 2;
  const my = (bb.minY + bb.maxY) / 2;
  const ponto = ([x, y]: [number, number]): SheetPoint => ({ x: cx + (x - mx) * mmPorM, y: cy + (y - my) * mmPorM });
  const traco = (pts: SheetPoint[], closed: boolean): void => {
    if (pts.length < 2) return;
    out.paths.push({ pts, closed, widthMm: TRACO_MM, color: cor });
  };
  for (const p of simbolo.primitivos) {
    switch (p.tipo) {
      case 'linha':
        traco([ponto(p.de), ponto(p.ate)], false);
        break;
      case 'polilinha':
        traco(p.pontos.map(ponto), p.fechada);
        break;
      case 'mascara': {
        const pts = p.pontos.map(ponto);
        if (p.preenchimento === true && pts.length >= 3) out.fills.push({ polygons: [[pts]], color: cor });
        if (p.borda) traco(pts, true);
        break;
      }
      case 'circulo': {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i < PONTOS_CIRCULO; i++) {
          const a = (2 * Math.PI * i) / PONTOS_CIRCULO;
          pts.push([p.centro[0] + p.raio * Math.cos(a), p.centro[1] + p.raio * Math.sin(a)]);
        }
        traco(pts.map(ponto), true);
        break;
      }
      case 'arco':
        traco(pontosDoArco(p.centro[0], p.centro[1], p.raio, p.inicioRad, p.fimRad).map(ponto), false);
        break;
      case 'texto': {
        const centro = ponto(p.posicao);
        const sizeMm = Math.min(TEXTO_MAX_MM, Math.max(TEXTO_MIN_MM, p.altura * mmPorM));
        const at = { x: centro.x, y: centro.y - meiaAlturaLetraMm(sizeMm) };
        out.texts.push({ at, text: p.texto, sizeMm, rotation: 0, center: true, color: cor });
        break;
      }
    }
  }
}
