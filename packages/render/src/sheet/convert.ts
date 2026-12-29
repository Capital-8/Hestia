import type { Vec2 } from '@hestia/geom';
import { hatchMinPitch, meiaAlturaLetraMm } from '@hestia/model';
import { mix } from '../plan/color.ts';
import type { LabelOp, PlanDrawList, PlanTheme, StrokeOp } from '../plan/types.ts';
import { ALFA_QUE_ESCONDE, entradaDoIndice, indiceDeOclusores, oclusorDe, oclusorDoTexto, recortarPaginacao } from './recorteHachura.ts';
import { coberturaMediaHachura, HATCH_PITCH_MM, hatchPartsOf } from './hatch.ts';
import type { HachuraDeTela, SheetFill, SheetPath, SheetPoint, SheetText, ViewportParts } from './types.ts';
import type { SheetViewport } from '@hestia/model';
import { viewportAnchor } from '@hestia/model';
import { larguraTextoMm as larguraTextoPapelMm } from './paperTable.ts';

type VpBox = Pick<SheetViewport, 'at' | 'size' | 'scale'> & Partial<Pick<SheetViewport, 'offset' | 'anchor'>>;
type ToPaperBox = Pick<SheetViewport, 'at' | 'size'> & Partial<Pick<SheetViewport, 'offset' | 'anchor'>>;

/**
 * Conversão do mundo (m) e das listas de desenho da tela para a folha (mm de papel). A vista é montada com zoom
 * `1e6 / escala`, de modo que 1 mm de papel vale 1000 px: a largura de linha vira `px / 1000` sem o mínimo de 1 px do
 * `paperMmToPx`, e a escala da vista (1:S) sai certa sem outra conta.
 */
export const SHEET_PX_PER_MM = 1000;
/** Altura padrão do texto de rótulos sem tamanho próprio (mm de papel). */
export const LABEL_MM = 2.5;
/** Deslocamento de rótulo em px de tela (96 dpi) convertido para mm de papel. */
const SCREEN_PX_MM = 25.4 / 96;
const WHITE = '#ffffff';

/** Centro da caixa do conteúdo, no mundo: a vista é centrada nele (a prancha não tem deslocamento de vista). */
export interface ViewMapping {
  /** Zoom da lista de desenho: px por metro. */
  zoom: number;
  /** Caixa da vista na tela (px), igual à caixa de papel × SHEET_PX_PER_MM. */
  width: number;
  height: number;
  cx: number;
  cy: number;
  /** mm de papel por metro. */
  k: number;
}

export function viewMappingOf(v: Pick<VpBox, 'size' | 'scale'>, centre: Vec2): ViewMapping {
  return {
    zoom: (SHEET_PX_PER_MM * 1000) / v.scale,
    width: v.size.w * SHEET_PX_PER_MM,
    height: v.size.h * SHEET_PX_PER_MM,
    cx: centre.x,
    cy: centre.y,
    k: 1000 / v.scale,
  };
}

/**
 * Mundo → folha: o centro do desenho cai na âncora da vista (mm de papel). A âncora é o que permite redimensionar a
 * caixa sem mover o desenho; sem ela, vale o centro da caixa mais o `offset` (arquivos antigos).
 */
export const toPaper = (vp: ToPaperBox, m: ViewMapping) => {
  const a = viewportAnchor(vp);
  return (q: Vec2): SheetPoint => ({
    x: a.x + (q.x - m.cx) * m.k,
    y: a.y + (q.y - m.cy) * m.k,
  });
};

/** Ponto de rótulo com deslocamento de tela: a tela tem y para baixo, o papel para cima. */
const shifted = (p: SheetPoint, dx: number, dy: number): SheetPoint => ({ x: p.x + dx * SCREEN_PX_MM, y: p.y - dy * SCREEN_PX_MM });

/** Cor da tinta de uma lista (texto, traços) com a transparência já misturada ao branco do papel. */
const inkOf = (color: string, alpha: number): string => (alpha >= 1 ? color : mix(WHITE, color, Math.max(0, alpha)));

/** Luminância relativa (sRGB) de uma cor hex; NaN quando não é hex RGB. */
function luminancia(color: string): number {
  const h = color.replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return Number.NaN;
  const canal = (i: number): number => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(0) + 0.7152 * canal(2) + 0.0722 * canal(4);
}

/**
 * Contraste mínimo da tinta no papel: traços, hachuras e contornos claros (meio-tom, cinza de projeção) são escurecidos
 * em direção à tinta até ficarem legíveis na impressão; preenchimentos de papel e cores já escuras não mudam.
 */
function contrasteDePapel(color: string, ink: string): string {
  const l = luminancia(color);
  if (!Number.isFinite(l) || l <= 0.3) return color;
  // Branco puro é papel, não tinta (máscaras e fundos não são escurecidos).
  if (color.replace('#', '').toLowerCase() === 'ffffff') return color;
  let out = color;
  for (let i = 1; i <= 20 && luminancia(out) > 0.14; i++) out = mix(color, ink, i * 0.05);
  return out;
}

/**
 * Geometria do contorno (badge) de uma etiqueta na folha, em mm de papel e centrada no ponto do texto. As formas seguem a
 * família de etiqueta (círculo, hexágono ou retângulo); com `fill`, o fundo opaco é o papel. Desenha o contorno também na
 * prancha/PDF/DXF, não só o texto (antes a família em círculo aparecia só com "P1"/"J7" na prancha).
 */
function badgeOf(l: LabelOp, at: SheetPoint, sizeMm: number, color: string, rotation: number): { fill?: SheetFill; path: SheetPath } | null {
  if (!l.badge) return null;
  const lines = l.text.split('\n');
  const textW = Math.max(0.5, ...lines.map((s) => larguraTextoPapelMm(s, sizeMm)));
  const textH = lines.length * sizeMm * 1.15;
  const local: Vec2[] = [];
  if (l.badge.shape === 'circle') {
    const r = Math.max(textW + 0.8 * sizeMm, textH + 0.76 * sizeMm, 2.1 * sizeMm) / 2;
    const n = 32;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      local.push({ x: r * Math.cos(a), y: r * Math.sin(a) });
    }
  } else if (l.badge.shape === 'hexagon') {
    const hw = (textW + 1.7 * sizeMm) / 2;
    const hh = (textH + 0.8 * sizeMm) / 2;
    local.push({ x: -hw / 2, y: hh }, { x: hw / 2, y: hh }, { x: hw, y: 0 }, { x: hw / 2, y: -hh }, { x: -hw / 2, y: -hh }, { x: -hw, y: 0 });
  } else {
    const hw = (textW + 1.0 * sizeMm) / 2;
    const hh = (textH + 0.56 * sizeMm) / 2;
    local.push({ x: -hw, y: hh }, { x: hw, y: hh }, { x: hw, y: -hh }, { x: -hw, y: -hh });
  }
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pts = local.map((q) => ({ x: at.x + q.x * cos - q.y * sin, y: at.y + q.x * sin + q.y * cos }));
  const path: SheetPath = { pts, closed: true, widthMm: 0.18, color };
  const fill: SheetFill | undefined = l.badge.fill ? { polygons: [[pts]], color: WHITE } : undefined;
  return { ...(fill ? { fill } : {}), path };
}

/** Um rótulo da lista vira texto da folha (um por linha); o contorno dele (badge) vai para as listas dadas. */
function textosDaFolha(l: LabelOp, to: (q: Vec2) => SheetPoint, theme: PlanTheme, badgeFills: SheetFill[], badgePaths: SheetPath[]): SheetText[] {
  const base = to(l.at);
  const papel = l.papel;
  // Rótulo ainda em papel (cortes/elevações e pranchas): `desvio` é mm de papel, já com y para cima. Rótulo resolvido
  // para tela (`dx`/`dy` explícitos) continua em pixels de tela (96 dpi), como os traços sem `papel`.
  let at = base;
  if (papel?.desvio) {
    const d = papel.desvio;
    at = { x: base.x + (d.ux ?? 0) * d.mm, y: base.y - (d.uy ?? 0) * d.mm };
  } else if (l.dx !== undefined || l.dy !== undefined) {
    at = shifted(base, l.dx ?? 0, l.dy ?? 0);
  }
  const sizeMm = papel?.fontMm !== undefined ? papel.fontMm : l.fontPx !== undefined ? l.fontPx / SHEET_PX_PER_MM : LABEL_MM;
  // Meio da altura no ponto: a folha desenha pela linha de base, meia altura de maiúscula abaixo.
  if (l.vcentro === true) at = { x: at.x, y: at.y - sizeMm * 0.36 };
  // Anti-horário, como na tela (PlanLabels gira -rotation em CSS, que é horário) e no PDF.
  const rotation = l.rotation ?? 0;
  if (l.centroVertical === true) {
    // Centraliza pela altura real da letra: a linha de base desce meia altura da maiúscula (gira junto com o texto).
    const d = meiaAlturaLetraMm(sizeMm);
    const rad = (rotation * Math.PI) / 180;
    at = { x: at.x + d * Math.sin(rad), y: at.y - d * Math.cos(rad) };
  }
  const color = l.color ?? (l.tone === 'soft' ? mix(theme.ink, theme.bg, 0.45) : theme.ink);
  const badge = badgeOf(l, at, sizeMm, color, rotation);
  if (badge?.fill) badgeFills.push(badge.fill);
  if (badge) badgePaths.push(badge.path);
  const lines = l.text.split('\n');
  const centrarBloco = badge !== null || l.whiteSpace === 'pre-wrap';
  const lineH = sizeMm * 1.15;
  const rad = (rotation * Math.PI) / 180;
  return lines.map((line, i): SheetText => {
    const dy = lines.length === 1 && !centrarBloco
      ? 0
      : centrarBloco
        ? ((lines.length - 1) / 2 - i) * lineH - 0.4 * sizeMm
        : -i * lineH;
    return {
      at: dy === 0 ? at : { x: at.x - dy * Math.sin(rad), y: at.y + dy * Math.cos(rad) },
      text: line,
      sizeMm,
      rotation,
      center: l.center === true,
      color,
      ...(l.limitarAoQuadro ? { limitarAoQuadro: true } : {}),
    };
  });
}

/** Converte a lista de desenho (mundo + px) para as partes da folha (mm de papel). `theme` dá a cor do texto. */
export function partsOf(list: PlanDrawList, to: (q: Vec2) => SheetPoint, theme: PlanTheme): ViewportParts {
  // Cada preenchimento com hachura vira o próprio preenchimento mais as partes da hachura (B6), na mesma ordem.
  const fills: SheetFill[] = [];
  const paths: SheetPath[] = [];
  const hachuras: HachuraDeTela[] = [];
  const origemMundo = to({ x: 0, y: 0 });
  const metro = to({ x: 1, y: 0 });
  const mmPorM = Math.hypot(metro.x - origemMundo.x, metro.y - origemMundo.y) || 1;
  const naFolha = list.fills.map((f) => f.polygons.map((poly) => poly.map((ring) => ring.map(to))));
  // Textos e contornos de etiqueta antes das hachuras: a paginação do piso é interrompida atrás deles.
  const badgeFills: SheetFill[] = [];
  const badgePaths: SheetPath[] = [];
  const texts = list.labels.flatMap((l) => textosDaFolha(l, to, theme, badgeFills, badgePaths));
  const temPaginacao = list.fills.some((f) => f.hatch?.paginacao === true);
  const opacos = temPaginacao ? list.fills.map((f, i) => (f.alpha >= ALFA_QUE_ESCONDE ? naFolha[i]!.map(oclusorDe) : [])) : [];
  const porCima = temPaginacao ? [...texts.filter((t) => t.text !== '').map(oclusorDoTexto), ...badgeFills.flatMap((b) => b.polygons.map(oclusorDe))] : [];
  // Grade espacial única dos oclusores: cada preenchimento leva a ordem de pintura e o texto/contorno fica por cima (-1).
  const indicePaginacao = temPaginacao
    ? indiceDeOclusores([
      ...opacos.flatMap((lista, j) => lista.map((o) => entradaDoIndice(o, j))),
      ...porCima.map((o) => entradaDoIndice(o, -1)),
    ])
    : undefined;
  for (const [i, f] of list.fills.entries()) {
    const polygons = naFolha[i]!;
    const corBase = f.doPapel ? WHITE : f.contour ? contrasteDePapel(inkOf(f.color, f.alpha), theme.ink) : inkOf(f.color, f.alpha);
    const base = { polygons, color: corBase, ...(f.role ? { role: f.role } : {}) };
    if (!f.hatch) {
      fills.push(base);
      continue;
    }
    const cor = contrasteDePapel(inkOf(f.hatch.color, f.hatch.alpha ?? 1), theme.ink);
    const real = f.hatch.tamanho && Number.isFinite(f.hatch.tamanho.larguraM) && Number.isFinite(f.hatch.tamanho.alturaM) && f.hatch.tamanho.larguraM > 0 && f.hatch.tamanho.alturaM > 0 ? f.hatch.tamanho : undefined;
    const hatch = real
      ? hatchPartsOf(polygons, f.hatch.kind, cor, f.hatch.papel, f.hatch.angulo ?? 0, { tamanho: real, mmPorM, origemMm: origemMundo })
      : hatchPartsOf(polygons, f.hatch.kind, cor, f.hatch.papel, f.hatch.angulo ?? 0);
    // Hachura sobre fundo transparente (alfa 0): não há o que pintar de branco por baixo, o papel e o modelo aparecem.
    const baseIndex = fills.length;
    if (f.alpha <= 0) fills.push(...hatch.fills);
    else {
      fills.push(base);
      fills.push(...hatch.fills);
    }
    const fillStart = baseIndex + (f.alpha <= 0 ? 0 : 1);
    const pathStart = paths.length;
    const linhas = f.hatch.paginacao === true ? recortarPaginacao(hatch.paths, [], { indice: indicePaginacao, ordemMinima: i }) : hatch.paths;
    paths.push(...linhas.map((p) => ({ ...p, role: 'hatch' })));
    if (f.hatch.kind !== 'none' && f.hatch.kind !== 'solid' && (hatch.paths.length > 0 || hatch.fills.length > 0)) {
      hachuras.push({
        pitchMm: real ? hatchMinPitch(f.hatch.kind, real) * mmPorM : f.hatch.papel?.pitchMm ?? HATCH_PITCH_MM,
        color: cor,
        cobertura: coberturaMediaHachura(f.hatch.kind, f.hatch.papel),
        polygons,
        afterFill: f.alpha <= 0 ? baseIndex - 1 : baseIndex,
        fillStart,
        fillCount: hatch.fills.length,
        pathStart,
        pathCount: linhas.length,
        ...(real ? { omitir: true } : {}),
      });
    }
  }
  const larguraMm = (s: Pick<StrokeOp, 'widthPx' | 'papel'>): number => (s.papel ? Math.max(s.widthPx / SHEET_PX_PER_MM, s.papel.mm * (s.papel.fator ?? 1)) : s.widthPx * SCREEN_PX_MM);
  const strokePaths: SheetPath[] = list.strokes.map((s) => ({
    pts: s.pts.map(to),
    closed: s.closed,
    ...(s.role ? { role: s.role } : {}),
    // Traço com espessura de papel (`papel`): o `widthPx` da vista da folha já é mm × 1000. Traço sem ela (e todo tracejado)
    // é medido em pixels de tela: vale 96 dpi, como os deslocamentos de rótulo, e não px / 1000 (um fio de 0,001 mm e um
    // tracejado de 0,01 mm, que saía contínuo no PDF).
    // Alguns traços (viga, contorno de sapata) trazem `widthPx: 1` fixo com `papel`: o piso é o peso de papel, senão
    // saem com 0,001 mm e somem da prancha (issue #70).
    widthMm: larguraMm(s),
    ...(s.afinadaDe ? { afinadaDeMm: larguraMm(s.afinadaDe) } : {}),
    color: s.tenue ? inkOf(s.color, s.alpha) : contrasteDePapel(inkOf(s.color, s.alpha), theme.ink),
    ...(s.dash ? { dashMm: [s.dash[0] * SCREEN_PX_MM, s.dash[1] * SCREEN_PX_MM] as [number, number] } : {}),
  }));
  return {
    fills: [...fills, ...badgeFills],
    paths: [...paths, ...strokePaths, ...badgePaths],
    texts,
    ...(hachuras.length > 0 ? { hachuras } : {}),
  };
}

