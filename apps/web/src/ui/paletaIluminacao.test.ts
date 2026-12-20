import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { filtrarItensDaPaleta, montarItensDaPaleta } from './paletaMoveis.ts';
import { miniaturaDaFamilia } from './familia/familiaMiniatura.ts';

/*
 * Ficha L4 (`LUMINARIA §4`): a categoria elétrica `luminaria` aparece na paleta da Biblioteca com as OITO famílias do
 * catálogo L3, as SETE da ficha F6, as TRÊS peças elétricas novas de iluminação (ponto de luz de emergência, refletor
 * e lâmpada de sinalização), a lâmpada avulsa e as DOZE luminárias extras do catálogo, com miniatura e busca como as
 * demais. Ids e contagens literais, na ordem do catálogo.
 */

const IDS_LUMINARIA = [
  'fam_luz_spot_embutir',
  'fam_luz_plafon',
  'fam_luz_pendente',
  'fam_luz_arandela',
  'fam_luz_piso',
  'fam_luz_painel_led',
  'fam_luz_fita_led',
  'fam_luz_lustre',
  'fam_luminaria_plafon_redondo',
  'fam_luminaria_painel_led_quadrado',
  'fam_luminaria_painel_led_retangular',
  'fam_luminaria_spot_embutido',
  'fam_luminaria_pendente',
  'fam_luminaria_arandela',
  'fam_luminaria_linear',
  'fam_luminaria_plafon_quadrado',
  'fam_luminaria_painel_led_redondo',
  'fam_luminaria_spot_sobrepor',
  'fam_luminaria_spot_trilho',
  'fam_luminaria_calha_t8',
  'fam_luminaria_forro_modular',
  'fam_luminaria_refletor_led_externo',
  'fam_luminaria_fita_led_perfil',
  'fam_luminaria_pendente_cupula',
  'fam_luminaria_poste_jardim',
  'fam_luminaria_balizador_piso',
  'fam_luminaria_plafon_embutir',
  'fam_luminaria_arandela_externa',
  'fam_luminaria_emergencia_embutir',
  'fam_luminaria_ventilador_teto',
  'fam_luminaria_trilho_eletrificado',
  'fam_luminaria_ponto_luz_teto',
  'fam_ponto_luz_emergencia',
  'fam_refletor',
  'fam_lampada_sinalizacao',
  'fam_lampada',
] as const;

describe('categoria Iluminação na paleta da Biblioteca', () => {
  const itens = montarItensDaPaleta(createEmptyProject());

  // premissa atualizada: liberado pelo dono 11/12; 18 em 18/12 pelas 3 peças elétricas novas; 23 nas luminárias reais; 24 com a lâmpada avulsa; 36 com as 12 luminárias extras do catálogo
  it('lista exatamente as 36 famílias da categoria, na ordem do catálogo', () => {
    const familiares = filtrarItensDaPaleta(itens, 'luminaria', '');
    expect(familiares).toHaveLength(36);
    expect(familiares.map((i) => i.familia.id)).toEqual([...IDS_LUMINARIA]);
    expect(familiares.every((i) => i.doProjeto === false)).toBe(true);
  });

  it('a busca encontra as luminárias pelo nome (sem acento e sem caixa)', () => {
    const ids = (busca: string): string[] => filtrarItensDaPaleta(itens, 'luminaria', busca).map((i) => i.familia.id);
    expect(ids('led')).toEqual(['fam_luz_painel_led', 'fam_luz_fita_led', 'fam_luminaria_painel_led_quadrado', 'fam_luminaria_painel_led_retangular', 'fam_luminaria_linear', 'fam_luminaria_painel_led_redondo', 'fam_luminaria_refletor_led_externo', 'fam_luminaria_fita_led_perfil']);
    expect(ids('LUSTRE')).toEqual(['fam_luz_lustre']);
    expect(ids('pendente')).toEqual(['fam_luz_pendente', 'fam_luminaria_pendente', 'fam_luminaria_pendente_cupula']);
    expect(ids('arandela')).toEqual(['fam_luz_arandela', 'fam_luminaria_arandela', 'fam_luminaria_arandela_externa']);
    expect(ids('piso')).toEqual(['fam_luz_piso', 'fam_luminaria_poste_jardim', 'fam_luminaria_balizador_piso']);
  });

  it('cada família tem miniatura com as peças da família (contagem literal)', () => {
    const esperado: Record<string, number> = {
      fam_luz_spot_embutir: 3, // lente difusora (07/12)
      fam_luz_plafon: 2,
      fam_luz_pendente: 5,
      fam_luz_arandela: 5, // placa, braço, tampas e difusor (ficha elet-fix-arandela-forma)
      fam_luz_piso: 3,
      fam_luz_painel_led: 2,
      fam_luz_fita_led: 1,
      fam_luz_lustre: 15,
      fam_luminaria_plafon_redondo: 1,
      fam_luminaria_painel_led_quadrado: 1,
      fam_luminaria_painel_led_retangular: 1,
      fam_luminaria_spot_embutido: 1,
      fam_luminaria_pendente: 1,
      fam_luminaria_arandela: 1,
      fam_luminaria_linear: 1,
      fam_luminaria_plafon_quadrado: 1,
      fam_luminaria_painel_led_redondo: 1,
      fam_luminaria_spot_sobrepor: 1,
      fam_luminaria_spot_trilho: 1,
      fam_luminaria_calha_t8: 1,
      fam_luminaria_forro_modular: 1,
      fam_luminaria_refletor_led_externo: 1,
      fam_luminaria_fita_led_perfil: 1,
      fam_luminaria_pendente_cupula: 1,
      fam_luminaria_poste_jardim: 1,
      fam_luminaria_balizador_piso: 1,
      fam_luminaria_plafon_embutir: 1,
      fam_luminaria_arandela_externa: 1,
      fam_luminaria_emergencia_embutir: 1,
      fam_luminaria_ventilador_teto: 1,
      fam_luminaria_trilho_eletrificado: 1,
      fam_luminaria_ponto_luz_teto: 1,
      fam_ponto_luz_emergencia: 1,
      fam_refletor: 1,
      fam_lampada_sinalizacao: 1,
      fam_lampada: 1,
    };
    for (const item of filtrarItensDaPaleta(itens, 'luminaria', '')) {
      const mini = miniaturaDaFamilia(item.familia, 120, 64);
      expect(mini.retangulos.length, item.familia.id).toBe(esperado[item.familia.id]);
      expect(mini).toMatchObject({ largura: 120, altura: 64 });
      for (const r of mini.retangulos) {
        expect(Number.isFinite(r.x) && Number.isFinite(r.y), item.familia.id).toBe(true);
        expect(r.w, item.familia.id).toBeGreaterThanOrEqual(0);
        expect(r.h, item.familia.id).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
