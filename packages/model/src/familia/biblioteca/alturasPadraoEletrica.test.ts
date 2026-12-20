import { describe, expect, it } from 'vitest';
import { ALTURAS_PADRAO_ELETRICA } from './alturasPadraoEletrica.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Tabela única de alturas padrão elétricas e famílias que a consomem. Os números de referência são literais escritos à mão;
 * a base é `hInst` (piso → fundo). Valores típicos de mercado (conferir).
 */

function familia(id: string) {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

function hInstPadrao(f: ReturnType<typeof familia>): number | undefined {
  const p = f.parametros.find((x) => x.id === 'hInst');
  return typeof p?.padrao === 'number' ? p.padrao : undefined;
}

describe('alturas padrão elétricas: tabela única', () => {
  it('a tabela traz os valores literais de referência', () => {
    expect(ALTURAS_PADRAO_ELETRICA).toEqual({
      baixa: 300,
      media: 1100,
      alta: 2000,
      interruptor: 1100,
      sensorPresenca: 2200,
      tomadaArCondicionado: 2200,
      tomadaForno: 1100,
    });
  });

  it('interruptor simples (1, 2 e 3 teclas), paralelo/intermediário, dimerizador e bipolar usam 1,10 m', () => {
    const simples = familia('fam_interruptor_simples');
    expect(hInstPadrao(simples)).toBe(1100);
    for (const t of simples.tipos) expect(t.valores['hInst'], `simples/${t.id}`).toBe(1100);
    expect(simples.tipos.map((t) => t.id)).toEqual(['simples', 'duplo', 'triplo']);

    const paralelo = familia('fam_interruptor_paralelo');
    expect(hInstPadrao(paralelo)).toBe(1100);
    for (const t of paralelo.tipos) expect(t.valores['hInst'], `paralelo/${t.id}`).toBe(1100);
    expect(paralelo.tipos.map((t) => t.id)).toEqual(['paralelo', 'intermediario']);

    const dimmer = familia('fam_interruptor_dimmer');
    expect(hInstPadrao(dimmer)).toBe(1100);
    expect(dimmer.tipos.find((t) => t.id === dimmer.tipoPadrao)?.valores['hInst']).toBe(1100);

    const bipolar = familia('fam_interruptor_bipolar');
    expect(hInstPadrao(bipolar)).toBe(1100);
    expect(bipolar.tipos.find((t) => t.id === bipolar.tipoPadrao)?.valores['hInst']).toBe(1100);

    const tomada = familia('fam_interruptor_tomada');
    expect(hInstPadrao(tomada)).toBe(1100);
    for (const t of tomada.tipos) expect(t.valores['hInst']).toBe(1100);

    expect(familia('fam_caixa_4x4').tipos[0]!.valores['hInst']).toBe(1100);
  });

  it('tomadas e pontos de parede seguem a mesma tabela por altura', () => {
    const tomada = familia('fam_tomada_2p_t');
    expect(hInstPadrao(tomada)).toBe(300);
    for (const t of tomada.tipos) expect(t.valores['hInst']).toBe(300);

    const dupla = familia('fam_tomada_dupla');
    expect(hInstPadrao(dupla)).toBe(300);
    for (const t of dupla.tipos) expect(t.valores['hInst']).toBe(300);

    const especifica = familia('fam_tomada_especifica');
    expect(hInstPadrao(especifica)).toBe(300);
    expect(especifica.tipos.find((t) => t.id === 'tue_127')?.valores['hInst']).toBe(300);
    expect(especifica.tipos.find((t) => t.id === 'tue_220')?.valores['hInst']).toBe(300);
    expect(especifica.tipos.find((t) => t.id === 'ar_condicionado')?.valores['hInst']).toBe(2200);
    expect(especifica.tipos.find((t) => t.id === 'forno')?.valores['hInst']).toBe(1100);

    for (const id of ['fam_tomada_tv', 'fam_tomada_dados', 'fam_tomada_telefone', 'fam_tomada_cabo', 'fam_tomada_cego']) {
      const f = familia(id);
      expect(hInstPadrao(f), id).toBe(300);
      expect(f.tipos.map((t) => t.valores['hInst']), id).toEqual([300, 1100, 2000]);
    }
    expect(hInstPadrao(familia('fam_placa_modular'))).toBe(300);
    expect(familia('fam_placa_modular').tipos.find((t) => t.id === 'm1')?.valores['hInst']).toBe(300);
  });

  it('arandela de parede mantém a altura de instalação padrão em 1,90 m', () => {
    const arandela = familia('fam_luminaria_arandela');
    expect(hInstPadrao(arandela)).toBe(1900);
    for (const t of arandela.tipos) expect(t.valores['hInst']).toBe(1900);
  });
});
