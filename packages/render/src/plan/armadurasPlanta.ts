import type { MultiPolygon, Vec2 } from '@hestia/geom';
import { categoriaDoElemento, type GraphicsCategory, type Id, type Project } from '@hestia/model';
import {
  COR_ARMADURA_MONOCROMATICA,
  corDaPrimitivaArmadura,
  corDoPapelDetalhamento,
  ESTILO_DETALHAMENTO,
  resolverEstiloDetalhamento,
  type ChamadaPlantaArmadura,
  type EstiloDetalhamentoConfig,
  type MapaCoresPapelArmadura,
  type PrimitivaPlantaArmadura,
  type PrimitivaPlantaDot,
  type PrimitivaPlantaLinha,
  projetarArmadurasPlanta,
} from '../armaduras/index.ts';
import { espessuraDePapel } from './espessura.ts';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';

/**
 * Integração das armaduras na PLANTA: converte a projeção pura (`armaduras/planta.ts`) em operações do `PlanDrawList`.
 * Respeita o modo global (`off`/`sobrepor`/`isolar`), ocultação por elemento/categoria, cores por papel e a escala da vista
 * (peso de traço e mínimos em mm de papel). Tudo é memoizado por geometria e opções; pan/zoom não refazem nada.
 */

export type ModoArmadurasPlanta = 'off' | 'sobrepor' | 'isolar';

export interface ArmadurasPlantaOptions {
  modo: ModoArmadurasPlanta;
  /** Overrides de cor por papel; ausente = paleta compartilhada do 3D. */
  cores?: MapaCoresPapelArmadura;
  /** Perfil "Estilo de detalhamento" (aditivo); ausente usa o padrão de detalhamento. */
  estiloDetalhamento?: EstiloDetalhamentoConfig;
}

/** Piso de legibilidade do circle do longitudinal/serviço em mm de papel (o diâmetro real da bitola continua no dado). */
export const DIAMETRO_MIN_PLANTA_MM = 0.8;
/** Piso em pixels de tela para o círculo no zoom distante. */
export const DIAMETRO_MIN_PX_PLANTA = 2;
/** Número de lados dos círculos preenchidos (dots) na planta. */
export const LADOS_DOT_PLANTA = 16;
/** Espessura neutra de cota/eixo em mm de papel (estilo único). */
export const TRACO_NEUTRO_MM = ESTILO_DETALHAMENTO.linhas.cotaEixoMm;
/** Espessura do contorno do concreto em mm de papel (estilo único). */
export const TRACO_CONTORNO_MM = ESTILO_DETALHAMENTO.linhas.contornoConcretoMm;
/** Espessuras das barras em mm de papel (estilo único). */
export const TRACO_ESTRIBO_MM = ESTILO_DETALHAMENTO.linhas.estriboMm;
export const TRACO_BARRA_MM = ESTILO_DETALHAMENTO.linhas.barraPrincipalMm;
/** Corpo das chamadas de armadura em mm de papel (o mesmo das cotas). */
export const FONTE_CHAMADA_MM = ESTILO_DETALHAMENTO.texto.corpoMm;

export interface ArmadurasPlantaOps {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

export interface EntradaOpsArmadurasPlanta {
  project: Project;
  levelId: Id;
  /** Cota absoluta do corte da planta; ausente = padrão do nível. */
  planoZ?: number;
  /** Escala da vista (denominador: 50 = 1:50). */
  escala: number;
  /** Zoom atual (px/m), só para o `widthPx` de reserva no caminho CPU. */
  zoom: number;
  hidden?: ReadonlySet<Id>;
  /** Mapa de visibilidade das categorias (o mesmo de `PlanStyle.paint`): categoria oculta não desenha armadura. */
  categoriasOcultas?: ReadonlySet<GraphicsCategory>;
  cores?: MapaCoresPapelArmadura;
  /** Perfil "Estilo de detalhamento" (aditivo); ausente usa o padrão de detalhamento. */
  estiloDetalhamento?: EstiloDetalhamentoConfig;
  theme: PlanTheme;
  lang?: string;
}

export interface ResultadoOpsArmadurasPlanta extends ArmadurasPlantaOps {
  primitivas: number;
  chamadas: number;
}

interface EntradaOpsSalva {
  chave: string;
  ops: ArmadurasPlantaOps;
}

const cacheOps = new WeakMap<object, Map<string, EntradaOpsSalva>>();
let opsMontadas = 0;
let opsReaproveitadas = 0;

export function zerarEstatisticasOpsPlanta(): void {
  opsMontadas = 0;
  opsReaproveitadas = 0;
}

export function estatisticasOpsPlanta(): { montadas: number; reaproveitadas: number } {
  return { montadas: opsMontadas, reaproveitadas: opsReaproveitadas };
}

function chaveDeCategoriasOcultas(s?: ReadonlySet<GraphicsCategory>): string {
  return s && s.size > 0 ? [...s].sort().join(',') : '';
}

function chaveDeOcultos(s?: ReadonlySet<Id>): string {
  return s && s.size > 0 ? [...s].sort().join(',') : '';
}

function poligonoDoDot(x: number, y: number, raioM: number, lados: number): MultiPolygon {
  const ring: Vec2[] = [];
  for (let i = 0; i < lados; i++) {
    const a = (2 * Math.PI * i) / lados;
    ring.push({ x: x + raioM * Math.cos(a), y: y + raioM * Math.sin(a) });
  }
  return [[ring]];
}

function corDoTraco(
  p: PrimitivaPlantaArmadura,
  cores: MapaCoresPapelArmadura | undefined,
  theme: PlanTheme,
  perfil: ReturnType<typeof resolverEstiloDetalhamento>,
): string {
  if (p.tipo === 'linha' && (p.contorno || p.traco === 'contorno' || p.traco === 'cota')) {
    return perfil.ativo && perfil.monocromatico ? COR_ARMADURA_MONOCROMATICA : theme.inkSoft;
  }
  return perfil.ativo ? corDoPapelDetalhamento(p.papel, { cores, elementoKind: p.elementoKind, estilo: perfil }) : corDaPrimitivaArmadura(p, cores);
}

/** Converte primitivas/chamadas em fills/strokes/labels (sem filtros; o chamador já filtrou o que não entra). */
export function opsDePrimitivasPlanta(
  primitivas: readonly PrimitivaPlantaArmadura[],
  chamadas: readonly ChamadaPlantaArmadura[],
  opts: {
    escala: number;
    zoom: number;
    cores?: MapaCoresPapelArmadura;
    estiloDetalhamento?: EstiloDetalhamentoConfig;
    theme: PlanTheme;
  },
): ArmadurasPlantaOps {
  const perfil = resolverEstiloDetalhamento(opts.estiloDetalhamento, true);
  const fills: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  const escala = Number.isFinite(opts.escala) && opts.escala > 0 ? opts.escala : 50;
  const zoom = Number.isFinite(opts.zoom) && opts.zoom > 0 ? opts.zoom : 50;
  const lados = LADOS_DOT_PLANTA;
  for (const prim of primitivas) {
    const neutro = prim.tipo === 'linha' && (prim.contorno === true || prim.traco === 'contorno' || prim.traco === 'cota');
    const color = corDoTraco(prim, opts.cores, opts.theme, perfil);
    if (prim.tipo === 'dot') {
      const dot = prim as PrimitivaPlantaDot;
      const bitola = Number.isFinite(dot.bitolaMm) && dot.bitolaMm > 0 ? dot.bitolaMm : 0;
      const diaRealM = bitola > 0 ? bitola / 1000 : (DIAMETRO_MIN_PLANTA_MM * escala) / 1000;
      const diaMinimoM = (DIAMETRO_MIN_PLANTA_MM * escala) / 1000;
      const pisoPx = DIAMETRO_MIN_PX_PLANTA / zoom;
      const raioM = Math.max(diaRealM, diaMinimoM, pisoPx) / 2;
      fills.push({ polygons: poligonoDoDot(dot.x, dot.y, raioM, lados), color, alpha: 1 });
      continue;
    }
    const linha = prim as PrimitivaPlantaLinha;
    if (linha.pontos.length < 2) continue;
    const bitola = Number.isFinite(linha.bitolaMm) && linha.bitolaMm > 0 ? linha.bitolaMm : 0;
    const ehCota = linha.traco === 'cota';
    const ehEstribo = linha.papel === 'estribo' || linha.papel === 'estriboVertical';
    const larguraMm = neutro
      ? (ehCota ? TRACO_NEUTRO_MM : TRACO_CONTORNO_MM)
      : perfil.ativo
        ? (ehEstribo ? TRACO_ESTRIBO_MM : TRACO_BARRA_MM)
        : bitola > 0
          ? bitola / escala
          : TRACO_BARRA_MM;
    const espessura = espessuraDePapel(larguraMm, zoom, escala);
    strokes.push({
      pts: linha.pontos.map((p) => ({ x: p.x, y: p.y })),
      closed: linha.fechada,
      ...espessura,
      color,
      alpha: 1,
      role: linha.traco === 'cota' ? 'armadura:cota' : neutro ? 'armadura:contorno' : `armadura:${linha.papel}`,
    });
  }
  for (const c of chamadas) {
    labels.push({
      at: { x: c.at.x, y: c.at.y },
      text: c.texto,
      color: perfil.ativo && perfil.monocromatico ? COR_ARMADURA_MONOCROMATICA : opts.theme.ink,
      tone: 'info',
      papel: { escala, fontMm: FONTE_CHAMADA_MM },
    });
  }
  return { fills, strokes, labels };
}

function categoriasOcultasDePaint(paint: Partial<Record<GraphicsCategory, { visible?: boolean }>> | undefined): Set<GraphicsCategory> {
  const out = new Set<GraphicsCategory>();
  if (!paint) return out;
  for (const [cat, p] of Object.entries(paint) as Array<[GraphicsCategory, { visible?: boolean } | undefined]>) {
    if (p && p.visible === false) out.add(cat);
  }
  return out;
}

/**
 * Operações de armadura para a planta de um nível, com cache por geometria+opções da vista. O modo `off` não é chamado
 * aqui (o chamador o descarta antes). Ocultos por elemento/categoria são filtrados depois do cache da geometria.
 */
export function opsDeArmadurasDaPlanta(input: EntradaOpsArmadurasPlanta): ResultadoOpsArmadurasPlanta {
  const categoriasOcultas = input.categoriasOcultas ?? new Set<GraphicsCategory>();
  const proj = projetarArmadurasPlanta(input.project, {
    levelId: input.levelId,
    ...(input.planoZ !== undefined ? { planoZ: input.planoZ } : {}),
  });
  const escala = Number.isFinite(input.escala) && input.escala > 0 ? input.escala : 50;
  const chave = [
    escala,
    chaveDeOcultos(input.hidden),
    chaveDeCategoriasOcultas(categoriasOcultas),
    input.cores ? JSON.stringify(input.cores) : '',
    input.estiloDetalhamento ? JSON.stringify(input.estiloDetalhamento) : '',
    input.theme.ink,
    input.theme.inkSoft,
  ].join('|');
  let porChave = cacheOps.get(proj);
  if (!porChave) {
    porChave = new Map();
    cacheOps.set(proj, porChave);
  }
  const salvo = porChave.get(chave);
  if (salvo) {
    opsReaproveitadas += 1;
    return { ...salvo.ops, primitivas: proj.primitivas.length, chamadas: proj.chamadas.length };
  }
  opsMontadas += 1;
  const categoriaDoTipo = (prim: PrimitivaPlantaArmadura): GraphicsCategory => {
    const el = input.project.elements[prim.elementoId];
    if (el) return categoriaDoElemento(el, input.project) ?? 'component';
    return (prim.elementoKind ?? 'footing') as GraphicsCategory;
  };
  const visivel = (prim: PrimitivaPlantaArmadura | ChamadaPlantaArmadura): boolean => {
    if (input.hidden?.has(prim.elementoId)) return false;
    // A categoria só importa quando há alguma oculta: evita a consulta no caminho comum.
    if (categoriasOcultas.size > 0) {
      const primArm = prim as PrimitivaPlantaArmadura;
      if (primArm.elementoId && categoriasOcultas.has(categoriaDoTipo(primArm))) return false;
    }
    return true;
  };
  const primitivas = proj.primitivas.filter((p) => visivel(p));
  const chamadas = proj.chamadas.filter((c) => visivel(c));
  const ops = opsDePrimitivasPlanta(primitivas, chamadas, {
    escala,
    zoom: input.zoom,
    ...(input.cores ? { cores: input.cores } : {}),
    ...(input.estiloDetalhamento ? { estiloDetalhamento: input.estiloDetalhamento } : {}),
    theme: input.theme,
  });
  porChave.set(chave, { chave, ops });
  return { ...ops, primitivas: proj.primitivas.length, chamadas: proj.chamadas.length };
}

export { categoriasOcultasDePaint };
