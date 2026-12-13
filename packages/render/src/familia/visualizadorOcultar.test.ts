import { describe, expect, it } from 'vitest';
import { visivelComOcultas } from './visualizadorPecas.ts';

/*
 * Hide do editor de famílias no visualizador 3D: toda instância de um id oculto some, e o isolamento continua valendo.
 * A regra é pura (sem WebGL), para o teste provar a visibilidade sem montar a cena.
 */

describe('ocultar peças no visualizador', () => {
  const ocultas = new Set(['prat']);

  it('esconde todas as instâncias do id oculto e mantém as outras', () => {
    expect(visivelComOcultas(true, 'prat', null, ocultas)).toBe(false);
    expect(visivelComOcultas(true, 'porta', null, ocultas)).toBe(true);
  });

  it('o que já não era visível continua invisível', () => {
    expect(visivelComOcultas(false, 'porta', null, ocultas)).toBe(false);
  });

  it('isolamento e ocultação se somam', () => {
    expect(visivelComOcultas(true, 'prat', 'prat', ocultas)).toBe(false);
    expect(visivelComOcultas(true, 'porta', 'prat', ocultas)).toBe(false);
    expect(visivelComOcultas(true, 'porta', 'porta', ocultas)).toBe(true);
  });

  it('sem ocultas, é a mesma regra do isolamento', () => {
    const vazio = new Set<string>();
    expect(visivelComOcultas(true, 'porta', null, vazio)).toBe(true);
    expect(visivelComOcultas(true, 'porta', 'prat', vazio)).toBe(false);
  });
});
