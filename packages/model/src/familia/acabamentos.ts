import type { Component, Material } from '../types.ts';
import type { PapelPeca } from './tipos.ts';

/** Catálogo padrão de acabamentos de marcenaria, pedras, vidros e metais para móveis no 3D. */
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
  | 'comp_tecido_linho'
  | 'comp_couro';

export interface AcabamentoMovel {
  id: IdAcabamentoMovel;
  nome: string;
  grupo: 'madeira' | 'laca' | 'pedra' | 'vidro' | 'metal' | 'tecido';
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

export const ACABAMENTOS_MOVEIS: readonly AcabamentoMovel[] = [
  { id: 'comp_carvalho', nome: 'MDF Carvalho Natural', grupo: 'madeira', cor: '#c9a176', gloss: 0.25, opacity: 1, materialProjetoId: 'mat_carvalho_claro' },
  { id: 'comp_freijo', nome: 'MDF Louro Freijó', grupo: 'madeira', cor: '#9e6b43', gloss: 0.28, opacity: 1, materialProjetoId: 'mat_freijo' },
  { id: 'comp_nogueira', nome: 'MDF Nogueira Escura', grupo: 'madeira', cor: '#5c3c28', gloss: 0.28, opacity: 1, materialProjetoId: 'mat_nogueira' },
  { id: 'comp_branco', nome: 'Laca Branca Acetinada', grupo: 'laca', cor: '#f4f4f1', gloss: 0.42, opacity: 1, materialProjetoId: 'mat_laca_branca' },
  { id: 'comp_offwhite', nome: 'Laca Off-White', grupo: 'laca', cor: '#e6dfd3', gloss: 0.4, opacity: 1, materialProjetoId: 'mat_mdf_branco' },
  { id: 'comp_grafite', nome: 'Laca Grafite Fosca', grupo: 'laca', cor: '#3c4046', gloss: 0.3, opacity: 1, materialProjetoId: 'mat_laca_preta' },
  { id: 'comp_sage', nome: 'Laca Verde Sage', grupo: 'laca', cor: '#7d8f82', gloss: 0.35, opacity: 1 },
  { id: 'comp_calacatta', nome: 'Quartzo Calacatta', grupo: 'pedra', cor: '#f0ede6', gloss: 0.65, opacity: 1, materialProjetoId: 'mat_quartzo_branco' },
  { id: 'comp_preto_sg', nome: 'Granito Preto São Gabriel', grupo: 'pedra', cor: '#25272b', gloss: 0.68, opacity: 1, materialProjetoId: 'mat_granito_sao_gabriel' },
  { id: 'comp_vidro_fume', nome: 'Vidro Reflecta Fumê', grupo: 'vidro', cor: '#49525c', gloss: 0.9, opacity: 0.42, materialProjetoId: 'mat_vidro_fume' },
  { id: 'comp_vidro_incolor', nome: 'Vidro Incolor', grupo: 'vidro', cor: '#cfe6ea', gloss: 0.9, opacity: 0.3, materialProjetoId: 'mat_vidro' },
  { id: 'comp_vidro_bronze', nome: 'Vidro Bronze', grupo: 'vidro', cor: '#8a6a4a', gloss: 0.9, opacity: 0.4, materialProjetoId: 'mat_vidro_bronze' },
  { id: 'comp_vidro_verde', nome: 'Vidro Verde', grupo: 'vidro', cor: '#5f8f7f', gloss: 0.9, opacity: 0.4, materialProjetoId: 'mat_vidro_verde' },
  { id: 'comp_marmore_escuro', nome: 'Mármore Nero Marquina', grupo: 'pedra', cor: '#2b2d31', gloss: 0.7, opacity: 1, materialProjetoId: 'mat_granito_sao_gabriel' },
  { id: 'comp_madeira_clara', nome: 'MDF Madeira Clara', grupo: 'madeira', cor: '#e2c9a0', gloss: 0.25, opacity: 1, materialProjetoId: 'mat_carvalho_claro' },
  { id: 'comp_aluminio', nome: 'Alumínio Escovado', grupo: 'metal', cor: '#b9bec4', gloss: 0.78, opacity: 1, materialProjetoId: 'mat_inox' },
  { id: 'comp_cobre', nome: 'Bronze / Cobre', grupo: 'metal', cor: '#b47a4c', gloss: 0.78, opacity: 1, materialProjetoId: 'mat_aluminio_bronze' },
  { id: 'comp_tecido_linho', nome: 'Tecido Linho', grupo: 'tecido', cor: '#bfb7ab', gloss: 0.12, opacity: 1 },
  { id: 'comp_couro', nome: 'Couro Legítimo', grupo: 'tecido', cor: '#8d6a4f', gloss: 0.32, opacity: 1 },
];

export const MAPA_ACABAMENTOS: Readonly<Record<string, AcabamentoMovel>> = Object.fromEntries(
  ACABAMENTOS_MOVEIS.map((a) => [a.id, a]),
);

/** Material de móvel padrão de um corpo novo criado numa família de móvel (madeira clara, nunca o cinza de tubulação). */
export const MATERIAL_MOVEL_PADRAO = 'comp_carvalho';

/**
 * Opções de material de um CORPO quando a família é um móvel (marcenaria/mobiliário): madeira, MDF/laca, tecido, metal
 * e vidro do catálogo de acabamentos. Em família de instalações continua valendo `OPCOES_MATERIAL_CORPO`.
 */
export const OPCOES_MATERIAL_MOVEL: ReadonlyArray<{ apelido: string; nome: string; grupo: AcabamentoMovel['grupo'] }> =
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

/** Material PBR do pacote associado a um id de acabamento ou papel base de componente (`comp_*`). */
export function materialProjetoDoAcabamento(id: string): string | undefined {
  return MAPA_ACABAMENTOS[id]?.materialProjetoId ?? PAPEL_PARA_PROJETO[id];
}

/** Chaves opcionais gravadas em `component.values` para escolher o acabamento no projeto. */
export type ChaveAcabamentoInstancia = 'acabCorpo' | 'acabPorta' | 'acabTampo';

/** Material visual completo para `Materiais3D` a partir de um acabamento. */
export function materialDoAcabamento(a: AcabamentoMovel): Material {
  return {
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

/**
 * Materiais de peça das famílias novas (biblioteca) e o acabamento visual padrão de cada um: `mat_*` é o id gravado na
 * peça/corpo, `comp_*` é o acabamento do catálogo de marcenaria que o 3D e o seletor conhecem.
 */
export const MAPA_MATERIAL_PECA: Readonly<Record<string, IdAcabamentoMovel>> = {
  mat_vidro_incolor: 'comp_vidro_incolor',
  mat_vidro_bronze: 'comp_vidro_bronze',
  mat_vidro_verde: 'comp_vidro_verde',
  mat_marmore: 'comp_marmore_escuro',
  mat_quartzo: 'comp_calacatta',
  mat_madeira_clara: 'comp_madeira_clara',
  mat_estofado: 'comp_offwhite',
  mat_couro: 'comp_couro',
  mat_tecido: 'comp_tecido_linho',
  mat_eletro: 'comp_branco',
  mat_ceramica: 'comp_branco',
  mat_preto: 'comp_grafite',
  mat_espelho: 'comp_aluminio',
  // Decoração (fichas W77a e W77b): ids texturizados do catálogo de materiais extras ganham um acabamento visual
  // equivalente, porque o 3D de componentes resolve a cor por `resolverMaterialVisualPeca`. O acabamento da instância
  // (`acabCorpo`) continua mandando por cima.
  mat_carvalho_claro: 'comp_carvalho',
  mat_freijo: 'comp_freijo',
  mat_nogueira: 'comp_nogueira',
  mat_porcelanato: 'comp_branco',
  mat_ceramica_revestimento: 'comp_offwhite',
  mat_tecido_linho: 'comp_offwhite',
  mat_terracota: 'comp_cobre',
  mat_areia: 'comp_madeira_clara',
  mat_azul_petroleo: 'comp_sage',
  mat_preto_fosco: 'comp_grafite',
  mat_branco_gelo: 'comp_branco',
  mat_metal_escovado: 'comp_aluminio',
  mat_metal: 'comp_aluminio',
  mat_aluminio: 'comp_aluminio',
  mat_cobre: 'comp_cobre',
  mat_pedra_escura: 'comp_preto_sg',
};

const MATERIAIS_PACOTE_SET = new Set<string>(MATERIAIS_PACOTE_MOVEIS);
const acabamentoValido = (v: unknown): v is string =>
  typeof v === 'string' && (Boolean(MAPA_ACABAMENTOS[v]) || v.startsWith('mat_'));

/** Resolve o material visual de uma peça do componente considerando overrides de instância e material da peça. */
export function resolverMaterialVisualPeca(
  c: Component,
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
  const especial = materialPeca === undefined ? undefined : MAPA_MATERIAL_PECA[materialPeca];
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
