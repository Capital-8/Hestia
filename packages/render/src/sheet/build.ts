import { sectionLineOf, sheetDimsMm, sheetOf, viewportClipped, viewportsForaDoSelo, type Id, type Project, type SheetViewport } from '@hestia/model';
import { chaveDoContexto, contextoDaFolha, planDaFolha, type ContextoDaFolha } from './contextoDaFolha.ts';
import { furnitureParts } from './frame.ts';
import { modelSig } from './cache.ts';
import { cachedViewportParts, cacheable, semearSectionCache, temSectionCached, temViewportPartsCached } from './partsCache.ts';
import { areaTablePartsOf, areaPlanPartsOf, sectionPartsOf } from './viewports.ts';
import { mepSheetPartsOf } from './mepTables.ts';
import { legendaPreventivoPartsOf } from './preventivo/legendaPreventivo.ts';
import { tabelaDimensionamentoHidraulicoPartsOf } from './dimensionamentoHidraulico.ts';
import { unifilarPartsOf } from './unifilar.ts';
import { esquemaQuadroPartsOf } from './esquemaQuadro.ts';
import { familyDetailPartsOf } from './familyDetail.ts';
import { detalhePreventivoPartsOf } from './preventivo/detalhes.ts';
import { planoEmergenciaPartsOf } from './preventivo/planoEmergencia.ts';
import { tabelaPreventivoPartsOf } from './preventivo/tabelasPreventivo.ts';
import { vista3dParts } from './vista3d.ts';
import { freeImageParts, freeTextParts } from './freeItems.ts';
import { scheduleTablePartsOf } from './scheduleTables.ts';
import { armaduraDetailPartsOf } from './armaduraDetail.ts';
import { sheetListPartsOf } from './sheetList.ts';
import { prepararKernelEmNode, type ResolvedLevel, type SectionResult } from '@hestia/engine';
import { type SheetDrawList, type SheetPoint, type SheetRect, type ViewportParts } from './types.ts';
import type { Lang } from '../i18n.ts';

function partsOfViewport(p: Project, v: SheetViewport, lang: Lang, ctx: Partial<ContextoDaFolha> = {}, resolvedNivel?: ResolvedLevel): ViewportParts {
  switch (v.view.kind) {
    case 'plan':
      return planDaFolha(p, v, lang, ctx, resolvedNivel);
    case 'areaPlan':
      return areaPlanPartsOf(p, v.view.planId, v, lang);
    case 'areaTable':
      return areaTablePartsOf(p, v, lang);
    case 'scheduleTable':
      return scheduleTablePartsOf(p, v, v.view, lang);
    case 'armaduraDetail':
      return armaduraDetailPartsOf(p, v, lang);
    case 'sheetList':
      return sheetListPartsOf(p, v, lang);
    case 'mepLegend':
      if (v.view.part === 'fire') return legendaPreventivoPartsOf(p, v, v.view, lang);
      return mepSheetPartsOf(p, v, v.view, lang);
    case 'mepTable':
      if (v.view.table === 'incendio' || v.view.table === 'placas') {
        return tabelaPreventivoPartsOf(p, v, v.view, lang, ctx.comPlacas === true);
      }
      return mepSheetPartsOf(p, v, v.view, lang);
    case 'loadSchedule':
    case 'preventivoTable':
    case 'preventivoNotes':
      return mepSheetPartsOf(p, v, v.view, lang);
    case 'tabelaDimensionamentoHidraulico':
      return tabelaDimensionamentoHidraulicoPartsOf(p, v, lang);
    case 'unifilar':
      return unifilarPartsOf(p, v, lang);
    case 'esquemaQuadro':
      return esquemaQuadroPartsOf(p, v, lang);
    case 'section':
      return sectionPartsOf(p, v.view.sectionId, v, lang);
    case 'familyDetail':
      return familyDetailPartsOf(p, v);
    case 'detalhePreventivo':
      return detalhePreventivoPartsOf(p, v, lang);
    case 'planoEmergencia':
      return planoEmergenciaPartsOf(p, v, lang);
    case '3d':
      return vista3dParts(p, v);
    case 'freeText':
      return freeTextParts(v, v.view);
    case 'freeImage':
      return freeImageParts(v, v.view);
  }
}

/** Partes de uma vista pelo cache (ver `partsCache.ts`); `exact` não aceita deslocamento (saída idêntica ao cálculo direto). */
export function viewportPartsCached(p: Project, v: SheetViewport, lang: Lang, exact = false): { parts: ViewportParts; shift: SheetPoint } {
  return cachedViewportParts(p, v, lang, () => partsOfViewport(p, v, lang), modelSig(p), exact);
}

/** Prepara o cache de uma vista que ainda não está na prancha (ao arrastá-la do Navegador): o soltar vira acerto de cache. */
export function prefetchViewportParts(p: Project, v: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  return viewportPartsCached(p, v, lang).parts;
}

const clipOf = (v: SheetViewport): SheetRect | null => (viewportClipped(v) ? { x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h } : null);

/** Camada de uma vista para a tela: o desenho do cache (sem copiar) e o deslocamento de papel a aplicar. */
export interface SheetLayer {
  id: Id;
  /** Recorte já na posição atual da caixa (mm de papel); null = sem recorte. */
  clip: SheetRect | null;
  /** Partes na coordenada do cache; somar `shift` para obter o papel. */
  parts: ViewportParts;
  shift: SheetPoint;
}

export interface SheetLayers {
  widthMm: number;
  heightMm: number;
  layers: SheetLayer[];
  /** Moldura, legendas e carimbo (já em papel). */
  furniture: ViewportParts;
}

/** Opções de montagem das camadas da prancha para a tela (permite resolver vistas 3D e cortes fora da thread principal). */
export interface BuildSheetLayersOpcoes {
  /** Se fornecido, substitui o cálculo síncrono de vistas 3D (devolve `null` enquanto calcula em 2º plano). */
  resolverVista3d?: (v: SheetViewport) => ViewportParts | null;
  /** Se fornecido, fornece cortes/elevações já calculados em 2º plano (`null` enquanto calcula; `undefined` usa cálculo síncrono). */
  resolverSecao?: (sectionId: Id) => SectionResult | null | undefined;
  /** Se fornecido, fornece níveis já resolvidos para vistas de planta (`null` enquanto calcula; `undefined` usa cálculo síncrono). */
  resolverNivel?: (levelId: Id) => ResolvedLevel | null | undefined;
  /** Máximo de vistas não cacheadas calculadas nesta chamada (permite montagem progressiva 1 por quadro). */
  limiteNovasVistas?: number;
}

/** Camadas da prancha para a tela (usa e alimenta o cache; mover uma vista não recalcula nenhum desenho). */
export function buildSheetLayers(p: Project, sheetId: Id, lang: Lang = 'pt', opcoes?: BuildSheetLayersOpcoes): SheetLayers | null {
  prepararKernelEmNode();
  const sBase = sheetOf(p, sheetId);
  if (!sBase) return null;
  const viewportsEfetivos = viewportsForaDoSelo(p, sBase);
  const s = viewportsEfetivos === sBase.viewports ? sBase : { ...sBase, viewports: viewportsEfetivos };
  const ctx = contextoDaFolha(s);
  const contexto = chaveDoContexto(ctx);
  const d = sheetDimsMm(s);
  const sig = modelSig(p);
  const limite = opcoes?.limiteNovasVistas;
  let novas = 0;
  const vazia = (v: SheetViewport): SheetLayer => ({ id: v.id, clip: clipOf(v), parts: { fills: [], paths: [], texts: [] }, shift: { x: 0, y: 0 } });
  const layers = s.viewports.map((vRaw): SheetLayer => {
    const v = vRaw.estiloDetalhamento === undefined && s.estiloDetalhamento !== undefined ? { ...vRaw, estiloDetalhamento: s.estiloDetalhamento } : vRaw;
    if (v.view.kind === '3d' && opcoes?.resolverVista3d) {
      const resolvida = opcoes.resolverVista3d(v);
      return { id: v.id, clip: clipOf(v), parts: resolvida ?? { fills: [], paths: [], texts: [] }, shift: { x: 0, y: 0 } };
    }
    const emCache = cacheable(v.view) && temViewportPartsCached(p, v, lang, sig, ctx.manterPreventivo, contexto);
    if (!emCache && limite !== undefined && cacheable(v.view) && novas >= limite) {
      return vazia(v);
    }
    let resolvedNivel: ResolvedLevel | undefined;
    if (!emCache && v.view.kind === 'plan' && opcoes?.resolverNivel) {
      const rn = opcoes.resolverNivel(v.view.levelId);
      if (rn === null) return vazia(v);
      resolvedNivel = rn;
    }
    if (!emCache && v.view.kind === 'section' && opcoes?.resolverSecao) {
      const sectionId = v.view.sectionId;
      const secView = p.views.find((x) => x.id === sectionId);
      if (secView) {
        const line = sectionLineOf(p, secView);
        if (!temSectionCached(p, line)) {
          const res = opcoes.resolverSecao(sectionId);
          if (res === null) return vazia(v);
          if (res) semearSectionCache(p, line, res);
        }
      }
    }
    if (!emCache && cacheable(v.view)) novas++;
    const r = cachedViewportParts(p, v, lang, () => partsOfViewport(p, v, lang, ctx, resolvedNivel), sig, false, contexto, ctx.manterPreventivo);
    return { id: v.id, clip: clipOf(v), parts: r.parts, shift: r.shift };
  });
  return { widthMm: d.w, heightMm: d.h, layers, furniture: furnitureParts(p, s, lang) };
}

/**
 * Lista de desenho de uma prancha em mm de papel (decisão 0022): cada vista num grupo recortado à sua caixa e, por
 * último, a moldura, as legendas e o carimbo. Prancha inexistente: null. Usa o cache só com acerto na mesma posição
 * (o PDF e o DXF saem idênticos ao cálculo direto).
 */
export function buildSheetDrawList(p: Project, sheetId: Id, lang: Lang = 'pt'): SheetDrawList | null {
  prepararKernelEmNode();
  const sBase = sheetOf(p, sheetId);
  if (!sBase) return null;
  const viewportsEfetivos = viewportsForaDoSelo(p, sBase);
  const s = viewportsEfetivos === sBase.viewports ? sBase : { ...sBase, viewports: viewportsEfetivos };
  const ctx = contextoDaFolha(s);
  const contexto = chaveDoContexto(ctx);
  const d = sheetDimsMm(s);
  const sig = modelSig(p);
  const groups: SheetDrawList['groups'] = s.viewports.map((vRaw) => {
    const v = vRaw.estiloDetalhamento === undefined && s.estiloDetalhamento !== undefined ? { ...vRaw, estiloDetalhamento: s.estiloDetalhamento } : vRaw;
    // A hachura de tela (cor média no zoom baixo) é só da SVG da prancha: PDF/DXF recebem sempre os traços vetoriais.
    const { hachuras: _hachuras, ...parts } = cachedViewportParts(p, v, lang, () => partsOfViewport(p, v, lang, ctx), sig, true, contexto, ctx.manterPreventivo).parts;
    void _hachuras;
    return {
      // `clip: false` deixa o desenho transbordar a caixa (detalhes); ausente = recorta, como no Revit.
      clip: clipOf(v),
      ...parts,
    };
  });
  groups.push({ clip: null, ...furnitureParts(p, s, lang) });
  return { widthMm: d.w, heightMm: d.h, groups };
}

/** Lista de desenho a partir das camadas (para quem precisa das coordenadas de papel: encaixe, Alinhar e Mover). */
export function drawListOfLayers(l: SheetLayers): SheetDrawList {
  const groups: SheetDrawList['groups'] = l.layers.map((ly) => {
    const { hachuras: _hachuras, ...parts } = shiftedParts(ly.parts, ly.shift);
    void _hachuras;
    return { clip: ly.clip, ...parts };
  });
  groups.push({ clip: null, ...l.furniture });
  return { widthMm: l.widthMm, heightMm: l.heightMm, groups };
}

/** Como `drawListOfLayers`, mas os grupos só são montados no primeiro acesso (quem só desenha na tela nunca paga a cópia). */
export function lazyDrawListOfLayers(l: SheetLayers): SheetDrawList {
  let groups: SheetDrawList['groups'] | null = null;
  return {
    widthMm: l.widthMm,
    heightMm: l.heightMm,
    get groups(): SheetDrawList['groups'] {
      groups ??= drawListOfLayers(l).groups;
      return groups;
    },
  };
}

/** Cópia das partes deslocada em mm de papel; com deslocamento zero devolve o próprio objeto. */
export function shiftedParts(parts: ViewportParts, shift: SheetPoint): ViewportParts {
  if (shift.x === 0 && shift.y === 0) return parts;
  const mv = (q: SheetPoint): SheetPoint => ({ x: q.x + shift.x, y: q.y + shift.y });
  return {
    fills: parts.fills.map((f) => ({ ...f, polygons: f.polygons.map((poly) => poly.map((ring) => ring.map(mv))) })),
    paths: parts.paths.map((s) => ({ ...s, pts: s.pts.map(mv) })),
    texts: parts.texts.map((t) => ({ ...t, at: mv(t.at) })),
    ...(parts.images ? { images: parts.images.map((im) => ({ ...im, at: mv(im.at) })) } : {}),
    ...(parts.hachuras ? { hachuras: parts.hachuras.map((h) => ({ ...h, polygons: h.polygons.map((poly) => poly.map((ring) => ring.map(mv))) })) } : {}),
  };
}
