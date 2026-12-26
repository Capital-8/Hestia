import type { MultiPolygon, Vec2 } from '@hestia/geom';
import { plantasAssentadas, planoDaSecao, segmentosDoCorte, type SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { obterEspecieVegetacao, type SimboloPlanta2d } from '../vegetacao/catalogo.ts';
import { colocarEmVista } from '../vegetacao/desenho2d/colocar.ts';
import { ESCALA_DO_NIVEL_REDUZIDO, temDesenho } from '../vegetacao/desenho2d/dados.ts';
import { itemDaCena, ocultarEmOrdem, type ItemDaCena } from '../vegetacao/desenho2d/ocultar.ts';
import type { Oclusor } from '../vegetacao/desenho2d/recorte.ts';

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
  /**
   * Só nas espécies com desenho tirado do modelo 3D: o fundo opaco (um multipolígono por anel) e a cena para esconder o
   * que está atrás. Nelas `aneis` é vazio e `tracos` já vem sem o que outras plantas e a construção da frente cobrem.
   */
  fundo?: MultiPolygon[];
  internas?: Vec2[][];
  cena?: ItemDaCena;
}

/** Parte da construção vista na vista, com a distância ao plano de corte (0 = cortada). */
export interface PredioNaVista {
  depth: number;
  oclusor: Oclusor;
}

export interface OpcoesDaSilhueta {
  predios?: readonly PredioNaVista[];
  /** Denominador da escala da vista. */
  escala?: number;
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
    case 'araucaria': {
      const meia = Math.min(r * 0.09, Math.max(0.04, r * 0.07));
      const em = (dx: number, z: number): Vec2 => ({ x: t + r * dx, y: base + h * z });
      return {
        aneis: [
          [em(0, 0.68), em(0.55, 0.72), em(1, 0.86), em(0.75, 0.9), em(0.45, 0.98), em(0, 1), em(-0.45, 0.98), em(-0.75, 0.9), em(-1, 0.86), em(-0.55, 0.72)],
          retangulo(t, base, base + h * 0.9, meia),
        ],
        tracos: [-1, 1].flatMap((s) => [[em(0, 0.63), em(0.6 * s, 0.66), em(0.9 * s, 0.8)], [em(0, 0.78), em(0.5 * s, 0.8), em(0.7 * s, 0.9)]]),
      };
    }
    case 'conifera': {
      const meia = Math.min(r * 0.12, Math.max(0.03, r * 0.08));
      const em = (dx: number, z: number): Vec2 => ({ x: t + r * dx, y: base + h * z });
      const direita = [em(1, 0.1), em(0.55, 0.3), em(0.75, 0.33), em(0.38, 0.55), em(0.54, 0.58), em(0.2, 0.78), em(0.3, 0.8)];
      const esquerda = direita.map((q) => ({ x: 2 * t - q.x, y: q.y })).reverse();
      return { aneis: [[...direita, em(0, 1), ...esquerda], retangulo(t, base, base + h * 0.1, meia)], tracos: [] };
    }
    case 'coluna':
      return { aneis: [elipse(t, base + h * 0.52, r, h * 0.48), retangulo(t, base, base + h * 0.04, Math.max(0.03, r * 0.15))], tracos: [] };
    case 'pendente': {
      const meia = Math.min(r * 0.12, Math.max(0.03, r * 0.08));
      const em = (dx: number, z: number): Vec2 => ({ x: t + r * dx, y: base + h * z });
      const cupula = Array.from({ length: 17 }, (_, i) => {
        const a = Math.PI - (i / 16) * Math.PI;
        return em(Math.cos(a), 0.66 + 0.34 * Math.sin(a));
      });
      return {
        aneis: [[...cupula, em(0.86, 0.22), em(0.55, 0.4), em(0.25, 0.3), em(0, 0.46), em(-0.25, 0.3), em(-0.55, 0.4), em(-0.86, 0.22)], retangulo(t, base, base + h * 0.5, meia)],
        tracos: [-0.7, -0.35, 0.35, 0.7].map((d) => [em(d, 0.8), em(d * 1.1, 0.34)]),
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

/** Acima disto numa mesma vista de corte ou fachada, o nível reduzido. */
const PLANTAS_NA_VISTA_NO_NIVEL_CHEIO = 150;

/** Plantas visíveis na vista de corte/elevação, já projetadas em `(t, z)` e com a silhueta de cada espécie. */
export function silhuetasPlantaNoCorte(p: Project, s: SectionResult, hidden?: ReadonlySet<Id>, opcoes: OpcoesDaSilhueta = {}): SilhuetaPlantaCorte[] {
  const plano = planoDaSecao(s);
  if (!plano) return [];
  const ocultos = hidden ?? new Set<Id>();
  const out: SilhuetaPlantaCorte[] = [];
  const assentadas = plantasAssentadas(p, ocultos);
  const reduzido = (opcoes.escala ?? 100) >= ESCALA_DO_NIVEL_REDUZIDO || assentadas.filter((q) => temDesenho(q.especieId)).length > PLANTAS_NA_VISTA_NO_NIVEL_CHEIO;
  const geometrias = new Map<SilhuetaPlantaCorte, ReturnType<typeof colocarEmVista>>();
  const origens = new Map<SilhuetaPlantaCorte, (typeof assentadas)[number]>();
  for (const seg of segmentosDoCorte(plano)) {
    const dx = seg.line.b.x - seg.line.a.x;
    const dy = seg.line.b.y - seg.line.a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const d = { x: dx / len, y: dy / len };
    const n = { x: -d.y, y: d.x };
    for (const q of assentadas) {
      const donoId = q.origem === 'espalhamento' ? q.id.split('#')[0]! : q.id;
      if (ocultos.has(q.id) || ocultos.has(donoId)) continue;
      const rx = Math.max(0.02, q.copa / 2);
      const relX = q.at.x - seg.line.a.x;
      const relY = q.at.y - seg.line.a.y;
      const t = relX * d.x + relY * d.y;
      const depth = relX * n.x + relY * n.y;
      if (t < -rx || t > len + rx) continue;
      if (depth < -rx || depth > seg.line.depth + rx) continue;
      const sp = obterEspecieVegetacao(q.especieId);
      const novo = temDesenho(q.especieId) ? colocarEmVista(q, seg.offset + t, q.z, Math.atan2(n.y, n.x), reduzido) : null;
      const g = novo ? { aneis: [], tracos: [] } : silhuetaPlantaGeom(sp.simbolo2d, seg.offset + t, q.z, q.altura, q.copa);
      const item: SilhuetaPlantaCorte = { id: q.id, donoId, origem: q.origem, especieId: q.especieId, cor: sp.corSimbolo2d, altura: q.altura, copa: q.copa, base: q.z, t: seg.offset + t, depth, ...g };
      if (novo) {
        geometrias.set(item, novo);
        origens.set(item, q);
      }
      out.push(item);
    }
  }
  // Do mais longe ao mais perto, para o que está na frente ficar por cima.
  out.sort((a, b) => b.depth - a.depth || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || a.t - b.t);
  const novas = out.filter((v) => geometrias.has(v));
  const cenas = novas.map((v): ItemDaCena => itemDaCena(origens.get(v)!, geometrias.get(v)!, (opcoes.predios ?? []).filter((b) => b.depth < v.depth).map((b) => b.oclusor)));
  ocultarEmOrdem(cenas).forEach((visivel, i) => {
    const v = novas[i]!;
    v.tracos = visivel.linhas;
    v.internas = visivel.internas;
    v.fundo = visivel.fundo;
    v.cena = cenas[i]!;
  });
  return out;
}
