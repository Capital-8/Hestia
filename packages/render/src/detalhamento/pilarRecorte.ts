import type { Vec2 } from '@hestia/geom';
import type { LancePilha } from './pilarPilha.ts';

/**
 * Recorte do detalhamento de um pilar: o lance do próprio pilar (inteiro) e, se existirem, um pequeno trecho do lance
 * de baixo e do de cima. Só apresentação: escolhe quais lances entram e quanto de cada vizinho se mostra.
 */
export interface JanelaPilar {
  /** Janela vertical mostrada, em metros acima da base do primeiro lance do recorte; infinito quando não há vizinho. */
  zLo: number;
  zHi: number;
}

export function lancesDoRecorte(pilha: readonly LancePilha[], pilarId: string): { lances: LancePilha[]; alvo: number; numero: number; total: number } {
  const idx = Math.max(0, pilha.findIndex((l) => l.coluna.id === pilarId));
  const ini = Math.max(0, idx - 1);
  const lances = pilha.slice(ini, idx + 2);
  return { lances, alvo: idx - ini, numero: idx + 1, total: pilha.length };
}

/** Recorta uma polilinha (x, y = cota) à faixa `[lo, hi]` da cota; devolve os pedaços que sobram. */
export function recortarPorCota(pts: readonly Vec2[], lo: number, hi: number): Vec2[][] {
  const out: Vec2[][] = [];
  let atual: Vec2[] = [];
  const fecha = (): void => {
    if (atual.length >= 2) out.push(atual);
    atual = [];
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[i + 1]!;
    let t0 = 0;
    let t1 = 1;
    const dy = q.y - p.y;
    if (Math.abs(dy) < 1e-12) {
      if (p.y < lo || p.y > hi) {
        fecha();
        continue;
      }
    } else {
      const ta = (lo - p.y) / dy;
      const tb = (hi - p.y) / dy;
      t0 = Math.max(0, Math.min(ta, tb));
      t1 = Math.min(1, Math.max(ta, tb));
      if (t0 >= t1) {
        fecha();
        continue;
      }
    }
    const a = { x: p.x + (q.x - p.x) * t0, y: p.y + dy * t0 };
    const b = { x: p.x + (q.x - p.x) * t1, y: p.y + dy * t1 };
    const ult = atual[atual.length - 1];
    if (!ult || Math.hypot(ult.x - a.x, ult.y - a.y) > 1e-9) {
      fecha();
      atual.push(a);
    }
    atual.push(b);
    if (t1 < 1) fecha();
  }
  fecha();
  return out;
}
