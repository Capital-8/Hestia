import { pointInPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import { isComponent, isOpening, type Component, type Id, type Opening, type Project } from '@hestia/model';
import { resolverComponente } from '../componentes/instancia.ts';
import { levelFrames, openingGeometry } from '../resolve.ts';
import { notaPreventivo } from './notas.ts';
import type { AvisoPreventivo } from './tipos.ts';

/*
 * ABRIGO DE GÁS (0.3.0): o usuário coloca a central de botijões; o programa CONFERE o afastamento em planta às portas, janelas
 * e ralos contra as distâncias editáveis das notas. Códigos: `abrigo_gas_perto_porta`, `abrigo_gas_perto_janela` e
 * `abrigo_gas_perto_ralo` (valor = distância em mm, limite = nota em mm). Função pura; nunca lança.
 */

export const FAMILIA_ABRIGO_GAS = 'fam_inc_abrigo_gas';
const TOLERANCIA_MM = 1e-6;

const numero = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Abrigos de gás do nível. */
export function abrigosDeGasDoNivel(p: Project, nivelId: Id): Component[] {
  return Object.values(p.elements).filter((e): e is Component => isComponent(e) && e.levelId === nivelId && e.familyId === FAMILIA_ABRIGO_GAS);
}

/** Cantos do contorno em planta (m) do abrigo: retângulo L × P, girado e espelhado pela instância. */
function contornoDoAbrigo(p: Project, c: Component): Vec2[] {
  const env = resolverComponente(p, c).env;
  const l = numero(env.L) ?? numero(c.values?.L) ?? 0;
  const prof = numero(env.P) ?? numero(c.values?.P) ?? 0;
  const w = Math.max(0, l) / 1000;
  const d = Math.max(0, prof) / 1000;
  const cos = Math.cos(c.rotation);
  const sin = Math.sin(c.rotation);
  return [[0, 0], [w, 0], [w, d], [0, d]].map(([lx0, ly]) => {
    const lx = c.mirrored ? -(lx0 ?? 0) : (lx0 ?? 0);
    const y = ly ?? 0;
    return { x: c.x + lx * cos - y * sin, y: c.y + lx * sin + y * cos };
  });
}

function distanciaPontoSegmentoMm(q: Vec2, a: Vec2, b: Vec2): number {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const c2 = ex * ex + ey * ey;
  const t = c2 < 1e-18 ? 0 : Math.min(1, Math.max(0, ((q.x - a.x) * ex + (q.y - a.y) * ey) / c2));
  return Math.hypot(q.x - (a.x + ex * t), q.y - (a.y + ey * t)) * 1000;
}

function cruzam(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const orient = (u: Vec2, v: Vec2, w: Vec2): number => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < -1e-18 && o3 * o4 < -1e-18;
}

/** Distância (mm) entre dois segmentos em planta; zero quando se cruzam. */
function distanciaSegmentosMm(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (cruzam(a, b, c, d)) return 0;
  return Math.min(
    distanciaPontoSegmentoMm(a, c, d),
    distanciaPontoSegmentoMm(b, c, d),
    distanciaPontoSegmentoMm(c, a, b),
    distanciaPontoSegmentoMm(d, a, b),
  );
}

/** Distância (mm) de um ponto ao contorno retangular do abrigo; zero se o ponto está dentro. */
function distanciaPontoAbrigoMm(ponto: Vec2, cantos: readonly Vec2[]): number {
  if (cantos.length < 3) return Infinity;
  if (pointInPolygon(ponto, [cantos as Vec2[]] as Polygon)) return 0;
  let menor = Infinity;
  for (let i = 0; i < cantos.length; i++) {
    const a = cantos[i]!;
    const b = cantos[(i + 1) % cantos.length]!;
    menor = Math.min(menor, distanciaPontoSegmentoMm(ponto, a, b));
  }
  return menor;
}

/** Distância (mm) de um segmento (vão da abertura) ao contorno do abrigo; zero se cruzam ou se o vão está dentro. */
function distanciaSegmentoAbrigoMm(a: Vec2, b: Vec2, cantos: readonly Vec2[]): number {
  if (cantos.length < 3) return Infinity;
  if (pointInPolygon(a, [cantos as Vec2[]] as Polygon) || pointInPolygon(b, [cantos as Vec2[]] as Polygon)) return 0;
  let menor = Infinity;
  for (let i = 0; i < cantos.length; i++) {
    const c = cantos[i]!;
    const d = cantos[(i + 1) % cantos.length]!;
    menor = Math.min(menor, distanciaSegmentosMm(a, b, c, d));
  }
  return menor;
}

interface AberturaDoNivel {
  id: Id;
  kind: 'door' | 'window';
  centro: Vec2;
  u: Vec2;
  largura: number;
}

function aberturasDoNivel(p: Project, nivelId: Id): AberturaDoNivel[] {
  const out: AberturaDoNivel[] = [];
  try {
    const frames = new Map(levelFrames(p, nivelId).map((f) => [f.wall.id, f] as const));
    for (const o of Object.values(p.elements)) {
      if (!isOpening(o)) continue;
      const f = frames.get((o as Opening).hostId);
      if (!f) continue;
      const g = openingGeometry(p, o, f);
      out.push({ id: o.id, kind: g.kind, centro: g.center, u: g.u, largura: g.width });
    }
  } catch {
    return [];
  }
  return out;
}

const ehRalo = (c: Component): boolean => c.familyId.startsWith('fam_ralo') || /ralo/i.test(c.familyId);

/** Confere o afastamento dos abrigos de gás do nível a portas, janelas e ralos. Valores em mm; nunca lança. */
export function verificarAbrigoGas(p: Project, nivelId: Id): AvisoPreventivo[] {
  const out: AvisoPreventivo[] = [];
  try {
    const abrigos = abrigosDeGasDoNivel(p, nivelId);
    if (abrigos.length === 0) return out;
    const aberturas = aberturasDoNivel(p, nivelId);
    const ralos = Object.values(p.elements).filter((e): e is Component => isComponent(e) && e.levelId === nivelId && ehRalo(e));
    const limitePorta = notaPreventivo(p, 'incendio.gas.afastamentoPorta');
    const limiteJanela = notaPreventivo(p, 'incendio.gas.afastamentoJanela');
    const limiteRalo = notaPreventivo(p, 'incendio.gas.afastamentoRalo');
    for (const abrigo of abrigos) {
      const cantos = contornoDoAbrigo(p, abrigo);
      for (const a of aberturas) {
        const meio = a.largura / 2;
        const a1 = { x: a.centro.x - a.u.x * meio, y: a.centro.y - a.u.y * meio };
        const a2 = { x: a.centro.x + a.u.x * meio, y: a.centro.y + a.u.y * meio };
        const d = distanciaSegmentoAbrigoMm(a1, a2, cantos);
        const limite = a.kind === 'door' ? limitePorta : limiteJanela;
        if (d < limite - TOLERANCIA_MM) {
          out.push({
            codigo: a.kind === 'door' ? 'abrigo_gas_perto_porta' : 'abrigo_gas_perto_janela',
            nivelId,
            elementId: abrigo.id,
            valor: Math.round(d),
            limite,
          });
        }
      }
      for (const ralo of ralos) {
        const d = distanciaPontoAbrigoMm({ x: ralo.x, y: ralo.y }, cantos);
        if (d < limiteRalo - TOLERANCIA_MM) {
          out.push({ codigo: 'abrigo_gas_perto_ralo', nivelId, elementId: abrigo.id, valor: Math.round(d), limite: limiteRalo });
        }
      }
    }
  } catch {
    return out;
  }
  return out;
}
