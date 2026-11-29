import type { Familia } from '../tipos.ts';
import { FAMILIA_ARMARIO } from '../exemplos.ts';
import { COZINHA } from './cozinha.ts';
import { DORMITORIO } from './dormitorio.ts';
import { GERAL } from './geral.ts';
import { SALA_AREAS } from './salaAreas.ts';
import { FAMILIA_GAVETA } from './gaveta.ts';
import { ALTO_PADRAO } from './altoPadrao.ts';
import { NOVAS } from './novas.ts';
import { ILUMINACAO } from './iluminacao.ts';
import { DECORACAO } from './decoracao.ts';
import { DECORACAO_COZINHA_BANHO } from './decoracaoCozinhaBanho.ts';
import { DISCIPLINAS_EXEMPLO } from './disciplinasExemplo.ts';

/*
 * Biblioteca base de famílias AUTORAIS do Hestia (ADR 0049 §3.3: nenhum ativo de terceiros). Cada grupo vive em seu arquivo; este
 * registro só junta. Medidas em mm; as regras de montagem e as folgas são PROPOSTAS do Hestia, a validar com marceneiro ou fabricante.
 * Uma família pode aninhar `fam_gaveta` e `fam_armario_baixo` (o teste de biblioteca entrega a lista toda como `biblioteca`).
 */

export { FAMILIA_GAVETA };
export { NOVAS as FAMILIAS_NOVAS };
export { ILUMINACAO };
export { DECORACAO };
export { DECORACAO_COZINHA_BANHO };
export { DISCIPLINAS_EXEMPLO };
export const BIBLIOTECA_BASE: readonly Familia[] = [FAMILIA_ARMARIO, FAMILIA_GAVETA, ...COZINHA, ...DORMITORIO, ...SALA_AREAS, ...GERAL, ...ALTO_PADRAO, ...NOVAS, ...ILUMINACAO, ...DECORACAO_COZINHA_BANHO, ...DISCIPLINAS_EXEMPLO];

/** Ids que cada grupo TEM de conter (o teste confere). */
export const IDS_OBRIGATORIOS = {
  cozinha: ['fam_base_gavetas', 'fam_base_pia', 'fam_base_cooktop', 'fam_aereo', 'fam_aereo_basculante', 'fam_torre_forno', 'fam_paneleiro', 'fam_canto_l'],
  dormitorio: ['fam_guarda_roupa_modulo', 'fam_guarda_roupa_conjunto', 'fam_comoda', 'fam_criado_mudo', 'fam_cama_bau', 'fam_painel_tv'],
  salaAreas: ['fam_rack', 'fam_estante', 'fam_mesa_gaveteiro', 'fam_gabinete_banheiro', 'fam_armario_lavanderia', 'fam_escrivaninha'],
  geral: ['fam_modulo_branco', 'fam_bloco_livre', 'fam_mesa', 'fam_banco', 'fam_prateleira', 'fam_painel_ripado'],
  iluminacao: ['fam_luz_spot_embutir', 'fam_luz_plafon', 'fam_luz_pendente', 'fam_luz_arandela', 'fam_luz_piso', 'fam_luz_painel_led', 'fam_luz_fita_led', 'fam_luz_lustre'],
  decoracao: ['fam_planta_vaso', 'fam_quadro', 'fam_tapete', 'fam_almofadas', 'fam_manta', 'fam_livros', 'fam_cortina'],
  decoracaoCozinhaBanho: [
    'fam_tabua_cozinha', 'fam_fruteira', 'fam_porta_temperos', 'fam_chaleira', 'fam_cafeteira', 'fam_pratos_empilhados', 'fam_copos',
    'fam_vaso_erva', 'fam_toalha_dobrada', 'fam_toalha_pendurada', 'fam_tapete_banheiro', 'fam_kit_banheiro', 'fam_cesto',
  ],
  disciplinasExemplo: ['fam_vaso_sanitario', 'fam_lavatorio', 'fam_ralo', 'fam_tomada', 'fam_interruptor', 'fam_luminaria_teto', 'fam_quadro_distribuicao', 'fam_difusor_teto'],
} as const;

export function familiaDaBiblioteca(id: string): Familia | undefined {
  return BIBLIOTECA_BASE.find((f) => f.id === id);
}
