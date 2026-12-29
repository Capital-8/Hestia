import {
  ceilingTypeThickness,
  floorTypeThickness,
  formatQuantity,
  openingFamilyOf,
  roofTypeThickness,
  slabTypeThickness,
  wallThicknessOf,
  type Familia,
  type Material,
  type ResolvedUnits,
} from '@hestia/model';
import { fmtNum, t, type Dict, type Lang } from '../editor/i18n.ts';
import type { PreviewSubject } from './TypePreview.tsx';

/**
 * Informações curtas do tipo para a lista do seletor e para o cartão de detalhes. Tudo é lido dos campos do próprio
 * tipo (nada resolve geometria): a lista continua leve, e só o cartão gera imagens.
 */
export interface LinhaInfo {
  rotulo: string;
  valor: string;
}

/** Categorias de família de instalação (mostram DN e ligações em vez de L×P×A). */
const CATEGORIAS_MEP: ReadonlySet<string> = new Set([
  'tubulacao',
  'conexao_tubo',
  'terminal_hidraulico',
  'reservatorio',
  'eletroduto',
  'dispositivo_eletrico',
  'luminaria',
  'duto',
  'terminal_ar',
]);

/** Categorias de móvel que mostram L×P×A. */
const CATEGORIAS_MOVEIS: ReadonlySet<string> = new Set(['marcenaria', 'mobiliario', 'decoracao', 'loucas', 'equipamento', 'generico', 'iluminacao']);

const numero = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/** Medida em metros na unidade pequena do projeto, sem zeros sobrando ("80", "18,4"). */
const medida = (units: ResolvedUnits, v: number, withUnit: boolean): string =>
  formatQuantity(units, 'smallLength', v, { withUnit, trim: true });

/** Par de medidas com a unidade só no fim ("80 × 210 cm"). */
const par = (units: ResolvedUnits, a: number, b: number): string => `${medida(units, a, false)} × ${medida(units, b, true)}`;

/** Nome do material do tipo; sem o mapa de materiais (chamador antigo) a linha não entra. */
function nomeDoMaterial(materiais: Record<string, Material> | undefined, id: string | undefined): string | null {
  if (!materiais || !id) return null;
  return materiais[id]?.name ?? null;
}

/** Texto do vidro: tipo de vidro do modelo, ou o nome do material quando não há classificação. */
function vidroDoTipo(
  tipo: Extract<PreviewSubject, { kind: 'door' | 'window' }>['type'],
  materiais: Record<string, Material> | undefined,
  lang: Lang,
): string | null {
  if (tipo.glassKind) return t(lang, `dlo_o_glass_${tipo.glassKind}` as keyof Dict);
  return materiais?.[tipo.glassMaterialId]?.name ?? null;
}

/** Linhas da lista/cartão para um tipo de elemento (porta, parede, escada, pilar…). */
export function informacoesDoTipo(subject: PreviewSubject, lang: Lang, units: ResolvedUnits): LinhaInfo[] {
  switch (subject.kind) {
    case 'door': {
      const tipo = subject.type;
      const linhas: LinhaInfo[] = [{ rotulo: t(lang, 'thb_info_size'), valor: par(units, tipo.width, tipo.height) }];
      const material = nomeDoMaterial(subject.materials, tipo.leafMaterialId ?? tipo.frameMaterialId);
      if (material !== null) linhas.push({ rotulo: t(lang, 'thb_info_material'), valor: material });
      const familia = openingFamilyOf(tipo, lang);
      if (familia !== null) linhas.push({ rotulo: t(lang, 'thb_info_opening'), valor: familia.name });
      linhas.push({ rotulo: t(lang, 'thb_info_leaves'), valor: String(tipo.leaves) });
      return linhas;
    }
    case 'window': {
      const tipo = subject.type;
      const linhas: LinhaInfo[] = [
        { rotulo: t(lang, 'thb_info_size'), valor: par(units, tipo.width, tipo.height) },
        { rotulo: t(lang, 'thb_info_sill'), valor: medida(units, tipo.sill, true) },
      ];
      const vidro = vidroDoTipo(tipo, subject.materials, lang);
      if (vidro !== null) linhas.push({ rotulo: t(lang, 'thb_info_glass'), valor: vidro });
      return linhas;
    }
    case 'vegetacao':
      return [
        { rotulo: t(lang, 'veg_height'), valor: formatQuantity(units, 'length', subject.type.altura) },
        { rotulo: t(lang, 'veg_crown'), valor: formatQuantity(units, 'length', subject.type.copa) },
      ];
    case 'wall':
      return [
        { rotulo: t(lang, 'thb_info_thickness'), valor: medida(units, wallThicknessOf(subject.type), true) },
        { rotulo: t(lang, 'thb_info_layers'), valor: String(subject.type.layers.length) },
      ];
    case 'floor':
      return [
        { rotulo: t(lang, 'thb_info_thickness'), valor: medida(units, floorTypeThickness(subject.type), true) },
        { rotulo: t(lang, 'thb_info_layers'), valor: String(subject.type.layers.length) },
      ];
    case 'slab':
      return [
        { rotulo: t(lang, 'thb_info_thickness'), valor: medida(units, slabTypeThickness(subject.type), true) },
        { rotulo: t(lang, 'thb_info_layers'), valor: String(subject.type.layers.length) },
      ];
    case 'ceiling':
      return [
        { rotulo: t(lang, 'thb_info_thickness'), valor: medida(units, ceilingTypeThickness(subject.type), true) },
        { rotulo: t(lang, 'thb_info_layers'), valor: String(subject.type.layers.length) },
      ];
    case 'roof':
      return [
        { rotulo: t(lang, 'thb_info_thickness'), valor: medida(units, roofTypeThickness(subject.type), true) },
        { rotulo: t(lang, 'thb_info_layers'), valor: String(subject.type.layers.length) },
      ];
    case 'stair':
      return [
        { rotulo: t(lang, 'thb_info_riser'), valor: medida(units, subject.type.maxRiser, true) },
        { rotulo: t(lang, 'thb_info_tread'), valor: medida(units, subject.type.minTread, true) },
        { rotulo: t(lang, 'thb_info_width_min'), valor: medida(units, subject.type.minRunWidth, true) },
      ];
    case 'ramp':
      return [
        { rotulo: t(lang, 'thb_info_width_std'), valor: medida(units, subject.type.defaultWidth, true) },
        { rotulo: t(lang, 'thb_info_width_min'), valor: medida(units, subject.type.minWidth, true) },
        {
          rotulo: t(lang, 'thb_info_slope'),
          valor: formatQuantity(units, 'slope', subject.type.defaultSlope, { trim: true, lang }),
        },
      ];
    case 'column':
      return [{ rotulo: t(lang, 'thb_info_section'), valor: par(units, subject.type.width, subject.type.depth) }];
    case 'beam':
      return [{ rotulo: t(lang, 'thb_info_section'), valor: par(units, subject.type.width, subject.type.depth) }];
    case 'footing':
      return [
        {
          rotulo: t(lang, 'thb_info_section'),
          valor: `${medida(units, subject.type.width, false)} × ${medida(units, subject.type.length, false)} × ${medida(units, subject.type.thickness, true)}`,
        },
      ];
    case 'railing':
      return [{ rotulo: t(lang, 'thb_info_height'), valor: medida(units, subject.type.altura, true) }];
    case 'brise':
      return [
        { rotulo: t(lang, 'brise_info_direction'), valor: subject.type.direcaoRipas === 'vertical' ? t(lang, 'brise_vertical') : t(lang, 'brise_horizontal') },
        { rotulo: t(lang, 'brise_info_slats'), valor: par(units, subject.type.secaoRipas.largura, subject.type.secaoRipas.espessura) },
        { rotulo: t(lang, 'brise_info_spacing'), valor: medida(units, subject.type.espacamento, true) },
      ];
    case 'pool':
      return [
        { rotulo: t(lang, 'pro_pool_width'), valor: medida(units, subject.type.defaultWidth, true) },
        { rotulo: t(lang, 'pro_pool_length'), valor: medida(units, subject.type.defaultLength, true) },
        { rotulo: t(lang, 'pro_pool_depth'), valor: medida(units, subject.type.depth, true) },
      ];
    case 'dimension':
    case 'tag':
    case 'line':
      return [];
  }
}

/** Descrição do tipo, quando ele tem uma (parede, piso, porta, escada…). */
export function descricaoDoTipo(subject: PreviewSubject): string {
  switch (subject.kind) {
    case 'wall':
    case 'floor':
    case 'slab':
    case 'ceiling':
    case 'roof':
    case 'stair':
    case 'ramp':
    case 'column':
    case 'beam':
    case 'footing':
    case 'railing':
    case 'pool':
    case 'brise':
      return subject.type.description ?? '';
    case 'door':
    case 'window':
      return subject.type.description ?? '';
    case 'vegetacao':
    case 'dimension':
    case 'tag':
    case 'line':
      return '';
  }
}

/** Valor do tipo padrão; cai no padrão do parâmetro quando o tipo não sobrescreve. */
function valorDoTipo(familia: Familia, id: string): number | null {
  const tipo = familia.tipos.find((t) => t.id === familia.tipoPadrao) ?? familia.tipos[0];
  const valor = numero(tipo?.valores[id]) ?? numero(familia.parametros.find((p) => p.id === id)?.padrao);
  return valor;
}

/** DN do tipo padrão: parâmetro nominal (DN/DN2/Diâmetro nominal) ou diâmetro numérico de uma ligação. */
function dnDaFamilia(familia: Familia): number | null {
  const parametro = familia.parametros.find((p) => /^DN\d*$/.test(p.id) || /\bDN\b/i.test(p.nome) || /di[aâ]metro nominal/i.test(p.nome));
  if (parametro !== undefined) {
    const valor = valorDoTipo(familia, parametro.id);
    if (valor !== null) return valor;
  }
  for (const ligacao of familia.ligacoes ?? []) {
    const valor = numero(ligacao.diametro);
    if (valor !== null) return valor;
  }
  return null;
}

/**
 * Linhas curtas de uma família na paleta/galeria: DN e número de ligações para instalações; L×P×A para móveis.
 * Não resolve a geometria (a miniatura já tem o próprio cache), então a lista continua barata.
 */
export function informacoesDaFamilia(familia: Familia, lang: Lang): LinhaInfo[] {
  const linhas: LinhaInfo[] = [];
  if (CATEGORIAS_MEP.has(familia.categoria)) {
    const dn = dnDaFamilia(familia);
    if (dn !== null) linhas.push({ rotulo: t(lang, 'thb_info_dn'), valor: `${fmtNum(dn, 0, lang)} mm` });
    const ligacoes = familia.ligacoes?.length ?? 0;
    if (ligacoes > 0) linhas.push({ rotulo: t(lang, 'thb_info_connections'), valor: String(ligacoes) });
    return linhas;
  }
  if (!CATEGORIAS_MOVEIS.has(familia.categoria)) return linhas;
  const l = valorDoTipo(familia, 'L');
  const p = valorDoTipo(familia, 'P');
  const a = valorDoTipo(familia, 'A');
  if (l !== null && p !== null && a !== null) {
    linhas.push({ rotulo: t(lang, 'thb_info_lpa'), valor: `${fmtNum(l, 0, lang)} × ${fmtNum(p, 0, lang)} × ${fmtNum(a, 0, lang)} mm` });
  }
  return linhas;
}
