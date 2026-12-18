import type { AvisoPreventivo } from '@hestia/engine';
import { isRoom, type Id, type Project } from '@hestia/model';
import { type Lang, type useT } from '../../editor/i18n.ts';

/*
 * Texto de cada aviso do preventivo no idioma da interface. O motor só devolve códigos e números (sem texto); as chaves ficam em
 * `editor/i18n/areas/mep029-incendio.ts` (prefixo da ficha: m94_, m95_...). Código desconhecido aparece como o próprio código.
 */

type Tradutor = ReturnType<typeof useT>['t'];

// units-ok: o motor entrega mm e % fixos (NOTAS-PROJETO §6); o texto já traz a unidade, sem conversão do projeto
const numero = (v: number | undefined, lang: Lang): string => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(v ?? 0);

/** Nomes dos ambientes por id, para listar "Cozinha, Quarto" no aviso. */
export function nomesDeAmbientes(p: Project, ids: readonly Id[] | undefined): string {
  return (ids ?? []).map((id) => { const e = p.elements[id]; return isRoom(e) ? e.name : id; }).join(', ');
}

export function textoDoAvisoPreventivo(a: AvisoPreventivo, t: Tradutor, lang: Lang, p: Project): string {
  switch (a.codigo) {
    case 'area_sem_cobertura':
      return t('m94_area_sem_cobertura', { pct: numero(a.valor, lang), metros: numero((a.limite ?? 0) / 1000, lang), ambientes: nomesDeAmbientes(p, a.ambientes) });
    case 'alca_acima_do_limite':
      return t('m94_alca', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'base_abaixo_do_minimo':
      return t('m94_base', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'extintor_sem_placa':
      return t('m94_sem_placa', { mm: numero(a.limite, lang) });
    case 'area_fora_do_alcance':
      return t('m95_fora_alcance', { pct: numero(a.valor, lang), metros: numero((a.limite ?? 0) / 1000, lang), ambientes: nomesDeAmbientes(p, a.ambientes) });
    case 'hidrante_sem_rede':
      return t('m95_sem_rede');
    case 'reserva_tecnica_baixa':
      return t('m95_reserva', { litros: numero(a.valor, lang), nota: numero(a.limite, lang) });
    case 'registro_acima_do_limite':
      return t('m95_registro', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'sprinkler_espacamento_acima':
      return t('m96_spk_espacamento', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'sprinkler_longe_da_parede':
      return t('m96_spk_longe', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'sprinkler_perto_da_parede':
      return t('m96_spk_perto', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'sprinkler_sem_rede':
      return t('m96_spk_sem_rede');
    case 'ambiente_sem_sprinkler':
      return t('m96_ambiente_sem_spk', { ambientes: nomesDeAmbientes(p, a.ambientes) });
    case 'detector_espacamento_acima':
      return t('m96_det_espacamento', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'detector_longe_da_parede':
      return t('m96_det_longe', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'ambiente_sem_detector':
      return t('m96_ambiente_sem_det', { ambientes: nomesDeAmbientes(p, a.ambientes) });
    case 'sem_central':
      return t('m97_sem_central');
    case 'sem_saida_marcada':
      return t('m97_sem_saida');
    case 'acionador_longe_da_saida':
      return a.valor !== undefined ? t('m97_acionador_longe', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) }) : t('m97_acionador_sem_caminho', { limite: numero(a.limite, lang) });
    case 'bloco_emergencia_afastado':
      return t('m97_bloco_afastado', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'ambiente_sem_emergencia':
      return t('m97_ambiente_sem_bloco', { ambientes: nomesDeAmbientes(p, a.ambientes) });
    case 'alarme_sem_circuito':
      return t('m97_sem_circuito');
    case 'rota_acima_da_distancia':
      return t('m98_rota_longa', { metros: numero((a.valor ?? 0) / 1000, lang), limite: numero((a.limite ?? 0) / 1000, lang) });
    case 'saida_estreita':
      return t('m98_saida_estreita', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'rota_estreita':
      return t('m98_rota_estreita', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'rota_atravessa_parede':
      return a.valor !== undefined ? t('m98_atravessa_parede_alt', { metros: numero(a.valor / 1000, lang) }) : t('m98_atravessa_parede');
    case 'rota_sem_saida':
      return t('m98_sem_saida');
    case 'saida_sem_placa':
      return t('m98_saida_sem_placa', { mm: numero(a.limite, lang) });
    case 'abrigo_gas_perto_porta':
      return t('m99_abrigo_gas_porta', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'abrigo_gas_perto_janela':
      return t('m99_abrigo_gas_janela', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'abrigo_gas_perto_ralo':
      return t('m99_abrigo_gas_ralo', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'ventilacao_area_insuficiente':
      return t('m99_ventilacao_insuficiente', { area: numero(a.valor, lang), limite: numero(a.limite, lang), ambientes: nomesDeAmbientes(p, a.ambientes) });
    case 'suporte_extintor_abaixo_do_minimo':
      return t('m99_suporte_min', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    case 'suporte_extintor_acima_do_maximo':
      return t('m99_suporte_max', { mm: numero(a.valor, lang), limite: numero(a.limite, lang) });
    default:
      return a.codigo;
  }
}
