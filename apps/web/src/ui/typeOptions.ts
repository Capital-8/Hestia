import {
  beamTypeMap,
  columnTypeMap,
  ehEsquadriaDeCortina,
  embutirNaCortina,
  footingTypeMap,
  pileTypeMap,
  type ColumnType,
  type DimensionStyle,
  type LineStyle,
  type OpeningType,
  type Project,
  type TagFamily,
  tiposBriseOf,
} from '@hestia/model';
import { t as traduzir, useI18n, type Lang } from '../editor/i18n.ts';
import { tiposDeLajeEstruturaisPrimeiro } from '../editor/lajeEstrutural.ts';
import { familyName, openingFamilyName } from './typeFamilies.ts';
import type { TypeOption } from './TypeSelector.tsx';
import { SHAPE_LABEL } from './openingShapeLabels.ts';

/** Opções do seletor de tipo de cada categoria: a lista, a família de agrupamento e o que a prévia desenha. */

/** Paredes: o grupo é "Parede básica" ou "Parede cortina", conforme a família do tipo (decisão 0056, §4.7). */
export function wallOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(p.wallTypes).map((t) => ({
    id: t.id,
    name: t.name,
    code: t.code,
    family: t.family === 'curtain' ? traduzir(lang, 'pct_fam_curtain') : familyName('wall', lang),
    subject: { kind: 'wall', type: t, materials: p.materials },
  }));
}

export function floorOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(p.floorTypes).map((t) => ({ id: t.id, name: t.name, code: t.code, family: familyName('floor', lang), subject: { kind: 'floor', type: t, materials: p.materials } }));
}

export function slabOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return tiposDeLajeEstruturaisPrimeiro(Object.values(p.slabTypes)).map((t) => ({ id: t.id, name: t.name, code: t.code, family: familyName('slab', lang), subject: { kind: 'slab', type: t, materials: p.materials } }));
}

export function ceilingOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(p.ceilingTypes).map((t) => ({ id: t.id, name: t.name, code: t.code, family: familyName('ceiling', lang), subject: { kind: 'ceiling', type: t, materials: p.materials } }));
}

export function roofOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(p.roofTypes).map((t) => ({ id: t.id, name: t.name, code: t.code, family: familyName('roof', lang), subject: { kind: 'roof', type: t, materials: p.materials } }));
}

export function stairOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(p.stairTypes).map((t) => ({ id: t.id, name: t.name, code: t.code, family: familyName('stair', lang), subject: { kind: 'stair', type: t } }));
}

export function rampOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(p.rampTypes).map((t) => ({ id: t.id, name: t.name, code: t.code, family: familyName('stair', lang), subject: { kind: 'ramp', type: t } }));
}

export function columnOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(columnTypeMap(p)).map((t) => ({
    id: t.id,
    name: t.name,
    code: t.code,
    family: familyName('column', lang),
    subject: { kind: 'column', type: t },
  }));
}

export function beamOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(beamTypeMap(p)).map((t) => ({
    id: t.id,
    name: t.name,
    code: t.code,
    family: familyName('beam', lang),
    subject: { kind: 'beam', type: t },
  }));
}

export function footingOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(footingTypeMap(p)).map((t) => ({
    id: t.id,
    name: t.name,
    code: t.code,
    family: t.shape === 'blocoEstaca' ? traduzir(lang, 'str_prop_type_bloco') : familyName('footing', lang),
    subject: { kind: 'footing', type: t },
  }));
}

export function pileOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(pileTypeMap(p)).map((t) => {
    const asColumn: ColumnType = {
      id: t.id,
      name: t.name,
      code: t.code,
      description: t.description ?? '',
      shape: 'round',
      width: t.radiusM * 2,
      depth: t.radiusM * 2,
      materialId: t.materialId,
      cost: t.cost ?? 0,
      ...(t.armadura ? { armadura: t.armadura } : {}),
      ...(t.recobrimentoMm !== undefined ? { recobrimentoMm: t.recobrimentoMm } : {}),
    };
    return { id: t.id, name: t.name, code: t.code, family: familyName('pile', lang), subject: { kind: 'column' as const, type: asColumn } };
  });
}

/** Tipos de piscina: cada tipo é uma família de piscina com medidas e revestimentos próprios. */
export function poolOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(p.poolTypes ?? {}).map((t) => ({
    id: t.id,
    name: t.name,
    code: t.code,
    family: traduzir(lang, 'pro_pool_section'),
    subject: { kind: 'pool', type: t },
  }));
}

/** Portas (kind `door`) ou janelas (`window`), com a família do símbolo de planta (Porta de giro, Janela de correr…). */
export function openingOptions(p: Project, kind: 'door' | 'window', lang: Lang = useI18n.getState().lang, aceita: (t: OpeningType) => boolean = () => true): TypeOption[] {
  return Object.values(p.openingTypes)
    .filter((t) => t.kind === kind && aceita(t))
    .map((t) => {
      const shape = t.shape?.kind ?? 'rect';
      return { id: t.id, name: t.name, code: t.code ?? '', family: openingFamilyName(t, lang), shape, shapeLabel: traduzir(lang, SHAPE_LABEL[shape]), subject: { kind, type: t, materials: p.materials } };
    });
}

/** Esquadrias oferecidas numa célula de parede cortina: sem as de embutir (a cavidade de parede não existe na cortina). */
export function openingOptionsDaCortina(p: Project, kind: 'door' | 'window', lang: Lang = useI18n.getState().lang): TypeOption[] {
  const opcoes = openingOptions(p, kind, lang, (t) => !embutirNaCortina(t));
  // Os tipos próprios de cortina (perfil fino, sem guarnição) vêm primeiro; a ordem dos demais se mantém.
  return [...opcoes.filter((o) => ehEsquadriaDeCortina(o.id)), ...opcoes.filter((o) => !ehEsquadriaDeCortina(o.id))];
}

/** Tipos de brise: a lista do seletor, todos no grupo `family`. */
export function briseOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return Object.values(tiposBriseOf(p, lang)).map((t) => ({ id: t.id, name: t.name, code: t.code, family: traduzir(lang, 'cvn_cat_brise'), subject: { kind: 'brise', type: t } }));
}

/** Tipos de guarda-corpo: a lista do seletor, todos no grupo `family` (o rótulo vem de quem chama, no idioma ativo). */
export function guardaCorpoOptions(p: Project, family: string): TypeOption[] {
  return Object.values(p.tiposGuardaCorpo ?? {}).map((t) => ({ id: t.id, name: t.name, code: t.code, family, subject: { kind: 'railing', type: t } }));
}

/** Tipos de guarda-corpo da ferramenta ativa, já no grupo traduzido da categoria (mesmo formato das demais famílias). */
export function railingOptions(p: Project, lang: Lang = useI18n.getState().lang): TypeOption[] {
  return guardaCorpoOptions(p, traduzir(lang, 'cvn_cat_railing'));
}

/** Famílias de cota (a Padrão inclusa): a lista do seletor, todas no grupo da categoria `family`. */
export function dimensionOptions(familias: ReadonlyArray<{ id: string; name: string } & DimensionStyle>, family: string): TypeOption[] {
  return familias.map((f) => ({ id: f.id, name: f.name, code: '', family, subject: { kind: 'dimension', style: f } }));
}

/** Famílias de etiqueta: a lista do seletor, todas no grupo da categoria `family`. */
export function tagOptions(familias: readonly TagFamily[], family: string): TypeOption[] {
  return familias.map((f) => ({ id: f.id, name: f.name, code: '', family, subject: { kind: 'tag', family: f } }));
}

/** Tipos de linha de detalhe: a lista do seletor, todos no grupo `family`. */
export function lineTypeOptions(tipos: readonly LineStyle[], family: string): TypeOption[] {
  return tipos.map((tp) => ({ id: tp.id, name: tp.name, code: '', family, subject: { kind: 'line', type: tp } }));
}
