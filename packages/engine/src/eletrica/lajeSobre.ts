import { isOpening, isSlab, isWall, levelElevation, slabRiseAt, type Id, type Project, type Slab } from '@hestia/model';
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

export type ForaDaConstrucao = 'acima_da_laje' | 'fora_da_parede' | 'atravessa_vao';

const PASSO_M = 0.05;
/** Perto das pontas (dentro da caixa, do quadro ou do aparelho) o trecho não precisa estar na parede. */
const PONTA_M = 0.25;

interface Macica { m: ModeloParede; z0: number; z1: number; vaos: { s: number; meia: number; z0: number; z1: number }[] }

const paredesPorProjeto = new WeakMap<Project, Macica[]>();

/** Paredes de todos os pavimentos com a faixa de cota e os vãos de porta e janela. */
export function paredesComVaos(p: Project): Macica[] {
  let out = paredesPorProjeto.get(p);
  if (out) return out;
  const vaos = new Map<Id, Macica['vaos']>();
  for (const o of Object.values(p.elements)) {
    if (!isOpening(o)) continue;
    const w = p.elements[o.hostId];
    if (!isWall(w)) continue;
    const t = p.openingTypes[o.typeId];
    const z0 = levelElevation(p, w.levelId) + (o.sillOverride ?? t?.sill ?? 0);
    const lista = vaos.get(w.id) ?? [];
    lista.push({ s: o.offset, meia: (t?.width ?? 0.8) / 2, z0, z1: z0 + (o.heightOverride ?? t?.height ?? 2.1) });
    vaos.set(w.id, lista);
  }
  out = [];
  for (const w of Object.values(p.elements)) {
    if (!isWall(w)) continue;
    const m = modeloDaParede(p, w);
    if (!m) continue;
    const z0 = levelElevation(p, w.levelId) + (w.baseOffset ?? 0);
    const z1 = w.topLevelId ? levelElevation(p, w.topLevelId) + (w.topOffset ?? 0) : z0 + (w.height ?? p.defaults.wallHeight);
    out.push({ m, z0, z1, vaos: vaos.get(w.id) ?? [] });
  }
  paredesPorProjeto.set(p, out);
  return out;
}

/** Folga (m) acima do topo da parede: a laje que apoia nela. */
const SOBRE_A_PAREDE_M = 0.4;

/**
 * Confere um traçado (pontos no sistema local do pavimento, z sem a cota do nível) de raio `raio`: nada passa do topo da estrutura
 * da laje (salvo a prumada que sobe por dentro de parede até uma laje mais alta), abaixo dela o trecho corre em parede ou no piso,
 * no teto sem laje (furo, claraboia) só em parede, e nunca atravessa porta ou janela. Sem laje sobre o pavimento não há o que
 * exigir. `null` = tudo dentro.
 */
export function conferirDentroDaConstrucao(p: Project, levelId: Id, trechos: readonly { a: V3 | readonly number[]; b: V3 | readonly number[] }[], raio: number): ForaDaConstrucao | null {
  if (trechos.length === 0) return null;
  const elev = levelElevation(p, levelId);
  const teto = Math.min(...lajesEstruturais(p).filter((f) => f.fundo >= elev + ALTURA_MINIMA_DO_TETO_M).map((f) => f.fundo));
  if (!Number.isFinite(teto)) return null;
  const paredes = paredesComVaos(p);
  const pontas = [trechos[0]!.a, trechos[trechos.length - 1]!.b];
  for (const { a, b } of trechos) {
    const l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    const aPrumo = Math.abs(b[2]! - a[2]!) > 0.7 * l;
    const n = Math.max(1, Math.ceil(l / PASSO_M));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = a[0]! + (b[0]! - a[0]!) * t;
      const y = a[1]! + (b[1]! - a[1]!) * t;
      const z = a[2]! + (b[2]! - a[2]!) * t;
      const za = elev + z;
      let naParede = false;
      for (const w of paredes) {
        if (za < w.z0 - 0.15 || za > w.z1 + SOBRE_A_PAREDE_M || !dentroDoCorpo(w.m, { x, y }, 1e-3)) continue;
        const s = w.m.proj({ x, y }).t;
        if (w.vaos.some((v) => Math.abs(s - v.s) < v.meia - 0.01 && za > v.z0 - 0.01 && za < v.z1 + 0.01)) return 'atravessa_vao';
        naParede = true;
      }
      const naPonta = pontas.some((q) => Math.hypot(x - q[0]!, y - q[1]!, z - q[2]!) < PONTA_M);
      // Embutido no contrapiso.
      if (z + raio <= 0) continue;
      const laje = lajeAcima(p, { x, y }, elev + ALTURA_MINIMA_DO_TETO_M);
      if (!laje) {
        if (za >= teto - 0.3 && !naParede && !naPonta) return 'fora_da_parede';
        continue;
      }
      if (za + raio > laje.estruturaTopo + 1e-3) {
        const emCima = lajesEstruturais(p).filter((f) => f.estruturaTopo >= za + raio - 1e-3 && pontoNaLaje(f.slab, { x, y }));
        // Na parede do pavimento de cima (inteiro acima do piso dele) ou numa prumada por dentro de parede, havendo laje mais alta.
        if (emCima.some((f) => za >= f.fundo - 1e-3) || (naParede && emCima.length > 0 && (aPrumo || za - raio >= laje.topo))) continue;
        return 'acima_da_laje';
      }
      if (za >= laje.fundo - 1e-3 || naPonta) continue;
      if (!naParede) return 'fora_da_parede';
    }
  }
  return null;
}
