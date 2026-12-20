import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/*
 * Painel do quadro (ficha elet-quadro-visual2, Q10): o catálogo de módulos fica acima do separador vertical sticky da
 * paleta (`.lbl-split-wrap`, z-index 5), para o clique no centro do botão "DPS 1P" atingir o botão e não o separador.
 */

const css = readFileSync(new URL('./quadroPropriedades.css', import.meta.url), 'utf8');
const ribbon = readFileSync(new URL('../ribbon.css', import.meta.url), 'utf8');

function regra(texto: string, seletor: string): string {
  const inicio = texto.indexOf(`${seletor} {`);
  expect(inicio, seletor).toBeGreaterThanOrEqual(0);
  const fim = texto.indexOf('}', inicio);
  return texto.slice(inicio, fim);
}

describe('painel do quadro: catálogo acima do separador de coluna', () => {
  it('a regra do catálogo tem posicionamento e z-index maior que o do separador', () => {
    const catalogo = regra(css, '.qp-catalogo');
    expect(catalogo).toMatch(/position:\s*relative/);
    const zCatalogo = Number(/z-index:\s*(\d+)/.exec(catalogo)?.[1]);
    const zSeparador = Number(/z-index:\s*(\d+)/.exec(regra(ribbon, '.lbl-split-wrap'))?.[1]);
    expect(Number.isFinite(zCatalogo)).toBe(true);
    expect(Number.isFinite(zSeparador)).toBe(true);
    expect(zCatalogo).toBeGreaterThan(zSeparador);
  });
});
