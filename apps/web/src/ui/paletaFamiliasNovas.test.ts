import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { filtrarItensDaPaleta, montarItensDaPaleta } from './paletaMoveis.ts';

/*
 * Famílias novas da Biblioteca na paleta: nenhuma aba de categoria fica vazia e a busca encontra as principais pelo nome.
 * Contagens literais (conferidas à mão contra os arquivos da biblioteca).
 */

describe('paleta com as famílias novas', () => {
  const itens = montarItensDaPaleta(createEmptyProject());

  it('cada categoria da paleta tem pelo menos 3 famílias', () => {
    for (const c of ['marcenaria', 'mobiliario', 'loucas', 'equipamento', 'generico'] as const) {
      expect(filtrarItensDaPaleta(itens, c, '').length, c).toBeGreaterThanOrEqual(3);
    }
  });

  it('contagem por categoria: equipamento 56, louças 39, genéricos 5', () => {
    // 43 equipamentos = 35 anteriores + 3 do preventivo 0.3.0 (abrigo de gás, ventilação, suporte) + 2 do plano de emergência
    // + depurador, secadora e condensadora; 48 com exaustor (parede e forro), purificador, filtro de barro e tanquinho;
    // 56 com coletor solar, placa fotovoltaica, 3 carros, moto, scooter e bicicleta.
    // 30 louças = 23 anteriores + cuba de apoio + papeleira + 5 metais avulsos (torneiras, misturadores e ducha higiênica); 39 com 4 barras de apoio,
    // 2 cabides, saboneteira, dispensador e varal sanfonado.
    expect(filtrarItensDaPaleta(itens, 'equipamento', '')).toHaveLength(56);
    expect(filtrarItensDaPaleta(itens, 'loucas', '')).toHaveLength(39);
    expect(filtrarItensDaPaleta(itens, 'generico', '')).toHaveLength(5);
  });

  it('busca por nome encontra mesa redonda, geladeira, box e cuba', () => {
    const ids = (b: string): string[] => filtrarItensDaPaleta(itens, 'todas', b).map((i) => i.familia.id);
    expect(ids('redonda')).toContain('fam_mesa_jantar_redonda');
    expect(ids('geladeira')).toContain('fam_geladeira');
    expect(ids('box')).toEqual(expect.arrayContaining(['fam_box_reto', 'fam_box_canto']));
    expect(ids('cuba')).toContain('fam_cuba_inox');
  });
});
