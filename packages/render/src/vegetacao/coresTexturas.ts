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
  'texturas-vegetacao/flor_ipe_amarelo.png': '#e1b024',
  'texturas-vegetacao/flor_ipe_roxo.png': '#c95e9d',
  'texturas-vegetacao/flor_ixora.png': '#d94629',
  'texturas-vegetacao/flor_quaresmeira.png': '#894fb5',
  'texturas-vegetacao/folha_arbusto_buxinho.png': '#4c7828',
  'texturas-vegetacao/folha_clusia.png': '#65983a',
  'texturas-vegetacao/folha_costela_adao.png': '#37652a',
  'texturas-vegetacao/folha_dracena.png': '#676933',
  'texturas-vegetacao/folha_espada_barba.png': '#466e32',
  'texturas-vegetacao/folha_forracao_amendoim.png': '#508627',
  'texturas-vegetacao/folha_ipe.png': '#5a7c2b',
  'texturas-vegetacao/folha_jabuticabeira.png': '#4c7028',
  'texturas-vegetacao/folha_lambari.png': '#6c6a67',
  'texturas-vegetacao/folha_oiti.png': '#456f2a',
  'texturas-vegetacao/folha_quaresmeira.png': '#44662d',
  'texturas-vegetacao/folha_samambaia.png': '#528a2d',
  'texturas-vegetacao/foliolo_palmeira_imperial.png': '#4f7c25',
  'texturas-vegetacao/fronde_palmeira_fina.png': '#4f7c2a',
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
