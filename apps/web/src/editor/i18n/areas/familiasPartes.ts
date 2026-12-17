/*
* Textos do criador fácil (0.3.0): partes do móvel (clicar na parte, editar a parte, realce e nome ao passar o mouse), abas por tipo e a escolha do tipo ao abrir.
* Sete idiomas completos; as chaves `cr_*` novas e `par_*` ficam aqui.
*/

export const PT_PARTES = {
  cr_continuar_ultimo: 'Continuar o último: {nome}',
  cr_continuar_dica: 'Reabre “{nome}” no editor (só se você pedir; o criador sempre abre na escolha do tipo)',
} as const;

type D = Record<keyof typeof PT_PARTES, string>;

export const EN_PARTES: D = {
  cr_continuar_ultimo: 'Continue the last one: {nome}',
  cr_continuar_dica: 'Reopens “{nome}” in the editor (only when you ask; the creator always opens on the type choice)',
};

export const ES_PARTES: D = {
  cr_continuar_ultimo: 'Continuar el último: {nome}',
  cr_continuar_dica: 'Reabre «{nome}» en el editor (solo si lo pides; el creador siempre abre en la elección del tipo)',
};

export const DE_PARTES: D = {
  cr_continuar_ultimo: 'Das letzte fortsetzen: {nome}',
  cr_continuar_dica: 'Öffnet „{nome}“ im Editor (nur auf Wunsch; der Ersteller startet immer mit der Typauswahl)',
};

export const FR_PARTES: D = {
  cr_continuar_ultimo: 'Reprendre le dernier : {nome}',
  cr_continuar_dica: 'Rouvre « {nome} » dans l’éditeur (seulement à votre demande ; le créateur s’ouvre toujours sur le choix du type)',
};

export const IT_PARTES: D = {
  cr_continuar_ultimo: 'Continua l’ultimo: {nome}',
  cr_continuar_dica: 'Riapre «{nome}» nell’editor (solo se lo chiedi; il creatore si apre sempre sulla scelta del tipo)',
};

export const PL_PARTES: D = {
  cr_continuar_ultimo: 'Kontynuuj ostatni: {nome}',
  cr_continuar_dica: 'Otwiera „{nome}” w edytorze (tylko na żądanie; kreator zawsze zaczyna od wyboru typu)',
};
