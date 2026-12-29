import type { Component, Familia, Id, Project } from '@hestia/model';
import { isComponent, levelElevation, matrizDoComponente } from '@hestia/model';
import { resolverComponente, type CorpoResolvido, type ResolvedWall } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';

/*
 * Vãos declarativos de componentes hospedados (`vazioHospedeiro`, ex.: quadro de distribuição e caixas de embutir).
 * O corpo existe na resolução da família em mm/coordenadas locais; aqui ele vira um prisma retangular no mundo
 * (retângulo em planta + faixa de cota) para o 3D abrir o vão na parede hóspede sem alterar a malha do componente.
 */

export interface VazioComponenteParede {
  componenteId: Id;
  corpoId: string;
  /** Parede hóspede do vínculo, quando existe (evita comparar o vão com outras paredes). */
  hospedeiroId?: Id;
  /** Retângulo em planta no mundo (m), cantos em ordem anti-horária. */
  plano: readonly Vec2[];
  /** Faixa vertical no mundo (m, cota absoluta). */
  z0: number;
  z1: number;
}

const FAMILIA_TEM_VAZIO = new WeakMap<Familia, boolean>();
function familiaTemVazioHospedeiro(familia: Familia | undefined): boolean {
  if (!familia) return false;
  const guardado = FAMILIA_TEM_VAZIO.get(familia);
  if (guardado !== undefined) return guardado;
  const tem = (familia.corpos ?? []).some((c) => c.vazioHospedeiro === true);
  FAMILIA_TEM_VAZIO.set(familia, tem);
  return tem;
}

type CaixaLocal = { min: [number, number, number]; max: [number, number, number] };

/** Caixa envolvente (m) do corpo de extrusão no sistema local da família, já com origem e rotação do quadro. */
function caixaLocalDoCorpo(corpo: CorpoResolvido): CaixaLocal | null {
  const forma = corpo.forma;
  if (forma.tipo !== 'extrusao') return null;
  const externo = forma.perfil.externo;
  if (externo.length < 6 || !(forma.comprimento > 0)) return null;
  const r = corpo.rotacao;
  const o = corpo.origem;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const comprimento = forma.comprimento;
  for (let i = 0; i + 1 < externo.length; i += 2) {
    const u = externo[i]!;
    const v = externo[i + 1]!;
    for (const w of [0, comprimento]) {
      const x = r[0]! * u + r[1]! * v + r[2]! * w + o[0]!;
      const y = r[3]! * u + r[4]! * v + r[5]! * w + o[1]!;
      const z = r[6]! * u + r[7]! * v + r[8]! * w + o[2]!;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
    }
  }
  return Number.isFinite(min[0]) && Number.isFinite(max[0]) ? { min, max } : null;
}

function areaAssinada(pts: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function vaziosDoComponente(p: Project, c: Component): VazioComponenteParede[] {
  const res = resolverComponente(p, c);
  const corpos = (res.corpos ?? []).filter((q) => q.vazioHospedeiro === true);
  if (corpos.length === 0) return [];
  const m = matrizDoComponente({ ...c, z: levelElevation(p, c.levelId) + c.z });
  const g = (i: number): number => m[i] ?? 0;
  const mundo = (x: number, y: number, z: number): [number, number, number] => [
    g(0) * x + g(4) * y + g(8) * z + g(12),
    g(1) * x + g(5) * y + g(9) * z + g(13),
    g(2) * x + g(6) * y + g(10) * z + g(14),
  ];
  const hospedeiro = (c as { hospedeiro?: { tipo?: string; id?: Id } }).hospedeiro;
  const hospedeiroId = hospedeiro?.tipo === 'parede' ? hospedeiro.id : undefined;
  const out: VazioComponenteParede[] = [];
  for (const corpo of corpos) {
    const caixa = caixaLocalDoCorpo(corpo);
    if (!caixa) continue;
    const { min, max } = caixa;
    const zMid = (min[2] + max[2]) / 2;
    const cantosLocal: Array<[number, number]> = [
      [min[0], min[1]],
      [max[0], min[1]],
      [max[0], max[1]],
      [min[0], max[1]],
    ];
    const plano = cantosLocal.map(([x, y]) => {
      const w = mundo(x, y, zMid);
      return { x: w[0], y: w[1] };
    });
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          const w = mundo(x, y, z);
          if (w[2] < z0) z0 = w[2];
          if (w[2] > z1) z1 = w[2];
        }
      }
    }
    if (!(z1 > z0 + 1e-9) || Math.abs(areaAssinada(plano)) < 1e-9) continue;
    if (areaAssinada(plano) < 0) plano.reverse();
    out.push({
      componenteId: c.id,
      corpoId: corpo.id,
      ...(hospedeiroId !== undefined ? { hospedeiroId } : {}),
      plano,
      z0,
      z1,
    });
  }
  return out;
}

interface CacheVazios {
  elementos: Project['elements'];
  porNivel: Map<Id, VazioComponenteParede[]>;
}

const CACHE = new WeakMap<Project, CacheVazios>();

/** Vãos de componentes hospedados que abrem a parede no nível dado (m, mundo). Cache pelo projeto/elementos. */
export function vaziosDeComponentesNoNivel(p: Project, levelId: Id): VazioComponenteParede[] {
  let cache = CACHE.get(p);
  if (!cache || cache.elementos !== p.elements) {
    cache = { elementos: p.elements, porNivel: new Map() };
    CACHE.set(p, cache);
  }
  const guardado = cache.porNivel.get(levelId);
  if (guardado) return guardado;
  const out: VazioComponenteParede[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || e.levelId !== levelId) continue;
    const familia = p.componentFamilies?.[e.familyId];
    if (!familiaTemVazioHospedeiro(familia)) continue;
    out.push(...vaziosDoComponente(p, e));
  }
  cache.porNivel.set(levelId, out);
  return out;
}

function caixaDaParede(rw: ResolvedWall): { minX: number; maxX: number; minY: number; maxY: number } | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const l of rw.layers) {
    for (const b of l.bands) {
      for (const poly of b.poly) {
        for (const ring of poly) {
          for (const q of ring) {
            if (q.x < minX) minX = q.x;
            if (q.x > maxX) maxX = q.x;
            if (q.y < minY) minY = q.y;
            if (q.y > maxY) maxY = q.y;
          }
        }
      }
    }
  }
  return Number.isFinite(minX) && Number.isFinite(maxX) ? { minX, maxX, minY, maxY } : null;
}

/** Vãos do nível que pertencem à parede (pelo vínculo do hóspede ou, na falta dele, por sobreposição em planta). */
export function vaziosDaParede(rw: ResolvedWall, vazios: readonly VazioComponenteParede[]): VazioComponenteParede[] {
  if (vazios.length === 0) return [];
  const porHospedeiro = vazios.filter((v) => v.hospedeiroId === rw.wallId);
  if (porHospedeiro.length > 0) return porHospedeiro;
  const caixa = caixaDaParede(rw);
  if (!caixa) return [];
  const folga = 1e-4;
  return vazios.filter((v) => {
    let vMinX = Infinity;
    let vMaxX = -Infinity;
    let vMinY = Infinity;
    let vMaxY = -Infinity;
    for (const q of v.plano) {
      if (q.x < vMinX) vMinX = q.x;
      if (q.x > vMaxX) vMaxX = q.x;
      if (q.y < vMinY) vMinY = q.y;
      if (q.y > vMaxY) vMaxY = q.y;
    }
    return vMaxX >= caixa.minX - folga && vMinX <= caixa.maxX + folga && vMaxY >= caixa.minY - folga && vMinY <= caixa.maxY + folga;
  });
}
