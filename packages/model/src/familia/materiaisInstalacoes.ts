import {
  definicaoMaterialUnico,
  definicoesPorFonte,
  materialDoCatalogoUnico,
  type GrupoInstalacao,
} from '../catalogoMateriaisUnico.ts';
import type { Material } from '../types.ts';

/*
 * Materiais de instalações e estrutura (fase 2, fichas K1 e K2). Até aqui todo CORPO saía com o material fixo do móvel (carvalho). O
 * material do corpo agora é resolvido como o da peça: id de material do projeto, id deste catálogo (`comp_*`), ou um apelido de
 * família (`mat_*`, mapa abaixo). Sem material, ou material desconhecido, o corpo sai em cinza neutro (nunca madeira). Cores e
 * brilho são APARÊNCIA de projeto, não dado de fabricante.
 *
 * 0.2.9: a lista é a visão de instalações do catálogo ÚNICO (`catalogoMateriaisUnico.ts`), com a mesma textura/rugosidade
 * do editor, do 3D e do render.
 */

export interface MaterialInstalacao {
  id: string;
  nome: string;
  grupo: GrupoInstalacao;
  cor: string;
  gloss: number;
  opacity: number;
  /** Hachura de corte (padrão de desenho da seção). */
  hachura: 'solid' | 'diagonal' | 'cross';
}

export const MATERIAL_NEUTRO = 'comp_cinza_neutro';

export const MATERIAIS_INSTALACOES: readonly MaterialInstalacao[] = definicoesPorFonte('instalacao').map((d) => ({
  id: d.id,
  nome: d.nomes.pt,
  grupo: d.grupoInstalacao ?? 'neutro',
  cor: d.cor,
  gloss: d.gloss,
  opacity: d.opacidade,
  hachura: (d.hachura === 'diagonal' || d.hachura === 'cross' ? d.hachura : 'solid'),
}));

const POR_ID: Readonly<Record<string, MaterialInstalacao>> = Object.fromEntries(MATERIAIS_INSTALACOES.map((m) => [m.id, m]));

/**
 * Apelidos de material usados nas famílias (`corpo.material`) → id visual. `mat_pvc` antigo vira PVC branco.
 * Todo id canônico do catálogo de instalações (`comp_*`) também é aceito como está (módulos DIN, lâmpadas, etc.).
 */
const APELIDOS_MATERIAL_CORPO_BASE: Readonly<Record<string, string>> = {
  mat_pvc: 'comp_pvc_branco',
  mat_pvc_branco: 'comp_pvc_branco',
  mat_pvc_bege: 'comp_pvc_bege',
  mat_pvc_marrom: 'comp_pvc_marrom',
  mat_pvc_azul: 'comp_pvc_azul',
  mat_pvc_cinza: 'comp_pvc_cinza',
  mat_pvc_preto: 'comp_pvc_preto',
  mat_pvc_amarelo: 'comp_pvc_amarelo',
  mat_pvc_laranja: 'comp_pvc_laranja',
  mat_pvc_branco_fosco: 'comp_pvc_branco_fosco',
  mat_pvc_amarelo_opaco: 'comp_pvc_amarelo_opaco',
  mat_pvc_laranja_opaco: 'comp_pvc_laranja_opaco',
  mat_difusor_branco: 'comp_difusor_branco',
  mat_leitoso_branco: 'comp_leitoso_branco',
  mat_refletor_branco_prateado: 'comp_refletor_branco_prateado',
  // Ids canônicos usados diretamente pelas famílias (evitam o material do projeto de mesmo apelido, ex.: mat_vidro).
  comp_pvc_branco_fosco: 'comp_pvc_branco_fosco',
  comp_pvc_amarelo_opaco: 'comp_pvc_amarelo_opaco',
  comp_pvc_laranja_opaco: 'comp_pvc_laranja_opaco',
  comp_difusor_branco: 'comp_difusor_branco',
  comp_leitoso_branco: 'comp_leitoso_branco',
  comp_refletor_branco_prateado: 'comp_refletor_branco_prateado',
  comp_pvc_cinza: 'comp_pvc_cinza',
  comp_aluminio: 'comp_aluminio',
  comp_cromado: 'comp_cromado',
  comp_aco: 'comp_aco',
  mat_aco_galvanizado: 'comp_aco_galv',
  mat_aco: 'comp_aco',
  mat_metal: 'comp_aco',
  mat_aluminio: 'comp_aluminio',
  mat_cobre: 'comp_cobre',
  mat_concreto: 'comp_concreto',
  mat_vidro: 'comp_vidro_incolor',
  mat_vidro_fume: 'comp_vidro_fume',
  mat_ceramica: 'comp_branco',
  mat_cromado: 'comp_cromado',
  mat_latao: 'comp_latao',
  mat_vermelho_incendio: 'comp_vermelho_incendio',
  mat_vidro_ampola_vermelho: 'comp_vidro_ampola_vermelho',
  mat_preto: 'comp_preto_fosco',
  mat_eletro: 'comp_branco_eletrico',
  mat_placa_branca_fosca: 'comp_placa_branca_fosca',
  mat_modulo_vermelho: 'comp_modulo_vermelho',
  mat_led_laranja: 'comp_led_laranja',
  mat_cinza_quadro: 'comp_cinza_quadro',
  mat_cinza_medidor: 'comp_cinza_medidor',
  mat_lcd: 'comp_lcd',
  mat_placa_verde: 'comp_placa_verde',
  mat_placa_vermelho: 'comp_placa_vermelho',
  mat_placa_branco: 'comp_placa_branco',
  mat_placa_amarelo: 'comp_placa_amarelo',
  mat_placa_preto: 'comp_placa_preto',
  mat_placa_claro_foto: 'comp_placa_claro_foto',
  mat_placa_claro_ilum: 'comp_placa_claro_ilum',
  mat_difusor_branco_aceso: 'comp_difusor_branco_aceso',
  mat_difusor_prismatico: 'comp_difusor_prismatico',
  // Os corpos gerados das placas já trazem o id canônico `comp_placa_*`; ele também fica conhecido aqui.
  comp_placa_verde: 'comp_placa_verde',
  comp_placa_vermelho: 'comp_placa_vermelho',
  comp_placa_branco: 'comp_placa_branco',
  comp_placa_amarelo: 'comp_placa_amarelo',
  comp_placa_preto: 'comp_placa_preto',
  comp_placa_claro_foto: 'comp_placa_claro_foto',
  comp_placa_claro_ilum: 'comp_placa_claro_ilum',
  mat_estofado: 'comp_offwhite',
};

export const APELIDOS_MATERIAL_CORPO: Readonly<Record<string, string>> = {
  ...Object.fromEntries(MATERIAIS_INSTALACOES.map((m) => [m.id, m.id] as const)),
  ...APELIDOS_MATERIAL_CORPO_BASE,
};

/** Opções do seletor de material do corpo no editor: apelido de família, nome e cor (para a amostra). */
export const OPCOES_MATERIAL_CORPO: ReadonlyArray<{ apelido: string; nome: string }> = [
  { apelido: 'mat_pvc_branco', nome: 'PVC branco' },
  { apelido: 'mat_pvc_bege', nome: 'PVC bege' },
  { apelido: 'mat_pvc_marrom', nome: 'PVC marrom' },
  { apelido: 'mat_pvc_azul', nome: 'PVC azul' },
  { apelido: 'mat_pvc_cinza', nome: 'PVC cinza' },
  { apelido: 'mat_cobre', nome: 'Cobre' },
  { apelido: 'mat_aco_galvanizado', nome: 'Aço galvanizado' },
  { apelido: 'mat_aco', nome: 'Aço' },
  { apelido: 'mat_aluminio', nome: 'Alumínio' },
  { apelido: 'mat_concreto', nome: 'Concreto' },
  { apelido: 'mat_vidro', nome: 'Vidro' },
];

/** Material visual de instalações: mesma aparência do catálogo único (textura/rugosidade/metal). */
export function materialDaInstalacao(m: MaterialInstalacao): Material {
  return materialDoCatalogoUnico(m.id) ?? {
    id: m.id,
    name: m.nome,
    color: m.cor,
    hatch: m.hachura,
    gloss: m.gloss,
    opacity: m.opacity,
    cost: 0,
    unit: 'm2',
  };
}

/**
 * Id do material visual de um corpo. `materiaisDoProjeto`: materiais do projeto (um id dele vale como está). Ordem: id do projeto;
 * id `comp_*` conhecido (instalações ou os de `conhecidos`, ex.: acabamentos de móveis); apelido `mat_*`; senão cinza neutro.
 */
export function resolverMaterialVisualCorpo(material: string | null | undefined, materiaisDoProjeto: Readonly<Record<string, unknown>> = {}, conhecidos: (id: string) => boolean = () => false): string {
  if (material === null || material === undefined || material.trim() === '') return MATERIAL_NEUTRO;
  const apelido = APELIDOS_MATERIAL_CORPO[material];
  // `mat_pvc_branco` existe também no pacote de esquadrias; em corpos MEP antigos ele continua mapeando para `comp_pvc_branco`.
  if (material === 'mat_pvc_branco' && apelido !== undefined) return apelido;
  if (materiaisDoProjeto[material] !== undefined) return material;
  if (POR_ID[material] !== undefined || conhecidos(material)) return material;
  if (apelido !== undefined) return apelido;
  if (definicaoMaterialUnico(material) !== undefined) return material;
  return MATERIAL_NEUTRO;
}

/** Cor "#rrggbb" de um id de instalações (para o editor), ou `undefined`. */
export function corDoMaterialInstalacao(id: string): string | undefined {
  return POR_ID[id]?.cor;
}
