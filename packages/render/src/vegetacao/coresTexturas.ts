import type { EspecieVegetacao } from './catalogoTipos.ts';
import type { SlotVegetacao } from './geradorBase.ts';
import { CORES_DAS_TEXTURAS_NOVAS } from './coresTexturasNovas.ts';

/**
 * Cor média dos mapas de cor das texturas de vegetação empacotadas no app (`/texturas-vegetacao/`). Serve de cor de
 * reserva enquanto o mapa não carrega (vista 3D de trabalho) e de fator de cor no contrato de cena enquanto a textura
 * não é materializada; com o mapa carregado, a imagem é que dá a cor (o fator fica branco).
 */
export const CORES_DAS_TEXTURAS_VEGETACAO: Readonly<Record<string, string>> = {
  'texturas-vegetacao/capitel_palmeira.jpg': '#65ae39',
  'texturas-vegetacao/casca_areca_bambu.jpg': '#6e8844',
  'texturas-vegetacao/casca_fissurada.jpg': '#716555',
  'texturas-vegetacao/casca_jabuticabeira.jpg': '#856f54',
  'texturas-vegetacao/casca_palmeira_fibrosa.jpg': '#554430',
  'texturas-vegetacao/casca_palmeira_imperial.jpg': '#b8b5ae',
  'texturas-vegetacao/flor_ipe_amarelo.png': '#d5ab18',
  'texturas-vegetacao/flor_ipe_roxo.png': '#b56ab3',
  'texturas-vegetacao/flor_ixora.png': '#b4391f',
  'texturas-vegetacao/flor_quaresmeira.png': '#885c9d',
  'texturas-vegetacao/folha_arbusto_buxinho.png': '#33511b',
  'texturas-vegetacao/folha_clusia.png': '#3e6125',
  'texturas-vegetacao/folha_costela_adao.png': '#32672c',
  'texturas-vegetacao/folha_dracena.png': '#687b3c',
  'texturas-vegetacao/folha_espada_barba.png': '#3d692b',
  'texturas-vegetacao/folha_forracao_amendoim.png': '#3e611f',
  'texturas-vegetacao/folha_ipe.png': '#445d21',
  'texturas-vegetacao/folha_jabuticabeira.png': '#37551c',
  'texturas-vegetacao/folha_lambari.png': '#6c6e6d',
  'texturas-vegetacao/folha_oiti.png': '#32501f',
  'texturas-vegetacao/folha_quaresmeira.png': '#2d461d',
  'texturas-vegetacao/folha_samambaia.png': '#5c8e2a',
  'texturas-vegetacao/foliolo_palmeira_imperial.png': '#417024',
  'texturas-vegetacao/fronde_palmeira_fina.png': '#577e2a',
  'texturas-vegetacao/folha_ixora.png': '#2c4c1c',
  'texturas-vegetacao/folha_areca.png': '#769a2b',
  'texturas-vegetacao/folha_espada_sao_jorge.png': '#748c4f',
  'texturas-vegetacao/casca_dracena.png': '#867763',
  ...CORES_DAS_TEXTURAS_NOVAS,
};

/** Cor de reserva de uma textura de vegetação; sem textura conhecida, usa a cor dada. */
export function corDaTextura(uri: string | undefined, fallback: string): string {
  if (!uri) return fallback;
  return CORES_DAS_TEXTURAS_VEGETACAO[uri] ?? fallback;
}

/** Textura de cor de um slot da espécie (fruto, vaso e substrato são cores lisas). */
export function texturaDoSlot(sp: EspecieVegetacao, slot: SlotVegetacao): string | undefined {
  switch (slot) {
    case 'casca':
      return sp.texturaCasca;
    case 'capitel':
      return sp.texturaCapitel ?? sp.texturaCasca;
    case 'folha':
      return sp.texturaFolha;
    case 'flor':
      return sp.texturaFlor ?? sp.texturaFolha;
    default:
      return undefined;
  }
}

/** Cor de reserva de cada parte da planta, alinhada à textura correspondente. */
export function corDoSlot(sp: EspecieVegetacao, slot: SlotVegetacao): string {
  switch (slot) {
    case 'casca':
      return corDaTextura(sp.texturaCasca, sp.corCascaTint);
    case 'capitel':
      return corDaTextura(sp.texturaCapitel ?? sp.texturaCasca, sp.corCascaTint);
    case 'folha':
      return corDaTextura(sp.texturaFolha, sp.corFolhaTint);
    case 'flor':
      return corDaTextura(sp.texturaFlor ?? sp.texturaFolha, sp.texturaFlor ? (sp.corFlorTint ?? '#ffffff') : sp.corFolhaTint);
    case 'fruto':
      return '#2a182d';
    case 'vaso':
      return '#b4a595';
    case 'solo':
      return '#3a2c20';
  }
}
