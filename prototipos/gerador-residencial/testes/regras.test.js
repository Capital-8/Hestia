import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { carregarRegras } from '../src/regras.js';

const json = JSON.parse(readFileSync(new URL('../dados/regras.br-generico.json', import.meta.url), 'utf8'));

test('carrega e consulta regras', () => {
  const r = carregarRegras(json);
  assert.equal(r.valor('porta.largura_min'), 0.8);
  assert.equal(r.dura('porta.largura_min'), true);
  assert.throws(() => r.valor('nao.existe'));
});

test('sobrescrita muda o valor e id inexistente falha', () => {
  const r = carregarRegras(json, { 'porta.largura_min': 0.9 });
  assert.equal(r.valor('porta.largura_min'), 0.9);
  assert.throws(() => carregarRegras(json, { 'x.y': 1 }));
});
