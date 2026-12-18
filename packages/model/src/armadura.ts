/**
 * Modelo de armadura paramétrica (barras de aço) para elementos estruturais nativos.
 *
 * Puro e determinístico: não usa engine/THREE/Rust, não altera o projeto e devolve coordenadas de mundo em metros
 * (X, Y em planta; Z para cima). As regras vivem no TIPO do elemento (`ColumnType.armadura`, `BeamType.armadura`,
 * `FootingType.armadura`, `WallType.armadura`, `SlabType.armadura`, `FloorType.armadura`) e descrevem papel, direção,
 * face, bitola, espaçamento/quantidade, recobrimento, material e zonas.
 *
 * A geração é SIMPLIFICADA (sem detalhamento de ancoragem/ganchos, dobramento normativo, cobrimento de normas ou IFC):
 * serve para quantitativos e pré-visualização. Ver `docs/plugins/19-estrutura-armaduras.md`.
 */
import {
  arcPointAt,
  arcSample,
  arcTangentAt,
  boxOf,
  dist,
  pointInPolygon,
  type Arc,
  type Vec2,
} from '@hestia/geom';
import { beamArc, beamElevationSpan, beamJustifyOffsets, beamLength, type Beam, type BeamType } from './beam.ts';
import { columnElevationSpan, type Column, type ColumnType } from './column.ts';
import { floorTypeThickness } from './floor.ts';
import { footingElevationSpan, footingPolygon, type Footing, type FootingType } from './footing.ts';
import {
  levelElevation,
  openingHeight,
  openingSill,
  openingType,
  openingsOfWall,
  wallArc,
  wallBaseElevation,
  wallHeight,
  wallLength,
} from './queries.ts';
import { slabRiseAt, slabTypeThickness } from './slab.ts';
import {
  isBeam,
  isColumn,
  isFloor,
  isSlab,
  isWall,
  type Element,
  type Floor,
  type FloorType,
  type Project,
  type Slab,
  type SlabType,
  type Wall,
  type WallType,
} from './types.ts';
import { wallThicknessOf } from './wallType.ts';

export type ArmaduraPapel = 'longitudinal' | 'estribo' | 'malha' | 'borda' | 'abertura' | 'conector' | 'arranque' | 'pele';
export type ArmaduraDirecao = 'axial' | 'transversal' | 'vertical' | 'horizontal' | 'x' | 'y' | 'normal';
export type ArmaduraFace = 'A' | 'B' | 'ambas' | 'inferior' | 'superior' | 'faces';

/** Trecho ao longo do elemento (m) com espaçamento/quantidade próprios, sobrepondo a regra-mãe. */
export interface ArmaduraZona {
  de?: number;
  ate?: number;
  espacamentoCm?: number;
  quantidade?: number;
}

/** Regra paramétrica de armadura de um tipo estrutural. */
export interface ArmaduraDef {
  id?: string;
  papel: ArmaduraPapel;
  direcao?: ArmaduraDirecao;
  face?: ArmaduraFace;
  bitolaMm: number;
  espacamentoCm?: number;
  quantidade?: number;
  recobrimentoMm?: number;
  material?: string;
  zonas?: ArmaduraZona[];
  observacao?: string;
}

export const ARMADURA_LIMITS = {
  /** Máximo de regras por tipo. */
  maxRegras: 32,
  /** Máximo de zonas por regra. */
  maxZonas: 20,
  bitolaMinMm: 4,
  bitolaMaxMm: 40,
  espacamentoMinCm: 5,
  espacamentoMaxCm: 50,
  recobrimentoMinMm: 10,
  recobrimentoMaxMm: 100,
  quantidadeMax: 1000,
  /** Teto de barras geradas por elemento (proteção contra regras patológicas). */
  maxBarrasPorRegra: 5000,
  densidadeAcoKgM3: 7850,
} as const;

export const ARMADURA_PADROES = {
  recobrimentoMm: 25,
  material: 'CA-50',
} as const;

const PAPEIS: readonly ArmaduraPapel[] = ['longitudinal', 'estribo', 'malha', 'borda', 'abertura', 'conector', 'arranque', 'pele'];
const DIRECOES: readonly ArmaduraDirecao[] = ['axial', 'transversal', 'vertical', 'horizontal', 'x', 'y', 'normal'];
const FACES: readonly ArmaduraFace[] = ['A', 'B', 'ambas', 'inferior', 'superior', 'faces'];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const inSet = <T extends string>(v: unknown, set: readonly T[]): v is T => typeof v === 'string' && (set as readonly string[]).includes(v);
const msg = (contexto: string, texto: string): string => `${contexto}: ${texto}`;

/** Valida uma lista de regras de armadura. Devolve mensagens legíveis (vazio = válido). Nunca lança. */
export function validarArmadura(lista: unknown, contexto = 'armadura'): string[] {
  const issues: string[] = [];
  if (lista === undefined || lista === null) return issues;
  if (!Array.isArray(lista)) return [msg(contexto, 'deve ser uma lista de regras.')];
  if (lista.length > ARMADURA_LIMITS.maxRegras) {
    issues.push(msg(contexto, `tem ${lista.length} regras; o máximo é ${ARMADURA_LIMITS.maxRegras}.`));
  }
  lista.forEach((raw, i) => {
    const p = `regra ${i + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      issues.push(msg(contexto, `${p}: deve ser um objeto.`));
      return;
    }
    const r = raw as Record<string, unknown>;
    if (!inSet(r.papel, PAPEIS)) issues.push(msg(contexto, `${p}: papel inválido (use ${PAPEIS.join(', ')}).`));
    if (r.direcao !== undefined && !inSet(r.direcao, DIRECOES)) issues.push(msg(contexto, `${p}: direção inválida.`));
    if (r.face !== undefined && !inSet(r.face, FACES)) issues.push(msg(contexto, `${p}: face inválida.`));
    if (!isNum(r.bitolaMm) || r.bitolaMm < ARMADURA_LIMITS.bitolaMinMm || r.bitolaMm > ARMADURA_LIMITS.bitolaMaxMm) {
      issues.push(msg(contexto, `${p}: bitolaMm deve estar entre ${ARMADURA_LIMITS.bitolaMinMm} e ${ARMADURA_LIMITS.bitolaMaxMm} mm.`));
    }
    const checkEspacamento = (v: unknown, alvo: string): void => {
      if (!isNum(v) || v < ARMADURA_LIMITS.espacamentoMinCm || v > ARMADURA_LIMITS.espacamentoMaxCm) {
        issues.push(msg(contexto, `${alvo}: espacamentoCm deve estar entre ${ARMADURA_LIMITS.espacamentoMinCm} e ${ARMADURA_LIMITS.espacamentoMaxCm} cm.`));
      }
    };
    const checkQuantidade = (v: unknown, alvo: string): void => {
      if (!isNum(v) || !Number.isInteger(v) || v < 1 || v > ARMADURA_LIMITS.quantidadeMax) {
        issues.push(msg(contexto, `${alvo}: quantidade deve ser inteira entre 1 e ${ARMADURA_LIMITS.quantidadeMax}.`));
      }
    };
    if (r.espacamentoCm !== undefined) checkEspacamento(r.espacamentoCm, p);
    if (r.quantidade !== undefined) checkQuantidade(r.quantidade, p);
    if (r.recobrimentoMm !== undefined) {
      if (!isNum(r.recobrimentoMm) || r.recobrimentoMm < ARMADURA_LIMITS.recobrimentoMinMm || r.recobrimentoMm > ARMADURA_LIMITS.recobrimentoMaxMm) {
        issues.push(msg(contexto, `${p}: recobrimentoMm deve estar entre ${ARMADURA_LIMITS.recobrimentoMinMm} e ${ARMADURA_LIMITS.recobrimentoMaxMm} mm.`));
      }
    }
    if (r.material !== undefined && (typeof r.material !== 'string' || r.material.trim() === '' || r.material.length > 80)) {
      issues.push(msg(contexto, `${p}: material inválido.`));
    }
    if (r.observacao !== undefined && typeof r.observacao !== 'string') issues.push(msg(contexto, `${p}: observacao deve ser texto.`));
    if (r.id !== undefined && (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 100)) {
      issues.push(msg(contexto, `${p}: id inválido.`));
    }
    if (r.zonas !== undefined) {
      if (!Array.isArray(r.zonas)) {
        issues.push(msg(contexto, `${p}: zonas deve ser uma lista.`));
      } else {
        if (r.zonas.length > ARMADURA_LIMITS.maxZonas) {
          issues.push(msg(contexto, `${p}: tem ${r.zonas.length} zonas; o máximo é ${ARMADURA_LIMITS.maxZonas}.`));
        }
        r.zonas.forEach((zr, k) => {
          const zp = `${p} zona ${k + 1}`;
          if (!zr || typeof zr !== 'object' || Array.isArray(zr)) {
            issues.push(msg(contexto, `${zp}: deve ser um objeto.`));
            return;
          }
          const z = zr as Record<string, unknown>;
          if (z.de !== undefined && (!isNum(z.de) || z.de < 0)) issues.push(msg(contexto, `${zp}: de deve ser um número >= 0 (m).`));
          if (z.ate !== undefined && (!isNum(z.ate) || z.ate < 0)) issues.push(msg(contexto, `${zp}: ate deve ser um número >= 0 (m).`));
          if (isNum(z.de) && isNum(z.ate) && z.ate < z.de) issues.push(msg(contexto, `${zp}: ate não pode ser menor que de.`));
          if (z.espacamentoCm !== undefined) checkEspacamento(z.espacamentoCm, zp);
          if (z.quantidade !== undefined) checkQuantidade(z.quantidade, zp);
        });
      }
    }
  });
  return issues;
}

/**
 * Valida e normaliza as regras (aplica padrões `recobrimentoMm = 25` e `material = 'CA-50'`, copia zonas).
 * Lança `Error` legível se houver problemas.
 */
export function normalizarArmadura(lista: unknown, contexto = 'armadura'): ArmaduraDef[] {
  const issues = validarArmadura(lista, contexto);
  if (issues.length > 0) throw new Error(issues.join(' '));
  if (!Array.isArray(lista)) return [];
  return (lista as ArmaduraDef[]).map((r) => ({
    ...r,
    material: r.material ?? ARMADURA_PADROES.material,
    recobrimentoMm: r.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm,
    ...(r.zonas ? { zonas: r.zonas.map((z) => ({ ...z })) } : {}),
  }));
}

/** Peso linear de uma barra de aço (kg/m), densidade 7850 kg/m³: πd²/4 × 7850 / 1000² (d em mm). */
export function pesoAcoKgPorMetro(bitolaMm: number): number {
  if (!Number.isFinite(bitolaMm) || bitolaMm <= 0) return 0;
  const d = bitolaMm / 1000;
  return ((Math.PI * d * d) / 4) * ARMADURA_LIMITS.densidadeAcoKgM3;
}

export interface ArmaduraBarra {
  id: string;
  papel: ArmaduraPapel;
  face?: ArmaduraFace;
  bitolaMm: number;
  material: string;
  /** Polilinha 3D em coordenadas de mundo (m), Z para cima. */
  pontos: [number, number, number][];
  comprimentoM: number;
  pesoKg: number;
}

export interface ArmaduraResumo {
  pesoTotalKg: number;
  porBitola: Record<string, { metros: number; pesoKg: number }>;
  porPapel: Record<string, { metros: number; pesoKg: number }>;
}

export interface ArmaduraGerada {
  barras: ArmaduraBarra[];
  resumo: ArmaduraResumo;
  avisos: string[];
}

export type ArmaduraTipo = ColumnType | BeamType | FootingType | WallType | SlabType | FloorType;

export interface ArmaduraGeracaoOpts {
  /** Prefixo dos ids das barras; padrão `${element.id}:arm` (as barras viram `:b1`, `:b2`…). */
  prefixoId?: string;
}

/** Comprimento de uma polilinha 3D (m). */
export function comprimentoPolilinha3D(pontos: readonly [number, number, number][]): number {
  let total = 0;
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

/** Soma metros de aço de uma lista de barras. */
export function somarMetrosAco(barras: readonly ArmaduraBarra[]): number {
  let total = 0;
  for (const b of barras) total += Number.isFinite(b.comprimentoM) ? b.comprimentoM : 0;
  return total;
}

/** Soma peso de aço (kg) de uma lista de barras. */
export function somarPesoAco(barras: readonly ArmaduraBarra[]): number {
  let total = 0;
  for (const b of barras) {
    total += Number.isFinite(b.pesoKg) ? b.pesoKg : (Number.isFinite(b.comprimentoM) ? b.comprimentoM : 0) * pesoAcoKgPorMetro(b.bitolaMm);
  }
  return total;
}

/** Agrega barras em resumo por bitola e por papel (kg e m), somando o peso total. */
export function acumularResumoArmadura(barras: readonly ArmaduraBarra[]): ArmaduraResumo {
  const resumo: ArmaduraResumo = { pesoTotalKg: 0, porBitola: {}, porPapel: {} };
  for (const b of barras) {
    const metros = Number.isFinite(b.comprimentoM) ? b.comprimentoM : 0;
    const peso = Number.isFinite(b.pesoKg) ? b.pesoKg : metros * pesoAcoKgPorMetro(b.bitolaMm);
    resumo.pesoTotalKg += peso;
    const kb = String(b.bitolaMm);
    const gb = resumo.porBitola[kb] ?? (resumo.porBitola[kb] = { metros: 0, pesoKg: 0 });
    gb.metros += metros;
    gb.pesoKg += peso;
    const gp = resumo.porPapel[b.papel] ?? (resumo.porPapel[b.papel] = { metros: 0, pesoKg: 0 });
    gp.metros += metros;
    gp.pesoKg += peso;
  }
  return resumo;
}

// ---------------------------------------------------------------------------------------------------------------------
// Helpers geométricos / de estações
// ---------------------------------------------------------------------------------------------------------------------

function coverM(r: ArmaduraDef): number {
  return (r.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm) / 1000;
}

function materialOf(r: ArmaduraDef): string {
  return r.material ?? ARMADURA_PADROES.material;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Estações de `[inicio, fim]` com quantidade exata (uniforme) ou espaçamento máximo (uniformizado, inclui as pontas). */
function estacoesNaFaixa(inicio: number, fim: number, def: ArmaduraDef, defaultSpacingCm: number): number[] {
  const span = fim - inicio;
  if (!(span > 1e-9)) return [inicio];
  if (def.quantidade !== undefined) {
    const n = Math.max(1, Math.round(def.quantidade));
    if (n === 1) return [(inicio + fim) / 2];
    return Array.from({ length: n }, (_, i) => inicio + (span * i) / (n - 1));
  }
  const spCm = def.espacamentoCm ?? defaultSpacingCm;
  const sp = Math.max(1e-4, spCm / 100);
  const n = Math.max(1, Math.ceil(span / sp));
  return Array.from({ length: n + 1 }, (_, i) => inicio + (span * i) / n);
}

/**
 * Estações respeitando `zonas` (trechos em metros a partir do início do elemento). Zonas sobrescrevem espaçamento ou
 * quantidade; fora delas vale a regra-mãe quando ela define espaçamento/quantidade. Quando não há zonas, é o caso simples.
 */
function estacoesComZonas(inicio: number, fim: number, def: ArmaduraDef, defaultSpacingCm: number): number[] {
  if (!def.zonas || def.zonas.length === 0) {
    const out = estacoesNaFaixa(inicio, fim, def, defaultSpacingCm);
    // Se a regra não define espaçamento nem quantidade, o chamador avisa; aqui só garante a faixa coerente.
    return out;
  }
  if (!(fim >= inicio)) return [inicio];
  const parentHas = def.espacamentoCm !== undefined || def.quantidade !== undefined;
  const zonas = def.zonas
    .map((z) => {
      const de = clamp(z.de ?? 0, inicio, fim);
      const ate = clamp(z.ate ?? fim, inicio, fim);
      return { de, ate, z };
    })
    .filter((v) => v.ate >= v.de - 1e-9)
    .sort((a, b) => a.de - b.de || a.ate - b.ate);
  const out: number[] = [];
  let cursor = inicio;
  for (const { de, ate, z } of zonas) {
    if (de > cursor + 1e-9 && parentHas) out.push(...estacoesNaFaixa(cursor, de, def, defaultSpacingCm));
    const efetiva: ArmaduraDef = { ...def, zonas: undefined };
    if (z.espacamentoCm !== undefined) {
      efetiva.espacamentoCm = z.espacamentoCm;
      efetiva.quantidade = undefined;
    }
    if (z.quantidade !== undefined) {
      efetiva.quantidade = z.quantidade;
      efetiva.espacamentoCm = undefined;
    }
    if (efetiva.espacamentoCm !== undefined || efetiva.quantidade !== undefined) {
      out.push(...estacoesNaFaixa(de, Math.max(de, ate), efetiva, defaultSpacingCm));
    }
    cursor = Math.max(cursor, ate);
  }
  if (cursor < fim - 1e-9 && parentHas) out.push(...estacoesNaFaixa(cursor, fim, def, defaultSpacingCm));
  const limpa: number[] = [];
  for (const v of out.sort((a, b) => a - b)) {
    if (limpa.length === 0 || Math.abs(v - limpa[limpa.length - 1]!) > 1e-4) limpa.push(v);
  }
  return limpa;
}

function barExtent(length: number, cover: number): [number, number] {
  if (length > 2 * cover + 1e-9) return [cover, length - cover];
  return [0, length];
}

function faixaComMargem(min: number, max: number, cover: number): [number, number] {
  if (max - min > 2 * cover + 1e-9) return [min + cover, max - cover];
  return [(min + max) / 2, (min + max) / 2];
}

function cleanRing(ring: readonly Vec2[]): Vec2[] {
  if (!Array.isArray(ring)) return [];
  const out: Vec2[] = [];
  for (const p of ring) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return [];
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - p.x, prev.y - p.y) < 1e-9) continue;
    out.push({ x: p.x, y: p.y });
  }
  if (out.length > 1) {
    const a = out[0]!;
    const b = out[out.length - 1]!;
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9) out.pop();
  }
  return out;
}

function ringPerimeter(ring: readonly Vec2[]): number {
  if (ring.length < 2) return 0;
  let p = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    p += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return p;
}

/** Distribui `count` pontos igualmente ao longo do perímetro do anel (1 ponto = centroide). */
function pointsOnRing(ring: readonly Vec2[], count: number): Vec2[] {
  if (ring.length === 0 || count <= 0) return [];
  if (count === 1) {
    let sx = 0;
    let sy = 0;
    for (const p of ring) {
      sx += p.x;
      sy += p.y;
    }
    return [{ x: sx / ring.length, y: sy / ring.length }];
  }
  const lens = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return Math.hypot(q.x - p.x, q.y - p.y);
  });
  const per = lens.reduce((s, v) => s + v, 0);
  if (!(per > 1e-9)) return Array.from({ length: count }, () => ({ ...ring[0]! }));
  const out: Vec2[] = [];
  for (let k = 0; k < count; k++) {
    let target = (per * k) / count;
    let i = 0;
    while (i < ring.length - 1 && target > (lens[i] ?? 0) + 1e-12) {
      target -= lens[i]!;
      i++;
    }
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const li = lens[i] ?? 0;
    const t = li > 1e-12 ? clamp(target / li, 0, 1) : 0;
    out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  }
  return out;
}

/** Intervalos da reta (axis='x': y=coord, varia x; axis='y': x=coord, varia y) dentro do polígono (contorno − furos). */
function lineIntervals(boundary: readonly Vec2[], holes: readonly Vec2[][], axis: 'x' | 'y', coord: number): Array<[number, number]> {
  const vals: number[] = [];
  const addRing = (ring: readonly Vec2[]): void => {
    const n = ring.length;
    if (n < 2) return;
    for (let i = 0; i < n; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % n]!;
      const crossP = axis === 'x' ? p.y : p.x;
      const crossQ = axis === 'x' ? q.y : q.x;
      if ((crossP > coord) !== (crossQ > coord)) {
        const alongP = axis === 'x' ? p.x : p.y;
        const alongQ = axis === 'x' ? q.x : q.y;
        const t = (coord - crossP) / (crossQ - crossP);
        vals.push(alongP + (alongQ - alongP) * t);
      }
    }
  };
  addRing(boundary);
  for (const h of holes) addRing(h);
  vals.sort((a, b) => a - b);
  const uniq: number[] = [];
  for (const v of vals) {
    if (uniq.length === 0 || Math.abs(v - uniq[uniq.length - 1]!) > 1e-7) uniq.push(v);
  }
  const poly = [boundary as Vec2[], ...holes.map((h) => h as Vec2[])];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < uniq.length - 1; i++) {
    const lo = uniq[i]!;
    const hi = uniq[i + 1]!;
    if (hi - lo <= 1e-7) continue;
    const mid = (lo + hi) / 2;
    const pt = axis === 'x' ? { x: mid, y: coord } : { x: coord, y: mid };
    if (pointInPolygon(pt, poly)) out.push([lo, hi]);
  }
  return out;
}

/** Recorta a linha no polígono e aplica o recobrimento nas duas pontas de cada trecho. */
function clipLineMesh(
  boundary: readonly Vec2[],
  holes: readonly Vec2[][],
  axis: 'x' | 'y',
  coord: number,
  cover: number,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [lo, hi] of lineIntervals(boundary, holes, axis, coord)) {
    const a = lo + cover;
    const b = hi - cover;
    if (b - a > 1e-6) out.push([a, b]);
  }
  return out;
}

interface Sink {
  idElemento: string;
  prefix: string;
  barras: ArmaduraBarra[];
  avisos: string[];
  seq: number;
  capAvisado: boolean;
}

function pushBar(
  sink: Sink,
  regra: ArmaduraDef,
  papel: ArmaduraPapel,
  face: ArmaduraFace | undefined,
  pontos: [number, number, number][],
  prefixo?: string,
): boolean {
  if (sink.barras.length >= ARMADURA_LIMITS.maxBarrasPorRegra) {
    if (!sink.capAvisado) {
      sink.capAvisado = true;
      sink.avisos.push(`Elemento ${sink.idElemento}: limite de ${ARMADURA_LIMITS.maxBarrasPorRegra} barras atingido; geração truncada.`);
    }
    return false;
  }
  if (pontos.length < 2) return true;
  const clean: [number, number, number][] = [];
  for (const p of pontos) {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) return true;
    clean.push([p[0], p[1], p[2]]);
  }
  const comprimentoM = comprimentoPolilinha3D(clean);
  if (!(comprimentoM > 1e-9)) return true;
  sink.seq += 1;
  const id = `${prefixo ?? sink.prefix}:b${sink.seq}`;
  sink.barras.push({
    id,
    papel,
    ...(face !== undefined ? { face } : {}),
    bitolaMm: regra.bitolaMm,
    material: materialOf(regra),
    pontos: clean,
    comprimentoM,
    pesoKg: comprimentoM * pesoAcoKgPorMetro(regra.bitolaMm),
  });
  return true;
}

const ZERO_RESUMO = (): ArmaduraResumo => ({ pesoTotalKg: 0, porBitola: {}, porPapel: {} });

// ---------------------------------------------------------------------------------------------------------------------
// Pilar
// ---------------------------------------------------------------------------------------------------------------------

function columnInnerRing(col: Pick<Column, 'at' | 'rotation'>, type: ColumnType, cover: number): Vec2[] {
  let local: Vec2[];
  if (type.shape === 'round') {
    const r = Math.max(0.005, type.width / 2 - cover);
    const n = 24;
    local = Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n;
      return { x: r * Math.cos(a), y: r * Math.sin(a) };
    });
  } else {
    const w = Math.max(0.01, type.width - 2 * cover);
    const d = Math.max(0.01, type.depth - 2 * cover);
    const hw = w / 2;
    const hd = d / 2;
    local = [
      { x: -hw, y: -hd },
      { x: hw, y: -hd },
      { x: hw, y: hd },
      { x: -hw, y: hd },
    ];
  }
  const cos = Math.cos(col.rotation);
  const sin = Math.sin(col.rotation);
  return local.map((p) => ({
    x: col.at.x + p.x * cos - p.y * sin,
    y: col.at.y + p.x * sin + p.y * cos,
  }));
}

function columnLongitudinalCount(ring: Vec2[], type: ColumnType, regra: ArmaduraDef, avisos: string[], elemId: string): number {
  if (regra.quantidade !== undefined) return Math.max(1, Math.round(regra.quantidade));
  const per = ringPerimeter(ring);
  if (regra.espacamentoCm === undefined) {
    avisos.push(`Elemento ${elemId}: regra longitudinal sem espacamentoCm/quantidade; usando 15 cm.`);
  }
  const sp = (regra.espacamentoCm ?? 15) / 100;
  return Math.max(type.shape === 'round' ? 6 : 4, Math.ceil(per / Math.max(1e-3, sp)));
}

function generateColumn(project: Project, col: Column, type: ColumnType, regras: ArmaduraDef[], sink: Sink): void {
  const span = columnElevationSpan(project, col);
  if (!(span.height > 0)) {
    sink.avisos.push(`Elemento ${col.id}: altura do pilar inválida.`);
    return;
  }
  for (const regra of regras) {
    if (regra.papel === 'longitudinal') {
      const cover = coverM(regra);
      const ring = columnInnerRing(col, type, cover);
      if (ring.length < 3) continue;
      const count = columnLongitudinalCount(ring, type, regra, sink.avisos, col.id);
      const positions = pointsOnRing(ring, count);
      const [zLo, zHi] = span.height > 2 * cover + 1e-9 ? [span.z0 + cover, span.z0 + span.height - cover] : [span.z0, span.z0 + span.height];
      for (const pt of positions) {
        pushBar(sink, regra, regra.papel, regra.face, [
          [pt.x, pt.y, zLo],
          [pt.x, pt.y, zHi],
        ]);
      }
    } else if (regra.papel === 'estribo') {
      const cover = coverM(regra);
      const [lo, hi] = barExtent(span.height, cover);
      const estacoes = estacoesComZonas(lo, hi, regra, 20);
      const ring = columnInnerRing(col, type, cover);
      if (ring.length < 3) continue;
      for (const h of estacoes) {
        const z = span.z0 + h;
        const pts: [number, number, number][] = ring.map((p) => [p.x, p.y, z]);
        pts.push([ring[0]!.x, ring[0]!.y, z]);
        pushBar(sink, regra, regra.papel, regra.face, pts);
      }
    } else {
      sink.avisos.push(`Elemento ${col.id}: papel "${regra.papel}" não suportado para pilar.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Viga
// ---------------------------------------------------------------------------------------------------------------------

function beamFrameAt(b: Beam, t: number): { p: Vec2; u: Vec2; n: Vec2 } {
  const arc = beamArc(b);
  if (arc) {
    const p = arcPointAt(arc, t, 0);
    const u = arcTangentAt(arc, t);
    return { p, u, n: { x: -u.y, y: u.x } };
  }
  const len = dist(b.a, b.b) || 1;
  const u = { x: (b.b.x - b.a.x) / len, y: (b.b.y - b.a.y) / len };
  const n = { x: -u.y, y: u.x };
  return { p: { x: b.a.x + u.x * t, y: b.a.y + u.y * t }, u, n };
}

function beamFaces(face: ArmaduraFace | undefined): Array<'inferior' | 'superior'> {
  if (face === 'ambas' || face === 'faces') return ['superior', 'inferior'];
  if (face === 'superior') return ['superior'];
  return ['inferior'];
}

function generateBeam(project: Project, beam: Beam, type: BeamType, regras: ArmaduraDef[], sink: Sink): void {
  const span = beamElevationSpan(project, beam, type);
  const L = beamLength(beam);
  if (!(L > 0)) {
    sink.avisos.push(`Elemento ${beam.id}: comprimento da viga inválido.`);
    return;
  }
  const justify = beamJustifyOffsets(beam, type);
  const arc = beamArc(beam);

  for (const regra of regras) {
    if (regra.papel === 'longitudinal') {
      const cover = coverM(regra);
      const [t0, t1] = barExtent(L, cover);
      if (t1 - t0 <= 1e-9) continue;
      let sMin = justify.o1 + cover;
      let sMax = justify.o2 - cover;
      if (sMax < sMin) {
        const mid = justify.sMid;
        sMin = mid;
        sMax = mid;
      }
      if (regra.espacamentoCm === undefined && regra.quantidade === undefined) {
        sink.avisos.push(`Elemento ${beam.id}: regra longitudinal sem espacamentoCm/quantidade; usando 15 cm.`);
      }
      const stationsS = estacoesNaFaixa(sMin, sMax, regra, 15);
      const faces = beamFaces(regra.face);
      for (const face of faces) {
        const z =
          span.depth > 2 * cover + 1e-9
            ? face === 'superior'
              ? span.z1 - cover
              : span.z0 + cover
            : span.z0 + span.depth / 2;
        for (const s of stationsS) {
          let pts: [number, number, number][];
          if (arc) {
            pts = arcSample(arc, t0, t1, s, 0.005).map((p) => [p.x, p.y, z]);
          } else {
            const f0 = beamFrameAt(beam, t0);
            const f1 = beamFrameAt(beam, t1);
            pts = [
              [f0.p.x + f0.n.x * s, f0.p.y + f0.n.y * s, z],
              [f1.p.x + f1.n.x * s, f1.p.y + f1.n.y * s, z],
            ];
          }
          if (!pushBar(sink, regra, regra.papel, face, pts)) return;
        }
      }
    } else if (regra.papel === 'estribo') {
      const cover = coverM(regra);
      const [lo, hi] = barExtent(L, cover);
      const estacoes = estacoesComZonas(lo, hi, regra, 20);
      let sLo = justify.o1 + cover;
      let sHi = justify.o2 - cover;
      if (sHi < sLo) {
        const mid = justify.sMid;
        sLo = mid;
        sHi = mid;
      }
      const zLo = span.depth > 2 * cover + 1e-9 ? span.z0 + cover : span.z0 + span.depth / 2;
      const zHi = span.depth > 2 * cover + 1e-9 ? span.z1 - cover : span.z0 + span.depth / 2;
      for (const t of estacoes) {
        const f = beamFrameAt(beam, t);
        const at = (s: number, z: number): [number, number, number] => [f.p.x + f.n.x * s, f.p.y + f.n.y * s, z];
        const pts: [number, number, number][] = [at(sLo, zLo), at(sHi, zLo), at(sHi, zHi), at(sLo, zHi), at(sLo, zLo)];
        if (!pushBar(sink, regra, regra.papel, regra.face, pts)) return;
      }
    } else {
      sink.avisos.push(`Elemento ${beam.id}: papel "${regra.papel}" não suportado para viga.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Parede estrutural
// ---------------------------------------------------------------------------------------------------------------------

function wallPoint(w: Pick<Wall, 'a' | 'b' | 'sag'>, arc: Arc | null, t: number, lateral: number): Vec2 {
  if (arc) return arcPointAt(arc, t, lateral);
  const len = dist(w.a, w.b) || 1;
  const ux = (w.b.x - w.a.x) / len;
  const uy = (w.b.y - w.a.y) / len;
  const nx = -uy;
  const ny = ux;
  return { x: w.a.x + ux * t + nx * lateral, y: w.a.y + uy * t + ny * lateral };
}

interface WallSide {
  label: 'A' | 'B';
  sign: 1 | -1;
}

/** Face A = lado esquerdo de a→b (+lateral); face B = lado direito (−lateral). */
function wallSides(face: ArmaduraFace | undefined, defaultBoth = true): WallSide[] {
  if (face === 'A') return [{ label: 'A', sign: 1 }];
  if (face === 'B') return [{ label: 'B', sign: -1 }];
  if (face === 'ambas' || face === 'faces' || face === undefined) {
    return defaultBoth ? [{ label: 'A', sign: 1 }, { label: 'B', sign: -1 }] : [{ label: 'A', sign: 1 }];
  }
  return [{ label: 'A', sign: 1 }, { label: 'B', sign: -1 }];
}

function wallHorizontalPoints(w: Wall, arc: Arc | null, t0: number, t1: number, lateral: number, z: number): [number, number, number][] {
  if (arc) return arcSample(arc, t0, t1, lateral, 0.01).map((p) => [p.x, p.y, z]);
  const a = wallPoint(w, null, t0, lateral);
  const b = wallPoint(w, null, t1, lateral);
  return [[a.x, a.y, z], [b.x, b.y, z]];
}

function generateWall(project: Project, wall: Wall, type: WallType, regras: ArmaduraDef[], sink: Sink): void {
  const L = wallLength(wall);
  if (!(L > 0)) {
    sink.avisos.push(`Elemento ${wall.id}: comprimento da parede inválido.`);
    return;
  }
  const z0 = wallBaseElevation(project, wall);
  const H = wallHeight(project, wall);
  const thickness = wallThicknessOf(type);
  const arc = wallArc(wall);

  for (const regra of regras) {
    const cover = coverM(regra);
    const faceOffset = Math.max(0.001, thickness / 2 - cover);
    if (regra.papel === 'malha') {
      const horizontal = regra.direcao === 'horizontal' || regra.direcao === 'x';
      const sides = wallSides(regra.face, true);
      if (horizontal) {
        const [zLo, zHi] = barExtent(H, cover);
        const estacoes = estacoesComZonas(zLo, zHi, regra, 20);
        const [t0, t1] = barExtent(L, cover);
        if (t1 - t0 <= 1e-9) continue;
        for (const side of sides) {
          const lateral = side.sign * faceOffset;
          for (const zLocal of estacoes) {
            const pts = wallHorizontalPoints(wall, arc, t0, t1, lateral, z0 + zLocal);
            if (!pushBar(sink, regra, regra.papel, side.label, pts)) return;
          }
        }
      } else {
        const [tLo, tHi] = barExtent(L, cover);
        const estacoes = estacoesComZonas(tLo, tHi, regra, 20);
        const [zLo, zHi] = barExtent(H, cover);
        for (const side of sides) {
          const lateral = side.sign * faceOffset;
          for (const t of estacoes) {
            const p = wallPoint(wall, arc, t, lateral);
            const pts: [number, number, number][] = [
              [p.x, p.y, z0 + zLo],
              [p.x, p.y, z0 + zHi],
            ];
            if (!pushBar(sink, regra, regra.papel, side.label, pts)) return;
          }
        }
      }
    } else if (regra.papel === 'conector') {
      const [t0, t1] = barExtent(L, cover);
      const [zLo, zHi] = barExtent(H, cover);
      const latPos = faceOffset;
      const latNeg = -faceOffset;
      const pontos: Array<{ t: number; z: number }> = [];
      if (regra.quantidade !== undefined) {
        const total = Math.max(1, Math.round(regra.quantidade));
        const spanT = Math.max(1e-9, Math.abs(t1 - t0));
        const spanZ = Math.max(1e-9, Math.abs(zHi - zLo));
        const cols = Math.max(1, Math.round(Math.sqrt(total * (spanT / spanZ))));
        const rows = Math.max(1, Math.ceil(total / cols));
        const ts = total === 1 ? [(t0 + t1) / 2] : Array.from({ length: cols }, (_, i) => t0 + ((t1 - t0) * i) / Math.max(1, cols - 1));
        const zs = total === 1 ? [(zLo + zHi) / 2] : Array.from({ length: rows }, (_, i) => zLo + ((zHi - zLo) * i) / Math.max(1, rows - 1));
        let feitos = 0;
        outer: for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (feitos >= total) break outer;
            pontos.push({ t: ts[c]!, z: zs[r]! });
            feitos += 1;
          }
        }
      } else {
        if (regra.espacamentoCm === undefined) {
          sink.avisos.push(`Elemento ${wall.id}: regra conector sem espacamentoCm/quantidade; usando 40 cm.`);
        }
        const sp = (regra.espacamentoCm ?? 40) / 100;
        const grade = (i0: number, i1: number): number[] => {
          if (!(Math.abs(i1 - i0) > 1e-9)) return [i0];
          const n = Math.max(1, Math.ceil(Math.abs(i1 - i0) / Math.max(1e-3, sp)));
          return Array.from({ length: n + 1 }, (_, i) => i0 + ((i1 - i0) * i) / n);
        };
        for (const zLocal of grade(zLo, zHi)) for (const t of grade(t0, t1)) pontos.push({ t, z: zLocal });
      }
      for (const { t, z } of pontos) {
        const a = wallPoint(wall, arc, t, latNeg);
        const b = wallPoint(wall, arc, t, latPos);
        const pts: [number, number, number][] = [
          [a.x, a.y, z0 + z],
          [b.x, b.y, z0 + z],
        ];
        if (!pushBar(sink, regra, regra.papel, regra.face ?? 'ambas', pts)) return;
      }
    } else if (regra.papel === 'borda') {
      const sides = wallSides(regra.face, true);
      const [tLo, tHi] = barExtent(L, cover);
      const [zLo, zHi] = barExtent(H, cover);
      const ends = Math.abs(tHi - tLo) > 1e-9 ? [tLo, tHi] : [L / 2];
      for (const side of sides) {
        const lateral = side.sign * faceOffset;
        for (const t of ends) {
          const p = wallPoint(wall, arc, t, lateral);
          const pts: [number, number, number][] = [
            [p.x, p.y, z0 + zLo],
            [p.x, p.y, z0 + zHi],
          ];
          if (!pushBar(sink, regra, regra.papel, side.label, pts)) return;
        }
      }
    } else if (regra.papel === 'abertura') {
      const aberturas = openingsOfWall(project, wall.id);
      if (aberturas.length === 0) {
        sink.avisos.push(`Elemento ${wall.id}: regra de abertura sem aberturas hospedadas na parede.`);
        continue;
      }
      const sides = wallSides(regra.face, true);
      const [tMin, tMax] = barExtent(L, cover);
      const [zMinLocal, zMaxLocal] = barExtent(H, cover);
      for (const o of aberturas) {
        let ot;
        try {
          ot = openingType(project, o);
        } catch {
          continue;
        }
        const width = ot.width;
        const height = ot.height;
        if (!(width > 0) || !(height > 0)) continue;
        const sill = openingSill(ot, o);
        const zB = clamp(sill, zMinLocal, zMaxLocal);
        const zT = clamp(sill + openingHeight(ot, o), zMinLocal, zMaxLocal);
        const tL = clamp(o.offset - width / 2, tMin, tMax);
        const tR = clamp(o.offset + width / 2, tMin, tMax);
        for (const side of sides) {
          const lateral = side.sign * faceOffset;
          for (const t of [tL, tR]) {
            const p = wallPoint(wall, arc, t, lateral);
            const pts: [number, number, number][] = [
              [p.x, p.y, z0 + zB],
              [p.x, p.y, z0 + zT],
            ];
            if (!pushBar(sink, regra, regra.papel, side.label, pts)) return;
          }
          for (const zLocal of [zB, zT]) {
            if (tR - tL <= 1e-9) continue;
            const pts = wallHorizontalPoints(wall, arc, tL, tR, lateral, z0 + zLocal);
            if (!pushBar(sink, regra, regra.papel, side.label, pts)) return;
          }
        }
      }
    } else {
      sink.avisos.push(`Elemento ${wall.id}: papel "${regra.papel}" não suportado para parede.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Laje / Piso
// ---------------------------------------------------------------------------------------------------------------------

function surfaceFaces(face: ArmaduraFace | undefined): Array<'inferior' | 'superior'> {
  if (face === 'ambas' || face === 'faces') return ['inferior', 'superior'];
  if (face === 'superior' || face === 'B') return ['superior'];
  // Padrão e 'inferior'/'A': malha inferior (face de baixo).
  return ['inferior'];
}

function generateSurface(
  project: Project,
  el: Slab | Floor,
  type: SlabType | FloorType,
  regras: ArmaduraDef[],
  sink: Sink,
): void {
  const thickness = el.kind === 'slab' ? slabTypeThickness(type as SlabType) : floorTypeThickness(type as FloorType);
  if (!(thickness > 0)) {
    sink.avisos.push(`Elemento ${el.id}: tipo sem espessura de camadas válida.`);
    return;
  }
  const boundary = cleanRing(el.boundary);
  if (boundary.length < 3) {
    sink.avisos.push(`Elemento ${el.id}: contorno inválido para geração de armadura.`);
    return;
  }
  const holes = (el.holes ?? []).map(cleanRing).filter((h) => h.length >= 3);
  const topBase = levelElevation(project, el.levelId) + el.heightOffset;
  const slope = el.kind === 'slab' ? el.slope : null;
  const topZAt = (pt: Vec2): number => topBase + slabRiseAt(slope, pt);
  const box = boxOf(boundary);

  for (const regra of regras) {
    if (regra.papel === 'malha') {
      const cover = coverM(regra);
      const dirX = regra.direcao !== 'y' && regra.direcao !== 'vertical';
      const faces = surfaceFaces(regra.face);
      if (regra.zonas && regra.zonas.length > 0) {
        sink.avisos.push(`Elemento ${el.id}: zonas ignoradas na malha de laje/piso.`);
      }
      const [crossLo, crossHi] = dirX
        ? faixaComMargem(box.minY, box.maxY, cover)
        : faixaComMargem(box.minX, box.maxX, cover);
      const stations = estacoesNaFaixa(crossLo, crossHi, regra, 20);
      const axis: 'x' | 'y' = dirX ? 'x' : 'y';
      for (const station of stations) {
        const segments = clipLineMesh(boundary, holes, axis, station, cover);
        for (const [a0, b0] of segments) {
          const pA: Vec2 = dirX ? { x: a0, y: station } : { x: station, y: a0 };
          const pB: Vec2 = dirX ? { x: b0, y: station } : { x: station, y: b0 };
          for (const face of faces) {
            const zA = thickness > 2 * cover + 1e-9 ? (face === 'inferior' ? topZAt(pA) - thickness + cover : topZAt(pA) - cover) : topZAt(pA) - thickness / 2;
            const zB = thickness > 2 * cover + 1e-9 ? (face === 'inferior' ? topZAt(pB) - thickness + cover : topZAt(pB) - cover) : topZAt(pB) - thickness / 2;
            const pts: [number, number, number][] = [
              [pA.x, pA.y, zA],
              [pB.x, pB.y, zB],
            ];
            if (!pushBar(sink, regra, regra.papel, face, pts)) return;
          }
        }
      }
    } else if (regra.papel === 'borda') {
      const cover = coverM(regra);
      const faces = surfaceFaces(regra.face);
      const rings = [boundary, ...holes];
      for (const ring of rings) {
        const n = ring.length;
        for (let i = 0; i < n; i++) {
          const a = ring[i]!;
          const b = ring[(i + 1) % n]!;
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          if (len <= 2 * cover + 1e-9) continue;
          const pA = { x: a.x + ((b.x - a.x) * cover) / len, y: a.y + ((b.y - a.y) * cover) / len };
          const pB = { x: b.x - ((b.x - a.x) * cover) / len, y: b.y - ((b.y - a.y) * cover) / len };
          for (const face of faces) {
            const zA = thickness > 2 * cover + 1e-9 ? (face === 'inferior' ? topZAt(pA) - thickness + cover : topZAt(pA) - cover) : topZAt(pA) - thickness / 2;
            const zB = thickness > 2 * cover + 1e-9 ? (face === 'inferior' ? topZAt(pB) - thickness + cover : topZAt(pB) - cover) : topZAt(pB) - thickness / 2;
            if (!pushBar(sink, regra, regra.papel, face, [[pA.x, pA.y, zA], [pB.x, pB.y, zB]])) return;
          }
        }
      }
    } else {
      sink.avisos.push(`Elemento ${el.id}: papel "${regra.papel}" não suportado para laje/piso.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Sapata
// ---------------------------------------------------------------------------------------------------------------------

function generateFooting(project: Project, e: Footing, type: FootingType, regras: ArmaduraDef[], sink: Sink): void {
  const polygon = cleanRing(footingPolygon(e, type));
  if (polygon.length < 3) {
    sink.avisos.push(`Elemento ${e.id}: contorno da sapata inválido para geração de armadura.`);
    return;
  }
  const span = footingElevationSpan(project, e, type);
  const box = boxOf(polygon);
  const thickness = span.thickness;

  for (const regra of regras) {
    if (regra.papel === 'malha') {
      const cover = coverM(regra);
      const dirX = regra.direcao !== 'y' && regra.direcao !== 'vertical';
      const faces = surfaceFaces(regra.face);
      if (regra.zonas && regra.zonas.length > 0) {
        sink.avisos.push(`Elemento ${e.id}: zonas ignoradas na malha de sapata.`);
      }
      const [crossLo, crossHi] = dirX
        ? faixaComMargem(box.minY, box.maxY, cover)
        : faixaComMargem(box.minX, box.maxX, cover);
      const stations = estacoesNaFaixa(crossLo, crossHi, regra, 20);
      const axis: 'x' | 'y' = dirX ? 'x' : 'y';
      for (const station of stations) {
        const segments = clipLineMesh(polygon, [], axis, station, cover);
        for (const [a0, b0] of segments) {
          const pA: Vec2 = dirX ? { x: a0, y: station } : { x: station, y: a0 };
          const pB: Vec2 = dirX ? { x: b0, y: station } : { x: station, y: b0 };
          for (const face of faces) {
            const z =
              thickness > 2 * cover + 1e-9
                ? face === 'superior'
                  ? span.z1 - cover
                  : span.z0 + cover
                : span.z0 + thickness / 2;
            if (!pushBar(sink, regra, regra.papel, face, [[pA.x, pA.y, z], [pB.x, pB.y, z]])) return;
          }
        }
      }
    } else if (regra.papel === 'arranque') {
      if (!e.columnId) {
        sink.avisos.push(`Elemento ${e.id}: sapata sem pilar associado (columnId) para arranque.`);
        continue;
      }
      const col = project.elements[e.columnId];
      if (!isColumn(col)) {
        sink.avisos.push(`Elemento ${e.id}: pilar "${e.columnId}" não encontrado para arranque.`);
        continue;
      }
      const colType = project.columnTypes?.[col.typeId];
      if (!colType) {
        sink.avisos.push(`Elemento ${e.id}: tipo do pilar "${col.typeId}" não encontrado para arranque.`);
        continue;
      }
      const cover = coverM(regra);
      const ring = columnInnerRing(col, colType, cover);
      if (ring.length < 3) continue;
      const count = columnLongitudinalCount(ring, colType, regra, sink.avisos, e.id);
      const positions = pointsOnRing(ring, count);
      const colSpan = columnElevationSpan(project, col);
      const zStart = span.z0 + Math.min(cover, thickness / 2);
      const zEnd = Math.max(colSpan.z1, span.z1);
      for (const pt of positions) {
        if (!pushBar(sink, regra, regra.papel, regra.face, [[pt.x, pt.y, zStart], [pt.x, pt.y, zEnd]])) return;
      }
    } else if (regra.papel === 'borda') {
      const cover = coverM(regra);
      const faces = surfaceFaces(regra.face);
      const n = polygon.length;
      for (let i = 0; i < n; i++) {
        const a = polygon[i]!;
        const b = polygon[(i + 1) % n]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len <= 2 * cover + 1e-9) continue;
        const pA = { x: a.x + ((b.x - a.x) * cover) / len, y: a.y + ((b.y - a.y) * cover) / len };
        const pB = { x: b.x - ((b.x - a.x) * cover) / len, y: b.y - ((b.y - a.y) * cover) / len };
        for (const face of faces) {
          const z =
            thickness > 2 * cover + 1e-9
              ? face === 'superior'
                ? span.z1 - cover
                : span.z0 + cover
              : span.z0 + thickness / 2;
          if (!pushBar(sink, regra, regra.papel, face, [[pA.x, pA.y, z], [pB.x, pB.y, z]])) return;
        }
      }
    } else {
      sink.avisos.push(`Elemento ${e.id}: papel "${regra.papel}" não suportado para sapata.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// API principal
// ---------------------------------------------------------------------------------------------------------------------

function resolveTipo(project: Project, element: Element): ArmaduraTipo | undefined {
  switch (element.kind) {
    case 'column':
      return project.columnTypes?.[element.typeId];
    case 'beam':
      return project.beamTypes?.[element.typeId];
    case 'footing':
      return project.footingTypes?.[element.typeId];
    case 'wall':
      return project.wallTypes[element.typeId];
    case 'slab':
      return project.slabTypes[element.typeId];
    case 'floor':
      return project.floorTypes[element.typeId];
    default:
      return undefined;
  }
}

/**
 * Gera as barras parametrizadas de um elemento estrutural a partir do tipo (`tipo.armadura`). Pura, nunca lança:
 * ausência de tipo/regras/flag `estrutural` (paredes, lajes e pisos) devolve barras vazias + avisos.
 */
export function gerarArmaduraEstrutural(
  project: Project,
  element: Element | null | undefined,
  tipo?: ArmaduraTipo | null,
  opts: ArmaduraGeracaoOpts = {},
): ArmaduraGerada {
  const vazio = (avisos: string[]): ArmaduraGerada => ({ barras: [], resumo: ZERO_RESUMO(), avisos });
  if (!element || typeof element !== 'object' || typeof (element as { id?: unknown }).id !== 'string') {
    return vazio(['Elemento inválido para geração de armadura.']);
  }
  const id = element.id;
  const resolved = tipo ?? resolveTipo(project, element);
  if (!resolved) return vazio([`Tipo do elemento ${id} não encontrado.`]);
  const rawRules = (resolved as { armadura?: unknown }).armadura;
  if (rawRules === undefined || rawRules === null) return vazio([`Tipo do elemento ${id} não possui regras de armadura.`]);
  const contexto = `Armadura do tipo do elemento ${id}`;
  const issues = validarArmadura(rawRules, contexto);
  if (issues.length > 0) return vazio(issues);
  let regras: ArmaduraDef[];
  try {
    regras = normalizarArmadura(rawRules, contexto);
  } catch (err) {
    return vazio([err instanceof Error ? err.message : String(err)]);
  }
  if (regras.length === 0) return vazio([`Tipo do elemento ${id} não possui regras de armadura.`]);

  if (element.kind === 'wall' || element.kind === 'floor' || element.kind === 'slab') {
    const estrutural = (resolved as { estrutural?: unknown }).estrutural;
    if (estrutural !== true) return vazio([`Tipo do elemento ${id} não está marcado como estrutural.`]);
  }

  const sink: Sink = {
    idElemento: id,
    prefix: opts.prefixoId ?? `${id}:arm`,
    barras: [],
    avisos: [],
    seq: 0,
    capAvisado: false,
  };

  try {
    switch (element.kind) {
      case 'column':
        generateColumn(project, element, resolved as ColumnType, regras, sink);
        break;
      case 'beam':
        generateBeam(project, element, resolved as BeamType, regras, sink);
        break;
      case 'wall':
        generateWall(project, element, resolved as WallType, regras, sink);
        break;
      case 'slab':
      case 'floor':
        generateSurface(project, element, resolved as SlabType | FloorType, regras, sink);
        break;
      case 'footing':
        generateFooting(project, element, resolved as FootingType, regras, sink);
        break;
      default:
        sink.avisos.push(`Elemento ${id}: tipo "${String((element as { kind?: unknown }).kind)}" não suporta armadura.`);
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return vazio([`Elemento ${id}: falha ao gerar armadura — ${detail}`]);
  }

  return { barras: sink.barras, resumo: acumularResumoArmadura(sink.barras), avisos: sink.avisos };
}

/** Agrega o peso de aço de todos os elementos estruturais do projeto (ignora elementos sem regras de armadura). */
export function resumoArmaduraProjeto(project: Project): ArmaduraResumo {
  const elements = Object.values(project.elements).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const todas: ArmaduraBarra[] = [];
  for (const e of elements) {
    let tipo: ArmaduraTipo | undefined;
    if (isColumn(e)) tipo = project.columnTypes?.[e.typeId];
    else if (isBeam(e)) tipo = project.beamTypes?.[e.typeId];
    else if (isWall(e)) tipo = project.wallTypes[e.typeId];
    else if (isSlab(e)) tipo = project.slabTypes[e.typeId];
    else if (isFloor(e)) tipo = project.floorTypes[e.typeId];
    else if (e.kind === 'footing') tipo = project.footingTypes?.[e.typeId];
    else continue;
    if (!tipo || !Array.isArray(tipo.armadura) || tipo.armadura.length === 0) continue;
    const gerado = gerarArmaduraEstrutural(project, e, tipo);
    if (gerado.barras.length > 0) todas.push(...gerado.barras);
  }
  return acumularResumoArmadura(todas);
}
