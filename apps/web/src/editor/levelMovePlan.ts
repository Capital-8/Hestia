/**
 * Plano e resumo da troca de cota de um nível: tipos do plano, verificação de conflitos e resumo no idioma ativo.
 * Extraído de levelActions.ts para respeitar o limite de linhas; não importa levelActions.ts (sem import circular).
 */
import { corposDasParedes, refitStairToHeight, regenRamp, resolveStairOne, riserCountOf, stairWallOverlapIssues, treadFor, treadRuleOf, type CorposDasParedes } from '@hestia/engine';
import {
  ProjectStore,
  isBeam,
  isColumn,
  isFooting,
  isPile,
  isRamp,
  isStair,
  levelAbove,
  rampBaseZ,
  rampTopZ,
  stairBaseZ,
  stairTopZ,
  type Beam,
  type Column,
  type Footing,
  type Pile,
  type Id,
  type Project,
  type Ramp,
  type Stair,
  type StairType,
  type StairLanding,
  type StairRun,
} from '@hestia/model';
import { t, useI18n, type Lang } from './i18n.ts';

/**
 * Fixa o nível de topo automático (`topLevelId: null` → `levelAbove`) no nível que é o topo AGORA.
 * Sem isso, editar a cota do nível (ou inserir um nível no meio) muda o alvo da escada sem o usuário pedir.
 * Devolve quantos elementos foram fixados.
 */
export function pinAutoTops(store: ProjectStore): number {
  const p = store.project;
  const list = Object.values(p.elements).filter((e) => isStair(e) || isRamp(e)).filter((e) => e.topLevelId === null);
  if (list.length === 0) return 0;
  let n = 0;
  store.transaction('edc_undo_pin_stair_tops', () => {
    for (const e of list) {
      const above = levelAbove(p, e.levelId);
      if (!above) continue;
      store.exec({ type: 'updateElements', ids: [e.id], patch: { topLevelId: above.id } });
      n++;
    }
  });
  return n;
}

/** Escada/rampa sem altura positiva: o motor não gera degraus/furo (decisão 0011 §7). */
const semAltura = (h: number): boolean => !(h > 0.001);

/** Escada/rampa cuja base ou topo dependem do nível (inclui o topo automático que hoje cai nele). */
export function affectedByLevel(p: Project, levelId: Id): Array<Stair | Ramp> {
  return Object.values(p.elements).filter((e): e is Stair | Ramp => {
    if (!isStair(e) && !isRamp(e)) return false;
    if (e.levelId === levelId) return true;
    if (e.topLevelId === levelId) return true;
    return e.topLevelId === null && levelAbove(p, e.levelId)?.id === levelId;
  });
}

/** Elementos estruturais (pilares, vigas, sapatas) cuja base ou topo dependem do nível. */
export function affectedStructuralByLevel(p: Project, levelId: Id): Array<Column | Beam | Footing | Pile> {
  return Object.values(p.elements).filter((e): e is Column | Beam | Footing | Pile => {
    if (isColumn(e)) {
      return e.levelId === levelId || e.topLevelId === levelId;
    }
    if (isBeam(e) || isFooting(e) || isPile(e)) {
      return e.levelId === levelId;
    }
    return false;
  });
}

export const invalidStair = (p: Project, s: Stair): boolean => semAltura(stairTopZ(p, s) - stairBaseZ(p, s));
export const invalidRamp = (p: Project, r: Ramp): boolean => semAltura(rampTopZ(p, r) - rampBaseZ(p, r));

/** O que a decisão do usuário faz com as escadas/rampas em conflito. */
export type LevelMoveDecision = 'add' | 'delete' | 'cancel';

export interface LevelMoveStairPlan {
  id: Id;
  label: string;
  /** Nº de espelhos antes e depois (sobe quando o espelho passa do máximo; desce quando fica abaixo do mínimo do tipo). */
  from: number;
  to: number;
  /** Degraus acrescentados no último lance. */
  added: number;
  /** Degraus removidos do fim dos últimos lances (espelho abaixo do mínimo do tipo). */
  removed: number;
  /** Patamares inseridos pelo reajuste (lance contínuo acima de 3,20 m). */
  landingsInserted?: number;
  /** Ainda falta patamar e o reajuste não pôde inseri-lo; `warning` explica. */
  landingNeeded?: boolean;
  riserHeight: number;
  tread: number;
  /** Espelho e piso antes da mudança (piso pela regra do tipo para o espelho antigo). */
  fromRiserHeight: number;
  fromTread: number;
  /** Escada de espelho fixo: o reajuste a manteve como está. */
  fixed?: boolean;
  /** Mudança relevante (N, patamar inserido ou faltando): pede resumo e confirmação antes de gravar. */
  needsConfirm: boolean;
  /** Resumo de uma linha (pt-BR), mostrado no diálogo e na barra de status. */
  summary: string;
  /** Aviso do motor (ex.: falta patamar). */
  warning?: string;
  status: 'ok' | 'conflict';
  reason?: string;
  components?: Array<StairRun | StairLanding>;
  freePath?: Stair['freePath'];
  manualLandings?: Stair['manualLandings'];
}

export interface LevelMoveRampPlan {
  id: Id;
  label: string;
  status: 'ok' | 'conflict';
  reason?: string;
  components?: Array<StairRun | StairLanding>;
  inputMode?: Ramp['inputMode'];
  slopeTarget?: number | null;
  landingDepth?: number;
  freePath?: Ramp['freePath'];
}

export interface LevelMovePlan {
  levelId: Id;
  levelName: string;
  elevation: number;
  stairs: LevelMoveStairPlan[];
  ramps: LevelMoveRampPlan[];
  /** Quantos precisam de decisão (não couberam/colidem). */
  conflicts: number;
  /** Escadas que mudam N, ganham patamar ou ficam sem patamar: pedem confirmação mesmo sem conflito. */
  confirmations: number;
  /** Quantos têm geometria nova para gravar. */
  adjusted: number;
  /** Quantos ficam sem altura válida depois da mudança. */
  invalid: number;
}

const labelOf = (e: { id: Id; mark: string }): string => (e.mark ? `${e.mark} (${e.id})` : e.id);

  // units-ok: mensagem de diagnóstico do plano de nível usa 3 casas fixas com vírgula para comparar com o aviso
const f2 = (v: number): string => v.toFixed(2).replace('.', ',');
  // units-ok: idem: formatação de diagnóstico com 3 casas fixas, não é texto de medida da interface
const f3 = (v: number): string => v.toFixed(3).replace('.', ',');

/** Espelho mínimo efetivo do tipo (mesmo critério do motor: sem `minRiser` válido, vale 0,16 m ou metade do máximo). */
export function effectiveMinRiser(type: Pick<StairType, 'maxRiser'> & { minRiser?: number }): number {
  const { maxRiser, minRiser } = type;
  return minRiser !== undefined && minRiser > 0 && minRiser < maxRiser ? minRiser : maxRiser > 0.16 ? 0.16 : maxRiser / 2;
}

/** Onde o espelho cai em relação à faixa do tipo (texto curto no idioma ativo), ou null se não há faixa. */
export function riserBandNote(riser: number, type: Pick<StairType, 'maxRiser'> & { minRiser?: number }, lang: Lang = useI18n.getState().lang): { inside: boolean; text: string } | null {
  if (!(riser > 0) || !(type.maxRiser > 0)) return null;
  const min = effectiveMinRiser(type);
  const band = `${f2(min)}–${f2(type.maxRiser)}`;
  if (riser > type.maxRiser + 5e-4) return { inside: false, text: t(lang, 'edc_riser_above_max', { d: f3(riser - type.maxRiser), band }) };
  if (riser < min - 5e-4) return { inside: false, text: t(lang, 'edc_riser_below_min', { d: f3(min - riser), band }) };
  return { inside: true, text: t(lang, 'edc_riser_within', { band }) };
}

type StairSummaryInput = Pick<
  LevelMoveStairPlan,
  'from' | 'to' | 'added' | 'removed' | 'landingsInserted' | 'landingNeeded' | 'riserHeight' | 'tread' | 'fromRiserHeight' | 'fromTread' | 'fixed'
>;

/** Resumo de uma linha da escada reajustada: N, espelho, piso, encurta/alonga e patamar. */
function stairSummary(x: StairSummaryInput, type: StairType | undefined, lang: Lang): string {
  const band = type ? riserBandNote(x.riserHeight, type, lang) : null;
  if (x.fixed) {
    return t(lang, 'edc_stair_summary_fixed', {
      n: x.from,
      riser: f3(x.riserHeight),
      band: band ? (band.inside ? ` (${band.text})` : `, ${band.text}`) : '',
    });
  }
  const patamar = x.landingsInserted
    ? t(lang, 'edc_stair_landing_inserted')
    : x.landingNeeded
      ? t(lang, 'edc_stair_landing_needed')
      : '';
  if (x.to === x.from) {
    return t(lang, 'edc_stair_summary_same', {
      n: x.from,
      from: f3(x.fromRiserHeight),
      to: f3(x.riserHeight),
      band: band ? ` (${band.text})` : '',
      landing: patamar ? ` · ${patamar}` : '',
    });
  }
  const parts = [
    t(lang, 'edc_stair_summary_risers', { from: x.from, to: x.to }),
    t(lang, 'edc_stair_summary_riser', { from: f3(x.fromRiserHeight), to: f3(x.riserHeight) }),
    t(lang, 'edc_stair_summary_tread', { from: f2(x.fromTread), to: f2(x.tread) }),
  ];
  if (x.removed > 0) parts.push(t(lang, 'edc_stair_summary_shorter', { d: f2(x.removed * x.tread) }));
  else if (x.added > 0) parts.push(t(lang, 'edc_stair_summary_longer', { d: f2(x.added * x.tread) }));
  if (patamar) parts.push(patamar);
  return parts.join(' · ');
}

/** Projeto de teste com o topo automático fixado e a cota já aplicada (não mexe no projeto real). */
function probeWithLevel(store: ProjectStore, levelId: Id, elevation: number): Project | null {
  const probe = new ProjectStore(store.project);
  pinAutoTops(probe);
  const level = probe.project.levels.find((l) => l.id === levelId);
  if (!level) return null;
  probe.exec({ type: 'upsertLevel', level: { ...level, elevation } });
  return probe.project;
}

/** A extensão proposta invade uma parede? (mesma regra do aviso `stair-wall-overlap`). */
function proposedWallReason(p: Project, s: Stair, components: Array<StairRun | StairLanding>, lang: Lang, corpos: () => CorposDasParedes): string | null {
  const candidate: Project = { ...p, elements: { ...p.elements, [s.id]: { ...s, components } } };
  // Só a escada candidata é resolvida (as outras não entram no resultado) e os corpos das paredes, que não dependem das
  // escadas, são calculados uma vez para todo o plano: antes, cada escada refazia as paredes de todos os níveis (~40 ms por escada em 245 paredes).
  const resolved = resolveStairOne(candidate, candidate.elements[s.id] as Stair, lang);
  if (!resolved) return null;
  const issue = stairWallOverlapIssues(candidate, [resolved], lang, corpos()).find((i) => i.stairId === s.id);
  return issue ? issue.message : null;
}

/**
 * Planeja a edição da cota de um nível sem gravar nada. Para cada escada afetada, calcula o N novo
 * (`ceil(H ÷ maxRiser)`), o piso `T` pela regra do tipo, os degraus a acrescentar no último lance e os
 * componentes propostos; marca conflito quando a extensão invade parede, a forma não permite continuar ou
 * a escada fica sem altura. A tela usa isso para perguntar antes de aplicar.
 */
export function planLevelMove(store: ProjectStore, levelId: Id, elevation: number): LevelMovePlan | { error: string } {
  const lang = useI18n.getState().lang;
  const p0 = store.project;
  const level = p0.levels.find((l) => l.id === levelId);
  if (!level) return { error: t(lang, 'edc_level_missing') };
  if (!Number.isFinite(elevation)) return { error: t(lang, 'edc_invalid_elevation') };
  const p1 = probeWithLevel(store, levelId, elevation);
  if (!p1) return { error: t(lang, 'edc_level_missing') };
  const affected = affectedByLevel(p0, levelId);
  // Estado "antes" (topo automático fixado, cota antiga): dá o espelho/piso de partida.
  const pBefore = probeWithLevel(store, levelId, level.elevation) ?? p0;
  const stairs: LevelMoveStairPlan[] = [];
  const ramps: LevelMoveRampPlan[] = [];
  // Corpos das paredes do projeto com a cota nova: calculados na primeira escada que precisa e reaproveitados nas demais.
  let corposCache: CorposDasParedes | null = null;
  const corpos = (): CorposDasParedes => (corposCache ??= corposDasParedes(p1));

  for (const e of affected) {
    if (isStair(e)) {
      const s1 = p1.elements[e.id];
      if (!isStair(s1)) continue;
      let from = 0;
      let fit: ReturnType<typeof refitStairToHeight>;
      try {
        from = riserCountOf(e);
        fit = refitStairToHeight(p1, s1, lang);
      } catch (err) {
        // Componente malformado: o erro vira conflito com motivo (a tela pergunta) em vez de derrubar a edição da cota.
        stairs.push({
          id: e.id,
          label: labelOf(e),
          from,
          to: from,
          added: 0,
          removed: 0,
          riserHeight: 0,
          tread: 0,
          fromRiserHeight: 0,
          fromTread: 0,
          needsConfirm: false,
          summary: t(lang, 'edc_stair_recalc_failed'),
          status: 'conflict',
          reason: t(lang, 'edc_stair_recalc_failed_reason', { error: err instanceof Error ? err.message : t(lang, 'edc_unknown_error') }),
        });
        continue;
      }
      let status: 'ok' | 'conflict' = 'ok';
      let reason: string | undefined;
      if (invalidStair(p1, s1)) {
        status = 'conflict';
        reason = t(lang, 'edc_stair_invalid_height');
      } else if (!fit.components && fit.skipped !== 'fixed' && fit.skipped !== 'no-change') {
        status = 'conflict';
        reason = fit.message ?? t(lang, 'edc_stair_cannot_continue');
      } else if (fit.components) {
        const wall = proposedWallReason(p1, s1, fit.components, lang, corpos);
        if (wall) {
          status = 'conflict';
          reason = wall;
        }
      }
      const type = p1.stairTypes[s1.typeId];
      const sBefore = pBefore.elements[e.id];
      const hBefore = isStair(sBefore) ? stairTopZ(pBefore, sBefore) - stairBaseZ(pBefore, sBefore) : 0;
      const fromRiserHeight = from > 0 && hBefore > 0 ? hBefore / from : 0;
      const fromTread = type && fromRiserHeight > 0 ? treadFor(fromRiserHeight, treadRuleOf(type)) : 0;
      const fixed = fit.skipped === 'fixed';
      const base = {
        from,
        to: fit.risers,
        added: fit.added,
        removed: fit.removed,
        riserHeight: fit.riserHeight,
        // Espelho fixo: o motor não recalcula o piso; vale o de antes.
        tread: fixed ? fromTread : fit.tread,
        fromRiserHeight,
        fromTread,
        ...(fit.landingsInserted ? { landingsInserted: fit.landingsInserted } : {}),
        ...(fit.landingNeeded ? { landingNeeded: true } : {}),
        ...(fixed ? { fixed: true } : {}),
      };
      const needsConfirm = status === 'ok' && !fixed && (fit.risers !== from || !!fit.landingsInserted || !!fit.landingNeeded);
      stairs.push({
        id: e.id,
        label: labelOf(e),
        ...base,
        needsConfirm,
        summary: stairSummary(base, type, lang),
        ...(fit.landingNeeded && fit.message ? { warning: fit.message } : {}),
        status,
        ...(reason ? { reason } : {}),
        ...(fit.components ? { components: fit.components } : {}),
        ...(fit.freePath ? { freePath: fit.freePath } : {}),
        ...(fit.manualLandings ? { manualLandings: fit.manualLandings } : {}),
      });
    } else if (isRamp(e)) {
      const r1 = p1.elements[e.id];
      if (!isRamp(r1)) continue;
      if (invalidRamp(p1, r1)) {
        ramps.push({ id: e.id, label: labelOf(e), status: 'conflict', reason: t(lang, 'edc_ramp_invalid_height') });
        continue;
      }
      if (r1.inputMode !== 'slope' || r1.slopeTarget === null) {
        ramps.push({ id: e.id, label: labelOf(e), status: 'ok' });
        continue;
      }
      let regen: ReturnType<typeof regenRamp>;
      try {
        regen = regenRamp(r1, p1, {}, lang);
      } catch (err) {
        ramps.push({ id: e.id, label: labelOf(e), status: 'conflict', reason: t(lang, 'edc_ramp_recalc_failed_reason', { error: err instanceof Error ? err.message : t(lang, 'edc_unknown_error') }) });
        continue;
      }
      if ('error' in regen) {
        ramps.push({ id: e.id, label: labelOf(e), status: 'conflict', reason: regen.error });
        continue;
      }
      ramps.push({
        id: e.id,
        label: labelOf(e),
        status: 'ok',
        components: regen.components,
        inputMode: regen.inputMode,
        slopeTarget: regen.slopeTarget,
        landingDepth: regen.landingDepth,
        ...(regen.freePath ? { freePath: regen.freePath } : {}),
      });
    }
  }

  const conflicts = stairs.filter((s) => s.status === 'conflict').length + ramps.filter((r) => r.status === 'conflict').length;
  const confirmations = stairs.filter((s) => s.needsConfirm).length;
  const adjusted = stairs.filter((s) => !!s.components).length + ramps.filter((r) => !!r.components).length;
  const invalid = stairs.filter((s) => invalidStair(p1, p1.elements[s.id] as Stair)).length + ramps.filter((r) => invalidRamp(p1, p1.elements[r.id] as Ramp)).length;
  return { levelId, levelName: level.name, elevation, stairs, ramps, conflicts, confirmations, adjusted, invalid };
}
