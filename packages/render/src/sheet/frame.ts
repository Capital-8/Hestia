import type { Id, Project, Sheet, SheetViewport, SheetViewSource } from '@hestia/model';
import { tituloDasFundacoes } from './scheduleTablesEstrutura.ts';
import { tituloDaTabelaDeFiacao } from './tabelaFiacao.ts';
import { sectionTitleOf, sheetInnerBox, areaPlanOf, planViewFor, view3DPointOf, viewportFrameVisible, resolveViewportLabel, viewportNumberText, tituloQuadroEspecificacao, tituloNotasGeraisPreventivo, kindDoSeletorDetalheArmadura, partesDoDetalheArmadura, estiloDetalhamentoDaPrancha, textoEscalaDetalhamento, viewportsForaDoSelo } from '@hestia/model';
import { nomeDaParteDetalheArmadura, nomeDoElementoDetalheArmadura } from './armaduraDetail.ts';
import { emptyParts, type ViewportParts } from './types.ts';
import { t as translate, type Lang } from '../i18n.ts';
import { stampParts } from './stamp.ts';
import { tituloLegendaMep } from './mepTables.ts';
import { nomeDoDetalhePreventivo, tp } from './preventivo/textos.ts';

/** Altura das linhas do carimbo e largura da caixa (mm de papel). */
export const STAMP_W = 120;
export const STAMP_ROW = 8;
export const STAMP_HEAD = 12;
export const STAMP_H = STAMP_HEAD + STAMP_ROW * 4;
/** Tinta do desenho impresso (o mesmo tom escuro da planta em papel). */
const paperInk = '#16181c';
const FRAME_MM = 0.5;
const VIEW_MM = 0.25;
const LINE_MM = 0.25;
/** Barra de escala gráfica: 20 mm em 4 segmentos de 5 mm, 1,6 mm de altura. */
const SCALE_BAR_MM = 20;
const SCALE_BAR_SEGMENTS = 4;
const SCALE_BAR_H_MM = 1.6;
const SCALE_BAR_GAP_MM = 3;
/** Largura média de um caractere (fração da altura), a mesma estimativa de `plan/dimLabels.ts`. */
const CHAR_W = 0.6;
/** Folga entre a linha sob o nome e a escala (mm de papel). */
const SCALE_LINE_GAP_MM = 0.5;
/** Folga entre o nome e a escala ao lado (mm de papel). */
const SCALE_BESIDE_GAP_MM = 2;
/** Folga entre o número da vista e o nome (mm de papel). */
const NUMBER_GAP_MM = 1.5;
/** Linha sob o nome: 1 mm abaixo da base do texto do nome. */
const RULE_DROP_MM = 1;

const rectPts = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Nome da vista na legenda: nível, corte ou o ponto de vista 3D. Vista sem origem válida fica "Vista inexistente". */
export function captionOf(p: Project, view: SheetViewSource, vp: SheetViewport, lang: Lang = 'pt'): string {
  return vp.title?.trim() ? vp.title.trim() : sourceName(p, view, lang);
}

/** Linha de escala da legenda, logo abaixo do nome: "1:50" (ou "ESC 1:50" no perfil de detalhamento). Vista 3D e tabela de papel não têm escala de desenho: "Sem escala". */
export function scaleCaptionOf(view: SheetViewSource, vp: SheetViewport, lang: Lang = 'pt', detalhamento = false): string {
  // Legenda e tabelas são desenho em mm de papel: não têm escala de vista (como o 3D).
  const semEscala = view.kind === 'freeText' || view.kind === 'freeImage' || view.kind === '3d' || view.kind === 'mepLegend' || view.kind === 'loadSchedule' || view.kind === 'mepTable' || view.kind === 'preventivoTable' || view.kind === 'preventivoNotes' || view.kind === 'tabelaDimensionamentoHidraulico' || view.kind === 'scheduleTable' || view.kind === 'sheetList' || view.kind === 'unifilar' || view.kind === 'esquemaQuadro';
  return semEscala ? translate(lang, 'rn_sheet_no_scale') : detalhamento ? textoEscalaDetalhamento(vp.scale) : `1:${vp.scale}`;
}

/** Nome do detalhe da família da instância (ou null se a instância ou o detalhe não existem). */
function familyDetailName(p: Project, view: { componentId: Id; detailId: string }): string | null {
  const c = p.elements[view.componentId];
  const familia = c?.kind === 'component' ? p.componentFamilies?.[c.familyId] : undefined;
  return (familia?.detalhes ?? []).find((d) => d.id === view.detailId)?.nome ?? null;
}

function sourceName(p: Project, view: SheetViewSource, lang: Lang): string {
  const missing = translate(lang, 'rn_sheet_view_missing');
  // Planta de disciplina (decisão 0060 §6) leva o nome dela; `planId` que não resolve cai no nome do nível.
  if (view.kind === 'plan') return planViewFor(p, view.levelId, view.planId)?.name ?? p.levels.find((l) => l.id === view.levelId)?.name ?? missing;
  if (view.kind === 'areaPlan') return areaPlanOf(p, view.planId)?.name ?? missing;
  if (view.kind === 'areaTable') return translate(lang, view.scope === 'levels' ? 'rn_sheet_area_table_levels' : 'rn_sheet_area_table');
  if (view.kind === 'scheduleTable') {
    const key = {
      openings: 'rn_sheet_schedule_openings',
      rooms: 'rn_sheet_schedule_rooms',
      walls: 'rn_sheet_schedule_walls',
      materials: 'rn_sheet_schedule_materials',
      floors: 'rn_sheet_schedule_floors',
      slabs: 'rn_sheet_schedule_slabs',
      ceilings: 'rn_sheet_schedule_ceilings',
      roofs: 'rn_sheet_schedule_roofs',
      stairs: 'rn_sheet_schedule_stairs',
      ramps: 'rn_sheet_schedule_ramps',
      railings: 'rn_sheet_schedule_railings',
      columns: 'rn_sheet_schedule_columns',
      beams: 'rn_sheet_schedule_beams',
      footings: 'rn_sheet_schedule_footings',
      ferros: 'rn_sheet_schedule_rebar',
      resumoAco: 'rn_sheet_schedule_resumo_aco',
      tabelaPesos: 'rn_sheet_schedule_tabela_pesos',
    } as const;
    if (view.table === 'footings') return tituloDasFundacoes(p, lang);
    return translate(lang, key[view.table]);
  }
  if (view.kind === 'armaduraDetail') {
    const nome = nomeDoElementoDetalheArmadura(p, view) || missing;
    const kind = kindDoSeletorDetalheArmadura(p, view);
    const part = view.part ?? (kind ? partesDoDetalheArmadura(kind)[0]?.part : undefined);
    return part ? `${nome} · ${nomeDaParteDetalheArmadura(lang, part)}` : nome;
  }
  if (view.kind === 'sheetList') return translate(lang, 'rn_sheet_drawing_list');
  if (view.kind === 'mepLegend') return tituloLegendaMep(p, view, lang);
  if (view.kind === 'loadSchedule') return translate(lang, 'rn_sheet_load_schedule');
  if (view.kind === 'mepTable' && view.table === 'fiacao') return tituloDaTabelaDeFiacao(p, view, lang);
  if (view.kind === 'mepTable') return translate(lang, view.table === 'eletrico' ? 'rn_sheet_mep_table_electrical' : view.table === 'hidraulico' ? 'rn_sheet_mep_table_hydraulic' : view.table === 'incendio' ? 'rn_sheet_fire_table' : 'rn_sheet_plate_table');
  if (view.kind === 'preventivoTable') return tituloQuadroEspecificacao(view.equipamento, lang);
  if (view.kind === 'preventivoNotes') return tituloNotasGeraisPreventivo(lang);
  if (view.kind === 'tabelaDimensionamentoHidraulico') return translate(lang, 'rn_sheet_hidro_table');
  if (view.kind === 'unifilar') return translate(lang, 'rn_sheet_unifilar');
  if (view.kind === 'esquemaQuadro') return translate(lang, 'rn_sheet_panel_layout');
  if (view.kind === 'section') {
    const found = p.views.find((v) => v.id === view.sectionId);
    return found ? sectionTitleOf(found) : missing;
  }
  if (view.kind === 'familyDetail') return familyDetailName(p, view) ?? missing;
  if (view.kind === 'detalhePreventivo') return nomeDoDetalhePreventivo(lang, view.detalhe);
  if (view.kind === 'planoEmergencia') return planViewFor(p, view.levelId, view.planId)?.name ?? `${tp(lang, 'dn_plano_emergencia')} · ${p.levels.find((l) => l.id === view.levelId)?.name ?? missing}`;
  if (view.kind === 'freeText') return view.text.split('\n')[0] ?? '';
  if (view.kind === 'freeImage') return '';
  return (view.pointId ? view3DPointOf(p, view.pointId)?.name : undefined) ?? '3D';
}

/** Escalas usadas na prancha, sem repetição, em ordem: "1:50 · 1:100". Só vistas com escala (o 3D não entra). */
export function scalesLine(s: Sheet, lang: Lang): string {
  const comEscala = (v: SheetViewport): boolean => v.view.kind !== 'freeText' && v.view.kind !== 'freeImage' && v.view.kind !== '3d' && v.view.kind !== 'mepLegend' && v.view.kind !== 'loadSchedule' && v.view.kind !== 'mepTable' && v.view.kind !== 'preventivoTable' && v.view.kind !== 'preventivoNotes' && v.view.kind !== 'tabelaDimensionamentoHidraulico' && v.view.kind !== 'scheduleTable' && v.view.kind !== 'sheetList' && v.view.kind !== 'unifilar' && v.view.kind !== 'esquemaQuadro';
  const set = [...new Set(s.viewports.filter(comEscala).map((v) => v.scale))].sort((a, b) => a - b);
  if (set.length === 0) return translate(lang, 'rn_sheet_no_scale');
  if (set.length === 1) return `1:${set[0]}`;
  return translate(lang, 'rn_sheet_scales_varied');
}

/** Altura total do carimbo, já contando a tabela de revisões (uma linha por revisão, acima do bloco). */
export const stampHeightOf = (s: Pick<Sheet, 'revisions'>): number => STAMP_H + (s.revisions?.length ?? 0) * STAMP_ROW;

/** Barra de escala gráfica de 20 mm: 4 segmentos de 5 mm, preenchimento alternado e contorno fino. */
function scaleBarParts(out: ViewportParts, x0: number, yBase: number): void {
  const seg = SCALE_BAR_MM / SCALE_BAR_SEGMENTS;
  const top = yBase + SCALE_BAR_H_MM;
  for (let i = 0; i < SCALE_BAR_SEGMENTS; i += 2) {
    out.fills.push({ polygons: [[rectPts(x0 + i * seg, yBase, x0 + (i + 1) * seg, top)]], color: paperInk });
  }
  out.paths.push({ pts: rectPts(x0, yBase, x0 + SCALE_BAR_MM, top), closed: true, widthMm: VIEW_MM, color: paperInk });
  for (let i = 1; i < SCALE_BAR_SEGMENTS; i++) {
    const x = x0 + i * seg;
    out.paths.push({ pts: [{ x, y: yBase }, { x, y: top }], closed: false, widthMm: LINE_MM, color: paperInk });
  }
}

const FOLGA_LEGENDA_MM = 2;

/**
 * Moldura, legenda de cada vista e carimbo, em mm de papel. Fica por cima das vistas (o carimbo tem fundo branco e
 * cobre o que estiver sob ele).
 */
export function furnitureParts(p: Project, s: Sheet, lang: Lang = 'pt'): ViewportParts {
  const out = emptyParts();
  const box = sheetInnerBox(s);
  out.paths.push({ pts: rectPts(box.x0, box.y0, box.x1, box.y1), closed: true, widthMm: FRAME_MM, color: paperInk });
  for (const [viewIndex, v] of viewportsForaDoSelo(p, s).entries()) {
    // Moldura e legenda são opcionais por vista (Revit: *Crop Region* e *View Title*).
    if (viewportFrameVisible(v)) {
      out.paths.push({ pts: rectPts(v.at.x, v.at.y, v.at.x + v.size.w, v.at.y + v.size.h), closed: true, widthMm: VIEW_MM, color: paperInk });
    }
    // Texto e imagem livres não têm legenda de vista.
    if (v.view.kind === 'freeText' || v.view.kind === 'freeImage') continue;
    // A composição do detalhamento já traz título e escala dentro do desenho.
    if (v.view.kind === 'armaduraDetail' && v.view.desenho !== undefined) continue;
    const label = resolveViewportLabel(v, s, p, viewportNumberText(p, v, viewIndex));
    if (!label.show) continue;
    const name = captionOf(p, v.view, v, lang);
    const semEscala = v.view.kind === '3d' || v.view.kind === 'mepLegend' || v.view.kind === 'loadSchedule' || v.view.kind === 'mepTable' || v.view.kind === 'preventivoTable' || v.view.kind === 'preventivoNotes' || v.view.kind === 'tabelaDimensionamentoHidraulico' || v.view.kind === 'scheduleTable' || v.view.kind === 'sheetList' || v.view.kind === 'unifilar' || v.view.kind === 'esquemaQuadro';
    const detalhe = estiloDetalhamentoDaPrancha(s, v).ativo;
    const escalaAbaixo = label.showScale && label.scalePosition !== 'beside';
    const alturaAbaixo = (label.rule ? RULE_DROP_MM : 0) + (escalaAbaixo ? SCALE_LINE_GAP_MM + label.scaleSizeMm : 0);
    const margem = 0.5;
    let yBase = v.at.y - 3.5;
    // Legenda abaixo da vista; se não couber dentro da moldura, vai para cima da vista (nunca sai do quadro).
    if (yBase - alturaAbaixo < box.y0 + margem) {
      const acima = v.at.y + v.size.h + 1.5 + alturaAbaixo;
      yBase = acima + label.nameSizeMm <= box.y1 - margem ? acima : box.y0 + margem + alturaAbaixo;
    }
    // Vista encostada na moldura: a legenda recua para dentro, sem ser cortada pelo traço.
    const xBase = Math.max(v.at.x, box.x0 + FOLGA_LEGENDA_MM);
    let xName = xBase;
    if (label.showNumber && label.number) {
      out.texts.push({ at: { x: xBase, y: yBase }, text: label.number, sizeMm: label.numberSizeMm, rotation: 0, center: false, color: paperInk });
      xName = xBase + label.number.length * label.numberSizeMm * CHAR_W + NUMBER_GAP_MM;
    }
    out.texts.push({ at: { x: xName, y: yBase }, text: name, sizeMm: label.nameSizeMm, rotation: 0, center: false, color: paperInk });
    const yRule = yBase - RULE_DROP_MM;
    if (label.rule) {
      // Linha sob o nome: metade da caixa (padrão) ou a largura do texto mais a folga opcional do rótulo.
      const wTexto = (label.showNumber && label.number ? label.number.length * label.numberSizeMm * CHAR_W + NUMBER_GAP_MM : 0) + name.length * label.nameSizeMm * CHAR_W;
      const w = label.ruleSlackMm !== undefined ? Math.min(v.size.w, wTexto + label.ruleSlackMm) : Math.min(v.size.w, Math.max(20, v.size.w / 2));
      const xLinha = label.ruleSlackMm !== undefined ? v.at.x : xName;
      out.paths.push({ pts: [{ x: xLinha, y: yRule }, { x: xLinha + w, y: yRule }], closed: false, widthMm: VIEW_MM, color: paperInk });
    }
    if (label.showScale) {
      if (label.scalePosition === 'beside') {
        const xScale = xName + name.length * label.nameSizeMm * CHAR_W + SCALE_BESIDE_GAP_MM;
        out.texts.push({ at: { x: xScale, y: yBase }, text: scaleCaptionOf(v.view, v, lang, detalhe), sizeMm: label.scaleSizeMm, rotation: 0, center: false, color: paperInk });
      } else {
        // Escala abaixo da linha (ou do nome, sem linha): a posição não depende de `rule`.
        const yScale = yRule - SCALE_LINE_GAP_MM - label.scaleSizeMm;
        out.texts.push({ at: { x: xName, y: yScale }, text: scaleCaptionOf(v.view, v, lang, detalhe), sizeMm: label.scaleSizeMm, rotation: 0, center: false, color: paperInk });
      }
      if (label.scaleBar && !semEscala) scaleBarParts(out, xName + name.length * label.nameSizeMm * CHAR_W + SCALE_BAR_GAP_MM, yBase);
    }
  }
  stampParts(out, p, s, scalesLine(s, lang), lang);
  return out;
}
