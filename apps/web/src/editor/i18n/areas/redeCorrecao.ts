/*
 * Textos da correção guiada em "Verificar rede" (ficha F10), prefixo `rede_corrigir`. Shard próprio: `familias.ts` só importa e espalha.
 * A descrição do plano e o motivo vêm do engine em português (texto fixo, como o motivo da incompatibilidade). Paridade pelo tipo `D`.
 */

export const PT_CORRECAO = {
  rede_corrigir: 'Corrigir',
  rede_corrigir_aria: 'Corrigir: {msg}',
  rede_tracar: 'Traçar eletroduto daqui',
  rede_corrigir_tudo: 'Corrigir tudo que for seguro',
  rede_corrigido: 'Corrigido: {desc}',
  rede_corrigir_recusa: 'Não corrigido: {motivo}',
  rede_corrigir_resumo: '{n} corrigido(s), {m} sem correção automática',
  rede_corrigir_parou: 'Parou: a próxima correção aumentaria o número de avisos.',
  rede_corrigir_nada: 'Nada a corrigir automaticamente.',
} as const;

type D = Record<keyof typeof PT_CORRECAO, string>;

export const EN_CORRECAO: D = {
  rede_corrigir: 'Fix',
  rede_corrigir_aria: 'Fix: {msg}',
  rede_tracar: 'Draw conduit from here',
  rede_corrigir_tudo: 'Fix everything that is safe',
  rede_corrigido: 'Fixed: {desc}',
  rede_corrigir_recusa: 'Not fixed: {motivo}',
  rede_corrigir_resumo: '{n} fixed, {m} without automatic fix',
  rede_corrigir_parou: 'Stopped: the next fix would increase the number of warnings.',
  rede_corrigir_nada: 'Nothing to fix automatically.',
};

export const ES_CORRECAO: D = {
  rede_corrigir: 'Corregir',
  rede_corrigir_aria: 'Corregir: {msg}',
  rede_tracar: 'Trazar conducto desde aquí',
  rede_corrigir_tudo: 'Corregir todo lo seguro',
  rede_corrigido: 'Corregido: {desc}',
  rede_corrigir_recusa: 'No corregido: {motivo}',
  rede_corrigir_resumo: '{n} corregido(s), {m} sin corrección automática',
  rede_corrigir_parou: 'Detenido: la siguiente corrección aumentaría el número de avisos.',
  rede_corrigir_nada: 'Nada que corregir automáticamente.',
};

export const DE_CORRECAO: D = {
  rede_corrigir: 'Korrigieren',
  rede_corrigir_aria: 'Korrigieren: {msg}',
  rede_tracar: 'Leerrohr von hier ziehen',
  rede_corrigir_tudo: 'Alles Sichere korrigieren',
  rede_corrigido: 'Korrigiert: {desc}',
  rede_corrigir_recusa: 'Nicht korrigiert: {motivo}',
  rede_corrigir_resumo: '{n} korrigiert, {m} ohne automatische Korrektur',
  rede_corrigir_parou: 'Gestoppt: die nächste Korrektur würde die Zahl der Hinweise erhöhen.',
  rede_corrigir_nada: 'Nichts automatisch zu korrigieren.',
};

export const FR_CORRECAO: D = {
  rede_corrigir: 'Corriger',
  rede_corrigir_aria: 'Corriger : {msg}',
  rede_tracar: "Tracer la gaine d'ici",
  rede_corrigir_tudo: 'Corriger tout ce qui est sûr',
  rede_corrigido: 'Corrigé : {desc}',
  rede_corrigir_recusa: 'Non corrigé : {motivo}',
  rede_corrigir_resumo: '{n} corrigé(s), {m} sans correction automatique',
  rede_corrigir_parou: "Arrêt : la correction suivante augmenterait le nombre d'avertissements.",
  rede_corrigir_nada: 'Rien à corriger automatiquement.',
};

export const IT_CORRECAO: D = {
  rede_corrigir: 'Correggi',
  rede_corrigir_aria: 'Correggi: {msg}',
  rede_tracar: 'Traccia il tubo da qui',
  rede_corrigir_tudo: 'Correggi tutto ciò che è sicuro',
  rede_corrigido: 'Corretto: {desc}',
  rede_corrigir_recusa: 'Non corretto: {motivo}',
  rede_corrigir_resumo: '{n} corretto/i, {m} senza correzione automatica',
  rede_corrigir_parou: 'Interrotto: la correzione successiva aumenterebbe il numero di avvisi.',
  rede_corrigir_nada: 'Niente da correggere automaticamente.',
};

export const PL_CORRECAO: D = {
  rede_corrigir: 'Popraw',
  rede_corrigir_aria: 'Popraw: {msg}',
  rede_tracar: 'Poprowadź rurkę stąd',
  rede_corrigir_tudo: 'Popraw wszystko, co bezpieczne',
  rede_corrigido: 'Poprawiono: {desc}',
  rede_corrigir_recusa: 'Nie poprawiono: {motivo}',
  rede_corrigir_resumo: 'Poprawiono: {n}, bez automatycznej poprawki: {m}',
  rede_corrigir_parou: 'Zatrzymano: następna poprawka zwiększyłaby liczbę ostrzeżeń.',
  rede_corrigir_nada: 'Nic do automatycznej poprawy.',
};

