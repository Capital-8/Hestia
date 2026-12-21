import type { MultiPolygon, Vec2 } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import type { Id, Project, SectionView } from '@hestia/model';
import {
  corDaPrimitivaArmadura,
  corDoPapelDetalhamento,
  ESTILO_DETALHAMENTO,
  planosDaSecaoView,
  projetarArmaduras,
  resolverEstiloDetalhamento,
  type CaixaVista,
  type EstiloDetalhamentoConfig,
  type MapaCoresPapelArmadura,
  type ModoVista,
  type PlanoDeVista,
  type PrimitivaArmadura,
  type PrimitivaDot,
  type PrimitivaLinha,
} from '../armaduras/index.ts';
import { espessuraDePapel } from '../plan/espessura.ts';
import type { FillOp, StrokeOp } from '../plan/types.ts';

/**
 * Integração das armaduras paramétricas (`gerarArmaduraEstrutural`) nas vistas 2D de corte e elevação.
 *
 * O módulo puro de projeção (`../armaduras/`) devolve primitivas em metros `(u, v)` = `(t, z)` da vista; aqui elas
 * viram operações do `PlanDrawList` (dots como polígonos preenchidos, barras como `StrokeOp` com peso de papel e
 * tracejado quando ocultas). O modo vem do store `armadurasVisiveis` do app: `off` não chama nada, `sobrepor` mantém o
 * desenho normal e acrescenta as barras, `isolar` limpa o desenho normal e deixa só um contorno tênue + as barras.
 */

export type ModoArmaduras2D = 'off' | 'sobrepor' | 'isolar';

/**
 * Piso de legibilidade em pixels para o dot quando o zoom está distante (o diâmetro real `bitolaMm/1000` m some
 * abaixo disso). De perto o dot usa o diâmetro real da bitola; o piso só entra quando o círculo real ficaria menor
 * que `DIAMETRO_MIN_PX_ARMADURA` px na tela.
 */
export const DIAMETRO_MIN_PX_ARMADURA = 2;
/** Piso legado em mm de papel (só usado se `diametroMinMm` for passado explicitamente; ausente = sem piso fixo). */
export const DIAMETRO_MIN_ARMADURA_MM = 1;
/** Fallback de largura em mm de papel (estilo de detalhamento) para bitola inválida/ausente. */
export const LARGURA_MIN_ARMADURA_MM = ESTILO_DETALHAMENTO.linhas.barraPrincipalMm;
/** Espessuras de papel do estilo de detalhamento (fonte única `ESTILO_DETALHAMENTO`). */
export const LARGURA_ESTRIBO_ARMADURA_MM = ESTILO_DETALHAMENTO.linhas.estriboMm;
export const LARGURA_BARRA_ARMADURA_MM = ESTILO_DETALHAMENTO.linhas.barraPrincipalMm;
export const LARGURA_COTA_EIXO_ARMADURA_MM = ESTILO_DETALHAMENTO.linhas.cotaEixoMm;
/** Número de lados do polígono que representa o círculo do dot. */
export const LADOS_DOT_ARMADURA = 16;
/** Transparência das primitivas ocultas (`mostrarOcultas`). */
export const ALPHA_ARMADURA_OCULTA = 0.6;
/** Traço/vão (px de tela) do tracejado das barras ocultas. */
export const DASH_ARMADURA_OCULTA = [5, 3] as const;
/** Transparência do contorno tênue da vista quando `isolar` esconde o desenho normal. */
export const ALPHA_CONTORNO_ISOLADO = 0.25;
/** Piso de legibilidade (px) dos pontos da armadura de pele, que são finos e numerosos no corte. */
export const DIAMETRO_MIN_PX_PELE = 3;
/** Margem (mm de papel) do halo claro em volta de barras e pontos de armadura. */
export const HALO_ARMADURA_MARGEM_MM = 0.12;
/** Transparência do halo claro (levemente translúcido para não apagar o contorno do concreto). */
export const HALO_ARMADURA_ALPHA = 0.85;
/** Comprimento mínimo (mm de papel) do trecho reto (ponta) do gancho de estribo de 135° no corte. */
export const COMPRIMENTO_MIN_PONTA_GANCHO_MM = 1.5;

export interface SectionArmadurasOptions {
  /** Modo global das armaduras (o mesmo do 3D). `off` não desenha nada. */
  modo: ModoArmaduras2D;
  /** Mostra também as barras ocultas (padrão `false`), como tracejado/mais claras. */
  mostrarOcultas?: boolean;
  /** Recorte em `(t, z)` da vista; ausente = caixa padrão da seção (`sectionBox`). */
  janela?: CaixaVista;
  /** Overrides de cor por papel; ausente = paleta `CORES_PAPEL_ARMADURA`. */
  cores?: MapaCoresPapelArmadura;
  /** Perfil "Estilo de detalhamento" (aditivo); ausente usa o da vista e, sem ele, o padrão de detalhamento. */
  estiloDetalhamento?: EstiloDetalhamentoConfig;
  /** Elementos ocultos já resolvidos pela vista (Hide in View/categorias) — anexados ao `hidden` do pipeline. */
  hidden?: ReadonlySet<Id>;
  /** Piso de legibilidade do dot em pixels no zoom distante (padrão `DIAMETRO_MIN_PX_ARMADURA`). */
  diametroMinPx?: number;
  /** Piso opcional em mm de papel para o diâmetro do dot (legado; padrão = só piso em px no zoom distante). */
  diametroMinMm?: number;
  /** Piso opcional em mm de papel para a largura do traço (padrão = espessura real `bitolaMm / escala`). */
  larguraMinMm?: number;
  /** Sobrescreve o número de lados do dot. */
  ladosDot?: number;
  /** Força o modo da vista quando não há `SectionView` (padrão: `corte`). */
  modoVista?: ModoVista;
  /** Cor do halo claro atrás das barras/pontos (padrão `#ffffff`; a vista passa a cor do papel). */
  haloColor?: string;
  /** Halo claro atrás de barras e pontos; padrão `true`. */
  halo?: boolean;
}

export interface ProjecaoArmadurasSecao {
  primitivas: PrimitivaArmadura[];
  caixa: CaixaVista;
  modo: ModoVista;
  avisos: string[];
  truncado: boolean;
}

export interface ArmadurasSecaoOps extends ProjecaoArmadurasSecao {
  fills: FillOp[];
  strokes: StrokeOp[];
}

/** Caixa padrão da projeção: a mesma folga de `sectionBox(section)` em `(t, z)`. */
export function janelaPadraoDaSecao(section: Pick<SectionResult, 'length' | 'zMin' | 'zMax'>): CaixaVista {
  const comprimento = Number.isFinite(section.length) && section.length > 0 ? section.length : 0;
  const zMin = Number.isFinite(section.zMin) ? section.zMin : 0;
  const zMax = Number.isFinite(section.zMax) ? section.zMax : 0;
  const vMin = Math.min(zMin, zMax) - 0.5;
  const vMax = Math.max(zMin, zMax) + 0.5;
  return { uMin: -0.8, uMax: comprimento + 2.2, vMin, vMax };
}

function planosDaSecao(
  project: Project,
  section: SectionResult,
  view: SectionView | undefined,
  janela: CaixaVista,
  modoVista: ModoVista | undefined,
): PlanoDeVista[] {
  if (view) return planosDaSecaoView(project, view, { janela, ...(modoVista ? { modo: modoVista } : {}) });
  const line = section.plano;
  if (!line) return [];
  // Sem `SectionView` explícita (chamador só tem `SectionResult`), reconstrói uma vista com a linha que o motor
  // guardou no resultado — reta ou segmentada — para reaproveitar a mesma convenção de `planosDaSecaoView`.
  const pseudo: SectionView = {
    id: '__secao_armaduras__',
    name: '',
    kind: modoVista === 'elevacao' ? 'elevation' : 'section',
    a: { ...line.a },
    b: { ...line.b },
    depth: line.depth,
    ...(line.vertices && line.vertices.length > 0 ? { vertices: line.vertices.map((q) => ({ ...q })) } : {}),
  };
  return planosDaSecaoView(project, pseudo, { janela });
}

/** Projeta as barras do projeto para a vista de corte/elevação dada (reta ou segmentada). */
export function projetarArmadurasDaSecao(
  project: Project,
  section: SectionResult,
  view: SectionView | undefined,
  opts: SectionArmadurasOptions,
): ProjecaoArmadurasSecao {
  const janela = opts.janela ?? janelaPadraoDaSecao(section);
  const modoFallback: ModoVista =
    opts.modoVista ?? (view?.kind === 'elevation' ? 'elevacao' : 'corte');
  if (opts.modo === 'off') return { primitivas: [], caixa: janela, modo: modoFallback, avisos: [], truncado: false };
  const planos = planosDaSecao(project, section, view, janela, opts.modoVista);
  const primitivas: PrimitivaArmadura[] = [];
  const avisos: string[] = [];
  const vistos = new Set<string>();
  let truncado = false;
  for (const plano of planos) {
    const r = projetarArmaduras(project, plano, {
      ...(opts.mostrarOcultas !== undefined ? { mostrarOcultas: opts.mostrarOcultas } : {}),
      ...(opts.hidden ? { hidden: opts.hidden } : {}),
    });
    primitivas.push(...r.primitivas);
    for (const a of r.avisos) {
      if (vistos.has(a)) continue;
      vistos.add(a);
      avisos.push(a);
    }
    truncado = truncado || r.truncado;
  }
  return {
    primitivas,
    caixa: janela,
    modo: planos[0]?.modo ?? modoFallback,
    avisos,
    truncado,
  };
}

function poligonoDoDot(p: PrimitivaDot, raioM: number, lados: number): MultiPolygon {
  const ring: Vec2[] = [];
  for (let i = 0; i < lados; i++) {
    const ang = (2 * Math.PI * i) / lados;
    ring.push({ x: p.u + raioM * Math.cos(ang), y: p.v + raioM * Math.sin(ang) });
  }
  return [[ring]];
}

/**
 * Converte as primitivas da seção em operações do DrawList. Cores por papel (`corDaPrimitivaArmadura`), linhas com
 * espessura em mm de papel derivada da bitola e piso legível, dots como círculos preenchidos com diâmetro mínimo em
 * papel, ocultas tracejadas e mais claras (e sempre depois das visíveis na mesma camada).
 */
/** Ponta do gancho de estribo com comprimento mínimo em papel, preservando ângulo e direção do modelo. */
function pontosDaLinhaComGanchoLegivel(linha: PrimitivaLinha, escala: number): { a: { x: number; y: number }; b: { x: number; y: number } } {
  let a = { x: linha.a.u, y: linha.a.v };
  let b = { x: linha.b.u, y: linha.b.v };
  const g = linha.gancho;
  if (
    g &&
    g.ponta &&
    g.anguloGraus === 135 &&
    (linha.papel === 'estribo' || linha.papel === 'estriboVertical')
  ) {
    const minM = (COMPRIMENTO_MIN_PONTA_GANCHO_MM * escala) / 1000;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < minM - 1e-9 && len > 1e-9) {
      const ux = dx / len;
      const uy = dy / len;
      if (g.pontaEm === 'a') a = { x: b.x - ux * minM, y: b.y - uy * minM };
      else b = { x: a.x + ux * minM, y: a.y + uy * minM };
    }
  }
  return { a, b };
}

export function opsDeArmadurasDaSecao(input: {
  project: Project;
  section: SectionResult;
  view?: SectionView;
  opts: SectionArmadurasOptions;
  scale: number;
  zoom: number;
}): ArmadurasSecaoOps {
  const { project, section, view, opts } = input;
  const proj = projetarArmadurasDaSecao(project, section, view, opts);
  const fills: FillOp[] = [];
  const halos: StrokeOp[] = [];
  const strokes: StrokeOp[] = [];
  if (opts.modo === 'off') return { ...proj, fills, strokes };

  const escala = Number.isFinite(input.scale) && input.scale > 0 ? input.scale : 50;
  const zoom = Number.isFinite(input.zoom) && input.zoom > 0 ? input.zoom : 1;
  const diametroMinMm =
    typeof opts.diametroMinMm === 'number' && Number.isFinite(opts.diametroMinMm) && opts.diametroMinMm >= 0
      ? opts.diametroMinMm
      : undefined;
  const diametroMinPx =
    typeof opts.diametroMinPx === 'number' && Number.isFinite(opts.diametroMinPx) && opts.diametroMinPx >= 0
      ? opts.diametroMinPx
      : DIAMETRO_MIN_PX_ARMADURA;
  const larguraMinMm =
    typeof opts.larguraMinMm === 'number' && Number.isFinite(opts.larguraMinMm) && opts.larguraMinMm >= 0
      ? opts.larguraMinMm
      : undefined;
  const estiloCfg: EstiloDetalhamentoConfig | undefined =
    view?.estiloDetalhamento || opts.estiloDetalhamento
      ? { ...(view?.estiloDetalhamento ?? {}), ...(opts.estiloDetalhamento ?? {}) }
      : undefined;
  const perfil = resolverEstiloDetalhamento(estiloCfg, true);
  const lados =
    typeof opts.ladosDot === 'number' && Number.isFinite(opts.ladosDot)
      ? Math.min(64, Math.max(6, Math.round(opts.ladosDot)))
      : LADOS_DOT_ARMADURA;
  const haloAtivo = opts.halo !== false;
  const haloColor = opts.haloColor ?? '#ffffff';
  const haloMargemM = (HALO_ARMADURA_MARGEM_MM * escala) / 1000;

  // Ocultas primeiro na camada; visíveis por cima.
  const ordenadas = [
    ...proj.primitivas.filter((p) => p.estado === 'oculta'),
    ...proj.primitivas.filter((p) => p.estado !== 'oculta'),
  ];
  for (const prim of ordenadas) {
    const color = perfil.ativo
      ? corDoPapelDetalhamento(prim.papel, { cores: opts.cores, elementoKind: prim.elementoKind, estilo: perfil })
      : corDaPrimitivaArmadura(prim, opts.cores);
    const oculta = prim.estado === 'oculta';
    const bitola = Number.isFinite(prim.bitolaMm) && prim.bitolaMm > 0 ? prim.bitolaMm : 0;
    if (prim.tipo === 'dot') {
      // Diâmetro real em metros (`bitolaMm / 1000`); piso em px só quando o zoom distante deixaria o dot minúsculo.
      // A pele tem piso um pouco maior para os pontos não sumirem na hachura do concreto.
      const diaRealM = bitola > 0 ? bitola / 1000 : (DIAMETRO_MIN_ARMADURA_MM * escala) / 1000;
      const pisoPx = prim.papel === 'pele' ? Math.max(diametroMinPx, DIAMETRO_MIN_PX_PELE) : diametroMinPx;
      const pisoZoomM = pisoPx > 0 && zoom > 0 ? pisoPx / zoom : 0;
      const pisoPapelM = diametroMinMm !== undefined ? (diametroMinMm * escala) / 1000 : 0;
      const raioM = Math.max(diaRealM, pisoZoomM, pisoPapelM) / 2;
      if (haloAtivo && raioM > 0) {
        const anel = poligonoDoDot(prim, raioM + haloMargemM / 2, lados)[0]![0]!;
        halos.push({
          pts: anel,
          closed: true,
          ...espessuraDePapel(HALO_ARMADURA_MARGEM_MM, zoom, escala),
          color: haloColor,
          alpha: oculta ? HALO_ARMADURA_ALPHA * 0.45 : HALO_ARMADURA_ALPHA,
          role: 'armaduraHalo',
        });
      }
      fills.push({
        polygons: poligonoDoDot(prim, raioM, lados),
        color,
        alpha: oculta ? ALPHA_ARMADURA_OCULTA : 1,
        role: 'armadura:dot',
      });
      continue;
    }
    const linha: PrimitivaLinha = prim;
    // No perfil de detalhamento a espessura é por papel (estribo 0,35 / barra principal 0,6 mm de papel), sempre maior
    // que o contorno do concreto (0,25); sem o perfil, a espessura real segue `bitolaMm / escala`.
    const ehEstribo = prim.papel === 'estribo' || prim.papel === 'estriboVertical';
    const larguraRealMm = perfil.ativo
      ? (ehEstribo ? LARGURA_ESTRIBO_ARMADURA_MM : LARGURA_BARRA_ARMADURA_MM)
      : bitola > 0
        ? bitola / escala
        : LARGURA_MIN_ARMADURA_MM;
    const larguraMm = Math.max(larguraRealMm, larguraMinMm ?? 0);
    const espessura = espessuraDePapel(larguraMm, zoom, escala);
    const { a, b } = pontosDaLinhaComGanchoLegivel(linha, escala);
    if (haloAtivo) {
      halos.push({
        pts: [a, b],
        closed: false,
        ...espessuraDePapel(larguraMm + 2 * HALO_ARMADURA_MARGEM_MM, zoom, escala),
        color: haloColor,
        alpha: oculta ? HALO_ARMADURA_ALPHA * 0.45 : HALO_ARMADURA_ALPHA,
        role: 'armaduraHalo',
      });
    }
    strokes.push({
      pts: [a, b],
      closed: false,
      ...espessura,
      color,
      alpha: oculta ? ALPHA_ARMADURA_OCULTA : 1,
      ...(oculta || linha.tracejada
        ? { dash: [DASH_ARMADURA_OCULTA[0], DASH_ARMADURA_OCULTA[1]] as [number, number] }
        : {}),
      role: `armadura:${linha.papel}`,
    });
  }
  return { ...proj, fills, strokes: [...halos, ...strokes] };
}
