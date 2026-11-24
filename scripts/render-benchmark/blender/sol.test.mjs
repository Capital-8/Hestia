// Testes da posição do sol da bancada do Blender (W23a).
//
// Os valores de referência são LITERAIS da especificação/painel (não saem do código testado):
// equinócio no Equador ao meio-dia solar ~90°, São Paulo no solstício de verão ~89,9° e no de
// inverno ~43,0° (mesmos literais de apps/web/src/ui/render/panel/sunPosition.test.ts), azimute
// horário a partir do norte (leste de manhã, oeste à tarde) e a rotação do Nishita = −azimute.
// Tolerância de 1,5° para os valores "≈"; as igualdades são exatas onde a conta é direta.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calcularSol,
  horaParaDecimal,
  normalizarAngulo,
  normalizarAtmosfera,
  posicaoDoSol,
} from './sol.mjs';

const TOLERANCIA = 1.5;

function pertoDe(valor, esperado, tolerancia = TOLERANCIA) {
  assert.ok(Math.abs(valor - esperado) <= tolerancia, `${valor} não está a ${tolerancia}° de ${esperado}`);
}

const ATMOSFERA_EQUADOR = {
  timeOfDay: 12,
  date: '2026-03-20',
  timeZone: 0,
  latitude: 0,
  longitude: 0,
  trueNorthOffset: 0,
  sun: { intensity: 1 },
};

test('equinócio no Equador ao meio-dia solar: elevação ≈ 90°', () => {
  const posicao = posicaoDoSol(0, 0, '2026-03-20', 12, 0);
  pertoDe(posicao.elevacaoGraus, 90);
});

test('São Paulo no solstício de verão (21/12) ao meio-dia: ≈ 89,9°', () => {
  pertoDe(posicaoDoSol(-23.55, -46.63, '2026-12-21', 12, -3).elevacaoGraus, 89.9);
});

test('São Paulo no solstício de inverno (21/06) ao meio-dia: ≈ 43,0°', () => {
  pertoDe(posicaoDoSol(-23.55, -46.63, '2026-06-21', 12, -3).elevacaoGraus, 43.0);
});

test('azimute horário a partir do norte: 9h ≈ 90° (leste) e 15h ≈ 270° (oeste)', () => {
  pertoDe(posicaoDoSol(0, 0, '2026-03-20', 9, 0).azimuteGraus, 90);
  pertoDe(posicaoDoSol(0, 0, '2026-03-20', 15, 0).azimuteGraus, 270);
});

test('antes do nascer a elevação é negativa', () => {
  assert.ok(posicaoDoSol(-23.55, -46.63, '2026-06-21', 4, -3).elevacaoGraus < 0);
});

test('data inválida não inventa sol: NaN no cálculo direto', () => {
  const posicao = posicaoDoSol(-23.55, -46.63, '2026-02-30', 12, -3);
  assert.equal(Number.isNaN(posicao.elevacaoGraus), true);
  assert.equal(Number.isNaN(posicao.azimuteGraus), true);
});

test('normalizarAtmosfera aceita { atmosphere } e materializa o sol', () => {
  const atmosfera = normalizarAtmosfera({ atmosphere: ATMOSFERA_EQUADOR });
  assert.deepEqual(atmosfera, {
    timeOfDay: 12,
    date: '2026-03-20',
    timeZone: 0,
    latitude: 0,
    longitude: 0,
    trueNorthOffset: 0,
    sunIntensity: 1,
    padroes: [],
  });
});

test('normalizarAtmosfera aceita o case.json (hour "15:00", lat/lon/tz) e herda o resto', () => {
  const atmosfera = normalizarAtmosfera({
    date: '2026-03-21',
    hour: '15:00',
    lat: -23.55,
    lon: -46.63,
    tz: -3,
    trueNorthDeg: 0,
  });
  assert.equal(atmosfera.timeOfDay, 15);
  assert.equal(atmosfera.latitude, -23.55);
  assert.equal(atmosfera.longitude, -46.63);
  assert.equal(atmosfera.timeZone, -3);
  assert.equal(atmosfera.sunIntensity, 1);
  assert.deepEqual(atmosfera.padroes, ['sun.intensity']);
});

test('case.json: sol no bloco sun, ignorando o atmosphere de metadados', () => {
  const atmosfera = normalizarAtmosfera({
    caseId: 'REF-praca-v1@1/S1-frontal/2026-03-21_15:00',
    atmosphere: { cloudDensity: 0, fogDensity: 0, autoExposure: false, exposureEv: 0, windStrength: 0 },
    sun: { date: '2026-03-21', hour: 15.0, lat: -23.55, lon: -46.63, tz: -3, trueNorthDeg: 0 },
  });
  assert.equal(atmosfera.timeOfDay, 15);
  assert.equal(atmosfera.date, '2026-03-21');
  assert.equal(atmosfera.timeZone, -3);
  assert.equal(atmosfera.latitude, -23.55);
  assert.equal(atmosfera.longitude, -46.63);
  assert.equal(atmosfera.trueNorthOffset, 0);
  assert.deepEqual(atmosfera.padroes, ['sun.intensity']);
});

test('data inexistente no settings falha com mensagem clara', () => {
  assert.throws(() => normalizarAtmosfera({ atmosphere: { ...ATMOSFERA_EQUADOR, date: '2026-02-30' } }), /data inválida/);
});

test('fora da faixa falha (hora 25, latitude 91, fuso 15, norte 181)', () => {
  assert.throws(() => normalizarAtmosfera({ atmosphere: { ...ATMOSFERA_EQUADOR, timeOfDay: 25 } }), /hora do dia/);
  assert.throws(() => normalizarAtmosfera({ atmosphere: { ...ATMOSFERA_EQUADOR, latitude: 91 } }), /latitude/);
  assert.throws(() => normalizarAtmosfera({ atmosphere: { ...ATMOSFERA_EQUADOR, timeZone: 15 } }), /fuso/);
  assert.throws(() => normalizarAtmosfera({ atmosphere: { ...ATMOSFERA_EQUADOR, trueNorthOffset: 181 } }), /norte verdadeiro/);
});

test('nível do mar ao meio-dia no Equador: azimute 180° e Nishita −180° (virou 180)', () => {
  const sol = calcularSol(normalizarAtmosfera({ atmosphere: ATMOSFERA_EQUADOR }));
  pertoDe(sol.elevacaoGraus, 90);
  assert.equal(Math.round(sol.azimuteProjetoGraus), 180);
  assert.equal(sol.rotacaoNishitaGraus, 180); // −180 normalizado para 180
  pertoDe(sol.direcao[1], -0.008, 0.01);
});

test('norte verdadeiro gira o azimute no mesmo sentido e inverte na rotação do Nishita', () => {
  const base = calcularSol(normalizarAtmosfera({ atmosphere: ATMOSFERA_EQUADOR }));
  const girado = calcularSol(normalizarAtmosfera({ atmosphere: { ...ATMOSFERA_EQUADOR, trueNorthOffset: 30 } }));
  pertoDe(girado.azimuteProjetoGraus, base.azimuteProjetoGraus + 30, 1e-9);
  assert.equal(Math.round(girado.rotacaoNishitaGraus), 150); // −210° normalizado para 150°
});

test('rotação do Nishita é o negativo do azimute (leste/oeste)', () => {
  assert.equal(normalizarAngulo(-90), -90);
  assert.equal(normalizarAngulo(-270), 90);
  const leste = calcularSol(
    normalizarAtmosfera({ atmosphere: { ...ATMOSFERA_EQUADOR, timeOfDay: 6, date: '2026-03-20' } }),
  );
  assert.equal(leste.rotacaoNishitaGraus, normalizarAngulo(-leste.azimuteProjetoGraus));
});

test('hora "15:00" == 15 e a posição é determinística', () => {
  assert.equal(horaParaDecimal('15:00'), 15);
  assert.equal(horaParaDecimal('15:30'), 15.5);
  assert.equal(horaParaDecimal(9.25), 9.25);
  assert.throws(() => horaParaDecimal('25:00'), /hora inválida/);
  assert.throws(() => horaParaDecimal(24.5), /hora inválida/);
  const a = posicaoDoSol(-23.55, -46.63, '2026-12-21', 12, -3);
  assert.deepEqual(posicaoDoSol(-23.55, -46.63, '2026-12-21', 12, -3), a);
  assert.deepEqual(posicaoDoSol(-23.55, -46.63, '2026-12-21', 12, -3), a);
});
