import type { ModoInteracao3DFamilia } from '@hestia/render';
import type { Dict } from '../../editor/i18n.ts';

/** Nome da ferramenta 3D no idioma ativo (os termos de oficina vêm do dicionário). */
export function chaveDoModo3d(modo: ModoInteracao3DFamilia): keyof Dict | null {
  const mapa: Partial<Record<ModoInteracao3DFamilia, keyof Dict>> = {
    fachada_porta: 'famf_rb_fachada_porta', fachada_gaveta: 'famg_rb_desenhar', fachada_dividir: 'famf_rb_fachada_dividir',
    selecionar: 'famf_rb_selecionar', prateleira: 'famf_rb_prateleira', divisoria: 'famf_rb_divisoria', frente: 'famf_rb_frente',
    porta: 'famf_rb_porta', gavetas: 'famf_rb_gavetas', gaveta_interna: 'famg_rb_interna', cabideiro: 'famf_rb_cabideiro', ripado: 'famf_rb_ripado',
    sapateira: 'famf_rb_sapateira', tampo: 'famf_rb_tampo', tamponamento: 'famf_rb_acabamento', recorte: 'famf_rb_recorte',
    material_conta_gotas: 'fame_ferr_material', fita_borda: 'fame_ferr_fita',
  };
  return mapa[modo] ?? null;
}

/** Dica do modo 3D (a mesma do botão da faixa) para a barra de status. */
export function chaveDicaDoModo3d(modo: ModoInteracao3DFamilia): keyof Dict | null {
  const nome = chaveDoModo3d(modo);
  return nome === null ? null : (`${nome}_dica` as keyof Dict);
}
