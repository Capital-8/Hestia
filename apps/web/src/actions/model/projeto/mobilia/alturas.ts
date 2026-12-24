/** Que móvel tapa uma janela: tudo o que sobe acima do peitoril ou não deixa chegar nela. */

import type { Movel } from './espaco.ts';

/** Peças baixas, que cabem sob o peitoril sem atrapalhar. */
const BAIXAS: ReadonlySet<string> = new Set([
  'fam_base_pia',
  'fam_base_gavetas',
  'fam_base_cooktop',
  'fam_armario_baixo',
  'fam_bancada_banheiro',
  'fam_vaso_sanitario',
  'fam_maquina_lavar',
  'fam_criado_mudo',
  'fam_escrivaninha',
  'fam_mesa_escritorio_gavetas',
  'fam_mesa_lateral',
  'fam_mesa_centro',
  'fam_banqueta',
  'fam_cadeira',
  'fam_cadeira_bracos',
]);

export const tapaJanela = (m: Movel): boolean => m.cega === true || (m.solto !== true && !BAIXAS.has(m.familia));
