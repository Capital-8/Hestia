/*
 * Materiais dos módulos DIN e acessórios do interior do quadro (ficha elet-modulos-visual). Todos os ids existem no
 * catálogo único (`catalogoMateriaisUnico.ts`) e aparecem no gerenciador de materiais e no render. Geometria própria,
 * valores típicos de mercado (conferir); sem marcas nem nomes de normas.
 */

export const MATERIAL_MODULO_DIN = {
  disjuntorCorpo: 'comp_disjuntor_branco_acizentado',
  drCorpo: 'comp_dr_cinza_claro',
  dpsCorpo: 'comp_dps_cinza_claro',
  reservaCorpo: 'comp_tampa_cega_cinza_claro',
  geralCorpo: 'comp_geral_grafite_fosco',
  alavancaVermelha: 'comp_alavanca_vermelha',
  alavancaVermelhoEscuro: 'comp_alavanca_vermelho_escuro',
  alavancaPreta: 'comp_alavanca_preta',
  alavancaCinza: 'comp_alavanca_cinza',
  botaoTesteVermelho: 'comp_botao_teste_vermelho',
  etiqueta: 'comp_etiqueta_modulo_branca',
  janelaBorne: 'comp_janela_borne_escura',
  fendaBorne: 'comp_fenda_borne_escura',
  garraTrilho: 'comp_garra_trilho_acizentada',
  indicadorOk: 'comp_indicador_dps_ok_verde',
  indicadorFalha: 'comp_indicador_dps_falha_vermelho',
  impressao: 'comp_impressao_tecnica_escura',
  trilho: 'comp_aco_zincado_trilho',
  trilhoRasgo: 'comp_rasgo_trilho_escuro',
  pente: 'comp_cobre_barramento_pente',
  barraNeutro: 'comp_barramento_neutro_azul_claro',
  barraTerra: 'comp_barramento_terra_verde',
  barraTerraFaixa: 'comp_barramento_terra_faixa_amarela',
  faseR: 'comp_terminal_fase_vermelho',
  faseSBranco: 'comp_terminal_fase_branco',
  faseSPreto: 'comp_terminal_fase_preto',
  faseTMarrom: 'comp_terminal_fase_marrom',
  faseTAzul: 'comp_terminal_fase_azul',
  contatorCorpo: 'comp_contator_corpo_cinza',
  bobinaPreta: 'comp_bobina_preta',
  botaoAzul: 'comp_botao_azul',
  tomadaCorpo: 'comp_tomada_din_corpo_branco',
  tomadaContato: 'comp_tomada_din_contato_escuro',
  parafuso: 'comp_latao',
} as const;

export type CorAlavancaDin = 'vermelho' | 'preto' | 'cinza';
export type PosicaoAlavancaDin = 'desligada' | 'ligada';
export type ValorFaseDin = 'R' | 'S_branco' | 'S_preto' | 'T_marrom' | 'T_azul';

export interface OpcoesModulosDin {
  /** Cor da alavanca dos disjuntores (padrão: vermelho). */
  alavancaCor?: CorAlavancaDin;
  /** Posição da alavanca (padrão: desligada). */
  alavancaPosicao?: PosicaoAlavancaDin;
  /** DPS em falha: janela de indicação vermelha em vez de verde. */
  dpsFalha?: boolean;
  /** Convenção de cor do terminal de fase (padrão: R, vermelho). */
  fase?: ValorFaseDin;
  /** Deslocamento de montagem no quadro em mm (sobrepor recua em Y). */
  yMm?: number;
  /** Deslocamento vertical em mm (altura de instalação até o centro menos A / 2). */
  zMm?: number;
}

export const MATERIAL_ALAVANCA_POR_COR: Readonly<Record<CorAlavancaDin, string>> = {
  vermelho: MATERIAL_MODULO_DIN.alavancaVermelha,
  preto: MATERIAL_MODULO_DIN.alavancaPreta,
  cinza: MATERIAL_MODULO_DIN.alavancaCinza,
};

export const MATERIAL_FASE_POR_VALOR: Readonly<Record<ValorFaseDin, string>> = {
  R: MATERIAL_MODULO_DIN.faseR,
  S_branco: MATERIAL_MODULO_DIN.faseSBranco,
  S_preto: MATERIAL_MODULO_DIN.faseSPreto,
  T_marrom: MATERIAL_MODULO_DIN.faseTMarrom,
  T_azul: MATERIAL_MODULO_DIN.faseTAzul,
};

export function materialDaAlavanca(cor: CorAlavancaDin | undefined): string {
  return MATERIAL_ALAVANCA_POR_COR[cor ?? 'vermelho'] ?? MATERIAL_MODULO_DIN.alavancaVermelha;
}

export function materialDaFase(fase: string | undefined): string {
  const valor = (fase ?? 'R') as ValorFaseDin;
  return MATERIAL_FASE_POR_VALOR[valor] ?? MATERIAL_MODULO_DIN.faseR;
}
