import { describe, expect, it } from 'vitest';
import { I18N } from '../../i18n.ts';

const CHAVES = [
  'qfl_titulo', 'qfl_entrada', 'qfl_automatica', 'qfl_manual', 'qfl_resumo', 'qfl_sem_circuitos', 'qfl_circuito',
  'qfl_modulo', 'qfl_borne', 'qfl_entrada_escolhida', 'qfl_diametro_necessario', 'qfl_aviso_ocupada',
  'qfl_aviso_insuficiente', 'qfl_aviso_sem_entrada', 'qfl_aviso_sem_modulo', 'qfl_aviso_sem_caminho',
  'qfl_mudar_entrada', 'qfl_usar_automatica', 'qfl_selecionar_circuito', 'qfl_fase', 'qfl_neutro', 'qfl_terra',
  'qfl_lado_topo', 'qfl_lado_base', 'qfl_lado_esquerda', 'qfl_lado_direita',
] as const;

describe('textos do fluxo dos circuitos nos sete idiomas', () => {
  it('todas as chaves existem e não estão vazias em pt, en, es, de, fr, it e pl', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of CHAVES) expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
    }
    expect((I18N.en as Record<string, string>).qfl_titulo).toBe('Circuit flow');
    expect((I18N.es as Record<string, string>).qfl_titulo).toBe('Flujo de circuitos');
  });
});
