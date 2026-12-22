import { isBuiltinId, type SheetTemplate, type StampTemplate } from '@hestia/model';
import { t, type Dict, type Lang } from './i18n.ts';

/** Nomes dos modelos embutidos no idioma ativo; os modelos do projeto usam o nome que o usuário deu. */
const STAMP_NAMES: Record<string, keyof Dict> = {
  'builtin:classic': 'prn29_tpl_classic',
  'builtin:strip': 'prn29_tpl_strip',
  'builtin:side': 'prn29_tpl_side',
  'builtin:compact': 'prn29_tpl_compact',
  'builtin:preventive': 'prevp_stamp_name',
  'builtin:corner-full': 'selo_stamp_corner',
  'builtin:side-full': 'selo_stamp_side',
  'builtin:strip-full': 'selo_stamp_strip',
};

const SHEET_NAMES: Record<string, keyof Dict> = {
  'builtin:a3-classic': 'prn29_sheet_a3_classic',
  'builtin:a2-strip': 'prn29_sheet_a2_strip',
  'builtin:a1-side': 'prn29_sheet_a1_side',
  'builtin:a4-compact': 'prn29_sheet_a4_compact',
  'builtin:a1-preventive': 'prevp_sheet_name',
  'builtin:a1-corner': 'selo_sheet_corner',
  'builtin:a2-strip-full': 'selo_sheet_strip',
  'builtin:a1-side-full': 'selo_sheet_side',
};

export function stampTemplateLabel(tpl: Pick<StampTemplate, 'id' | 'name'>, lang: Lang): string {
  const key = isBuiltinId(tpl.id) ? STAMP_NAMES[tpl.id] : undefined;
  return key ? t(lang, key) : tpl.name;
}

export function sheetTemplateLabel(tpl: Pick<SheetTemplate, 'id' | 'name'>, lang: Lang): string {
  const key = isBuiltinId(tpl.id) ? SHEET_NAMES[tpl.id] : undefined;
  return key ? t(lang, key) : tpl.name;
}
