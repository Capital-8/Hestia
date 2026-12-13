import { describe, expect, it } from 'vitest';
import { FAMILIA_GERADOR_CORTINA } from './geradoresCortina.ts';
import { familiaDaBiblioteca } from './index.ts';
import { validarFamilia } from '../validar.ts';
import { amplitudeDePrega } from '../tecido.ts';

describe('gerador de cortina', () => {
  it('valida sem erro, é hospedado em parede e está na biblioteca', () => {
    expect(validarFamilia(FAMILIA_GERADOR_CORTINA).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(FAMILIA_GERADOR_CORTINA.hospedagem).toBe('parede');
    expect(familiaDaBiblioteca('fam_gerador_cortina')?.id).toBe('fam_gerador_cortina');
  });
  it('tem as opções pedidas: tipo, folhas, suporte, barra, abertura e franzido', () => {
    const ids = FAMILIA_GERADOR_CORTINA.parametros.map((p) => p.id);
    for (const id of ['tipo', 'lados', 'suporte', 'barra', 'abertura', 'franzido', 'transp', 'acab']) expect(ids).toContain(id);
    expect(FAMILIA_GERADOR_CORTINA.parametros.find((p) => p.id === 'tipo')?.opcoes?.map((o) => o.valor)).toEqual(['voil', 'linho', 'blackout']);
    expect(FAMILIA_GERADOR_CORTINA.alcas?.[0]?.parametro).toBe('abertura');
  });
  it('amplitudeDePrega: pano constante, mais fechado ocupa mais largura e prega mais rasa', () => {
    expect(amplitudeDePrega(1760, 720, 10)).toBeLessThan(amplitudeDePrega(1760, 176, 10));
    expect(amplitudeDePrega(800, 800, 10)).toBe(0);
    expect(amplitudeDePrega(1760, 88, 10, 30)).toBe(30);
  });
});
