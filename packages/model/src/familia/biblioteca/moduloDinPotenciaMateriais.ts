/*
 * Materiais dos módulos de potência e acessórios novos do quadro (ficha elet-disjuntores-potencia). Todos os ids são
 * do catálogo único de materiais; a cor de cada peça vem daqui, sem cor solta na geometria.
 */

export const MATERIAL_MODULO_POTENCIA = {
  caixaMoldadaCorpo: 'comp_geral_grafite_fosco',
  caixaMoldadaBase: 'comp_aco_preto_fosco',
  caixaMoldadaEncaixe: 'comp_preto_fosco',
  caixaMoldadaFuro: 'comp_fenda_borne_escura',
  caixaMoldadaMetal: 'comp_cromado',
  caixaMoldadaParafuso: 'comp_latao',
  caixaMoldadaAlavanca: 'comp_alavanca_preta',
  caixaMoldadaIndicadorLigado: 'comp_indicador_dps_ok_verde',
  caixaMoldadaIndicadorDesligado: 'comp_indicador_dps_falha_vermelho',
  caixaMoldadaIndicadorDisparo: 'comp_pvc_amarelo',
  corpoClaro: 'comp_disjuntor_branco_acizentado',
  corpoCinza: 'comp_contator_corpo_cinza',
  corpoEscuro: 'comp_geral_grafite_fosco',
  corpoMedidor: 'comp_cinza_medidor',
  corpoPretoPainel: 'comp_preto_fosco',
  etiqueta: 'comp_etiqueta_modulo_branca',
  janelaBorne: 'comp_janela_borne_escura',
  fenda: 'comp_fenda_borne_escura',
  parafuso: 'comp_latao',
  metal: 'comp_cromado',
  alavancaVermelha: 'comp_alavanca_vermelha',
  alavancaPreta: 'comp_alavanca_preta',
  alavancaCinza: 'comp_alavanca_cinza',
  botaoTesteVermelho: 'comp_botao_teste_vermelho',
  botaoAzul: 'comp_botao_azul',
  botaoVerde: 'comp_indicador_dps_ok_verde',
  botaoParada: 'comp_botao_teste_vermelho',
  indicadorVerde: 'comp_indicador_dps_ok_verde',
  indicadorVermelho: 'comp_indicador_dps_falha_vermelho',
  indicadorAmarelo: 'comp_pvc_amarelo',
  lcd: 'comp_lcd',
  vidroFusivel: 'comp_vidro_incolor',
  ceramicaFusivel: 'comp_branco_eletrico',
  garra: 'comp_garra_trilho_acizentada',
  borneVermelho: 'comp_terminal_fase_vermelho',
  borneAzul: 'comp_terminal_fase_azul',
  borneVerde: 'comp_barramento_terra_verde',
  borneBranco: 'comp_terminal_fase_branco',
  bornePreto: 'comp_terminal_fase_preto',
} as const;

export function materialDoSinalizador(cor: string | undefined): string {
  if (cor === 'amarelo') return MATERIAL_MODULO_POTENCIA.indicadorAmarelo;
  if (cor === 'vermelho') return MATERIAL_MODULO_POTENCIA.indicadorVermelho;
  return MATERIAL_MODULO_POTENCIA.indicadorVerde;
}

export function materialDaFuncaoBorne(funcao: string | undefined): string {
  if (funcao === 'neutro') return MATERIAL_MODULO_POTENCIA.borneAzul;
  if (funcao === 'terra') return MATERIAL_MODULO_POTENCIA.borneVerde;
  if (funcao === 'comando') return MATERIAL_MODULO_POTENCIA.borneBranco;
  return MATERIAL_MODULO_POTENCIA.borneVermelho;
}
