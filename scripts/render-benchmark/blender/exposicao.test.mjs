// Testes do alinhamento de exposição por um único fator global (W23a).
//
// Literais de sRGB: 0,25 linear = 137 (0x89), 0,50 linear = 188 (0xBC) — os mesmos do
// CONTRATO-CENA §2.4 e do teste da bancada do ConstructCraft. O fator esperado entre as duas
// imagens constantes é ≈ 2 (0,5029 / 0,2502); a aplicação devolve a imagem "nossa".

import assert from 'node:assert/strict';
import test from 'node:test';

import { aplicarFator, fatorDeExposicao, linearParaSrgb } from './exposicao.mjs';

function imagem(valor, { width = 4, height = 4, pixels = null } = {}) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const cor = pixels?.[i] ?? [valor, valor, valor];
    data[i * 4] = cor[0];
    data[i * 4 + 1] = cor[1];
    data[i * 4 + 2] = cor[2];
    data[i * 4 + 3] = 200;
  }
  return { width, height, data };
}

test('OETF: literais 0,25 -> 137 e 0,50 -> 188 em 8 bits', () => {
  assert.equal(Math.round(linearParaSrgb(0.25) * 255), 137);
  assert.equal(Math.round(linearParaSrgb(0.5) * 255), 188);
  assert.equal(linearParaSrgb(0), 0);
  assert.equal(linearParaSrgb(1), 1);
});

test('duas imagens constantes: fator ≈ 2 e razão mediana igual ao fator', () => {
  const nossa = imagem(188);
  const cycles = imagem(137);
  const ajuste = fatorDeExposicao(nossa, cycles);
  assert.equal(ajuste.pixelsUsados, 16);
  assert.ok(Math.abs(ajuste.fator - 2) < 0.02, `fator ${ajuste.fator}`);
  assert.ok(Math.abs(ajuste.razaoMediana - ajuste.fator) < 1e-12);
  assert.deepEqual(ajuste.avisos, []);
});

test('aplicar o fator leva o Cycles de 137 para 188 e preserva o alfa', () => {
  const nossa = imagem(188);
  const cycles = imagem(137);
  const { fator } = fatorDeExposicao(nossa, cycles);
  const ajustada = aplicarFator(cycles, fator);
  for (let i = 0; i < 16; i++) {
    assert.deepEqual([...ajustada.data.slice(i * 4, i * 4 + 4)], [188, 188, 188, 200]);
  }
});

test('pixel recortado é ignorado na conta', () => {
  const nossaPixels = Array.from({ length: 36 }, () => [188, 188, 188]);
  const cyclesPixels = Array.from({ length: 36 }, () => [137, 137, 137]);
  cyclesPixels[35] = [255, 255, 255];
  const nossa = imagem(188, { width: 6, height: 6, pixels: nossaPixels });
  const cycles = imagem(137, { width: 6, height: 6, pixels: cyclesPixels });
  const ajuste = fatorDeExposicao(nossa, cycles);
  assert.equal(ajuste.pixelsUsados, 35);
  assert.ok(Math.abs(ajuste.fator - 2) < 0.02);
});

test('imagens pretas ou sem pixels úteis: fator 1 e aviso', () => {
  const ajuste = fatorDeExposicao(imagem(0), imagem(0));
  assert.equal(ajuste.fator, 1);
  assert.equal(ajuste.pixelsUsados, 0);
  assert.equal(ajuste.avisos.length, 1);
  assert.match(ajuste.avisos[0], /fator 1 aplicado/);
});

test('tamanhos diferentes e fator inválido falham', () => {
  assert.throws(() => fatorDeExposicao(imagem(188, { width: 2 }), imagem(137, { width: 3 })), /tamanhos diferentes/);
  assert.throws(() => aplicarFator(imagem(137), 0), /fator inválido/);
  assert.throws(() => aplicarFator(imagem(137), Number.NaN), /fator inválido/);
});
