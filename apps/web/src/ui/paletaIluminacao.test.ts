import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { filtrarItensDaPaleta, montarItensDaPaleta } from './paletaMoveis.ts';
import { miniaturaDaFamilia } from './familia/familiaMiniatura.ts';

/*
 * Ficha L4 (`LUMINARIA §4`): a categoria Iluminação aparece na paleta da Biblioteca com as OITO famílias padrão, com
 * miniatura e busca como as demais. Ids e contagens literais, na ordem dos arquivos da biblioteca (L3).
 */

const IDS_ILUMINACAO = [
  'fam_luz_spot_embutir',
  'fam_luz_plafon',
  'fam_luz_pendente',
  'fam_luz_arandela',
  'fam_luz_piso',
  'fam_luz_painel_led',
  'fam_luz_fita_led',
  'fam_luz_lustre',
] as const;

describe('categoria Iluminação na paleta da Biblioteca', () => {
  const itens = montarItensDaPaleta(createEmptyProject());

  it('lista exatamente as 8 famílias da categoria, na ordem do catálogo', () => {
    const familiares = filtrarItensDaPaleta(itens, 'iluminacao', '');
    expect(familiares).toHaveLength(8);
    expect(familiares.map((i) => i.familia.id)).toEqual([...IDS_ILUMINACAO]);
    expect(familiares.every((i) => i.doProjeto === false)).toBe(true);
  });

  it('a busca encontra as luminárias pelo nome (sem acento e sem caixa)', () => {
    const ids = (busca: string): string[] => filtrarItensDaPaleta(itens, 'iluminacao', busca).map((i) => i.familia.id);
    expect(ids('led')).toEqual(['fam_luz_painel_led', 'fam_luz_fita_led']);
    expect(ids('LUSTRE')).toEqual(['fam_luz_lustre']);
    expect(ids('pendente')).toEqual(['fam_luz_pendente']);
    expect(ids('arandela')).toEqual(['fam_luz_arandela']);
    expect(ids('piso')).toEqual(['fam_luz_piso']);
  });

  it('cada família tem miniatura com as peças da família (contagem literal)', () => {
    const esperado: Record<string, number> = {
      fam_luz_spot_embutir: 2,
      fam_luz_plafon: 2,
      fam_luz_pendente: 5,
      fam_luz_arandela: 2,
      fam_luz_piso: 3,
      fam_luz_painel_led: 2,
      fam_luz_fita_led: 1,
      fam_luz_lustre: 15,
    };
    for (const item of filtrarItensDaPaleta(itens, 'iluminacao', '')) {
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
