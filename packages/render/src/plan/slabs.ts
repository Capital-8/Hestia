import { multiArea, type Vec2 } from '@hestia/geom';
import { fillRegionOf, type ElementJunction, type ResolvedSlab, type ResolvedSlabLayer } from '@hestia/engine';
import { cosSenDirecao, formatQuantity, grausDirecaoLaje, isSlab, unitsOf, type DetailLevel, type Discipline, type Id, type Project } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { mix } from './color.ts';
import { camadaDaSuperficie, corDaPaginacao, papelDaHachura, corPadraoSuperficie, rotacaoDaTexturaCamada, zoomMinDaHachura } from './materialPlan.ts';
import { juncaoDoNivel, lajesDoNivel } from './resolucao.ts';
import { concatOps, fmtArea, labelPoint, membraneLineOps, outlineSelectionOps, SURFACE_TEXT_MM, type FloorOps } from './floors.ts';
import { holeMarkOps } from './holeMarks.ts';
import { tracoEm } from './marcadores.ts';
import { defaultPaint, espessuraDeCorte, surfaceColor, type PlanPaint } from './style.ts';
import type { Espessura, PlanTheme, StrokeOp } from './types.ts';

const empty = (): FloorOps => ({ fills: [], strokes: [], labels: [] });

/**
 * Camada estrutural da laje (função 'structure'; sem ela, a de topo). Fica para corte, estrutura e legenda: a superfície
 * vista de planta usa a camada de topo não membrana (o acabamento), ver `slabOpsOf`.
 */
export function structuralLayer(p: Project, s: ResolvedSlab): ResolvedSlabLayer | undefined {
  const layers = p.slabTypes[s.typeId]?.layers ?? [];
  return s.layers.find((l) => layers[l.layerIndex]?.function === 'structure') ?? s.layers.find((l) => !l.membrane);
}

/**
 * Seta de caimento: segmento de 80 px centrado no ponto, na direção `dir` da inclinação (para onde a face sobe), com
 * cabeça de 7 px e a espessura `espessura` (a do corte da categoria). Marcador em pixels: a seta tem o mesmo tamanho na
 * tela para qualquer zoom (ver `marcadores.ts`).
 */
export function slopeArrow(dir: Vec2, at: Vec2, _v: Viewport | undefined, theme: PlanTheme, espessura: Espessura): StrokeOp[] {
  const k = Math.hypot(dir.x, dir.y) || 1;
  const u = { x: dir.x / k, y: dir.y / k };
  const half = 40;
  const head = 7;
  const tip = { x: u.x * half, y: u.y * half };
  const back = { x: -u.x, y: -u.y };
  const wing = (a: number): Vec2 => ({
    x: tip.x + head * (back.x * Math.cos(a) - back.y * Math.sin(a)),
    y: tip.y + head * (back.x * Math.sin(a) + back.y * Math.cos(a)),
  });
  const style = { ...espessura, color: theme.ink, alpha: 0.9 };
  return [
    { ...tracoEm(at, [{ x: -u.x * half, y: -u.y * half }, tip], false), ...style },
    { ...tracoEm(at, [wing(Math.PI / 6), tip, wing(-Math.PI / 6)], false), ...style },
  ];
}

/** Meia haste e ponta da seta de direção da armadura da laje selecionada, em pixels de tela. */
export const SETA_DIRECAO_MEIA_PX = 26;
export const SETA_DIRECAO_PONTA_PX = 8;

/**
 * Seta da direção da armadura da laje selecionada: haste centrada em `at`, no sentido `dir`, com a ponta em +dir.
 * Marcador em pixels (mesmo tamanho em qualquer zoom), na cor de seleção.
 */
export function directionArrow(dir: Vec2, at: Vec2, theme: PlanTheme): StrokeOp[] {
  const k = Math.hypot(dir.x, dir.y) || 1;
  const u = { x: dir.x / k, y: dir.y / k };
  const half = SETA_DIRECAO_MEIA_PX;
  const tip = { x: u.x * half, y: u.y * half };
  const back = { x: -u.x, y: -u.y };
  const wing = (a: number): Vec2 => ({
    x: tip.x + SETA_DIRECAO_PONTA_PX * (back.x * Math.cos(a) - back.y * Math.sin(a)),
    y: tip.y + SETA_DIRECAO_PONTA_PX * (back.x * Math.sin(a) + back.y * Math.cos(a)),
  });
  const estilo = { color: theme.select, alpha: 1, widthPx: 1.8, role: 'slab-direction-arrow' };
  return [
    { ...tracoEm(at, [{ x: -u.x * half, y: -u.y * half }, tip], false), ...estilo },
    { ...tracoEm(at, [wing(Math.PI / 6), tip, wing(-Math.PI / 6)], false), ...estilo },
  ];
}

/**
 * Lajes do nível na planta (D1). Desenhadas antes dos pisos e das paredes: a laje fica por baixo do piso. Cor do
 * acabamento (camada de topo não membrana) misturada com o papel no sombreado; hachura do acabamento visível quando as
 * linhas ficam legíveis na tela (no padrão real, pelo passo entre linhas); contorno como faixa preenchida de 1,5 px
 * (traços seriam cobertos pelos preenchimentos seguintes). Com etiquetas ligadas, código e área. Com inclinação, seta de
 * caimento e percentual (fora do grosseiro).
 */
export function slabFills(
  p: Project,
  levelId: Id,
  theme: PlanTheme,
  dark: boolean,
  detail: DetailLevel,
  v: Viewport,
  hidden?: ReadonlySet<Id>,
  paint: PlanPaint = defaultPaint('slab', v.zoom),
  scale = 100,
  disciplina?: Discipline,
): FloorOps {
  const jl = juncaoDoNivel(p, levelId);
  return concatOps(
    lajesDoNivel(p, levelId)
      .filter((s) => !hidden?.has(s.slabId))
      .map((s) => slabOpsOf(p, s, theme, dark, detail, v, paint, jl.elements.get(s.slabId), scale, disciplina)),
  );
}

/** Operações de uma laje (preenchimento, contorno, seta de caimento e etiquetas). `slabFills` as junta; a planta as ordena pela cota. */
export function slabOpsOf(p: Project, s: ResolvedSlab, theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, paint: PlanPaint, el?: ElementJunction, scale = 100, disciplina?: Discipline): FloorOps {
  const out = empty();
  // Região depois da junção (P7b): a laje sem corte fica com o contorno dela; cortada, com a região que sobra.
  // Preenchimento: a camada de cima (o término dela vale mesmo sem junção; ver `floorOpsOf`) ou, com corte, a região
  // resolvida — ou as partes da camada de cima quando o término dela é explícito (0023 F7 e 0025).
  const top = s.layers.find((l) => !l.membrane);
  const region = fillRegionOf(top ?? { explicit: false, polygon: s.polygon }, el);
  if (region.length === 0) return out;
  const fillBase = dark ? theme.bg : '#ffffff';
  const fine = detail === 'fine';
  // Acabamento visto de cima só na Arquitetura; nas demais disciplinas a superfície é a camada estrutural.
  const layer = camadaDaSuperficie(s.layers, p.slabTypes[s.typeId]?.layers, disciplina);
  const m = layer ? p.materials[layer.materialId] : undefined;
  const rot = layer ? rotacaoDaTexturaCamada(p.slabTypes[s.typeId]?.layers[layer.layerIndex]?.textura) : undefined;
  const cp = corPadraoSuperficie(m, { dark, detail, paint, ...(rot !== undefined ? { rotacaoCamada: rot } : {}) });
  const color = surfaceColor(cp.fundo, fillBase, dark ? 0.38 : 0.6, paint);
  const papel = papelDaHachura(paint);
  const zoomMin = !fine && cp.padrao ? zoomMinDaHachura(cp.padrao, papel) : undefined;
  const hatch = cp.padrao ? { ...cp.padrao, color: corDaPaginacao(cp.padrao.color, paint, theme.ink, fillBase), paginacao: true, ...(papel ? { papel } : {}), ...(zoomMin !== undefined ? { zoomMin } : {}) } : undefined;
  out.fills.push({ polygons: region, color, alpha: 1, hatch });
  // O detalhe grosseiro tira a hachura/pontilhado, nunca a borda da laje nem o X das aberturas.
  out.strokes.push(...holeMarkOps(s.polygon, theme, paint, detail === 'coarse' ? 'medium' : detail));
  const at = labelPoint(s.polygon);
  out.fills.push({ polygons: region, color: mix(theme.ink, fillBase, 0.35), alpha: 1, contour: true, faixa: espessuraDeCorte(paint) });
  if (detail !== 'coarse') {
    // Linha de membrana na face da própria camada (P8): ela pode ir ao núcleo da parede.
    for (const l of s.layers) if (l.membrane) out.strokes.push(...membraneLineOps(l.polygon, theme, paint.pen?.hidden));
    if (s.slope && at) {
      // Deslocamento vertical da etiqueta de percentual: equivalente a 12 px de tela no zoom/escala padrão (1,2 mm de papel).
      out.strokes.push(...slopeArrow(s.slope.dir, at, v, theme, espessuraDeCorte(paint)));
      out.labels.push({ at, text: formatQuantity(unitsOf(p), 'slope', s.slope.percent / 100), papel: { escala: scale, fontMm: SURFACE_TEXT_MM, desvio: { mm: 1.2, uy: 1 } } });
    }
  }
  if (p.settings.showTags && at) {
    const code = p.slabTypes[s.typeId]?.code;
    const text = [code, fmtArea(unitsOf(p), multiArea(s.polygon), 1)].filter(Boolean).join(' · ');
    // Quando há inclinação, a seta de caimento ocupa espaço abaixo do ponto: desloca a etiqueta para cima (1,0 mm de papel).
    out.labels.push({ at, text, papel: { escala: scale, fontMm: SURFACE_TEXT_MM, ...(s.slope ? { desvio: { mm: 1.0, uy: -1 } } : {}) } });
  }
  return out;
}

/** Destaque de seleção e de hover das lajes (D1), no mesmo padrão dos pisos. */
export function slabSelectionOps(p: Project, levelId: Id, selection: Id[], hover: Id | null, theme: PlanTheme, v: Viewport, hidden?: ReadonlySet<Id>, grips = true): FloorOps {
  const parts = lajesDoNivel(p, levelId)
    .filter((s) => !hidden?.has(s.slabId))
    .map((s) => ({ id: s.slabId, polygon: s.polygon }));
  const out = outlineSelectionOps(parts, selection, hover, !p.settings.showTags, theme, unitsOf(p), v, grips);
  if (selection.length > 0) {
    const sel = new Set(selection);
    for (const s of lajesDoNivel(p, levelId)) {
      if (!sel.has(s.slabId) || hidden?.has(s.slabId)) continue;
      const el = p.elements[s.slabId];
      if (!isSlab(el)) continue;
      const at = labelPoint(s.polygon);
      if (!at) continue;
      const { cos, sen } = cosSenDirecao(grausDirecaoLaje(p, el));
      out.strokes.push(...directionArrow({ x: cos, y: sen }, at, theme));
    }
  }
  return out;
}
