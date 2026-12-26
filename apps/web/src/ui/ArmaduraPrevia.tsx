/* eslint-disable max-lines -- prévia SVG interativa e miniaturas dos modelos prontos no mesmo módulo. */
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement } from 'react';
import {
  ARMADURA_PADROES,
  normalizarGrausDirecao,
  raioDobraCentroM,
  type ArmaduraDef,
  type DirecaoArmaduraLaje,
  type ArmaduraDirecao,
  type ArmaduraFace,
  type ArmaduraPapel,
} from '@hestia/model';
import { useT, type Dict } from '../editor/i18n.ts';
import { Botao } from './kit/index.ts';
import type { TipoArmaduraUI } from './SecaoArmadura.tsx';

export type FormaSapataPrev = 'retangular' | 'piramidal' | 'blocoEstaca';
export type SecaoArmaduraPrev = 'circular' | 'quadrada';

/** Estaca configurada no bloco sob estaca (valores em m, posição local relativa ao centro do bloco). */
export interface EstacaPreviaArmadura {
  radiusM: number;
  x: number;
  y: number;
  penetracaoM: number;
  trechoAbaixoM: number;
  secaoArmadura?: SecaoArmaduraPrev;
  pileTypeId?: string;
  /** Regras de armadura do tipo da estaca (para mostrar o término/gancho do longitudinal dentro do bloco). */
  armadura?: readonly ArmaduraDef[];
}

/** Geometria real do tipo em edição (m). Sem ela, a prévia usa proporções didáticas de fallback. */
export interface GeometriaPreviaArmadura {
  /** Forma da seção do pilar (`round` = circular). */
  shape?: string;
  widthM?: number;
  depthM?: number;
  thicknessM?: number;
  lengthM?: number;
  heightM?: number;
  /** Forma da sapata/bloco (default `retangular`). */
  shapeSapata?: FormaSapataPrev;
  /** Sapata piramidal: largura/comprimento do topo (m). */
  topWidthM?: number;
  topLengthM?: number;
  /** Sapata piramidal: altura do prisma reto inferior antes do tronco (m). */
  baseHeightM?: number;
  /** Pilar/estaca com concreto redondo: forma da gaiola de armadura (default `circular`). */
  secaoArmadura?: SecaoArmaduraPrev;
  /** Bloco sob estaca: estacas configuradas. */
  piles?: EstacaPreviaArmadura[];
  /** Direção da armadura da laje (graus, ângulo principal das regras X); ausente = eixos do projeto. */
  direcaoGraus?: number;
  /** Direção da armadura da laje (campo do modelo), quando a geometria vem de uma laje. */
  direcaoArmadura?: DirecaoArmaduraLaje;
}

/** Nível do projeto para representar o término do arranque por nível + deslocamento. */
export interface NivelPreviaArmadura {
  id: string;
  name: string;
  elevation?: number;
}

export type ModoTerminoArranque = 'legado' | 'nivel' | 'altura';
export type ValorGanchoUI = '' | '0' | '90' | '135' | '180';

export interface EspecArmaduraUI {
  /** Direções aceitas pelo gerador para tipo+papel (vazio = direção omitida; 1 = direção fixa). */
  direcoes: readonly ArmaduraDirecao[];
  faces: readonly ArmaduraFace[];
  /** Valores de gancho oferecidos (vazio = gancho não se aplica/é ignorado). */
  ganchos: readonly ValorGanchoUI[];
  /** Quando verdadeiro, oferece ganchos independentes nas duas extremidades (`ganchoInicio`/`ganchoFim`). */
  ganchosExtremos: boolean;
  camada: boolean;
  folga: boolean;
  distribuicao: boolean;
  terminoArranque: boolean;
  /** Quando verdadeiro, o papel aceita configuração de trecho reto da dobra (`dobra*Modo`/mm/Ø). */
  dobra: boolean;
}

const GANCHOS_COMPLETOS: readonly ValorGanchoUI[] = ['', '0', '90', '135', '180'];
const spec = (s: Partial<EspecArmaduraUI>): EspecArmaduraUI => ({
  direcoes: [],
  faces: [],
  ganchos: [],
  ganchosExtremos: false,
  camada: false,
  folga: false,
  distribuicao: true,
  terminoArranque: false,
  dobra: false,
  ...s,
});
const SPEC_FALLBACK = spec({});

const ESPEC_POR_TIPO: Record<TipoArmaduraUI, Partial<Record<ArmaduraPapel, EspecArmaduraUI>>> = {
  column: {
    longitudinal: spec({
      direcoes: ['vertical'],
      faces: ['A', 'B', 'C', 'D', 'cantos', 'ambas'],
      ganchos: GANCHOS_COMPLETOS,
      ganchosExtremos: true,
      camada: true,
      folga: true,
      dobra: true,
    }),
    estribo: spec({ direcoes: ['horizontal'], ganchos: GANCHOS_COMPLETOS }),
  },
  beam: {
    longitudinal: spec({
      direcoes: ['axial'],
      faces: ['superior', 'inferior', 'ambas'],
      ganchos: GANCHOS_COMPLETOS,
      ganchosExtremos: true,
      camada: true,
      folga: true,
      dobra: true,
    }),
    estribo: spec({ direcoes: ['transversal'], ganchos: GANCHOS_COMPLETOS }),
    pele: spec({
      direcoes: ['vertical'],
      faces: ['laterais', 'lateralA', 'lateralB'],
      camada: true,
      folga: true,
    }),
  },
  footing: {
    malha: spec({
      direcoes: ['x', 'y'],
      faces: ['inferior', 'superior', 'ambas'],
      ganchos: GANCHOS_COMPLETOS,
      camada: true,
      dobra: true,
    }),
    arranque: spec({
      direcoes: ['vertical'],
      ganchos: ['', '0'],
      terminoArranque: true,
    }),
    estribo: spec({
      ganchos: GANCHOS_COMPLETOS,
      distribuicao: true,
    }),
    borda: spec({
      ganchos: GANCHOS_COMPLETOS,
      distribuicao: true,
    }),
    estriboVertical: spec({
      direcoes: ['x', 'y'],
      ganchos: GANCHOS_COMPLETOS,
      distribuicao: true,
    }),
    diagonalX: spec({
      direcoes: ['diagonalAmbas', 'diagonalA', 'diagonalB'],
      ganchos: GANCHOS_COMPLETOS,
      distribuicao: true,
    }),
  },
  wall: {
    malha: spec({
      direcoes: ['vertical', 'horizontal'],
      faces: ['A', 'B', 'ambas', 'faces'],
      ganchos: GANCHOS_COMPLETOS,
      camada: true,
    }),
    conector: spec({ direcoes: ['normal'], ganchos: ['', '0', '90'] }),
    borda: spec({
      direcoes: ['vertical'],
      faces: ['A', 'B', 'ambas', 'faces'],
      ganchos: GANCHOS_COMPLETOS,
      distribuicao: false,
    }),
    abertura: spec({
      direcoes: ['vertical'],
      faces: ['A', 'B', 'ambas', 'faces'],
      ganchos: GANCHOS_COMPLETOS,
      distribuicao: false,
    }),
  },
  floor: {
    malha: spec({ direcoes: ['x', 'y'], faces: ['inferior', 'superior', 'ambas'], ganchos: GANCHOS_COMPLETOS, camada: true, dobra: true }),
    borda: spec({ faces: ['inferior', 'superior', 'ambas'], distribuicao: false }),
  },
  slab: {
    malha: spec({ direcoes: ['x', 'y'], faces: ['inferior', 'superior', 'ambas'], ganchos: GANCHOS_COMPLETOS, camada: true, dobra: true }),
    borda: spec({ faces: ['inferior', 'superior', 'ambas'], distribuicao: false }),
  },
};

/** Papéis aceitos por tipo, na ordem de exibição (lista e desenho). Legado: sapata sem forma contextual. */
export const PAPEIS_POR_TIPO: Record<TipoArmaduraUI, readonly ArmaduraPapel[]> = {
  column: ['longitudinal', 'estribo'],
  beam: ['longitudinal', 'estribo', 'pele'],
  footing: ['malha', 'arranque', 'estribo'],
  wall: ['malha', 'conector', 'borda', 'abertura'],
  floor: ['malha', 'borda'],
  slab: ['malha', 'borda'],
};

const PAPEIS_BLOCO_ESTACA: readonly ArmaduraPapel[] = ['malha', 'arranque', 'estribo', 'estriboVertical', 'diagonalX'];

/** Papéis aceitos por tipo+forma da sapata (bloco sob estaca inclui gaiola vertical e diagonais em X). */
export function papeisPorTipo(tipo: TipoArmaduraUI, formaSapata?: FormaSapataPrev): readonly ArmaduraPapel[] {
  if (tipo === 'footing' && formaSapata === 'blocoEstaca') return PAPEIS_BLOCO_ESTACA;
  return PAPEIS_POR_TIPO[tipo];
}

/** Especificação contextual de opções para tipo+papel (sem opções inertes). */
export function especificacaoPapel(tipo: TipoArmaduraUI, papel: ArmaduraPapel): EspecArmaduraUI {
  return ESPEC_POR_TIPO[tipo]?.[papel] ?? SPEC_FALLBACK;
}

/** Faces oferecidas para a regra conforme o elemento e o papel (vazio quando a face é inerte). */
export function facesDaRegra(tipo: TipoArmaduraUI, papel: ArmaduraPapel): readonly ArmaduraFace[] {
  return especificacaoPapel(tipo, papel).faces;
}

const ROTULO_FACE: Record<ArmaduraFace, keyof Dict> = {
  A: 'arm_face_A',
  B: 'arm_face_B',
  C: 'arm_face_C',
  D: 'arm_face_D',
  ambas: 'arm_face_ambas',
  inferior: 'arm_face_inferior',
  superior: 'arm_face_superior',
  faces: 'arm_face_faces',
  cantos: 'arm_face_cantos',
  lateralA: 'arm_face_lateralA',
  lateralB: 'arm_face_lateralB',
  laterais: 'arm_face_laterais',
};

/** Rótulo contextual da face (no pilar, `ambas` = todas as faces/perímetro). */
export function rotuloFaceDaRegra(
  t: (key: keyof Dict) => string,
  tipo: TipoArmaduraUI,
  face: ArmaduraFace,
): string {
  if (tipo === 'column' && face === 'ambas') return t('arm_face_ambas_perimetro');
  return t(ROTULO_FACE[face]);
}

/** Valor de gancho exposto pela UI ('' = automático; '0' = reta). */
export function valorGanchoUI(v: ArmaduraDef['gancho']): ValorGanchoUI {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number') {
    if (v === 0) return '0';
    if (v === 90 || v === 135 || v === 180) return String(v) as ValorGanchoUI;
    return '';
  }
  const s = String(v).trim().toLowerCase().replace(/°|graus?$/g, '');
  if (s === '' || s === '0' || s === 'reta' || s === 'nenhum' || s === 'nenhuma') return '0';
  if (s === '90' || s === '135' || s === '180') return s as ValorGanchoUI;
  return '';
}

export function modoTerminoArranque(
  regra: Pick<ArmaduraDef, 'arranqueNivelId' | 'arranqueAlturaM'>,
): ModoTerminoArranque {
  if (typeof regra.arranqueNivelId === 'string' && regra.arranqueNivelId.trim() !== '') return 'nivel';
  if (typeof regra.arranqueAlturaM === 'number' && Number.isFinite(regra.arranqueAlturaM)) return 'altura';
  return 'legado';
}

const positive = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const coverM = (r: ArmaduraDef): number => Math.max(0, (r.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm) / 1000);
const bitolaM = (r: ArmaduraDef): number => Math.max(0.001, r.bitolaMm / 1000);
const materialDe = (r: ArmaduraDef): string => (r.material ?? ARMADURA_PADROES.material).trim() || ARMADURA_PADROES.material;

function anguloGanchoPreview(v: ArmaduraDef['gancho'], padrao: number): number {
  if (v === undefined || v === null) return padrao;
  const ui = valorGanchoUI(v);
  if (ui === '0') return 0;
  if (ui === '') return padrao;
  return Number(ui);
}

/** Modo de dobra exposto nos atributos da prévia (`auto` quando ausente/legado). */
function modoDobraPreview(
  r: ArmaduraDef,
  campo: 'dobraInicioModo' | 'dobraFimModo',
): 'auto' | 'ateFaceOposta' | 'fixo' {
  const v = r[campo];
  return v === 'ateFaceOposta' || v === 'fixo' ? v : 'auto';
}

function qtyDe(r: ArmaduraDef, fallback: number, max = 60): number {
  if (typeof r.quantidade === 'number' && Number.isFinite(r.quantidade)) return clamp(Math.round(r.quantidade), 1, max);
  return fallback;
}

const nPorEspacamento = (r: ArmaduraDef, vaoM: number, min = 2, max = 9): number => {
  if (typeof r.quantidade === 'number' && Number.isFinite(r.quantidade)) return clamp(Math.round(r.quantidade), 1, max);
  const sp = typeof r.espacamentoCm === 'number' && r.espacamentoCm > 0 ? r.espacamentoCm / 100 : 0.15;
  return clamp(Math.round(vaoM / Math.max(0.01, sp)) + 1, min, max);
};

function pontosCirculo(raio: number, count: number, fase = Math.PI / 4): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  if (count === 1) return [{ x: 0, y: 0 }];
  return Array.from({ length: count }, (_, i) => {
    const a = fase + (2 * Math.PI * i) / count;
    return { x: raio * Math.cos(a), y: raio * Math.sin(a) };
  });
}

interface CamadaPrev {
  camada: number;
  delta: number;
}

/** Espelha o planejamento real de camadas do modelo (delta = espessura das camadas anteriores + folga). */
function planejarCamadasPrev(
  regras: readonly ArmaduraDef[],
  indices: readonly number[],
  facesDe: (regra: ArmaduraDef) => readonly string[],
): Map<string, CamadaPrev> {
  const out = new Map<string, CamadaPrev>();
  const todasFaces = new Set<string>();
  for (const ri of indices) for (const f of facesDe(regras[ri]!)) todasFaces.add(f);
  for (const faceKey of todasFaces) {
    const entradas = indices.filter((ri) => facesDe(regras[ri]!).includes(faceKey));
    if (entradas.length === 0) continue;
    const atribuidas = new Map<number, number>();
    const usadas = new Set<number>();
    for (const ri of entradas) {
      const c = regras[ri]!.camada;
      if (c !== undefined) {
        atribuidas.set(ri, c);
        usadas.add(c);
      }
    }
    for (const ri of entradas) {
      if (atribuidas.has(ri)) continue;
      let c = 0;
      while (usadas.has(c)) c += 1;
      atribuidas.set(ri, c);
      usadas.add(c);
    }
    const espessura = new Map<number, number>();
    for (const ri of entradas) {
      const c = atribuidas.get(ri)!;
      espessura.set(c, Math.max(espessura.get(c) ?? 0, bitolaM(regras[ri]!)));
    }
    const camadas = [...espessura.keys()].sort((a, b) => a - b);
    let delta = 0;
    for (const c of camadas) {
      for (const ri of entradas) {
        if (atribuidas.get(ri) === c) out.set(`${ri}|${faceKey}`, { camada: c, delta });
      }
      const folgaMm = Math.max(
        0,
        ...entradas.filter((ri) => atribuidas.get(ri) === c).map((ri) => regras[ri]!.folgaCamadaMm ?? 10),
      );
      delta += (espessura.get(c) ?? 0) + folgaMm / 1000;
    }
  }
  return out;
}

interface EnclosurePrev {
  estD: number;
  estCover: number;
  estMaterial: string;
}

function estEnclosurePrev(regras: readonly ArmaduraDef[]): EnclosurePrev {
  let estD = 0;
  let estCover = 0;
  let estMaterial: string = ARMADURA_PADROES.material;
  for (const r of regras) {
    if (r.papel !== 'estribo') continue;
    const d = bitolaM(r);
    if (d > estD) {
      estD = d;
      estMaterial = materialDe(r);
    }
    estCover = Math.max(estCover, coverM(r));
  }
  return { estD, estCover, estMaterial };
}

type ColumnFaceKey = 'A' | 'B' | 'C' | 'D' | 'cantos' | 'ambas' | 'round';

function columnFaceKey(face: ArmaduraFace | undefined): ColumnFaceKey {
  if (face === 'A' || face === 'B' || face === 'C' || face === 'D' || face === 'cantos') return face;
  return 'ambas';
}

function limiteOutroEixo(
  coordAbs: number,
  cNormal: number,
  cOutro: number,
  rho: number,
  limiteBoxOutro: number,
): number {
  if (!(rho > 1e-9)) return limiteBoxOutro;
  if (coordAbs <= cNormal) return Math.min(limiteBoxOutro, cOutro + rho);
  const d = coordAbs - cNormal;
  if (d >= rho) return Math.min(limiteBoxOutro, cOutro);
  return Math.min(limiteBoxOutro, cOutro + Math.sqrt(Math.max(0, rho * rho - d * d)));
}

interface ContornoArredondado {
  hx: number;
  hy: number;
  rho: number;
  cx: number;
  cy: number;
}

function contornoArredondado(hx: number, hy: number, rho: number): ContornoArredondado {
  const r = Math.max(0, Math.min(rho, hx, hy));
  return { hx, hy, rho: r, cx: Math.max(0, hx - r), cy: Math.max(0, hy - r) };
}

function perimetroContorno(c: ContornoArredondado): number {
  return 4 * (c.cx + c.cy) + 2 * Math.PI * c.rho;
}

/** Ponto do contorno arredondado a uma distância de arco `s` do meio da face D (0, +hy), sentido anti-horário. */
function pontoNoContorno(c: ContornoArredondado, s: number): { x: number; y: number } {
  const { hx, hy, rho, cx, cy } = c;
  const arc = (rho * Math.PI) / 2;
  const P = perimetroContorno(c);
  if (!(P > 1e-12)) return { x: 0, y: 0 };
  let t = ((s % P) + P) % P;
  const line = (a: { x: number; y: number }, b: { x: number; y: number }, len: number): { x: number; y: number } | null => {
    if (!(len > 1e-12)) return null;
    if (t <= len + 1e-12) {
      const u = clamp(t / len, 0, 1);
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }
    t -= len;
    return null;
  };
  const arcPiece = (ox: number, oy: number, a0: number, a1: number): { x: number; y: number } | null => {
    if (!(arc > 1e-12)) return null;
    if (t <= arc + 1e-12) {
      const u = clamp(t / arc, 0, 1);
      const a = a0 + (a1 - a0) * u;
      return { x: ox + rho * Math.cos(a), y: oy + rho * Math.sin(a) };
    }
    t -= arc;
    return null;
  };
  return (
    line({ x: 0, y: hy }, { x: -cx, y: hy }, cx) ??
    arcPiece(-cx, cy, Math.PI / 2, Math.PI) ??
    line({ x: -hx, y: cy }, { x: -hx, y: -cy }, 2 * cy) ??
    arcPiece(-cx, -cy, Math.PI, 1.5 * Math.PI) ??
    line({ x: -cx, y: -hy }, { x: cx, y: -hy }, 2 * cx) ??
    arcPiece(cx, -cy, 1.5 * Math.PI, 2 * Math.PI) ??
    line({ x: hx, y: -cy }, { x: hx, y: cy }, 2 * cy) ??
    arcPiece(cx, cy, 0, Math.PI / 2) ??
    line({ x: cx, y: hy }, { x: 0, y: hy }, cx) ?? { x: 0, y: hy }
  );
}

/**
 * Distribuição simétrica pelo contorno interno arredondado, espelhando `distribuirLongitudinaisRetangulo` do modelo:
 * >= 4 = 4 barras nos cantos + restantes proporcionais aos trechos retos das faces (pares opostos simétricos).
 */
function distribuirLongitudinaisRetangulo(
  hx: number,
  hy: number,
  rho: number,
  count: number,
): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  if (!(hx > 1e-9 && hy > 1e-9)) return [];
  if (count === 1) return [{ x: 0, y: 0 }];
  if (count === 2) return [{ x: -hx, y: 0 }, { x: hx, y: 0 }];
  const c = contornoArredondado(hx, hy, rho);
  const dx = c.rho / Math.SQRT2;
  const bx = c.cx + dx;
  const by = c.cy + dx;
  const cantos = [
    { x: -bx, y: -by },
    { x: bx, y: -by },
    { x: bx, y: by },
    { x: -bx, y: by },
  ];
  if (count === 4) return cantos;
  if (count > 4) {
    const Lv = 2 * c.cy;
    const Lh = 2 * c.cx;
    const extras = count - 4;
    const pares = Math.floor(extras / 2);
    const sobra = extras % 2;
    if (!(Lv + Lh > 1e-12)) {
      const P0 = perimetroContorno(c);
      if (!(P0 > 1e-12)) return [{ x: 0, y: 0 }];
      return Array.from({ length: count }, (_, k) => pontoNoContorno(c, (k * P0) / count));
    }
    let nV = 0;
    let nH = 0;
    for (let k = 0; k < pares; k++) {
      const scoreV = Lv > 0 ? Lv / (nV + 1) : Number.NEGATIVE_INFINITY;
      const scoreH = Lh > 0 ? Lh / (nH + 1) : Number.NEGATIVE_INFINITY;
      if (scoreV >= scoreH) nV += 1;
      else nH += 1;
    }
    const posicoes = (meia: number, n: number): number[] =>
      n > 0 ? Array.from({ length: n }, (_, k) => -meia + (2 * meia * (k + 1)) / (n + 1)) : [];
    const out = [...cantos];
    for (const t of posicoes(c.cy, nV)) out.push({ x: -hx, y: t }, { x: hx, y: t });
    for (const t of posicoes(c.cx, nH)) out.push({ x: t, y: -hy });
    for (const t of posicoes(c.cx, nH + sobra)) out.push({ x: t, y: hy });
    return out;
  }
  const P = perimetroContorno(c);
  if (!(P > 1e-12)) return [{ x: 0, y: 0 }];
  return Array.from({ length: count }, (_, k) => pontoNoContorno(c, (k * P) / count));
}

function meiaLarguraVigaUtil(zAbs: number, Lx0: number, Cx: number, Cy: number, rho: number): number {
  if (!(rho > 1e-9)) return Math.max(0, Lx0);
  if (zAbs <= Cy) return Math.max(0, Lx0);
  const dz = zAbs - Cy;
  if (dz >= rho) return Math.max(0, Math.min(Lx0, Cx));
  return Math.max(0, Math.min(Lx0, Cx + Math.sqrt(Math.max(0, rho * rho - dz * dz))));
}

type PeleSide = 'lateralA' | 'lateralB';

function peleSidesDe(face: ArmaduraFace | undefined): PeleSide[] {
  if (face === 'lateralA') return ['lateralA'];
  if (face === 'lateralB') return ['lateralB'];
  return ['lateralA', 'lateralB'];
}

function beamFaces(face: ArmaduraFace | undefined): Array<'inferior' | 'superior'> {
  if (face === 'ambas' || face === 'faces') return ['superior', 'inferior'];
  if (face === 'superior' || face === 'B') return ['superior'];
  return ['inferior'];
}

function wallSidesPreview(face: ArmaduraFace | undefined): Array<'A' | 'B'> {
  if (face === 'A') return ['A'];
  if (face === 'B') return ['B'];
  return ['A', 'B'];
}

function surfaceFacesPreview(face: ArmaduraFace | undefined): Array<'inferior' | 'superior'> {
  if (face === 'ambas' || face === 'faces') return ['inferior', 'superior'];
  if (face === 'superior' || face === 'B') return ['superior'];
  return ['inferior'];
}

function estacoesFaixa(inicio: number, fim: number, def: ArmaduraDef, defaultSpacingCm: number, cap = 40): number[] {
  const span = fim - inicio;
  if (!(span > 1e-9)) return [inicio];
  if (def.quantidade !== undefined) {
    const n = clamp(Math.round(def.quantidade), 1, cap);
    if (n === 1) return [(inicio + fim) / 2];
    return Array.from({ length: n }, (_, i) => inicio + (span * i) / (n - 1));
  }
  const sp = Math.max(1e-4, (def.espacamentoCm ?? defaultSpacingCm) / 100);
  const n = clamp(Math.ceil(span / sp), 1, cap);
  return Array.from({ length: n + 1 }, (_, i) => inicio + (span * i) / n);
}

function estacoesCentradasFaixa(inicio: number, fim: number, def: ArmaduraDef, defaultSpacingCm: number, cap = 40): number[] {
  const span = fim - inicio;
  if (!(span > 1e-9)) return [(inicio + fim) / 2];
  let k: number;
  if (def.quantidade !== undefined) {
    k = clamp(Math.round(def.quantidade), 1, cap);
  } else {
    const sp = Math.max(1e-4, (def.espacamentoCm ?? defaultSpacingCm) / 100);
    k = clamp(Math.ceil(span / sp) + 1, 1, cap);
  }
  if (k === 1) return [(inicio + fim) / 2];
  return Array.from({ length: k }, (_, i) => inicio + (span * (i + 1)) / (k + 1));
}

/** Posições lineares de `n` barras entre `a` e `b`: 1 barra no centro; 2+ incluem as duas extremidades. */
function posicoesLinha(n: number, a: number, b: number): number[] {
  const q = Math.max(1, Math.round(n));
  if (q === 1) return [(a + b) / 2];
  return Array.from({ length: q }, (_, k) => a + ((b - a) * k) / (q - 1));
}

function regrasEmOrdem(
  tipo: TipoArmaduraUI,
  regras: readonly ArmaduraDef[],
  formaSapata?: FormaSapataPrev,
): Array<{ r: ArmaduraDef; i: number }> {
  const ordem = papeisPorTipo(tipo, formaSapata);
  const rank = (p: ArmaduraPapel): number => {
    const k = ordem.indexOf(p);
    return k < 0 ? ordem.length : k;
  };
  return regras
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r.papel) - rank(b.r.papel) || a.i - b.i);
}

function classeDot(papel: ArmaduraPapel, sel: boolean, extra = ''): string {
  return `arm-svg-dot arm-svg-c-${papel}${sel ? ' arm-svg-sel' : ''}${extra ? ` ${extra}` : ''}`;
}

function classeLinha(papel: ArmaduraPapel, sel: boolean, extra = ''): string {
  return `arm-svg-line arm-svg-c-${papel}${sel ? ' arm-svg-sel' : ''}${extra ? ` ${extra}` : ''}`;
}

function eventosSelecao(
  indice: number,
  disabled: boolean | undefined,
  onSelecionar: (i: number) => void,
  rotulo?: string,
): {
  role: 'button';
  tabIndex: number;
  'aria-label': string | undefined;
  onClick: () => void;
  onKeyDown: (e: ReactKeyboardEvent<SVGGElement>) => void;
} {
  return {
    role: 'button',
    tabIndex: disabled ? -1 : 0,
    'aria-label': rotulo,
    onClick: () => {
      if (!disabled) onSelecionar(indice);
    },
    onKeyDown: (e) => {
      if (disabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelecionar(indice);
      }
    },
  };
}

interface FormaProps {
  regras: readonly ArmaduraDef[];
  selecionada: number;
  resumos?: readonly string[];
  disabled?: boolean;
  onSelecionar: (indice: number) => void;
  onFace: (indice: number, face: ArmaduraFace) => void;
  geometria?: GeometriaPreviaArmadura;
  niveis?: readonly NivelPreviaArmadura[];
  formaSapata?: FormaSapataPrev;
}

function eventosFace(
  face: ArmaduraFace,
  ativo: ArmaduraDef | undefined,
  tipo: TipoArmaduraUI,
  disabled: boolean | undefined,
  indice: number,
  rotulo: string,
  onFace: (indice: number, face: ArmaduraFace) => void,
): {
  role?: 'button';
  tabIndex?: number;
  'aria-label'?: string;
  className?: string;
  onClick?: () => void;
  onKeyDown?: (e: ReactKeyboardEvent<SVGGElement>) => void;
} {
  if (!ativo || disabled || !facesDaRegra(tipo, ativo.papel).includes(face)) return {};
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': rotulo,
    className: 'arm-svg-face-g',
    onClick: () => onFace(indice, face),
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onFace(indice, face);
      }
    },
  };
}

function ganchoRetangular(x0: number, y0: number, x1: number, y1: number, ang: number): ReactElement | null {
  if (!(ang > 0)) return null;
  const dx = Math.min(9, Math.max(3, (x1 - x0) * 0.2));
  const dy = Math.min(9, Math.max(3, (y1 - y0) * 0.2));
  return (
    <path
      d={`M${x1 - dx} ${y0 + 1} l-3 5 M${x1 - 1} ${y0 + dy} l-5 3`}
      fill="none"
      className="arm-svg-gancho"
      data-gancho={ang}
    />
  );
}

/**
 * Estribo circular (espelha `estriboCircular2D`): anel circular completo (raio `r` constante, sem curva de transição
 * para dentro) fechado tangencialmente por um **gancho em U** (arcos de dobra em torno de `C = (r − R, 0)`; com o
 * padrão de 90° as pontas entram paralelas, uma de cada lado da barra). `ang = 0` = anel fechado exato sem ganchos.
 */
function estriboCirculoPreview(
  r: number,
  ang: number,
): { corpo: Array<[number, number]>; ganchos: Array<Array<[number, number]>> } {
  const N = 64;
  if (!(ang > 0)) {
    const loop: Array<[number, number]> = [];
    for (let i = 0; i <= N; i++) {
      const a = (2 * Math.PI * i) / N;
      loop.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    return { corpo: loop, ganchos: [] };
  }
  const A = Math.min(180, Math.max(90, ang));
  const rad = (graus: number): number => (graus * Math.PI) / 180;
  const R = Math.max(2.2, r * 0.16);
  const tail = Math.max(3, r * 0.28);
  const cxH = r - R;
  const anguloTopo = A;
  const anguloBase = -A;
  const varredura = Math.abs(anguloTopo - anguloBase);
  const passosTotais = Math.max(4, Math.round(varredura / 22.5));
  const passosPre = Math.max(1, Math.round(passosTotais * 0.5));
  const passosPos = Math.max(1, passosTotais - passosPre);
  const cw = (graus: number): [number, number] => [Math.sin(rad(graus)), -Math.cos(rad(graus))];
  const pt = (cx: number, cy: number, diam: number, graus: number): [number, number] => [
    cx + diam * Math.cos(rad(graus)),
    cy + diam * Math.sin(rad(graus)),
  ];
  const arco = (ini: number, fim: number, passos: number): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let i = 0; i <= passos; i++) out.push(pt(cxH, 0, R, ini + ((fim - ini) * i) / passos));
    return out;
  };
  const arcoPre = arco(anguloTopo, 0, passosPre);
  const arcoPos = arco(0, anguloBase, passosPos);
  const P1 = arcoPre[0]!;
  const P2 = arcoPos[arcoPos.length - 1]!;
  const t1 = cw(anguloTopo);
  const t2 = cw(anguloBase);
  const E1: [number, number] = [P1[0] - tail * t1[0], P1[1] - tail * t1[1]];
  const E2: [number, number] = [P2[0] + tail * t2[0], P2[1] + tail * t2[1]];
  // Anel circular completo (raio constante r), começando e terminando no ponto de tangência T = (r, 0).
  const corpo: Array<[number, number]> = [];
  for (let i = 0; i <= N; i++) corpo.push(pt(0, 0, r, (-360 * i) / N));
  return { corpo, ganchos: [[E1, ...arcoPre], [...arcoPos, E2]] };
}

function caminhoCircular(cx: number, cy: number, pts: Array<[number, number]>): string {
  return `M${pts.map(([x, y]) => `${(cx + x).toFixed(2)} ${(cy - y).toFixed(2)}`).join(' L')}`; // units-ok: coordenada de caminho SVG, não é texto
}

/**
 * Marcas de gancho nas duas pontas de uma malha, dobrando para dentro da espessura (`dirY < 0` = para cima; `dirY > 0`
 * = para baixo). O ângulo real fica em `data-gancho` para os testes e a leitura visual.
 */
function marcasGanchoMalha(
  xa: number,
  xb: number,
  y: number,
  dirY: number,
  ang: number,
  classeCor: string,
): ReactElement | null {
  if (!(ang > 0)) return null;
  const d = dirY < 0 ? -1 : 1;
  const l = 4;
  const inicio = `M${xa.toFixed(2)} ${y.toFixed(2)} q1 ${(d * 0.6).toFixed(2)} 1 ${(d * 1.6).toFixed(2)} v${d * (l - 1.6)}`; // units-ok: coordenada de caminho SVG, não é texto
  const fim = `M${xb.toFixed(2)} ${y.toFixed(2)} q-1 ${(d * 0.6).toFixed(2)} -1 ${(d * 1.6).toFixed(2)} v${d * (l - 1.6)}`; // units-ok: coordenada de caminho SVG, não é texto
  return (
    <g data-gancho-malha={ang}>
      <path d={inicio} fill="none" className={`arm-svg-gancho ${classeCor}`} data-gancho={ang} data-gancho-ponta="inicio" />
      <path d={fim} fill="none" className={`arm-svg-gancho ${classeCor}`} data-gancho={ang} data-gancho-ponta="fim" />
    </g>
  );
}

/** Dois ganchos de fechamento cruzando/abraçando o canto do laço perimetral (estilo pilar/viga). */
function ganchosPerimetralLinha(xCanto: number, yLinha: number, ang: number, classeCor: string): ReactElement | null {
  if (!(ang > 0)) return null;
  const x = xCanto;
  const y = yLinha;
  return (
    <>
      <path
        d={`M${(x - 9).toFixed(2)} ${(y - 2.5).toFixed(2)} Q${(x - 4.5).toFixed(2)} ${(y - 2.5).toFixed(2)} ${(x - 4.5).toFixed(2)} ${(y + 2.5).toFixed(2)} Q${(x - 4.5).toFixed(2)} ${(y + 4.5).toFixed(2)} ${(x - 1).toFixed(2)} ${(y + 4).toFixed(2)}`} // units-ok: coordenada de caminho SVG, não é texto
        fill="none"
        className={`arm-svg-gancho ${classeCor}`}
        data-gancho={ang}
        data-gancho-fechamento="1"
      />
      <path
        d={`M${(x - 9).toFixed(2)} ${(y + 2.5).toFixed(2)} Q${(x - 4.5).toFixed(2)} ${(y + 2.5).toFixed(2)} ${(x - 4.5).toFixed(2)} ${(y - 2.5).toFixed(2)} Q${(x - 4.5).toFixed(2)} ${(y - 4.5).toFixed(2)} ${(x - 1).toFixed(2)} ${(y - 4).toFixed(2)}`} // units-ok: coordenada de caminho SVG, não é texto
        fill="none"
        className={`arm-svg-gancho ${classeCor}`}
        data-gancho={ang}
        data-gancho-fechamento="2"
      />
    </>
  );
}

const SECAO = { cx: 80, cy: 72, maxW: 86, maxH: 104 };

interface SecaoFit {
  wM: number;
  dM: number;
  scale: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

function fitSection(widthM: number | undefined, depthM: number | undefined, fallbackW: number, fallbackD: number): SecaoFit {
  const wM = positive(widthM) || fallbackW;
  const dM = positive(depthM) || fallbackD;
  const scale = Math.min(SECAO.maxW / wM, SECAO.maxH / dM);
  return { wM, dM, scale, w: wM * scale, h: dM * scale, cx: SECAO.cx, cy: SECAO.cy };
}

function FormaColuna({
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
  onFace,
  geometria,
}: FormaProps): ReactElement {
  const round = geometria?.shape === 'round';
  const secaoArmaduraQuadrada = round && geometria?.secaoArmadura === 'quadrada';
  const diamM = positive(geometria?.widthM) || positive(geometria?.depthM) || 0.3;
  const fitRect = fitSection(geometria?.widthM, geometria?.depthM, 0.3, 0.4);
  const scale = round ? Math.min(SECAO.maxW, SECAO.maxH) / diamM : fitRect.scale;
  const wM = round ? diamM : fitRect.wM;
  const dM = round ? diamM : fitRect.dM;
  const w = round ? diamM * scale : fitRect.w;
  const h = round ? diamM * scale : fitRect.h;
  const cx = SECAO.cx;
  const cy = SECAO.cy;
  const left = cx - w / 2;
  const right = cx + w / 2;
  const top = cy - h / 2;
  const bottom = cy + h / 2;
  const ativo = regras[selecionada];
  const enc = estEnclosurePrev(regras);
  const indicesLong = regras.map((r, i) => (r.papel === 'longitudinal' ? i : -1)).filter((i) => i >= 0);
  const planoLong = planejarCamadasPrev(regras, indicesLong, (r) =>
    [round ? 'round' : columnFaceKey(r.face)],
  );
  const maxRadLong = Math.max(0, ...indicesLong.map((i) => bitolaM(regras[i]!) / 2));
  const faceEv = (face: ArmaduraFace, rotulo: string) =>
    eventosFace(face, ativo, 'column', disabled, selecionada, rotulo, onFace);
  const px = (xm: number): number => cx + xm * scale;
  const py = (ym: number): number => cy - ym * scale;

  return (
    <>
      {round ? (
        <circle cx={cx} cy={cy} r={w / 2} className="arm-svg-concreto" data-forma="round" />
      ) : (
        <rect x={left} y={top} width={w} height={h} rx={2} className="arm-svg-concreto" data-forma="rect" />
      )}
      <g {...faceEv('A', 'A')}>
        <text x={left - 11} y={cy} className="arm-svg-face-label">A</text>
      </g>
      <g {...faceEv('B', 'B')}>
        <text x={right + 11} y={cy} className="arm-svg-face-label">B</text>
      </g>
      <g {...faceEv('C', 'C')}>
        <text x={cx} y={bottom + 11} className="arm-svg-face-label">C</text>
      </g>
      <g {...faceEv('D', 'D')}>
        <text x={cx} y={top - 7} className="arm-svg-face-label">D</text>
      </g>
      {regrasEmOrdem('column', regras).map(({ r, i }) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        const sel = selecionada === i;
        const d = bitolaM(r);
        const rad = d / 2;
        if (r.papel === 'estribo') {
          const cover = coverM(r);
          const R = raioDobraCentroM(r.bitolaMm, materialDe(r));
          const anelCircular = round && !secaoArmaduraQuadrada;
          const ang = anguloGanchoPreview(r.gancho, anelCircular ? ARMADURA_PADROES.ganchoEstriboCircularGraus : ARMADURA_PADROES.ganchoEstriboGraus);
          if (round && secaoArmaduraQuadrada) {
            // Gaiola quadrada inscrita no concreto circular (mesma construção do gerador): quadrado arredondado
            // com cantos sobre o raio interno disponível (`W = R + (maxRad - R)/√2`).
            const maxRadCenter = Math.max(0, wM / 2 - cover - rad);
            const W = maxRadCenter > R ? R + (maxRadCenter - R) / Math.SQRT2 : maxRadCenter;
            if (!(W > 0)) return null;
            const x0 = px(-W);
            const x1 = px(W);
            const y0 = py(W);
            const y1 = py(-W);
            const rx = clamp(R * scale, 0, Math.min(x1 - x0, y1 - y0) / 2);
            return (
              <g
                key={i}
                {...ev}
                data-indice={i}
                className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}
              >
                <g data-papel="estribo" data-indice={i} data-estribo="retangular" data-secao-armadura="quadrada">
                  <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={rx} className={classeLinha('estribo', sel, 'arm-svg-estribo')} />
                  {ganchoRetangular(x0, y0, x1, y1, ang)}
                </g>
              </g>
            );
          }
          if (round) {
            const W = wM / 2 - cover - rad;
            if (!(W > 0)) return null;
            const rPx = W * scale;
            const circ = estriboCirculoPreview(rPx, ang);
            return (
              <g
                key={i}
                {...ev}
                data-indice={i}
                className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}
              >
                <g data-papel="estribo" data-indice={i} data-estribo="circular">
                  <path
                    d={caminhoCircular(cx, cy, circ.corpo)}
                    fill="none"
                    className={classeLinha('estribo', sel, 'arm-svg-estribo')}
                  />
                  {circ.ganchos.length > 0 && (
                    <g data-gancho-fechamento="circular">
                      {circ.ganchos.map((pts, k) => (
                        <path
                          key={k}
                          d={caminhoCircular(cx, cy, pts)}
                          fill="none"
                          className="arm-svg-gancho"
                          data-gancho={ang}
                          data-gancho-ponta={k === 0 ? 'inicio' : 'fim'}
                        />
                      ))}
                    </g>
                  )}
                </g>
              </g>
            );
          }
          const W = wM / 2 - cover - rad;
          const H = dM / 2 - cover - rad;
          if (!(W > 0 && H > 0)) return null;
          const x0 = px(-W);
          const y0 = py(H);
          const x1 = px(W);
          const y1 = py(-H);
          const rx = clamp(R * scale, 0, Math.min(x1 - x0, y1 - y0) / 2);
          return (
            <g
              key={i}
              {...ev}
              data-indice={i}
              className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}
            >
              <g data-papel="estribo" data-indice={i} data-estribo="retangular">
                <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={rx} className={classeLinha('estribo', sel, 'arm-svg-estribo')} />
                {ganchoRetangular(x0, y0, x1, y1, ang)}
              </g>
            </g>
          );
        }
        if (r.papel !== 'longitudinal') return null;
        const cover = coverM(r);
        const coverInside = Math.max(cover, enc.estCover);
        const estD = enc.estD;
        const faceKey = round ? 'round' : columnFaceKey(r.face);
        const camadaInfo = planoLong.get(`${i}|${faceKey}`) ?? { camada: r.camada ?? 0, delta: 0 };
        const delta = camadaInfo.delta;
        const faceEfetiva = columnFaceKey(r.face);
        const pontos: Array<{ x: number; y: number }> = [];
        if (round && secaoArmaduraQuadrada) {
          // 4 barras nos cantos da gaiola quadrada inscrita no círculo (espelha `generatePileArmor`/pilar quadrado):
          // o canto respeita o estribo quadrado e o cobrimento radial (`aCanto = min(aStirMax, aBarMax)`).
          const radEst = estD / 2;
          const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, enc.estMaterial) : 0;
          const maxRadCenter = Math.max(0, wM / 2 - enc.estCover - radEst);
          const Wcage = maxRadCenter > Rst ? Rst + (maxRadCenter - Rst) / Math.SQRT2 : maxRadCenter;
          const aStirMax = Wcage - rad - radEst;
          const aBarMax = Math.max(0, (wM / 2 - cover - rad) / Math.SQRT2);
          const aCanto = Math.min(aStirMax, aBarMax) - delta;
          if (!(aCanto > 1e-6)) return null;
          pontos.push(
            { x: px(-aCanto), y: py(-aCanto) },
            { x: px(aCanto), y: py(-aCanto) },
            { x: px(aCanto), y: py(aCanto) },
            { x: px(-aCanto), y: py(aCanto) },
          );
        } else if (round) {
          const rInner = wM / 2 - coverInside - estD - rad;
          const rLayer = rInner - delta;
          if (!(rLayer > rad)) return null;
          const sp = Math.max(1e-3, (r.espacamentoCm ?? 15) / 100);
          const innerPerim = 2 * Math.PI * rInner;
          const count = r.quantidade !== undefined
            ? qtyDe(r, 4)
            : clamp(Math.max(6, Math.ceil(innerPerim / sp)), 1, 60);
          pontos.push(...pontosCirculo(rLayer, count).map((p) => ({ x: px(p.x), y: py(p.y) })));
        } else {
          const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, enc.estMaterial) : 0;
          const rhoBase = estD > 0 ? Rst - estD / 2 - rad : 0;
          const rhoPerim = Math.max(0, rhoBase);
          const Lx0 = wM / 2 - coverInside - estD - rad;
          const Ly0 = dM / 2 - coverInside - estD - rad;
          if (!(Lx0 > 1e-6 && Ly0 > 1e-6)) return null;
          const recuoCanto = rad + maxRadLong + 0.002;
          const hxL = Lx0 - delta;
          const hyL = Ly0 - delta;
          if (!(hxL > 1e-6 && hyL > 1e-6)) return null;
          if (faceEfetiva === 'cantos') {
            const canto = contornoArredondado(hxL, hyL, rhoBase - delta);
            const dx = canto.rho / Math.SQRT2;
            const bx = canto.cx + dx;
            const by = canto.cy + dx;
            pontos.push(
              { x: px(-bx), y: py(-by) },
              { x: px(bx), y: py(-by) },
              { x: px(bx), y: py(by) },
              { x: px(-bx), y: py(by) },
            );
          } else if (faceEfetiva === 'A' || faceEfetiva === 'B' || faceEfetiva === 'C' || faceEfetiva === 'D') {
            const faceC = faceEfetiva === 'C' || faceEfetiva === 'D';
            const cont = contornoArredondado(hxL, hyL, rhoBase - delta);
            const coordAbs = faceC ? cont.hy : cont.hx;
            const alongMax = faceC ? cont.cx : cont.cy;
            let limit = alongMax - recuoCanto;
            if (!(limit > 1e-6)) limit = 0;
            let count: number;
            if (r.quantidade !== undefined) count = clamp(Math.round(r.quantidade), 1, 60);
            else {
              const sp = Math.max(1e-3, (r.espacamentoCm ?? 15) / 100);
              count = limit > 1e-6 ? clamp(Math.ceil((2 * limit) / sp) + 1, 1, 60) : 1;
            }
            if (!(limit > 1e-6)) {
              const xm = faceC ? 0 : faceEfetiva === 'A' ? -coordAbs : coordAbs;
              const ym = faceC ? (faceEfetiva === 'C' ? -coordAbs : coordAbs) : 0;
              pontos.push({ x: px(xm), y: py(ym) });
            } else {
              for (let k = 0; k < count; k++) {
                const t = count === 1 ? 0 : -limit + (2 * limit * k) / (count - 1);
                const xm = faceC ? t : faceEfetiva === 'A' ? -coordAbs : coordAbs;
                const ym = faceC ? (faceEfetiva === 'C' ? -coordAbs : coordAbs) : t;
                pontos.push({ x: px(xm), y: py(ym) });
              }
            }
          } else {
            const sp = Math.max(1e-3, (r.espacamentoCm ?? 15) / 100);
            const innerPerim = 4 * (Lx0 + Ly0) - 8 * rhoPerim + 2 * Math.PI * rhoPerim;
            const count = r.quantidade !== undefined
              ? qtyDe(r, 4)
              : clamp(Math.max(4, Math.ceil(innerPerim / sp)), 4, 60);
            pontos.push(...distribuirLongitudinaisRetangulo(hxL, hyL, rhoBase - delta, count).map((p) => ({ x: px(p.x), y: py(p.y) })));
          }
        }
        return (
          <g
            key={i}
            {...ev}
            data-indice={i}
            className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}
          >
            <g
              data-papel="longitudinal"
              data-face={faceEfetiva}
              data-camada={camadaInfo.camada}
              data-indice={i}
              data-forma={secaoArmaduraQuadrada ? 'quadrada' : round ? 'round' : 'rect'}
              data-secao-armadura={secaoArmaduraQuadrada ? 'quadrada' : undefined}
              data-dobra-inicio={modoDobraPreview(r, 'dobraInicioModo')}
              data-dobra-fim={modoDobraPreview(r, 'dobraFimModo')}
            >
              {pontos.map((p, k) => (
                <circle
                  key={k}
                  cx={p.x}
                  cy={p.y}
                  r={sel ? 3.1 : 2.5}
                  className={classeDot('longitudinal', sel)}
                />
              ))}
            </g>
          </g>
        );
      })}
    </>
  );
}

function FormaViga({
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
  onFace,
  geometria,
}: FormaProps): ReactElement {
  const fit = fitSection(geometria?.widthM, geometria?.depthM, 0.15, 0.4);
  const { wM, dM, scale, w, h, cx, cy } = fit;
  const left = cx - w / 2;
  const right = cx + w / 2;
  const top = cy - h / 2;
  const bottom = cy + h / 2;
  const ativo = regras[selecionada];
  const enc = estEnclosurePrev(regras);
  const indicesLong = regras.map((r, i) => (r.papel === 'longitudinal' ? i : -1)).filter((i) => i >= 0);
  const planoLong = planejarCamadasPrev(regras, indicesLong, (r) => beamFaces(r.face));
  const indicesPele = regras.map((r, i) => (r.papel === 'pele' ? i : -1)).filter((i) => i >= 0);
  const planoPele = planejarCamadasPrev(regras, indicesPele, (r) => peleSidesDe(r.face));
  const faceEv = (face: ArmaduraFace, rotulo: string) =>
    eventosFace(face, ativo, 'beam', disabled, selecionada, rotulo, onFace);
  const px = (xm: number): number => cx + xm * scale;
  const py = (ym: number): number => cy - ym * scale;
  // Ocupação real dos longitudinais na seção (s, z) para a pele encolher o intervalo como no gerador.
  const ocupadosLongViga: Array<{ s: number; z: number; r: number }> = [];
  for (let ri = 0; ri < regras.length; ri++) {
    const r = regras[ri]!;
    if (r.papel !== 'longitudinal') continue;
    const d = bitolaM(r);
    const rad = d / 2;
    const coverInside = Math.max(coverM(r), enc.estCover);
    const estD = enc.estD;
    const folga = (r.folgaCamadaMm ?? 10) / 1000;
    const Lx0 = wM / 2 - coverInside - estD - rad;
    if (!(Lx0 > 1e-6)) continue;
    const W = wM / 2 - enc.estCover - estD / 2;
    const H = dM / 2 - enc.estCover - estD / 2;
    const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, enc.estMaterial) : 0;
    const Cx = Math.max(0, W - Rst);
    const Cy = Math.max(0, H - Rst);
    const rho = estD > 0 ? Rst - estD / 2 - rad : 0;
    const qty = r.quantidade !== undefined
      ? clamp(Math.round(r.quantidade), 1, 60)
      : clamp(Math.max(1, Math.ceil(wM / Math.max(1e-3, (r.espacamentoCm ?? 15) / 100))), 1, 60);
    for (const face of beamFaces(r.face)) {
      const info = planoLong.get(`${ri}|${face}`) ?? { camada: r.camada ?? 0, delta: 0 };
      let restantes = qty;
      let camadaExtra = 0;
      while (restantes > 0 && camadaExtra < 30) {
        const delta = info.delta + camadaExtra * (d + folga);
        const zOff = coverInside + estD + delta + rad;
        if (zOff > dM / 2 - rad + 1e-9) break;
        const zRel = dM / 2 - zOff;
        const xMax = meiaLarguraVigaUtil(zRel, Lx0, Cx, Cy, rho);
        if (!(xMax > 1e-9)) break;
        const passo = d * 1.05 + 0.002;
        const cap = Math.max(1, Math.floor((2 * xMax) / passo + 1e-9) + 1);
        const n = Math.min(restantes, cap);
        const yRel = face === 'inferior' ? -dM / 2 + zOff : dM / 2 - zOff;
        for (let k = 0; k < n; k++) {
          const xm = n === 1 ? 0 : -xMax + (2 * xMax * k) / (n - 1);
          ocupadosLongViga.push({ s: xm, z: yRel, r: rad });
        }
        restantes -= n;
        camadaExtra += 1;
      }
    }
  }

  return (
    <>
      <rect x={left} y={top} width={w} height={h} rx={2} className="arm-svg-concreto" data-forma="rect" />
      <g {...faceEv('superior', 'S')}>
        <text x={cx} y={top - 7} className="arm-svg-face-label">S</text>
      </g>
      <g {...faceEv('inferior', 'I')}>
        <text x={cx} y={bottom + 12} className="arm-svg-face-label">I</text>
      </g>
      <g {...faceEv('lateralA', 'L')}>
        <text x={left - 10} y={cy} className="arm-svg-face-label">L</text>
      </g>
      <g {...faceEv('lateralB', 'R')}>
        <text x={right + 10} y={cy} className="arm-svg-face-label">R</text>
      </g>
      {regrasEmOrdem('beam', regras).map(({ r, i }) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        const sel = selecionada === i;
        const d = bitolaM(r);
        const rad = d / 2;
        if (r.papel === 'estribo') {
          const cover = coverM(r);
          const R = raioDobraCentroM(r.bitolaMm, materialDe(r));
          const ang = anguloGanchoPreview(r.gancho, ARMADURA_PADROES.ganchoEstriboGraus);
          const W = wM / 2 - cover - rad;
          const H = dM / 2 - cover - rad;
          if (!(W > 0 && H > 0)) return null;
          const x0 = px(-W);
          const y0 = py(H);
          const x1 = px(W);
          const y1 = py(-H);
          const rx = clamp(R * scale, 0, Math.min(x1 - x0, y1 - y0) / 2);
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              <g data-papel="estribo" data-indice={i} data-estribo="retangular">
                <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={rx} className={classeLinha('estribo', sel, 'arm-svg-estribo')} />
                {ganchoRetangular(x0, y0, x1, y1, ang)}
              </g>
            </g>
          );
        }
        if (r.papel === 'longitudinal') {
          const cover = coverM(r);
          const coverInside = Math.max(cover, enc.estCover);
          const estD = enc.estD;
          const folga = (r.folgaCamadaMm ?? 10) / 1000;
          const faces = beamFaces(r.face);
          const Lx0 = wM / 2 - coverInside - estD - rad;
          if (!(Lx0 > 1e-6)) return null;
          const W = wM / 2 - enc.estCover - estD / 2;
          const H = dM / 2 - enc.estCover - estD / 2;
          const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, enc.estMaterial) : 0;
          const Cx = Math.max(0, W - Rst);
          const Cy = Math.max(0, H - Rst);
          const rho = estD > 0 ? Rst - estD / 2 - rad : 0;
          const qty = r.quantidade !== undefined
            ? clamp(Math.round(r.quantidade), 1, 60)
            : clamp(Math.max(1, Math.ceil(wM / Math.max(1e-3, (r.espacamentoCm ?? 15) / 100))), 1, 60);
          // Uma regra pode cobrir as duas faces (ambas): a mesma quantidade vai para superior e inferior.
          const renderFace = (f: 'superior' | 'inferior'): Array<{ camada: number; pontos: Array<{ x: number; y: number }> }> => {
            const info = planoLong.get(`${i}|${f}`) ?? { camada: r.camada ?? 0, delta: 0 };
            const out: Array<{ camada: number; pontos: Array<{ x: number; y: number }> }> = [];
            let restantes = qty;
            let camadaExtra = 0;
            while (restantes > 0 && camadaExtra < 30) {
              const delta = info.delta + camadaExtra * (d + folga);
              const zOff = coverInside + estD + delta + rad;
              if (zOff > dM / 2 - rad + 1e-9) break;
              const zRel = dM / 2 - zOff;
              const xMax = meiaLarguraVigaUtil(zRel, Lx0, Cx, Cy, rho);
              if (!(xMax > 1e-9)) break;
              const passo = d * 1.05 + 0.002;
              const cap = Math.max(1, Math.floor((2 * xMax) / passo + 1e-9) + 1);
              const n = Math.min(restantes, cap);
              const yRel = f === 'inferior' ? -dM / 2 + zOff : dM / 2 - zOff;
              const pontos = Array.from({ length: n }, (_, k) => {
                const xm = n === 1 ? 0 : -xMax + (2 * xMax * k) / (n - 1);
                return { x: px(xm), y: py(yRel) };
              });
              out.push({ camada: info.camada + camadaExtra, pontos });
              restantes -= n;
              camadaExtra += 1;
            }
            return out;
          };
          const porFace = faces.map((f) => ({ face: f, grupos: renderFace(f) }));
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              {porFace.flatMap(({ face: f, grupos }) =>
                grupos.map((g, gi) => (
                  <g
                    key={`${f}-${gi}`}
                    data-papel="longitudinal"
                    data-face={f}
                    data-camada={g.camada}
                    data-indice={i}
                    data-regra-face={r.face ?? 'inferior'}
                    data-dobra-inicio={modoDobraPreview(r, 'dobraInicioModo')}
                    data-dobra-fim={modoDobraPreview(r, 'dobraFimModo')}
                  >
                    {g.pontos.map((p, k) => (
                      <circle key={k} cx={p.x} cy={p.y} r={sel ? 3.1 : 2.5} className={classeDot('longitudinal', sel)} />
                    ))}
                  </g>
                )),
              )}
            </g>
          );
        }
        if (r.papel === 'pele') {
          const cover = coverM(r);
          const coverInside = Math.max(cover, enc.estCover);
          const estD = enc.estD;
          const Lx0 = wM / 2 - coverInside - estD - rad;
          const Lz0 = dM / 2 - coverInside - estD - rad;
          if (!(Lx0 > 1e-6 && Lz0 > 1e-6)) return null;
          const W = wM / 2 - enc.estCover - estD / 2;
          const H = dM / 2 - enc.estCover - estD / 2;
          const Rst = estD > 0 ? raioDobraCentroM(estD * 1000, enc.estMaterial) : 0;
          const Cx = Math.max(0, W - Rst);
          const Cy = Math.max(0, H - Rst);
          const rho = estD > 0 ? Rst - estD / 2 - rad : 0;
          const sides = peleSidesDe(r.face);
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              {sides.map((side) => {
                const info = planoPele.get(`${i}|${side}`) ?? { camada: r.camada ?? 0, delta: 0 };
                const lateralAbs = Lx0 - info.delta;
                if (!(lateralAbs > 1e-6)) return null;
                const zMaxBase = limiteOutroEixo(lateralAbs, Cx, Cy, rho, Lz0);
                const zSpan = Math.max(0, zMaxBase - rad - 0.002);
                if (!(zSpan > 1e-6)) return null;
                const xm = side === 'lateralA' ? -lateralAbs : lateralAbs;
                let zLo = -zSpan;
                let zHi = zSpan;
                const gap = 0.002;
                let zFundo = -Infinity;
                let rFundo = 0;
                let zTopo = Infinity;
                let rTopo = 0;
                for (const o of ocupadosLongViga) {
                  if (o.z <= 1e-9 && o.z > zFundo) {
                    zFundo = o.z;
                    rFundo = o.r;
                  }
                  if (o.z >= -1e-9 && o.z < zTopo) {
                    zTopo = o.z;
                    rTopo = o.r;
                  }
                }
                if (Number.isFinite(zFundo)) zLo = Math.max(zLo, zFundo + rFundo + rad + gap);
                if (Number.isFinite(zTopo)) zHi = Math.min(zHi, zTopo - rTopo - rad - gap);
                if (!(zHi > zLo + 1e-6)) return null;
                const zs = estacoesCentradasFaixa(zLo, zHi, r, 20, 30);
                return (
                  <g
                    key={side}
                    data-papel="pele"
                    data-face={side}
                    data-camada={info.camada}
                    data-indice={i}
                  >
                    {zs.map((z, k) => (
                      <circle key={k} cx={px(xm)} cy={py(z)} r={sel ? 3.1 : 2.5} className={classeDot('pele', sel)} />
                    ))}
                  </g>
                );
              })}
            </g>
          );
        }
        return null;
      })}
    </>
  );
}

function FormaParede({
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
  onFace,
  geometria,
}: FormaProps): ReactElement {
  const x = 16;
  const y = 24;
  const w = 128;
  const h = 100;
  const pad = 9;
  const espessuraM = positive(geometria?.thicknessM) || 0.15;
  const sep = clamp(espessuraM * 20, 1.5, 6);
  const ativo = regras[selecionada];
  const faceEv = (face: ArmaduraFace, rotulo: string) =>
    eventosFace(face, ativo, 'wall', disabled, selecionada, rotulo, onFace);
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={2} className="arm-svg-concreto" data-forma="parede" />
      <g {...faceEv('A', 'A')}>
        <text x={x - 7} y={y + h / 2} className="arm-svg-face-label">A</text>
      </g>
      <g {...faceEv('B', 'B')}>
        <text x={x + w + 7} y={y + h / 2} className="arm-svg-face-label">B</text>
      </g>
      {regrasEmOrdem('wall', regras).map(({ r, i }) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        const sel = selecionada === i;
        if (r.papel === 'malha') {
          const horizontal = r.direcao === 'horizontal' || r.direcao === 'x';
          const vertical = !horizontal;
          const n = nPorEspacamento(r, vertical ? 3.0 : 2.8, 2, vertical ? 7 : 6);
          const sides = wallSidesPreview(r.face);
          const layer = r.camada ?? 0;
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              {sides.map((side) => {
                const off = (layer * 1.2 + (side === 'A' ? -sep / 2 : sep / 2)) * 0.6;
                const classe = side === 'B' ? 'arm-svg-f-B' : '';
                return (
                  <g
                    key={side}
                    data-papel="malha"
                    data-face={side}
                    data-camada={layer}
                    data-direcao={vertical ? 'vertical' : 'horizontal'}
                    data-dobra-inicio={modoDobraPreview(r, 'dobraInicioModo')}
                    data-dobra-fim={modoDobraPreview(r, 'dobraFimModo')}
                  >
                    {posicoesLinha(n, 0, 1).map((t, k) => {
                      if (vertical) {
                        const pos = x + pad + (w - 2 * pad) * t + off;
                        return <line key={k} x1={pos} y1={y + pad} x2={pos} y2={y + h - pad} className={classeLinha('malha', sel, classe)} />;
                      }
                      const pos = y + pad + (h - 2 * pad) * t + off;
                      return <line key={k} x1={x + pad} y1={pos} x2={x + w - pad} y2={pos} className={classeLinha('malha', sel, classe)} />;
                    })}
                  </g>
                );
              })}
            </g>
          );
        }
        if (r.papel === 'conector') {
          const vao = clamp(espessuraM * 40, 7, 14);
          const n = nPorEspacamento(r, 3.0, 2, 5);
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              <g data-papel="conector" data-indice={i} data-direcao="normal">
                {Array.from({ length: n }, (_, k) => {
                  const px = x + 22 + (k * (w - 44)) / Math.max(1, n - 1);
                  const cy = y + h / 2;
                  return (
                    <path
                      key={k}
                      d={`M${px - vao} ${cy - vao / 2} h${vao * 2} v${vao} h${-vao * 2}`}
                      fill="none"
                      className={classeLinha('conector', sel, 'arm-svg-u')}
                    />
                  );
                })}
              </g>
            </g>
          );
        }
        if (r.papel === 'borda') {
          const sides = wallSidesPreview(r.face);
          const ang = anguloGanchoPreview(r.gancho, ARMADURA_PADROES.ganchoBordaGraus);
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              {sides.map((lado) => {
                const px = lado === 'A' ? x + 6 : x + w - 6;
                const d = ang > 0
                  ? `M${px} ${y + 6} q${lado === 'A' ? 4 : -4} 0 0 0 V${y + h - 6} q0 ${lado === 'A' ? 4 : -4} 0 0`
                  : `M${px} ${y + 6} V${y + h - 6}`;
                return (
                  <g key={lado} data-papel="borda" data-face={lado}>
                    <path d={d} fill="none" className={classeLinha('borda', sel, 'arm-svg-borda')} />
                  </g>
                );
              })}
            </g>
          );
        }
        if (r.papel === 'abertura') {
          const sides = wallSidesPreview(r.face);
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              <g data-papel="abertura" data-face={r.face ?? 'ambas'}>
                <rect x={x + w / 2 - 18} y={y + h / 2 - 20} width={36} height={40} className="arm-svg-abertura" />
                {sides.map((lado) => {
                  const off = lado === 'A' ? -2 : 2;
                  return (
                    <rect
                      key={lado}
                      x={x + w / 2 - 24 + off}
                      y={y + h / 2 - 26}
                      width={48}
                      height={52}
                      fill="none"
                      className={classeLinha('abertura', sel, 'arm-svg-u')}
                    />
                  );
                })}
              </g>
            </g>
          );
        }
        return null;
      })}
    </>
  );
}

/** Ângulo da direção principal da laje para a prévia (regra X): graus resolvidos, ou o ângulo do campo do modelo. */
function anguloDirecaoPrevia(geometria: GeometriaPreviaArmadura | undefined): number {
  if (typeof geometria?.direcaoGraus === 'number' && Number.isFinite(geometria.direcaoGraus)) {
    return normalizarGrausDirecao(geometria.direcaoGraus);
  }
  const d = geometria?.direcaoArmadura;
  if (d?.modo === 'angulo' && typeof d.graus === 'number' && Number.isFinite(d.graus)) {
    return normalizarGrausDirecao(d.graus);
  }
  return 0;
}

function FormaSuperficie({
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
  onFace,
  geometria,
  tipoSuperficie,
}: FormaProps & { tipoSuperficie: 'floor' | 'slab' }): ReactElement {
  const x = 22;
  const w = 116;
  const thicknessReal = positive(geometria?.thicknessM);
  const thickPlanM = thicknessReal || 0.25;
  const h = thicknessReal ? clamp(thicknessReal * 220, 18, 52) : 42;
  const y = 72 - h / 2;
  const scale = h / thickPlanM;
  const coverBase = ARMADURA_PADROES.recobrimentoMm / 1000;
  const fatura = thickPlanM;
  const anguloDirecao = tipoSuperficie === 'slab' ? anguloDirecaoPrevia(geometria) : 0;
  // A prévia é um corte pelos eixos do projeto: com a direção principal mais perto do eixo Y (ex.: 90°), as regras X
  // correm para fora do plano (pontos) e as Y correm no plano (linha), trocando o desenho das malhas.
  const trocaEixos = anguloDirecao > 45 && anguloDirecao < 135;
  const planCamadas = planejarCamadasSuperficiePrev(regras, fatura);
  const ativo = regras[selecionada];
  const evS = eventosFace('superior', ativo, tipoSuperficie, disabled, selecionada, 'S', onFace);
  const evI = eventosFace('inferior', ativo, tipoSuperficie, disabled, selecionada, 'I', onFace);
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={2} className="arm-svg-concreto" data-forma="superficie" />
      <g {...evS}>
        <text x={x + w / 2} y={y - 6} className="arm-svg-face-label">S</text>
      </g>
      <g {...evI}>
        <text x={x + w / 2} y={y + h + 12} className="arm-svg-face-label">I</text>
      </g>
      {regrasEmOrdem('floor', regras).map(({ r, i }) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        const sel = selecionada === i;
        const rad = bitolaM(r) / 2;
        const cover = r.recobrimentoMm !== undefined ? coverM(r) : coverBase;
        if (r.papel === 'malha') {
          const dirXRegra = r.direcao !== 'y' && r.direcao !== 'vertical';
          const dirX = tipoSuperficie === 'slab' && trocaEixos ? !dirXRegra : dirXRegra;
          const faces = surfaceFacesPreview(r.face);
          const sp = Math.max(0.05, (r.espacamentoCm ?? 15) / 100);
          const nEst = r.quantidade !== undefined
            ? clamp(Math.round(r.quantidade), 1, 30)
            : clamp(Math.ceil(1.4 / sp) + 1, 2, 30);
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              {faces.map((face) => {
                const info = planCamadas.get(`${i}:${face}`) ?? { camada: r.camada ?? 0, centerDepth: cover + rad };
                const depth = clamp(info.centerDepth, 0.001, fatura / 2);
                const py = face === 'inferior' ? y + h - depth * scale : y + depth * scale;
                const margin = Math.max(3, (cover + rad) * scale);
                const ang = anguloGanchoPreview(r.gancho, 0);
                const dirY = face === 'inferior' ? -1 : 1;
                return (
                  <g
                    key={face}
                    data-papel="malha"
                    data-face={face}
                    data-camada={info.camada}
                    data-direcao={dirX ? 'x' : 'y'}
                    data-dobra-inicio={modoDobraPreview(r, 'dobraInicioModo')}
                    data-dobra-fim={modoDobraPreview(r, 'dobraFimModo')}
                  >
                    {dirX ? (
                      <line x1={x + margin} y1={py} x2={x + w - margin} y2={py} className={classeLinha('malha', sel, 'arm-svg-malha-fio')} />
                    ) : (
                      posicoesLinha(nEst, x + margin, x + w - margin).map((px, k) => (
                        <circle key={k} cx={px} cy={py} r={sel ? 2.3 : 1.8} className={classeDot('malha', sel)} />
                      ))
                    )}
                    {marcasGanchoMalha(x + margin, x + w - margin, py, dirY, ang, 'arm-svg-c-malha')}
                  </g>
                );
              })}
            </g>
          );
        }
        if (r.papel === 'borda') {
          const faces = surfaceFacesPreview(r.face);
          const inset = Math.max(3, (cover + rad) * scale);
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              {faces.map((face, fi) => {
                const off = fi * 3;
                const py = face === 'inferior' ? y + h - inset - off : y + inset + off;
                return (
                  <g key={face} data-papel="borda" data-face={face}>
                    <path
                      d={`M${x + 5 + off} ${y + inset} V${y + h - inset} M${x + w - 5 - off} ${y + inset} V${y + h - inset} M${x + 2 + off} ${py} h6 M${x + w - 8 - off} ${py} h6`}
                      fill="none"
                      className={classeLinha('borda', sel, 'arm-svg-borda')}
                    />
                  </g>
                );
              })}
            </g>
          );
        }
        return null;
      })}
    </>
  );
}

interface CamadaSuperficiePrev {
  camada: number;
  centerDepth: number;
  farDepth: number;
}

/** Espelha `planejarCamadasSuperficie` do modelo (camadas empilhadas por bitola/ordem, sem cruzar as faces). */
function planejarCamadasSuperficiePrev(
  regras: readonly ArmaduraDef[],
  thickness: number,
): Map<string, CamadaSuperficiePrev> {
  const map = new Map<string, CamadaSuperficiePrev>();
  for (const face of ['inferior', 'superior'] as const) {
    const entries = regras
      .map((regra, i) => ({ regra, i }))
      .filter(({ regra }) => regra.papel === 'malha' && surfaceFacesPreview(regra.face).includes(face));
    const dirXOf = (r: ArmaduraDef): boolean => r.direcao !== 'y' && r.direcao !== 'vertical';
    const chave = (r: ArmaduraDef): number => (r.camada !== undefined ? r.camada : dirXOf(r) ? 0 : 1);
    entries.sort((a, b) => chave(a.regra) - chave(b.regra) || a.i - b.i);
    let far = 0;
    let layer = 0;
    for (const { regra, i } of entries) {
      const cover = coverM(regra);
      const rad = bitolaM(regra) / 2;
      const surface = Math.max(cover, far);
      const center = surface + rad;
      const farNew = center + rad;
      map.set(`${i}:${face}`, { camada: layer, centerDepth: center, farDepth: farNew });
      far = Math.max(far, farNew);
      layer += 1;
    }
  }
  const maxFar = (f: 'inferior' | 'superior'): number => {
    let m = 0;
    for (const [k, v] of map) if (k.endsWith(`:${f}`)) m = Math.max(m, v.farDepth);
    return m;
  };
  if (maxFar('inferior') + maxFar('superior') > thickness + 1e-9) {
    for (const [k, v] of map) {
      if (k.endsWith(':inferior')) v.centerDepth = Math.min(v.centerDepth, thickness / 2);
      if (k.endsWith(':superior')) v.centerDepth = Math.min(v.centerDepth, thickness / 2);
    }
  }
  return map;
}

function FormaSapata({
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
  onFace,
  geometria,
  niveis,
  formaSapata: formaProp,
}: FormaProps): ReactElement {
  const forma: FormaSapataPrev = formaProp ?? geometria?.shapeSapata ?? 'retangular';
  const isPiramidal = forma === 'piramidal';
  const isBloco = forma === 'blocoEstaca';
  const larguraM = positive(geometria?.widthM) || positive(geometria?.lengthM) || 1.5;
  const comprimentoM = positive(geometria?.lengthM) || larguraM;
  const thickReal = positive(geometria?.thicknessM);
  const thickM = thickReal || 0.5;
  const topWidthM = clamp(
    typeof geometria?.topWidthM === 'number' && Number.isFinite(geometria.topWidthM) && geometria.topWidthM > 0
      ? geometria.topWidthM
      : larguraM * 0.5,
    0.01,
    larguraM,
  );
  const baseHeightM = clamp(
    typeof geometria?.baseHeightM === 'number' && Number.isFinite(geometria.baseHeightM) ? geometria.baseHeightM : 0,
    0,
    thickM,
  );
  const maxW = 126;
  const scale = maxW / Math.max(0.5, larguraM);
  const footW = Math.min(maxW, Math.max(70, larguraM * scale));
  const footH = clamp(thickM * scale, 16, 44);
  const footX = 80 - footW / 2;
  const footBottom = isBloco ? 100 : 136;
  const footY = footBottom - footH;
  const topWpx = isPiramidal ? clamp(footW * (topWidthM / larguraM), 8, footW) : footW;
  const colWBase = clamp(footW * 0.24, 16, 34);
  const colW = isPiramidal ? clamp(Math.min(colWBase, topWpx * 0.86), 8, 34) : colWBase;
  const colX = 80 - colW / 2;
  const colTop = 16;
  const colBottom = footY + 1;
  const alturaRefM = positive(geometria?.heightM) || 3;
  const fatura = thickM;
  const camadas = planejarCamadasSuperficiePrev(regras, fatura);
  const pxPorMetroX = footW / Math.max(0.05, larguraM);
  const pxPorMetroZ = footH / Math.max(0.05, thickM);
  /** Largura da seção horizontal da sapata piramidal a `zRelM` acima da base (m) — mesma fórmula do modelo. */
  const larguraMEmZ = (zRelM: number): number => {
    if (!isPiramidal) return larguraM;
    if (zRelM <= baseHeightM) return larguraM;
    const denom = thickM - baseHeightM;
    const f = denom > 1e-9 ? clamp((zRelM - baseHeightM) / denom, 0, 1) : 1;
    return larguraM + (topWidthM - larguraM) * f;
  };
  const meiaLarguraPxEmZ = (zRelM: number): number => (larguraMEmZ(zRelM) / larguraM) * (footW / 2);
  const kxPrev = isPiramidal && thickM - baseHeightM > 1e-9 ? (larguraM - topWidthM) / (2 * (thickM - baseHeightM)) : 0;
  const fxPrev = Math.hypot(1, kxPrev);
  const fatorInsetXEmZ = (zRelM: number): number =>
    isPiramidal && thickM - baseHeightM > 1e-9 && zRelM > baseHeightM + 1e-9 ? fxPrev : 1;
  const hPrismaPx = footH * (baseHeightM / thickM);
  const yTroncoIni = footBottom - hPrismaPx;
  let baseMalhaInferior = 0;
  for (let ri = 0; ri < regras.length; ri++) {
    const regra = regras[ri]!;
    if (regra.papel !== 'malha') continue;
    if (!surfaceFacesPreview(regra.face).includes('inferior')) continue;
    const info = camadas.get(`${ri}:inferior`);
    if (info) baseMalhaInferior = Math.max(baseMalhaInferior, info.farDepth);
  }
  const ativo = regras[selecionada];
  const faceEv = (face: ArmaduraFace, rotulo: string) =>
    eventosFace(face, ativo, 'footing', disabled, selecionada, rotulo, onFace);
  const pyFace = (face: 'inferior' | 'superior', depthM: number): number => {
    const d = clamp(depthM, 0.001, fatura);
    return face === 'inferior' ? footBottom - d * scale : footY + d * scale;
  };
  const estacas = isBloco ? (geometria?.piles ?? []) : [];
  const estacaMaxAbaixo = Math.max(
    0.001,
    ...estacas.map((p) => (Number.isFinite(p.trechoAbaixoM) && p.trechoAbaixoM > 0 ? p.trechoAbaixoM : 0)),
  );
  const renderEstacas = (): ReactElement | null => {
    if (!isBloco || estacas.length === 0) return null;
    const available = Math.max(8, 146 - footBottom);
    return (
      <g data-estacas={estacas.length}>
        {estacas.map((p, k) => {
          const pxC = 80 + (Number.isFinite(p.x) ? p.x : 0) * pxPorMetroX;
          const raioM = positive(p.radiusM) || 0.15;
          const wPx = clamp(2 * raioM * pxPorMetroX, 5, Math.max(8, footW * 0.7));
          const frac = clamp((Number.isFinite(p.trechoAbaixoM) && p.trechoAbaixoM > 0 ? p.trechoAbaixoM : 0) / estacaMaxAbaixo, 0, 1);
          const hBelow = 10 + frac * Math.max(6, available - 10);
          const xL = pxC - wPx / 2;
          const xR = pxC + wPx / 2;
          const penM = clamp(Number.isFinite(p.penetracaoM) ? p.penetracaoM : 0, 0, thickM);
          const penPx = penM * pxPorMetroZ;
          const secao = p.secaoArmadura === 'quadrada' ? 'quadrada' : 'circular';
          const nHoop = clamp(Math.floor(hBelow / 14), 1, 4);
          // Armadura longitudinal da estaca: termina no topo do bloco menos recobrimento (ou na altura personalizada
          // `estacaAlturaM`, limitada ao máximo); o trecho dentro do bloco fica visível junto com o fuste que penetra.
          const regraLong = (p.armadura ?? []).find((r) => r.papel === 'longitudinal');
          const capaEstacaPx = (regraLong?.recobrimentoMm ?? 25) / 1000;
          const radEstacaM = (regraLong?.bitolaMm ?? 12.5) / 2000;
          const maxTopoM = Math.max(0, thickM - capaEstacaPx - radEstacaM);
          const topoArmM =
            regraLong?.estacaAlturaM !== undefined && Number.isFinite(regraLong.estacaAlturaM)
              ? clamp(regraLong.estacaAlturaM, 0, maxTopoM)
              : maxTopoM;
          const yPileTop = footBottom - penPx;
          const hPileTotal = hBelow + penPx;
          const armTopY = footBottom - (topoArmM / Math.max(0.01, thickM)) * footH;
          const temGanchoTopo = anguloGanchoPreview(regraLong?.ganchoFim ?? regraLong?.gancho, 0) > 0;
          const armX1 = xL + wPx * 0.26;
          const armX2 = xR - wPx * 0.26;
          return (
            <g
              key={k}
              data-pile="1"
              data-estaca={k + 1}
              data-pile-index={k}
              data-pile-type={p.pileTypeId ?? undefined}
              data-secao-armadura={secao}
              data-pile-penetracao={penPx > 0 ? 1 : undefined}
              data-pile-armadura-topo={topoArmM.toFixed(4)} // units-ok: atributo data- lido por teste, não é texto na tela
            >
              <rect
                x={xL}
                y={yPileTop}
                width={wPx}
                height={hPileTotal}
                className="arm-svg-concreto"
                data-forma="estaca"
              />
              <line
                x1={armX1}
                y1={footBottom + hBelow - 2}
                x2={armX1}
                y2={armTopY}
                className="arm-svg-line arm-svg-c-arranque"
                data-pile-armadura="1"
              />
              <line
                x1={armX2}
                y1={footBottom + hBelow - 2}
                x2={armX2}
                y2={armTopY}
                className="arm-svg-line arm-svg-c-arranque"
                data-pile-armadura="1"
              />
              {temGanchoTopo && (
                <>
                  <line x1={armX1} y1={armTopY} x2={armX1 + Math.min(6, wPx * 0.18)} y2={armTopY} className="arm-svg-line arm-svg-c-arranque" />
                  <line x1={armX2} y1={armTopY} x2={armX2 - Math.min(6, wPx * 0.18)} y2={armTopY} className="arm-svg-line arm-svg-c-arranque" />
                </>
              )}
              {Array.from({ length: nHoop }, (_, hi) => {
                const yy = footBottom + ((hi + 0.5) * hBelow) / nHoop;
                return secao === 'quadrada'
                  ? <rect key={hi} x={xL + wPx * 0.2} y={yy - 1.5} width={wPx * 0.6} height={3} rx={0} fill="none" className="arm-svg-line arm-svg-c-estribo" />
                  : <ellipse key={hi} cx={pxC} cy={yy} rx={wPx * 0.3} ry={1.5} fill="none" className="arm-svg-line arm-svg-c-estribo" />;
              })}
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <g data-forma-sapata={forma}>
      <rect x={colX} y={colTop} width={colW} height={Math.max(1, colBottom - colTop)} className="arm-svg-concreto" data-forma="pilar" />
      {isPiramidal ? (
        <>
          {baseHeightM > 1e-9 && (
            <rect
              x={footX}
              y={yTroncoIni}
              width={footW}
              height={Math.max(0.5, footBottom - yTroncoIni)}
              className="arm-svg-concreto"
              data-forma="sapata"
            />
          )}
          <polygon
            points={`${footX},${yTroncoIni} ${footX + footW},${yTroncoIni} ${80 + topWpx / 2},${footY} ${80 - topWpx / 2},${footY}`}
            className="arm-svg-concreto"
            data-forma="sapata"
          />
        </>
      ) : (
        <rect x={footX} y={footY} width={footW} height={footH} rx={2} className="arm-svg-concreto" data-forma="sapata" />
      )}
      {renderEstacas()}
      <g {...faceEv('superior', 'S')}>
        <text x={footX - 8} y={footY + 8} className="arm-svg-face-label">S</text>
      </g>
      <g {...faceEv('inferior', 'I')}>
        <text x={footX - 8} y={footBottom - 8} className="arm-svg-face-label">I</text>
      </g>
      {regrasEmOrdem('footing', regras, forma).map(({ r, i }) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        const sel = selecionada === i;
        const d = bitolaM(r);
        const rad = d / 2;
        const cover = coverM(r);
        if (r.papel === 'malha') {
          const dirX = r.direcao !== 'y' && r.direcao !== 'vertical';
          const faces = surfaceFacesPreview(r.face);
          const sp = Math.max(0.05, (r.espacamentoCm ?? 15) / 100);
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              {faces.map((face) => {
                const info = camadas.get(`${i}:${face}`) ?? { camada: r.camada ?? 0, centerDepth: cover + rad };
                const py = pyFace(face, info.centerDepth);
                const isTopPiramidal = isPiramidal && face === 'superior';
                const larguraFaceM = isPiramidal
                  ? (isTopPiramidal ? topWidthM : larguraMEmZ(info.centerDepth))
                  : larguraM;
                const meiaLarguraPxFace = isPiramidal
                  ? (isTopPiramidal ? topWpx / 2 : (larguraMEmZ(info.centerDepth) / larguraM) * (footW / 2))
                  : footW / 2;
                const xa = 80 - meiaLarguraPxFace;
                const xb = 80 + meiaLarguraPxFace;
                const nEst = r.quantidade !== undefined
                  ? clamp(Math.round(r.quantidade), 1, 30)
                  : clamp(Math.ceil(Math.max(0, larguraFaceM - 2 * (cover + rad)) / sp) + 1, 2, 30);
                const marginFator = isPiramidal && !isTopPiramidal ? fatorInsetXEmZ(info.centerDepth) : 1;
                const margin = Math.min(
                  Math.max(4, (cover + rad) * scale * marginFator),
                  Math.max(1, (xb - xa) / 2 - 1),
                );
                const ang = anguloGanchoPreview(r.gancho, 0);
                const dirY = face === 'inferior' ? -1 : 1;
                return (
                  <g
                    key={face}
                    data-papel="malha"
                    data-face={face}
                    data-camada={info.camada}
                    data-direcao={dirX ? 'x' : 'y'}
                    data-dobra-inicio={modoDobraPreview(r, 'dobraInicioModo')}
                    data-dobra-fim={modoDobraPreview(r, 'dobraFimModo')}
                  >
                    {dirX ? (
                      <line x1={xa + margin} y1={py} x2={xb - margin} y2={py} className={classeLinha('malha', sel, 'arm-svg-malha-fio')} />
                    ) : (
                      posicoesLinha(nEst, xa + margin, xb - margin).map((px, k) => (
                        <circle key={k} cx={px} cy={py} r={sel ? 2.1 : 1.7} className={classeDot('malha', sel)} />
                      ))
                    )}
                    {marcasGanchoMalha(xa + margin, xb - margin, py, dirY, ang, 'arm-svg-c-malha')}
                  </g>
                );
              })}
            </g>
          );
        }
        if (r.papel === 'arranque') {
          const modo = modoTerminoArranque(r);
          const ang = anguloGanchoPreview(r.gancho, ARMADURA_PADROES.ganchoBordaGraus);
          const nVis = r.quantidade !== undefined ? clamp(Math.round(r.quantidade), 1, 4) : 4;
          const baseY = Math.min(footBottom - 2, footBottom - (baseMalhaInferior + rad) * scale);
          const innerTop = colTop + 3;
          const innerH = Math.max(4, footY - innerTop);
          let topY = innerTop;
          if (modo === 'nivel') {
            const nivel = (niveis ?? []).find((n) => n.id === r.arranqueNivelId);
            const relM = (nivel?.elevation ?? 0) + (r.arranqueDeslocamentoM ?? 0);
            const frac = clamp(relM / Math.max(0.1, alturaRefM), 0.04, 1);
            topY = footY - frac * innerH;
          } else if (modo === 'altura') {
            const relM = r.arranqueAlturaM ?? 1;
            const frac = clamp(relM / Math.max(0.1, alturaRefM), 0.04, 1);
            topY = footY - frac * innerH;
          }
          topY = clamp(topY, innerTop, footY);
          const xs = Array.from({ length: nVis }, (_, k) => {
            const margin = 3;
            if (nVis === 1) return colX + colW / 2;
            return colX + margin + ((colW - 2 * margin) * k) / (nVis - 1);
          });
          const cxCol = colX + colW / 2;
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              <g
                data-papel="arranque"
                data-indice={i}
                data-termino={modo}
                data-nivel-id={r.arranqueNivelId ?? undefined}
                data-deslocamento-m={modo === 'nivel' ? r.arranqueDeslocamentoM ?? 0 : undefined}
                data-altura-m={modo === 'altura' ? r.arranqueAlturaM ?? 1 : undefined}
                data-barras={nVis}
              >
                {modo !== 'legado' && (
                  <line x1={colX - 6} y1={topY} x2={colX + colW + 6} y2={topY} className="arm-svg-nivel" />
                )}
                {xs.map((pxBar, k) => {
                  const dir = pxBar <= cxCol ? -1 : 1;
                  const footLen = ang > 0 ? Math.min(9, Math.max(3, (footW - colW) / 6)) : 0;
                  if (ang > 0) {
                    return (
                      <path
                        key={k}
                        d={`M${pxBar} ${topY} V${baseY} h${dir * footLen}`}
                        fill="none"
                        className={classeLinha('arranque', sel, 'arm-svg-arranque')}
                      />
                    );
                  }
                  return (
                    <line
                      key={k}
                      x1={pxBar}
                      y1={topY}
                      x2={pxBar}
                      y2={baseY}
                      className={classeLinha('arranque', sel, 'arm-svg-arranque')}
                    />
                  );
                })}
              </g>
            </g>
          );
        }
        if (r.papel === 'estribo' || r.papel === 'borda') {
          const ang = anguloGanchoPreview(r.gancho, ARMADURA_PADROES.ganchoEstriboGraus);
          // Laços horizontais em XY distribuídos ao longo da altura (Z) da sapata; na elevação aparecem como linhas
          // horizontais, no offset perimetral mais externo (por fora de malhas/ganchos/arranques).
          const loM = cover + rad;
          const hiM = thickM - cover - rad;
          let estacoes: number[];
          if (r.quantidade !== undefined || r.espacamentoCm !== undefined) {
            estacoes = hiM >= loM - 1e-9 ? estacoesFaixa(loM, hiM, r, 20, 30) : [];
          } else {
            const faces = surfaceFacesPreview(r.face);
            const set = new Set<number>();
            for (const face of faces) set.add(face === 'inferior' ? loM : hiM);
            estacoes = [...set].sort((a, b) => a - b);
          }
          let minMargemMalha = Infinity;
          for (let riMalha = 0; riMalha < regras.length; riMalha++) {
            const rm = regras[riMalha]!;
            if (rm.papel !== 'malha') continue;
            minMargemMalha = Math.min(minMargemMalha, Math.max(4, (coverM(rm) + bitolaM(rm) / 2) * scale));
          }
          if (estacoes.length === 0) return null;
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              {estacoes.map((zRel, k) => {
                const py = footBottom - (clamp(zRel, 0.001, thickM) / Math.max(1e-6, thickM)) * footH;
                const halfPx = isPiramidal ? meiaLarguraPxEmZ(zRel) : footW / 2;
                const fZ = isPiramidal ? fatorInsetXEmZ(zRel) : 1;
                const insetNatural = Math.max(1.5, (cover + rad) * scale * fZ - 1.5);
                const insetBase = Number.isFinite(minMargemMalha)
                  ? Math.min(insetNatural, Math.max(1.2, minMargemMalha * fZ - 1.5))
                  : insetNatural;
                const ix = Math.min(Math.max(0, halfPx - 4), insetBase);
                const x0 = 80 - halfPx + ix;
                const x1 = 80 + halfPx - ix;
                if (!(x1 > x0)) return null;
                return (
                  <g
                    key={k}
                    data-papel={r.papel}
                    data-face={r.face ?? 'ambas'}
                    data-indice={i}
                    data-estribo="perimetral"
                    data-laco="fechado"
                    data-estacao={k}
                    data-gancho={ang > 0 ? ang : 0}
                    data-ganchos={ang > 0 ? 2 : 0}
                  >
                    <line
                      x1={x0}
                      y1={py}
                      x2={x1}
                      y2={py}
                      className={classeLinha('estribo', sel, 'arm-svg-estribo')}
                    />
                    {ganchosPerimetralLinha(x1, py, ang, 'arm-svg-c-estribo')}
                  </g>
                );
              })}
            </g>
          );
        }
        if (r.papel === 'estriboVertical') {
          const ang = anguloGanchoPreview(r.gancho, ARMADURA_PADROES.ganchoEstriboGraus);
          const dirY = r.direcao === 'y';
          const R = raioDobraCentroM(r.bitolaMm, materialDe(r));
          const insetX = Math.max(1, (cover + rad) * pxPorMetroX);
          const insetV = clamp((cover + rad) * pxPorMetroZ, 1, Math.max(1, footH / 2 - 1));
          const xa = footX + insetX;
          const xb = footX + footW - insetX;
          const yT = footY + insetV;
          const yB = footBottom - insetV;
          const perpM = dirY ? larguraM : comprimentoM;
          const perpHalf = Math.max(0.01, perpM / 2 - cover - rad);
          const estacoes = estacoesFaixa(-perpHalf, perpHalf, r, 20, 30);
          const nEst = estacoes.length;
          const quantidadeEf = r.quantidade ?? nEst;
          if (!dirY) {
            if (!(xb > xa) || !(yB > yT)) return null;
            const rx = clamp(R * pxPorMetroX, 0, Math.min(xb - xa, yB - yT) / 2);
            return (
              <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
                <g
                  data-papel="estriboVertical"
                  data-indice={i}
                  data-direcao="x"
                  data-estacoes={nEst}
                  data-quantidade={quantidadeEf}
                  data-gancho={ang}
                >
                  <rect
                    x={xa}
                    y={yT}
                    width={xb - xa}
                    height={yB - yT}
                    rx={rx}
                    className={classeLinha('estriboVertical', sel, 'arm-svg-estribo')}
                  />
                  {ang > 0 && ganchoRetangular(xa, yT, xb, yB, ang)}
                  {Array.from({ length: Math.min(3, Math.max(0, nEst - 1)) }, (_, k) => {
                    const off = ((k + 1) / (Math.min(3, nEst - 1) + 1)) * (xb - xa) * 0.18;
                    return (
                      <line
                        key={k}
                        x1={xa + off}
                        y1={yT + 2}
                        x2={xa + off}
                        y2={yB - 2}
                        className="arm-svg-line arm-svg-c-estriboVertical"
                        data-estacao-visual={k + 1}
                      />
                    );
                  })}
                </g>
              </g>
            );
          }
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              <g
                data-papel="estriboVertical"
                data-indice={i}
                data-direcao="y"
                data-estacoes={nEst}
                data-quantidade={quantidadeEf}
                data-gancho={ang}
              >
                {estacoes.map((station, k) => {
                  const px = 80 + station * pxPorMetroX;
                  return (
                    <g key={k} data-estacao={k}>
                      <line
                        x1={px}
                        y1={yT}
                        x2={px}
                        y2={yB}
                        className={classeLinha('estriboVertical', sel, 'arm-svg-estribo')}
                      />
                      {ang > 0 && k === 0 && ganchoRetangular(px - 1, yT, px + 1, yB, ang)}
                    </g>
                  );
                })}
              </g>
            </g>
          );
        }
        if (r.papel === 'diagonalX') {
          // Estribo vertical fechado em plano vertical que atravessa o eixo do bloco pela diagonal em planta. Direções:
          // diagonal A (canto -X,-Y ↔ +X,+Y), diagonal B (canto -X,+Y ↔ +X,-Y) ou ambas (padrão, formando X em planta).
          const c = cover + rad;
          const ix = larguraM / 2 - c;
          const iy = comprimentoM / 2 - c;
          if (!(ix > 1e-4 && iy > 1e-4)) return null;
          const D = Math.hypot(larguraM, comprimentoM);
          const direcao = r.direcao === 'diagonalA' || r.direcao === 'diagonalB' ? r.direcao : 'diagonalAmbas';
          const dirs: Array<'A' | 'B'> = direcao === 'diagonalA' ? ['A'] : direcao === 'diagonalB' ? ['B'] : ['A', 'B'];
          const insetV = clamp(c * pxPorMetroZ, 2, Math.max(2, footH / 2 - 1));
          const yT = footY + insetV;
          const yB = footBottom - insetV;
          if (!(yB > yT)) return null;
          const R = raioDobraCentroM(r.bitolaMm, materialDe(r));
          const ang = anguloGanchoPreview(r.gancho, ARMADURA_PADROES.ganchoEstriboGraus);
          const temDist = r.quantidade !== undefined || r.espacamentoCm !== undefined;
          const loops: ReactElement[] = [];
          let seq = 0;
          for (const dir of dirs) {
            const ux = larguraM / D;
            const uy = (dir === 'A' ? 1 : -1) * (comprimentoM / D);
            const nx = -uy;
            const ny = ux;
            const maxS = ix * Math.abs(nx) + iy * Math.abs(ny);
            const sHalf = maxS * 0.85;
            const estacoes = temDist && sHalf > 1e-6 ? estacoesFaixa(-sHalf, sHalf, r, 20, 30) : [0];
            // Com as duas direções, desloca levemente cada família em X na elevação para evidenciar os dois estribos
            // (eles se projetam no mesmo plano de frente, mas cruzam o bloco em diagonais opostas em planta).
            const offX = dirs.length > 1 ? (dir === 'A' ? -1.1 : 1.1) : 0;
            for (const sOffset of estacoes) {
              let tLo = -Infinity;
              let tHi = Infinity;
              let valido = true;
              const clipEixo = (p0: number, d: number, lim: number): void => {
                if (Math.abs(d) < 1e-12) {
                  if (Math.abs(p0) > lim + 1e-7) valido = false;
                  return;
                }
                const a = (-lim - p0) / d;
                const b = (lim - p0) / d;
                const lo = Math.min(a, b);
                const hi = Math.max(a, b);
                if (lo > tLo) tLo = lo;
                if (hi < tHi) tHi = hi;
              };
              clipEixo(sOffset * nx, ux, ix);
              clipEixo(sOffset * ny, uy, iy);
              if (!valido || !(tHi - tLo > 1e-5)) continue;
              const xA = sOffset * nx + tLo * ux;
              const xB = sOffset * nx + tHi * ux;
              const x0 = 80 + Math.min(xA, xB) * pxPorMetroX + offX;
              const x1 = 80 + Math.max(xA, xB) * pxPorMetroX + offX;
              if (!(x1 > x0 + 1)) continue;
              const rx = clamp(R * pxPorMetroX, 0, Math.min(x1 - x0, yB - yT) / 2);
              const idx = seq++;
              loops.push(
                <g key={idx} data-laco={idx} data-laco-direcao={dir}>
                  <rect
                    x={x0}
                    y={yT}
                    width={x1 - x0}
                    height={yB - yT}
                    rx={rx}
                    fill="none"
                    className={classeLinha('diagonalX', sel, 'arm-svg-estribo')}
                  />
                  {ang > 0 && ganchoRetangular(x0, yT, x1, yB, ang)}
                </g>,
              );
            }
          }
          if (loops.length === 0) return null;
          return (
            <g key={i} {...ev} data-indice={i} className={`arm-svg-grupo${sel ? ' arm-svg-sel' : ''}`}>
              <g
                data-papel="diagonalX"
                data-indice={i}
                data-plano="diagonal"
                data-direcao={direcao}
                data-loops={loops.length}
                data-estacoes={loops.length}
                data-quantidade={r.quantidade ?? loops.length}
                data-gancho={ang}
              >
                {loops}
              </g>
            </g>
          );
        }
        return null;
      })}
    </g>
  );
}

interface ArmaduraPreviaProps {
  tipo: TipoArmaduraUI;
  regras: readonly ArmaduraDef[];
  selecionada: number;
  resumos?: readonly string[];
  disabled?: boolean;
  geometria?: GeometriaPreviaArmadura;
  niveis?: readonly NivelPreviaArmadura[];
  formaSapata?: FormaSapataPrev;
  onSelecionar: (indice: number) => void;
  onFace: (indice: number, face: ArmaduraFace) => void;
  onCamada?: (indice: number, camada: number) => void;
}

export function ArmaduraPrevia({
  tipo,
  regras,
  selecionada,
  resumos,
  disabled,
  geometria,
  niveis,
  formaSapata,
  onSelecionar,
  onFace,
  onCamada,
}: ArmaduraPreviaProps): ReactElement {
  const { t } = useT();
  const ativa = regras[selecionada];
  const faces = ativa ? facesDaRegra(tipo, ativa.papel) : [];
  const camadaVisivel = ativa ? especificacaoPapel(tipo, ativa.papel).camada : false;
  const camadasVisiveis = ativa && camadaVisivel && onCamada ? [0, 1, 2, 3] : [];
  const forma = geometria?.shape === 'round' ? 'round' : geometria ? 'real' : 'fallback';
  const formaSapataEf = formaSapata ?? geometria?.shapeSapata ?? 'retangular';
  return (
    <div className={`arm-previa${tipo === 'column' ? ' arm-previa--column' : ''}`}>
      <div className="arm-previa-topo">
        <span className="arm-previa-titulo">{t('arm_previa')}</span>
        <span className="arm-previa-dica">{t('arm_previa_dica')}</span>
      </div>
      <div className="arm-previa-quadro">
        <svg
          viewBox="0 0 160 150"
          role="img"
          aria-label={t('arm_previa')}
          className="arm-previa-svg"
          data-tipo={tipo}
          data-geometria={forma}
          data-forma-sapata={tipo === 'footing' ? formaSapataEf : undefined}
          data-direcao-laje={tipo === 'slab' ? anguloDirecaoPrevia(geometria) : undefined}
        >
          {tipo === 'column' && (
            <FormaColuna regras={regras} selecionada={selecionada} resumos={resumos} disabled={disabled} onSelecionar={onSelecionar} onFace={onFace} geometria={geometria} />
          )}
          {tipo === 'beam' && (
            <FormaViga regras={regras} selecionada={selecionada} resumos={resumos} disabled={disabled} onSelecionar={onSelecionar} onFace={onFace} geometria={geometria} />
          )}
          {tipo === 'wall' && (
            <FormaParede regras={regras} selecionada={selecionada} resumos={resumos} disabled={disabled} onSelecionar={onSelecionar} onFace={onFace} geometria={geometria} />
          )}
          {(tipo === 'floor' || tipo === 'slab') && (
            <FormaSuperficie regras={regras} selecionada={selecionada} resumos={resumos} disabled={disabled} onSelecionar={onSelecionar} onFace={onFace} geometria={geometria} tipoSuperficie={tipo} />
          )}
          {tipo === 'footing' && (
            <FormaSapata regras={regras} selecionada={selecionada} resumos={resumos} disabled={disabled} onSelecionar={onSelecionar} onFace={onFace} geometria={geometria} niveis={niveis} formaSapata={formaSapataEf} />
          )}
        </svg>
      </div>
      {regras.length > 0 && ativa && faces.length > 0 && (
        <div className="arm-previa-faces" role="group" aria-label={t('arm_face_rapida')}>
          <span className="arm-previa-faces-rotulo">{t('arm_face_rapida')}</span>
          <div className="arm-previa-faces-botoes">
            {faces.map((f) => (
              <Botao
                key={f}
                variante="small"
                ligado={ativa.face === f}
                disabled={disabled}
                onClick={() => onFace(selecionada, f)}
              >
                {rotuloFaceDaRegra(t, tipo, f)}
              </Botao>
            ))}
          </div>
        </div>
      )}
      {regras.length > 0 && ativa && onCamada && camadasVisiveis.length > 0 && (
        <div className="arm-previa-camadas" role="group" aria-label={t('arm_camada')}>
          <span className="arm-previa-faces-rotulo">{t('arm_camada')}</span>
          <div className="arm-previa-faces-botoes">
            {camadasVisiveis.map((c) => (
              <Botao
                key={c}
                variante="small"
                ligado={(ativa.camada ?? 0) === c}
                disabled={disabled}
                title={`${t('arm_camada')} ${c + 1}`}
                onClick={() => onCamada(selecionada, c)}
              >
                {c + 1}
              </Botao>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Miniatura pequena usada nos cartões de modelos prontos. */
export function MiniaturaPreset({ tipo, regra }: { tipo: TipoArmaduraUI; regra: ArmaduraDef }): ReactElement {
  const papel = regra.papel;
  const classes = `arm-mini arm-svg-c-${papel}${tipo === 'column' ? ' arm-previa--column' : ''}`;
  const corpo = (() => {
    if (tipo === 'column') {
      return (
        <>
          <rect x={13} y={4} width={18} height={26} rx={1} className="arm-svg-concreto" />
          {papel === 'estribo' ? (
            <rect x={16} y={7} width={12} height={20} rx={4} className={`arm-svg-line arm-svg-c-${papel}`} />
          ) : (
            <>
              <circle cx={19} cy={10} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={25} cy={10} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={19} cy={24} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={25} cy={24} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
            </>
          )}
        </>
      );
    }
    if (tipo === 'beam') {
      return (
        <>
          <rect x={13} y={4} width={18} height={26} rx={1} className="arm-svg-concreto" />
          {papel === 'estribo' ? (
            <rect x={16} y={7} width={12} height={20} rx={4} className={`arm-svg-line arm-svg-c-${papel}`} />
          ) : papel === 'pele' ? (
            <>
              <circle cx={16} cy={12} r={1.9} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={16} cy={22} r={1.9} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={28} cy={12} r={1.9} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={28} cy={22} r={1.9} className={`arm-svg-dot arm-svg-c-${papel}`} />
            </>
          ) : (
            <>
              <circle cx={19} cy={regra.face === 'inferior' ? 25 : 9} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={25} cy={regra.face === 'inferior' ? 25 : 9} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              {regra.face === 'ambas' && (
                <>
                  <circle cx={19} cy={25} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
                  <circle cx={25} cy={25} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
                </>
              )}
            </>
          )}
        </>
      );
    }
    if (tipo === 'wall') {
      return (
        <>
          <rect x={6} y={6} width={32} height={22} rx={1} className="arm-svg-concreto" />
          {papel === 'conector' ? (
            <path d="M16 19 h4 v4 h8 v-4 h4" fill="none" className={`arm-svg-line arm-svg-c-${papel}`} />
          ) : papel === 'borda' ? (
            <>
              <line x1={9} y1={9} x2={9} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={35} y1={9} x2={35} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          ) : regra.direcao === 'horizontal' ? (
            <>
              <line x1={9} y1={12} x2={35} y2={12} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={9} y1={18} x2={35} y2={18} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={9} y1={24} x2={35} y2={24} className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          ) : (
            <>
              <line x1={13} y1={9} x2={13} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={22} y1={9} x2={22} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={31} y1={9} x2={31} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          )}
        </>
      );
    }
    if (tipo === 'footing') {
      return (
        <>
          <rect x={6} y={18} width={32} height={11} className="arm-svg-concreto" />
          <rect x={18} y={5} width={8} height={13} className="arm-svg-concreto" />
          {papel === 'arranque' ? (
            <>
              <path d="M20 7 V27 H17" fill="none" className={`arm-svg-line arm-svg-c-${papel}`} />
              <path d="M24 7 V27 H27" fill="none" className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          ) : papel === 'estriboVertical' ? (
            regra.direcao === 'y' ? (
              <>
                <line x1={14} y1={20} x2={14} y2={27} className={`arm-svg-line arm-svg-c-${papel}`} />
                <line x1={22} y1={20} x2={22} y2={27} className={`arm-svg-line arm-svg-c-${papel}`} />
                <line x1={30} y1={20} x2={30} y2={27} className={`arm-svg-line arm-svg-c-${papel}`} />
              </>
            ) : (
              <rect x={9} y={19} width={26} height={9} rx={2} fill="none" className={`arm-svg-line arm-svg-c-${papel}`} />
            )
          ) : papel === 'diagonalX' ? (
            <rect x={9} y={18} width={26} height={10} rx={2} fill="none" className={`arm-svg-line arm-svg-c-${papel}`} />
          ) : papel === 'estribo' || papel === 'borda' ? (
            <>
              <rect x={8} y={20} width={28} height={7} rx={1.5} fill="none" className="arm-svg-line arm-svg-c-estribo" />
            </>
          ) : (
            <>
              {(regra.face === 'inferior' || regra.face === 'ambas' || regra.face === undefined) && (
                <line x1={9} y1={25} x2={35} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
              )}
              {(regra.face === 'superior' || regra.face === 'ambas') && (
                <line x1={9} y1={21} x2={35} y2={21} className={`arm-svg-line arm-svg-c-${papel}`} />
              )}
            </>
          )}
        </>
      );
    }
    return (
      <>
        <rect x={6} y={10} width={32} height={12} rx={1} className="arm-svg-concreto" />
        {papel === 'borda' ? (
          <>
            <line x1={9} y1={12} x2={9} y2={20} className={`arm-svg-line arm-svg-c-${papel}`} />
            <line x1={35} y1={12} x2={35} y2={20} className={`arm-svg-line arm-svg-c-${papel}`} />
          </>
        ) : regra.face === 'superior' ? (
          <>
            <line x1={9} y1={13} x2={35} y2={13} className={`arm-svg-line arm-svg-c-${papel}`} />
            {regra.direcao === 'y' && <line x1={9} y1={16} x2={35} y2={16} className={`arm-svg-line arm-svg-c-${papel}`} />}
          </>
        ) : (
          <>
            <line x1={9} y1={19} x2={35} y2={19} className={`arm-svg-line arm-svg-c-${papel}`} />
            {regra.direcao === 'y' && <line x1={9} y1={16} x2={35} y2={16} className={`arm-svg-line arm-svg-c-${papel}`} />}
          </>
        )}
      </>
    );
  })();
  return (
    <svg viewBox="0 0 44 34" aria-hidden="true" className={classes}>
      {corpo}
    </svg>
  );
}
