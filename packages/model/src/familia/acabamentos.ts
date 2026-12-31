import {
  MAPA_MATERIAL_PECA,
  materialDoCatalogoUnico,
  materialProjetoDoCatalogo,
  type GrupoMovel,
} from '../catalogoMateriaisUnico.ts';
import type { Component, Material } from '../types.ts';
import type { PapelPeca } from './tipos.ts';

/**
 * Catálogo padrão de acabamentos de marcenaria, pedras, vidros, metais e tecidos para móveis no 3D.
 * 0.2.9: a fonte é o catálogo ÚNICO (`catalogoMateriaisUnico.ts`); aqui só ficam a visão e os apelidos antigos.
 */
export type IdAcabamentoMovel =
  | 'comp_freijo'
  | 'comp_carvalho'
  | 'comp_nogueira'
  | 'comp_branco'
  | 'comp_offwhite'
  | 'comp_grafite'
  | 'comp_sage'
  | 'comp_calacatta'
  | 'comp_preto_sg'
  | 'comp_vidro_fume'
  | 'comp_vidro_incolor'
  | 'comp_vidro_bronze'
  | 'comp_vidro_verde'
  | 'comp_marmore_escuro'
  | 'comp_madeira_clara'
  | 'comp_aluminio'
  | 'comp_cobre'
  | 'comp_aco_preto_fosco'
  | 'comp_inox_escovado'
  | 'comp_laton'
  | 'comp_espelho'
  | 'comp_tecido_linho'
  | 'comp_tecido_couro'
  | 'comp_tecido_couro_sintetico'
  | 'comp_tecido_veludo'
  | 'comp_tecido_camurca'
  | 'comp_tecido_algodao'
  | 'comp_tecido_chenille'
  | 'comp_tecido_la'
  | 'comp_tecido_voil'
  | 'comp_tecido_blackout';

export interface AcabamentoMovel {
  id: IdAcabamentoMovel;
  nome: string;
  grupo: GrupoMovel;
  cor: string;
  gloss: number;
  opacity: number;
  /** Material PBR equivalente no catálogo padrão do projeto (pacote CC0). */
  materialProjetoId?: string;
}

/** Os 10 materiais PBR do pacote de móveis (trocáveis na aba Acabamento e nas propriedades do móvel). */
export const MATERIAIS_PACOTE_MOVEIS: readonly string[] = [
  'mat_mdf_branco',
  'mat_carvalho_claro',
  'mat_nogueira',
  'mat_freijo',
  'mat_laca_preta',
  'mat_laca_branca',
  'mat_granito_sao_gabriel',
  'mat_quartzo_branco',
  'mat_inox',
  'mat_vidro_fume',
];

const gruposMoveis: Readonly<Record<string, GrupoMovel>> = Object.fromEntries(
  (
    [
      ['comp_carvalho', 'madeira'],
      ['comp_freijo', 'madeira'],
      ['comp_nogueira', 'madeira'],
      ['comp_branco', 'laca'],
      ['comp_offwhite', 'laca'],
      ['comp_grafite', 'laca'],
      ['comp_sage', 'laca'],
      ['comp_calacatta', 'pedra'],
      ['comp_preto_sg', 'pedra'],
      ['comp_vidro_fume', 'vidro'],
      ['comp_vidro_incolor', 'vidro'],
      ['comp_vidro_bronze', 'vidro'],
      ['comp_vidro_verde', 'vidro'],
      ['comp_marmore_escuro', 'pedra'],
      ['comp_madeira_clara', 'madeira'],
      ['comp_aluminio', 'metal'],
      ['comp_cobre', 'metal'],
      ['comp_aco_preto_fosco', 'metal'],
      ['comp_inox_escovado', 'metal'],
      ['comp_laton', 'metal'],
      ['comp_espelho', 'metal'],
      ['comp_tecido_linho', 'tecido'],
      ['comp_tecido_couro', 'tecido'],
      ['comp_tecido_couro_sintetico', 'tecido'],
      ['comp_tecido_veludo', 'tecido'],
      ['comp_tecido_camurca', 'tecido'],
      ['comp_tecido_algodao', 'tecido'],
      ['comp_tecido_chenille', 'tecido'],
      ['comp_tecido_la', 'tecido'],
      ['comp_tecido_voil', 'tecido'],
      ['comp_tecido_blackout', 'tecido'],
    ] as const
  ).map(([id, grupo]) => [id, grupo]),
);

/** Visão de móvel do catálogo único, na ordem em que os materiais aparecem no seletor. */
export const ACABAMENTOS_MOVEIS: readonly AcabamentoMovel[] = (
  [
    'comp_carvalho',
    'comp_freijo',
    'comp_nogueira',
    'comp_branco',
    'comp_offwhite',
    'comp_grafite',
    'comp_sage',
    'comp_calacatta',
    'comp_preto_sg',
    'comp_vidro_fume',
    'comp_vidro_incolor',
    'comp_vidro_bronze',
    'comp_vidro_verde',
    'comp_marmore_escuro',
    'comp_madeira_clara',
    'comp_aluminio',
    'comp_cobre',
    'comp_aco_preto_fosco',
    'comp_inox_escovado',
    'comp_laton',
    'comp_espelho',
    'comp_tecido_linho',
    'comp_tecido_couro',
    'comp_tecido_couro_sintetico',
    'comp_tecido_veludo',
    'comp_tecido_camurca',
    'comp_tecido_algodao',
    'comp_tecido_chenille',
    'comp_tecido_la',
    'comp_tecido_voil',
    'comp_tecido_blackout',
  ] as const
).map((id) => {
  const m = materialDoCatalogoUnico(id)!;
  return {
    id,
    nome: m.name,
    grupo: gruposMoveis[id] ?? 'madeira',
    cor: m.color,
    gloss: m.gloss,
    opacity: m.opacity,
    ...(materialProjetoDoCatalogo(id) !== undefined ? { materialProjetoId: materialProjetoDoCatalogo(id) } : {}),
  } as AcabamentoMovel;
});

export const MAPA_ACABAMENTOS: Readonly<Record<string, AcabamentoMovel>> = Object.fromEntries(
  ACABAMENTOS_MOVEIS.map((a) => [a.id, a]),
);

/** Material de móvel padrão de um corpo novo criado numa família de móvel (madeira clara, nunca o cinza de tubulação). */
export const MATERIAL_MOVEL_PADRAO = 'comp_carvalho';

/**
 * Opções de material de um CORPO quando a família é um móvel (marcenaria/mobiliário): madeira, MDF/laca, tecido, metal
 * e vidro do catálogo de acabamentos. Em família de instalações continua valendo `OPCOES_MATERIAL_CORPO`.
 */
export const OPCOES_MATERIAL_MOVEL: ReadonlyArray<{ apelido: string; nome: string; grupo: GrupoMovel }> =
  ACABAMENTOS_MOVEIS.map((a) => ({ apelido: a.id, nome: a.nome, grupo: a.grupo }));

/** `true` para um id conhecido do catálogo de acabamentos de móvel. */
export function ehAcabamentoDeMovel(id: string): boolean {
  return MAPA_ACABAMENTOS[id] !== undefined;
}

const PAPEL_PARA_PROJETO: Readonly<Record<string, string>> = {
  comp_corpo: 'mat_carvalho_claro',
  comp_porta: 'mat_mdf_branco',
  comp_tampo: 'mat_granito_sao_gabriel',
  comp_fundo: 'mat_mdf_branco',
  comp_rodape: 'mat_laca_preta',
};

/** Material PBR do pacote associado a um id de acabamento, papel base (`comp_*`) ou apelido antigo. */
export function materialProjetoDoAcabamento(id: string): string | undefined {
  const canonico = MAPA_MATERIAL_PECA[id] ?? id;
  return materialProjetoDoCatalogo(id) ?? PAPEL_PARA_PROJETO[id] ?? materialProjetoDoCatalogo(canonico) ?? PAPEL_PARA_PROJETO[canonico];
}

/** Chaves opcionais gravadas em `component.values` para escolher o acabamento no projeto. */
export type ChaveAcabamentoInstancia = 'acabCorpo' | 'acabPorta' | 'acabTampo';

/**
 * Material visual completo para `Materiais3D` a partir de um acabamento. 0.2.9: aparência (textura procedural,
 * escala/veio, rugosidade, sheen) vem do catálogo único — a mesma do editor de móveis e da exportação ao render.
 */
export function materialDoAcabamento(a: AcabamentoMovel): Material {
  return materialDoCatalogoUnico(a.id) ?? {
    id: a.id,
    name: a.nome,
    color: a.cor,
    hatch: 'solid',
    gloss: a.gloss,
    opacity: a.opacity,
    cost: 0,
    unit: 'm2',
  };
}

/** Materiais de peça das famílias novas (biblioteca) e o acabamento padrão de cada um. */
const MATERIAL_ESPECIAL: Readonly<Record<string, IdAcabamentoMovel>> = {
  mat_vidro_incolor: 'comp_vidro_incolor',
  mat_vidro_bronze: 'comp_vidro_bronze',
  mat_vidro_verde: 'comp_vidro_verde',
  mat_marmore: 'comp_marmore_escuro',
  mat_quartzo: 'comp_calacatta',
  mat_madeira_clara: 'comp_madeira_clara',
  mat_estofado: 'comp_offwhite',
  mat_eletro: 'comp_branco',
  mat_ceramica: 'comp_branco',
  mat_preto: 'comp_grafite',
  mat_espelho: 'comp_espelho',
  // Decoração (fichas W77a e W77b): ids texturizados do catálogo de materiais extras ganham um acabamento visual
  // equivalente, porque o 3D de componentes resolve a cor por `resolverMaterialVisualPeca`. O acabamento da instância
  // (`acabCorpo`) continua mandando por cima.
  mat_carvalho_claro: 'comp_carvalho',
  mat_freijo: 'comp_freijo',
  mat_nogueira: 'comp_nogueira',
  mat_porcelanato: 'comp_branco',
  mat_ceramica_revestimento: 'comp_offwhite',
  mat_tecido_linho: 'comp_tecido_linho',
  mat_couro: 'comp_tecido_couro',
  mat_couro_sintetico: 'comp_tecido_couro_sintetico',
  mat_veludo: 'comp_tecido_veludo',
  mat_camurca: 'comp_tecido_camurca',
  mat_algodao: 'comp_tecido_algodao',
  mat_chenille: 'comp_tecido_chenille',
  mat_la_tecido: 'comp_tecido_la',
  mat_voil: 'comp_tecido_voil',
  mat_blackout: 'comp_tecido_blackout',
  mat_terracota: 'comp_cobre',
  mat_areia: 'comp_madeira_clara',
  mat_azul_petroleo: 'comp_sage',
  mat_preto_fosco: 'comp_grafite',
  mat_branco_gelo: 'comp_branco',
  mat_metal_escovado: 'comp_aluminio',
};

const MATERIAIS_PACOTE_SET = new Set<string>(MATERIAIS_PACOTE_MOVEIS);
const acabamentoValido = (v: unknown): v is string =>
  typeof v === 'string' && (Boolean(MAPA_ACABAMENTOS[v]) || v.startsWith('mat_'));

/** Resolve o material visual de uma peça do componente considerando overrides de instância e material da peça. */
export function resolverMaterialVisualPeca(
  c: Pick<Component, 'values'>,
  papel: PapelPeca,
  materialPeca?: string,
): string {
  const vals = c.values;
  const chave = papel === 'tampo' ? 'acabTampo' : papel === 'porta' || papel === 'frente_gaveta' ? 'acabPorta' : 'acabCorpo';
  // Aparência explícita por face/peça (0.2.9): id do catálogo de acabamentos vence o padrão por papel.
  if (materialPeca !== undefined && MAPA_ACABAMENTOS[materialPeca] !== undefined) return materialPeca;
  const ov = vals?.[chave];
  if (materialPeca !== undefined && MATERIAIS_PACOTE_SET.has(materialPeca)) {
    return acabamentoValido(ov) ? ov : materialPeca;
  }
  const especial = materialPeca === undefined ? undefined : MATERIAL_ESPECIAL[materialPeca];
  if (especial !== undefined) {
    // Material especial das famílias novas (vidro, mármore, quartzo): o acabamento da instância da mesma zona vence o padrão.
    return acabamentoValido(ov) ? ov : especial;
  }
  if (materialPeca === 'mat_vidro' || materialPeca === 'vidro') return acabamentoValido(ov) && papel === 'porta' ? ov : 'comp_vidro_fume';
  if (materialPeca === 'mat_metal' || materialPeca === 'mat_aluminio') return 'comp_aluminio';
  if (materialPeca === 'mat_cobre') return 'comp_cobre';
  if (materialPeca === 'mat_pedra_escura') {
    return acabamentoValido(vals?.acabTampo) ? vals!.acabTampo : 'comp_preto_sg';
  }
  if (papel === 'tampo') {
    return acabamentoValido(vals?.acabTampo) ? vals!.acabTampo : 'comp_tampo';
  }
  if (papel === 'porta' || papel === 'frente_gaveta') {
    return acabamentoValido(vals?.acabPorta) ? vals!.acabPorta : 'comp_porta';
  }
  if (papel === 'fundo') return 'comp_fundo';
  if (papel === 'rodape') return 'comp_rodape';
  return acabamentoValido(vals?.acabCorpo) ? vals!.acabCorpo : 'comp_corpo';
}
