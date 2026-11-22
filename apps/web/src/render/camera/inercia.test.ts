/**
 * Inércia da câmera (F2.9; `UI §6.1/§6.2`): amortecimento exponencial exato, independência do
 * frame rate e `tauMs = 0` desligando a inércia.
 */

import { describe, expect, it } from 'vitest';
import { inerciaParada, passoInercia, TAU_INERCIA_MS, velocidadeInercia, type EstadoInercia } from './inercia.ts';
import { comprimento, vec3 } from './orbit.ts';

const estado = (vz: number): EstadoInercia => ({ velocidade: vec3(0, 0, vz), deslocamento: vec3() });

describe('passoInercia', () => {
  it('v0 = 10 m/s, τ = 0,1 s, dt = 0,1 s: v = 3,6788 e Δ = 0,6321 m', () => {
    const passo = passoInercia(estado(10), vec3(), 0.1, 100);
    expect(passo.velocidade.z).toBeCloseTo(3.6788, 4);
    expect(passo.deslocamento.z).toBeCloseTo(0.6321, 4);
    expect(passo.velocidade.x).toBe(0);
  });

  it('dois passos de 0,05 s dão o mesmo que um de 0,1 s (±1e-9)', () => {
    const um = passoInercia(estado(10), vec3(), 0.1, 100);
    const meio = passoInercia(estado(10), vec3(), 0.05, 100);
    const dois = passoInercia(meio, vec3(), 0.05, 100);
    expect(dois.velocidade.z).toBeCloseTo(um.velocidade.z, 9);
    expect(meio.deslocamento.z + dois.deslocamento.z).toBeCloseTo(um.deslocamento.z, 9);
  });

  it('30 Hz e 144 Hz percorrem a mesma distância no mesmo tempo (< 1 %)', () => {
    const percorrer = (hz: number): { distancia: number; velocidade: number } => {
      let atual = estado(10);
      let distancia = 0;
      for (let i = 0; i < hz; i += 1) {
        atual = passoInercia(atual, vec3(), 1 / hz, 120);
        distancia += atual.deslocamento.z;
      }
      return { distancia, velocidade: atual.velocidade.z };
    };
    const a30 = percorrer(30);
    const a144 = percorrer(144);
    expect(Math.abs(a30.distancia - a144.distancia) / a30.distancia).toBeLessThan(0.01);
    expect(Math.abs(a30.velocidade - a144.velocidade) / a30.velocidade).toBeLessThan(0.01);
    // v0·τ = 10·0,12 = 1,2 m em 1 s: 1,1997 m (literal).
    expect(a30.distancia).toBeCloseTo(1.1997, 4);
  });

  it('impulso entra na velocidade inicial; tauMs = 0 para na hora', () => {
    const comImpulso = passoInercia(estado(0), vec3(0, 0, 5), 0.1, 100);
    expect(comImpulso.velocidade.z).toBeCloseTo(1.8394, 4);
    const semInercia = passoInercia(estado(10), vec3(), 0.1, 0);
    expect(semInercia.velocidade).toEqual(vec3());
    expect(semInercia.deslocamento).toEqual(vec3());
  });

  it('é determinístico e dt = 0 não move', () => {
    const parado = passoInercia(estado(10), vec3(), 0, 120);
    expect(parado.velocidade.z).toBe(10);
    expect(comprimento(parado.deslocamento)).toBe(0);
    const a = passoInercia(estado(7), vec3(), 1 / 60, 120);
    const b = passoInercia(estado(7), vec3(), 1 / 60, 120);
    const c = passoInercia(estado(7), vec3(), 1 / 60, 120);
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(TAU_INERCIA_MS).toBe(120);
    expect(velocidadeInercia(inerciaParada())).toBe(0);
  });
});
