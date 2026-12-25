import { isSlab, levelElevation, slabRiseAt, wallsOnLevel, type Id, type Project, type Slab } from '@hestia/model';
import { pointInRing, type Vec2 } from '@hestia/geom';
import { dentroDoCorpo, modeloDaParede, type ModeloParede, type V3 } from './rotaPorTuboBase.ts';

/*
 * A laje de concreto acima de um ponto e a conferência "o eletroduto está dentro da construção": nada passa do topo da estrutura da
 * laje e, abaixo da face inferior dela, o trecho corre por dentro de uma parede. Só conta laje com camada estrutural (vidro e
 * fechamentos não). Funções puras; cotas em metros, absolutas salvo onde indicado.
 */

export interface LajeAcima {
  lajeId: Id;
  /** Face inferior acabada. */
  fundo: number;
  /** Face superior acabada. */
  topo: number;
  /** Faixa da(s) camada(s) estrutural(is). */
  estruturaFundo: number;
  estruturaTopo: number;
}

/** Altura mínima (m) acima do piso do pavimento para uma laje contar como o teto dele. */
export const ALTURA_MINIMA_DO_TETO_M = 1.8;

interface Faixa { slab: Slab; fundo: number; topo: number; estruturaFundo: number; estruturaTopo: number }

const faixasPorProjeto = new WeakMap<Project, Faixa[]>();

/** Lajes estruturais do projeto com as cotas (na origem da inclinação). */
export function lajesEstruturais(p: Project): Faixa[] {
  let out = faixasPorProjeto.get(p);
  if (out) return out;
  out = [];
  for (const e of Object.values(p.elements)) {
    if (!isSlab(e)) continue;
    const tipo = p.slabTypes[e.typeId];
    if (!tipo || !tipo.layers.some((l) => l.function === 'structure')) continue;
    const topo = levelElevation(p, e.levelId) + e.heightOffset;
    let z = topo;
    let estruturaTopo = -Infinity;
    let estruturaFundo = Infinity;
    for (const l of tipo.layers) {
      if (l.function === 'structure') {
        estruturaTopo = Math.max(estruturaTopo, z);
        estruturaFundo = Math.min(estruturaFundo, z - l.thickness);
      }
      z -= l.thickness;
    }
    out.push({ slab: e, fundo: z, topo, estruturaFundo, estruturaTopo });
  }
  faixasPorProjeto.set(p, out);
  return out;
}

export function pontoNaLaje(slab: Pick<Slab, 'boundary' | 'holes'>, q: Vec2): boolean {
  return pointInRing(q, slab.boundary) && !slab.holes.some((h) => pointInRing(q, h));
}

/** A laje estrutural mais baixa sobre `q` com face inferior em `zMin` ou acima; `null` = céu aberto (ou só vidro). */
export function lajeAcima(p: Project, q: Vec2, zMin: number): LajeAcima | null {
  let melhor: LajeAcima | null = null;
  for (const f of lajesEstruturais(p)) {
    const subida = f.slab.slope ? slabRiseAt(f.slab.slope, q) : 0;
    if (f.fundo + subida < zMin - 1e-6 || !pontoNaLaje(f.slab, q)) continue;
    if (!melhor || f.fundo + subida < melhor.fundo) {
      melhor = { lajeId: f.slab.id, fundo: f.fundo + subida, topo: f.topo + subida, estruturaFundo: f.estruturaFundo + subida, estruturaTopo: f.estruturaTopo + subida };
    }
  }
  return melhor;
}

export type ForaDaConstrucao = 'acima_da_laje' | 'fora_da_parede';

const PASSO_M = 0.05;
/** Perto das pontas (dentro da caixa ou do quadro) o trecho não precisa estar na parede. */
const PONTA_M = 0.2;

/**
 * Confere um traçado (pontos no sistema local do pavimento, z sem a cota do nível) de raio `raio`. Sem laje acima de um ponto não há
 * o que exigir dele. `null` = tudo dentro.
 */
export function conferirDentroDaConstrucao(p: Project, levelId: Id, trechos: readonly { a: V3 | readonly number[]; b: V3 | readonly number[] }[], raio: number): ForaDaConstrucao | null {
  if (trechos.length === 0) return null;
  const elev = levelElevation(p, levelId);
  const paredes = wallsOnLevel(p, levelId).map((w) => modeloDaParede(p, w)).filter((m): m is ModeloParede => m !== null);
  const pontas = [trechos[0]!.a, trechos[trechos.length - 1]!.b];
  for (const { a, b } of trechos) {
    const l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    const n = Math.max(1, Math.ceil(l / PASSO_M));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = a[0]! + (b[0]! - a[0]!) * t;
      const y = a[1]! + (b[1]! - a[1]!) * t;
      const z = a[2]! + (b[2]! - a[2]!) * t;
      const laje = lajeAcima(p, { x, y }, elev + ALTURA_MINIMA_DO_TETO_M);
      if (!laje) continue;
      if (elev + z + raio > laje.estruturaTopo + 1e-3) return 'acima_da_laje';
      if (elev + z >= laje.fundo - 1e-3) continue;
      if (pontas.some((q) => Math.hypot(x - q[0]!, y - q[1]!, z - q[2]!) < PONTA_M)) continue;
      if (!paredes.some((m) => dentroDoCorpo(m, { x, y }, 1e-3))) return 'fora_da_parede';
    }
  }
  return null;
}
