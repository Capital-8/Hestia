import type { Vec2 } from '@hestia/geom';
import { plantasAssentadas, planoDaSecao, type SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { obterEspecieVegetacao, type SimboloPlanta2d } from '../vegetacao/catalogo.ts';

/**
 * Silhueta da planta no corte e na elevação: geometria simplificada em coordenadas `(t, z)` do plano da vista, com a
 * altura real (do pé ao topo) e o diâmetro real da copa. A mesma geometria vai para a tela/prancha (docs do render) e
 * para o DXF do corte (o app lê esta função), como o terreno e os componentes.
 */
export interface SilhuetaPlantaCorte {
  id: string;
  /** Dono para Hide in View: o id da planta ou o id do espalhamento que a gerou. */
  donoId: Id;
  origem: 'planta' | 'espalhamento';
  especieId: string;
  cor: string;
  altura: number;
  copa: number;
  base: number;
  /** Posição ao longo da linha de corte (m). */
  t: number;
  /** Distância ao plano de corte (m): a ordem de pintura é do mais longe ao mais perto. */
  depth: number;
  /** Anéis fechados em `(t, z)`: copa e tronco simplificados. */
  aneis: Vec2[][];
  /** Traços abertos em `(t, z)`. */
  tracos: Vec2[][];
}

function elipse(cx: number, cy: number, rx: number, ry: number, n = 32): Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const th = (i / n) * Math.PI * 2;
    return { x: cx + Math.cos(th) * rx, y: cy + Math.sin(th) * ry };
  });
}

function retangulo(cx: number, y0: number, y1: number, meia: number): Vec2[] {
  return [
    { x: cx - meia, y: y0 },
    { x: cx + meia, y: y0 },
    { x: cx + meia, y: y1 },
    { x: cx - meia, y: y1 },
  ];
}

/**
 * Geometria da silhueta por tipo de símbolo da espécie. A caixa é exata: `y` de `base` a `base + altura` e `x` de
 * `t - copa / 2` a `t + copa / 2`, sem inflar o diâmetro nem a altura.
 */
export function silhuetaPlantaGeom(simbolo: SimboloPlanta2d, t: number, base: number, altura: number, copa: number): { aneis: Vec2[][]; tracos: Vec2[][] } {
  const h = Math.max(0.05, altura);
  const r = Math.max(0.02, copa / 2);
  switch (simbolo) {
    case 'palmeira': {
      const meia = Math.min(r * 0.12, Math.max(0.03, r * 0.08));
      const troncoAte = base + h * 0.82;
      return {
        aneis: [elipse(t, base + h * 0.82, r, h * 0.18), retangulo(t, base, troncoAte, meia)],
        tracos: [[{ x: t - r * 0.85, y: base + h * 0.84 }, { x: t, y: base + h * 0.70 }, { x: t + r * 0.85, y: base + h * 0.84 }]],
      };
    }
    case 'arbusto':
    case 'forracao':
    case 'vaso':
      return { aneis: [elipse(t, base + h / 2, r, h / 2)], tracos: [] };
    case 'copa_irregular':
    default: {
      const meia = Math.min(r * 0.12, Math.max(0.03, r * 0.08));
      const centroCopa = base + h * 0.66;
      return {
        aneis: [elipse(t, centroCopa, r, h * 0.34), retangulo(t, base, centroCopa, meia)],
        tracos: [],
      };
    }
  }
}

/** Plantas visíveis na vista de corte/elevação, já projetadas em `(t, z)` e com a silhueta de cada espécie. */
export function silhuetasPlantaNoCorte(p: Project, s: SectionResult, hidden?: ReadonlySet<Id>): SilhuetaPlantaCorte[] {
  const plano = planoDaSecao(s);
  if (!plano) return [];
  const dx = plano.b.x - plano.a.x;
  const dy = plano.b.y - plano.a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return [];
  const d = { x: dx / len, y: dy / len };
  const n = { x: -d.y, y: d.x };
  const ocultos = hidden ?? new Set<Id>();
  const out: SilhuetaPlantaCorte[] = [];
  for (const q of plantasAssentadas(p, ocultos)) {
    const donoId = q.origem === 'espalhamento' ? q.id.split('#')[0]! : q.id;
    if (ocultos.has(q.id) || ocultos.has(donoId)) continue;
    const rx = Math.max(0.02, q.copa / 2);
    const relX = q.at.x - plano.a.x;
    const relY = q.at.y - plano.a.y;
    const t = relX * d.x + relY * d.y;
    const depth = relX * n.x + relY * n.y;
    if (t < -rx || t > len + rx) continue;
    if (depth < -rx || depth > plano.depth + rx) continue;
    const sp = obterEspecieVegetacao(q.especieId);
    const g = silhuetaPlantaGeom(sp.simbolo2d, t, q.z, q.altura, q.copa);
    out.push({ id: q.id, donoId, origem: q.origem, especieId: q.especieId, cor: sp.corSimbolo2d, altura: q.altura, copa: q.copa, base: q.z, t, depth, ...g });
  }
  // Do mais longe ao mais perto, para o que está na frente ficar por cima.
  out.sort((a, b) => b.depth - a.depth || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}
