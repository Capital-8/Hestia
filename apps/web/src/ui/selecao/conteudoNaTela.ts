import { contornoDoElemento } from '@hestia/tools';
import { isColumn, isComponent, isWall, type Id, type Project } from '@hestia/model';
import type { Caixa } from './BarraSelecao.tsx';
import type { Projetor } from './projecao.ts';

/** Passo (px) das amostras ao longo dos contornos e teto delas. */
const PASSO = 16;
const TETO = 1500;

/** Pontos dos contornos desenhados à volta (paredes, pilares, peças): a barra procura um lugar que não os cubra. */
export function conteudoNaTela(projetor: Projetor, p: Project, levelId: Id, selecao: readonly Id[], tela: { w: number; h: number }): Caixa[] {
  const fora = new Set(selecao);
  const out: Caixa[] = [];
  for (const e of Object.values(p.elements)) {
    if (fora.has(e.id) || !(isWall(e) || isColumn(e) || isComponent(e)) || e.levelId !== levelId) continue;
    for (const c of contornoDoElemento(p, e.id)) {
      for (let i = 0; i < c.ring.length && out.length < TETO; i++) {
        const a = projetor.tela(c.ring[i]!, c.z0);
        const b = projetor.tela(c.ring[(i + 1) % c.ring.length]!, c.z0);
        if (!a || !b || Math.max(a.x, b.x) < 0 || Math.max(a.y, b.y) < 0 || Math.min(a.x, b.x) > tela.w || Math.min(a.y, b.y) > tela.h) continue;
        const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / PASSO) || 1;
        for (let k = 0; k <= n && out.length < TETO; k++) {
          const x = a.x + ((b.x - a.x) * k) / n;
          const y = a.y + ((b.y - a.y) * k) / n;
          if (x >= 0 && y >= 0 && x <= tela.w && y <= tela.h) out.push({ x0: x - 2, y0: y - 2, x1: x + 2, y1: y + 2 });
        }
      }
    }
  }
  return out;
}
