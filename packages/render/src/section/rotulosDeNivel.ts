import type { SectionResult } from '@hestia/engine';
import { cotaExibida, SECTION_TEXT_MM, unitsOf, type Id, type Project, type SectionView } from '@hestia/model';
import { larguraTextoMm } from '../sheet/paperTable.ts';
import { LEVEL_HEAD_RADIUS_MM, LEVEL_TEXT_GAP_MM, sectionLevelHeadLayout, sectionLevelLine } from './levelSelection.ts';
import { fmt } from './sectionHelpers.ts';
import { caixasDoRotuloDeNivel, type CaixaDeRotulo } from './terrenoSolo.ts';

/** Ajustes da vista que movem a linha, a cabeça e o texto de nível. */
export interface AjustesDeNivel {
  view?: SectionView;
  levelExtents?: Record<Id, { a: number; b: number }>;
  levelHeads?: Record<Id, { dx: number; dy: number }>;
}

/** Linha, ponta, âncora e texto de um nível no corte/elevação: a mesma conta para o desenho e para a abertura no solo. */
export function layoutDoNivel(p: Project, s: SectionResult, l: SectionResult['levels'][number], scale: number, a: AjustesDeNivel) {
  const { x0, x1 } = sectionLevelLine(s.length, a.levelExtents, l.levelId);
  // Linha (reta, ou quebrada até a cabeça deslocada da vista) e cabeça: a geometria é a de `levelSelection.ts`, a mesma do pick e do realce.
  const { line: edge, tip } = sectionLevelHeadLayout(x0, x1, l.z, a.levelHeads?.[l.levelId]);
  const apoio = a.view?.kind === 'elevation' ? (LEVEL_HEAD_RADIUS_MM * scale) / 1000 : 0;
  const subidaMm = a.view?.levelLabelLiftMm?.[l.levelId];
  const subida = Number.isFinite(subidaMm) ? (subidaMm! * scale) / 1000 : 0;
  return { edge, tip, at: { x: tip.x, y: tip.y + apoio + subida }, text: `${l.name} ${fmt(unitsOf(p), cotaExibida(p, l.z))}` };
}

/** Caixas (s, z) dos símbolos e textos de nível, atrás das quais a hachura de terra abre (tela e PDF; o DXF não leva o texto de nível, então a hachura segue inteira). */
export function caixasDosRotulosDeNivel(p: Project, s: SectionResult, scale: number, a: AjustesDeNivel): CaixaDeRotulo[] {
  return s.levels.flatMap((l) => {
    const { tip, at, text } = layoutDoNivel(p, s, l, scale, a);
    return caixasDoRotuloDeNivel(tip, at.y, { raioMm: LEVEL_HEAD_RADIUS_MM, vaoMm: LEVEL_TEXT_GAP_MM, fonteMm: SECTION_TEXT_MM, textoMm: larguraTextoMm(text, SECTION_TEXT_MM), scale });
  });
}
