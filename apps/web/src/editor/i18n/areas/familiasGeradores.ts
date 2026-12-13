/**
 * Textos dos geradores paramétricos de móveis (0.2.9): alça de parâmetro e "Refazer estofado". Paridade nos sete
 * idiomas pelo tipo do dicionário de `familias.ts`.
 */

export const PT_GERADORES = {
  fam_ger_alca: '{nome}: {valor}',
  fam_ger_refazer_estofado: 'Refazer estofado',
  fam_ger_refazer_dica: 'Reconstrói a malha do estofado com os parâmetros atuais',
};

export const EN_GERADORES: Record<keyof typeof PT_GERADORES, string> = {
  fam_ger_alca: '{nome}: {valor}',
  fam_ger_refazer_estofado: 'Rebuild upholstery',
  fam_ger_refazer_dica: 'Rebuilds the upholstery mesh with the current parameters',
};

export const ES_GERADORES: Record<keyof typeof PT_GERADORES, string> = {
  fam_ger_alca: '{nome}: {valor}',
  fam_ger_refazer_estofado: 'Rehacer tapizado',
  fam_ger_refazer_dica: 'Reconstruye la malla del tapizado con los parámetros actuales',
};

export const DE_GERADORES: Record<keyof typeof PT_GERADORES, string> = {
  fam_ger_alca: '{nome}: {valor}',
  fam_ger_refazer_estofado: 'Polsterung neu erzeugen',
  fam_ger_refazer_dica: 'Erzeugt das Polsterungsnetz mit den aktuellen Parametern neu',
};

export const FR_GERADORES: Record<keyof typeof PT_GERADORES, string> = {
  fam_ger_alca: '{nome} : {valor}',
  fam_ger_refazer_estofado: 'Refaire le rembourrage',
  fam_ger_refazer_dica: 'Reconstruit le maillage du rembourrage avec les paramètres actuels',
};

export const IT_GERADORES: Record<keyof typeof PT_GERADORES, string> = {
  fam_ger_alca: '{nome}: {valor}',
  fam_ger_refazer_estofado: 'Rifare imbottitura',
  fam_ger_refazer_dica: 'Ricostruisce la mesh dell’imbottitura con i parametri attuali',
};

export const PL_GERADORES: Record<keyof typeof PT_GERADORES, string> = {
  fam_ger_alca: '{nome}: {valor}',
  fam_ger_refazer_estofado: 'Odbuduj tapicerkę',
  fam_ger_refazer_dica: 'Odbudowuje siatkę tapicerki z bieżącymi parametrami',
};
