// Testes da ferramenta de comparação de imagens do render (W1-B): métricas, PNG, CLI e
// relatório. Valores de referência LITERAIS (calculados à mão ou da spec citada na ficha),
// nunca calculados pelo código testado.
//
// Rodar: node --test tests/render/compare/render-compare.test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import test from 'node:test';

import { crc32, decodePng, encodePng } from '../../../scripts/render-compare/png.mjs';
import {
  bhattacharyya,
  deltaE2000,
  deltaEMap,
  deltaEStats,
  histogramLog2,
  percentileStops,
  rgbToLab,
  ssimY,
} from '../../../scripts/render-compare/metrics.mjs';
import { montarRelatorio, pintarHeatmap, pioresJanelas } from '../../../scripts/render-compare/report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '../../../scripts/render-compare/cli.mjs');

function imagem(larg, alt, fn) {
  const data = new Uint8Array(larg * alt * 4);
  for (let y = 0; y < alt; y++) {
    for (let x = 0; x < larg; x++) {
      const [r, g, b, al = 255] = fn(x, y);
      const o = (y * larg + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = al;
    }
  }
  return { width: larg, height: alt, data };
}

const solida = (larg, alt, rgb) => imagem(larg, alt, () => rgb);

// ---------------------------------------------------------------------------
// 1. ΔE2000 — dados de Sharma, Wu e Dalal (2005), entradas em Lab.
// ---------------------------------------------------------------------------

test('deltaE2000 reproduz os valores de Sharma et al. 2005', () => {
  const casos = [
    { lab1: [50.0, 2.6772, -79.7751], lab2: [50.0, 0.0, -82.7485], esperado: 2.0425 },
    { lab1: [50.0, 3.1571, -77.2803], lab2: [50.0, 0.0, -82.7485], esperado: 2.8615 },
    { lab1: [50.0, 2.8361, -74.02], lab2: [50.0, 0.0, -82.7485], esperado: 3.4412 },
  ];
  for (const caso of casos) {
    const dE = deltaE2000(caso.lab1, caso.lab2);
    assert.ok(
      Math.abs(dE - caso.esperado) <= 0.0001,
      `esperado ${caso.esperado} ±0,0001, veio ${dE}`,
    );
  }
});

// ---------------------------------------------------------------------------
// 2. sRGB -> Lab nos extremos.
// ---------------------------------------------------------------------------

test('rgbToLab: branco L = 100 e preto L = 0', () => {
  const [Lbranco, abranco, bbranco] = rgbToLab(255, 255, 255);
  assert.ok(Math.abs(Lbranco - 100) <= 0.01, `L do branco = ${Lbranco}`);
  assert.ok(Math.abs(abranco) < 0.02, `a do branco = ${abranco}`);
  assert.ok(Math.abs(bbranco) < 0.02, `b do branco = ${bbranco}`);

  const [Lpreto] = rgbToLab(0, 0, 0);
  assert.ok(Math.abs(Lpreto - 0) <= 0.001, `L do preto = ${Lpreto}`);
});

// ---------------------------------------------------------------------------
// 3. SSIM do canal Y.
// ---------------------------------------------------------------------------

test('ssimY: idênticas dão 1 e preto x branco dá C1/(1+C1)', () => {
  const gradiente = imagem(16, 16, (x, y) => [x * 16, y * 16, (x + y) * 8]);
  const copia = imagem(16, 16, (x, y) => [x * 16, y * 16, (x + y) * 8]);
  const igual = ssimY(gradiente, copia);
  assert.ok(Math.abs(igual - 1) <= 1e-9, `ssimY idêntico = ${igual}`);

  // C1 = (K1·L)² = (0,01·1)² = 1e-4 -> (2·0·1 + C1)(0 + C2) / (0 + 1 + C1)(0 + C2) = C1/(1+C1).
  const preto = solida(16, 16, [0, 0, 0]);
  const branco = solida(16, 16, [255, 255, 255]);
  const esperado = 0.000099990001; // = 1e-4 / 1,0001
  const obtido = ssimY(preto, branco);
  assert.ok(Math.abs(obtido - esperado) <= 1e-9, `esperado ${esperado}, veio ${obtido}`);
});

// Par 20×20 com estrutura (fórmula fixa); referências em Python independente (indep.py/formula.py).
function paresComEstrutura() {
  const A = (x, y, c) => (x * 37 + y * 91 + c * 53) % 256;
  const B = (x, y, c) => (x >= 4 && x < 10 && y >= 4 && y < 10 ? (A(x, y, c) + 37) % 256 : A(x, y, c));
  return {
    a: imagem(20, 20, (x, y) => [A(x, y, 0), A(x, y, 1), A(x, y, 2)]),
    b: imagem(20, 20, (x, y) => [B(x, y, 0), B(x, y, 1), B(x, y, 2)]),
  };
}

test('ssimY contra referência independente: janela 11×11 gaussiana, 100 janelas inteiras', () => {
  const { a, b } = paresComEstrutura();
  const s = ssimY(a, b);
  // Python (kernel 2D explícito, σ = 1,5, pesos somando 1): 0,8589602065590722.
  assert.ok(Math.abs(s - 0.8589602065590722) <= 1e-9, `ssimY = ${s}`);
});

// ---------------------------------------------------------------------------
// 4. Estatísticas do mapa de ΔE2000.
// ---------------------------------------------------------------------------

test('deltaEStats: idênticas dão zeros e branco x preto dá média 100', () => {
  const a = imagem(32, 32, (x, y) => [(x * 8) % 256, (y * 8) % 256, 128]);
  const igual = deltaEStats(a, imagem(32, 32, (x, y) => [(x * 8) % 256, (y * 8) % 256, 128]));
  assert.equal(igual.mean, 0);
  assert.equal(igual.p95, 0);
  assert.equal(igual.max, 0);

  const branco = solida(16, 16, [255, 255, 255]);
  const preto = solida(16, 16, [0, 0, 0]);
  const est = deltaEStats(branco, preto);
  // ΔE2000 de L = 100 para L = 0 sem cromatismo vale exatamente |ΔL| = 100.
  assert.ok(Math.abs(est.mean - 100) <= 0.01, `mean = ${est.mean}`);
  assert.ok(Math.abs(est.max - 100) <= 0.01, `max = ${est.max}`);
});

test('deltaEStats no par com estrutura bate com a referência Python (400 pixels)', () => {
  const { a, b } = paresComEstrutura();
  const est = deltaEStats(a, b);
  // Python (ΔE2000 de Sharma, P95 nearest-rank = posição 380 de 400).
  assert.ok(Math.abs(est.mean - 2.9848419906676247) <= 1e-4, `mean = ${est.mean}`);
  assert.ok(Math.abs(est.p95 - 12.84851050663105) <= 1e-4, `p95 = ${est.p95}`);
  assert.ok(Math.abs(est.max - 79.92765401057625) <= 1e-4, `max = ${est.max}`);
});

// Valores de ΔE2000 de borda (C = 0, wrap de matiz) com referência Python independente.
test('deltaE2000 de borda: C = 0 nos dois lados, wrap de matiz e C = 0 num lado', () => {
  const casos = [
    { l1: [50, 0, 0], l2: [50, 0, 0], esperado: 0 },
    { l1: [50, 0, 0], l2: [60, 5, 0], esperado: 11.43957 },
    { l1: [50, 10, 1], l2: [50, -10, -1], esperado: 26.137316 },
    { l1: [30, 20, -40], l2: [35, -25, 30], esperado: 46.178146 },
    { l1: [70, -5, 60], l2: [71, 5, 58], esperado: 6.532594 },
  ];
  for (const c of casos) {
    const dE = deltaE2000(c.l1, c.l2);
    assert.ok(Math.abs(dE - c.esperado) <= 1e-5, `esperado ${c.esperado}, veio ${dE}`);
  }
});

// ---------------------------------------------------------------------------
// 5. Histograma log2 da luminância linear e Bhattacharyya.
// ---------------------------------------------------------------------------

test('histogramLog2: cinza 128 cai inteiro na caixa 39 de 64', () => {
  const cinza = solida(8, 8, [128, 128, 128]);
  const h = histogramLog2(cinza);
  assert.equal(h.length, 64);

  let soma = 0;
  for (let i = 0; i < h.length; i++) soma += h[i];
  assert.ok(Math.abs(soma - 1) <= 1e-12, `soma = ${soma}`);

  // sRGB 128 -> linear 0,21586 -> log2 ≈ -2,2118 -> (-2,2118 + 12) / 16 × 64 ≈ 39,15 -> caixa 39.
  // 64 pixels na mesma caixa, normalizados: 64/64 = 1 em 39 e 0 nas demais.
  for (let i = 0; i < h.length; i++) {
    assert.equal(h[i], i === 39 ? 1 : 0, `caixa ${i} = ${h[i]}`);
  }

  assert.ok(Math.abs(bhattacharyya(h, h) - 1) <= 1e-12, 'bhattacharyya(h, h) = 1');
  // Branco: log2(1) = 0 -> (0 + 12) / 16 × 64 = 48; caixas 39 e 48 são disjuntas.
  const branco = histogramLog2(solida(8, 8, [255, 255, 255]));
  assert.equal(bhattacharyya(h, branco), 0);
});

// ---------------------------------------------------------------------------
// 6. PNG: round-trip por filtro, filtro de linha conferido e recusa de lixo.
// ---------------------------------------------------------------------------

// Linha 0: [10, 200, 30, 255, 40, 50, 60, 255, 0,0,0,255, 128,128,128,255, 7, 9, 11, 255]
// Linha 1: [11, 190, 40, 255, 45, 55, 65, 255, 5,5,5,255, 130,120,110,255, 9, 9,  9, 255]
const IMG5X4 = (() => {
  const data = new Uint8Array(5 * 4 * 4);
  const linhas = [
    [10, 200, 30, 255, 40, 50, 60, 255, 0, 0, 0, 255, 128, 128, 128, 255, 7, 9, 11, 255],
    [11, 190, 40, 255, 45, 55, 65, 255, 5, 5, 5, 255, 130, 120, 110, 255, 9, 9, 9, 255],
    [255, 0, 128, 255, 128, 255, 0, 255, 64, 128, 192, 255, 3, 2, 1, 255, 250, 10, 128, 255],
    [0, 0, 0, 255, 255, 255, 255, 255, 17, 34, 51, 255, 200, 100, 50, 255, 90, 80, 70, 255],
  ];
  for (let y = 0; y < 4; y++) data.set(linhas[y], y * 20);
  return { width: 5, height: 4, data };
})();

// Lê as linhas já filtradas de um PNG que a própria ferramenta codificou (independe do
// decodePng): chunks -> inflate -> [tipoDeFiltro, bytes filtrados...].
function linhasFiltradas(png) {
  let pos = 8;
  const idats = [];
  while (pos + 12 <= png.length) {
    const comprimento = png.readUInt32BE(pos);
    const tipo = png.toString('latin1', pos + 4, pos + 8);
    if (tipo === 'IDAT') idats.push(png.subarray(pos + 8, pos + 8 + comprimento));
    if (tipo === 'IEND') break;
    pos += 12 + comprimento;
  }
  const bruto = zlib.inflateSync(Buffer.concat(idats));
  const stride = 5 * 4;
  const linhas = [];
  for (let y = 0; y < 4; y++) linhas.push(bruto.subarray(y * (stride + 1), (y + 1) * (stride + 1)));
  return linhas;
}

test('PNG: encode/decode preserva os bytes nos filtros 0–4 e confere CRC', () => {
  // CRC-32 do texto "123456789" (valor de verificação padrão do ISO 3309).
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.from('IEND')), 0xae426082);

  for (const filtro of [0, 1, 2, 3, 4]) {
    const png = encodePng(IMG5X4, { filter: filtro });
    const voltou = decodePng(png);
    assert.equal(voltou.width, 5);
    assert.equal(voltou.height, 4);
    assert.deepEqual(Array.from(voltou.data), Array.from(IMG5X4.data), `filtro ${filtro}`);
    for (const linha of linhasFiltradas(png)) assert.equal(linha[0], filtro, 'filtro aplicado a todas as linhas');
  }

  // Numa linha com "left" fora da borda, Paeth e Average divergem:
  //   Average: 11 - ⌊(0 + 10)/2⌋ = 11 - 5  = 6
  //   Paeth:   11 - Paeth(0, 10, 0) = 11 - 10 = 1   (preditor escolhe "up")
  const comAverage = linhasFiltradas(encodePng(IMG5X4, { filter: 3 }))[1];
  const comPaeth = linhasFiltradas(encodePng(IMG5X4, { filter: 4 }))[1];
  assert.equal(comAverage[1], 6);
  assert.equal(comPaeth[1], 1);
  assert.notEqual(comAverage[1], comPaeth[1]);
});

test('PNG: assinatura errada lança erro com o motivo', () => {
  const png = encodePng(IMG5X4, { filter: 0 });
  const lixo = Buffer.from(png);
  lixo[0] = 0x00;
  assert.throws(() => decodePng(lixo), /assinatura inválida/);
  assert.throws(() => decodePng(Buffer.from('isto não é um PNG')), /assinatura inválida/);
});

// Reconstrói o arquivo a partir dos chunks (mesmo formato do encoder) para injetar
// os casos que o decode tem de recusar ou tolerar.
function chunks(png) {
  const lista = [];
  let pos = 8;
  while (pos + 12 <= png.length) {
    const comprimento = png.readUInt32BE(pos);
    const tipo = png.toString('latin1', pos + 4, pos + 8);
    lista.push({ tipo, dados: Buffer.from(png.subarray(pos + 8, pos + 8 + comprimento)) });
    pos += 12 + comprimento;
    if (tipo === 'IEND') break;
  }
  return lista;
}

function montarPng(lista) {
  const ASSINATURA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const partes = [ASSINATURA_PNG];
  for (const c of lista) {
    const buf = Buffer.alloc(12 + c.dados.length);
    buf.writeUInt32BE(c.dados.length, 0);
    buf.write(c.tipo, 4, 'latin1');
    c.dados.copy(buf, 8);
    buf.writeUInt32BE(crc32(buf.subarray(4, 8 + c.dados.length)), 8 + c.dados.length);
    partes.push(buf);
  }
  return Buffer.concat(partes);
}

test('PNG: vários chunks IDAT decodificam igual e tipo/bit-depth não suportado recusa', () => {
  const base = chunks(encodePng(IMG5X4, { filter: 2 }));
  const idat = base.find((c) => c.tipo === 'IDAT');

  // IDAT partido no meio: o decode tem de concatenar todos antes de inflar.
  const metade = Math.floor(idat.dados.length / 2);
  const partido = base.flatMap((c) =>
    c.tipo === 'IDAT'
      ? [
          { tipo: 'IDAT', dados: c.dados.subarray(0, metade) },
          { tipo: 'IDAT', dados: c.dados.subarray(metade) },
        ]
      : [c],
  );
  assert.equal(partido.filter((c) => c.tipo === 'IDAT').length, 2);
  assert.deepEqual(Array.from(decodePng(montarPng(partido)).data), Array.from(IMG5X4.data));

  // bit depth 4 (CRC recalculado): fora do suportado, tem de lançar com o motivo.
  const profundidade4 = base.map((c) => {
    if (c.tipo !== 'IHDR') return c;
    const dados = Buffer.from(c.dados);
    dados[8] = 4;
    return { tipo: 'IHDR', dados };
  });
  assert.throws(() => decodePng(montarPng(profundidade4)), /bit depth 4 não suportado \(somente 8\)/);

  // Cor tipo 3 (paleta): idem.
  const paleta = base.map((c) => {
    if (c.tipo !== 'IHDR') return c;
    const dados = Buffer.from(c.dados);
    dados[9] = 3;
    return { tipo: 'IHDR', dados };
  });
  assert.throws(() => decodePng(montarPng(paleta)), /tipo de cor 3 não suportado/);

  // Entrelaçamento (Adam7): idem.
  const entrelacado = base.map((c) => {
    if (c.tipo !== 'IHDR') return c;
    const dados = Buffer.from(c.dados);
    dados[12] = 1;
    return { tipo: 'IHDR', dados };
  });
  assert.throws(() => decodePng(montarPng(entrelacado)), /entrelaçamento 1 não suportado/);

  // CRC do IDAT alterado com o dado intacto: o decode conferiu e reprova.
  const integro = montarPng(base);
  let pos = 8;
  let crcIdat = -1;
  while (pos + 12 <= integro.length) {
    const comprimento = integro.readUInt32BE(pos);
    const tipo = integro.toString('latin1', pos + 4, pos + 8);
    if (tipo === 'IDAT') {
      crcIdat = pos + 8 + comprimento;
      break;
    }
    pos += 12 + comprimento;
  }
  assert.ok(crcIdat >= 0, 'achou o CRC do IDAT');
  const quebrado = Buffer.from(integro);
  quebrado[crcIdat] ^= 0xff;
  assert.throws(() => decodePng(quebrado), /CRC inválido no chunk IDAT/);
});

// Tipo 2 (RGB 8 bits), 3×5, linhas com os filtros 0..4. FILTRADO_RGB (bytes já filtrados,
// com o byte de filtro de cada linha) e ESPERADO_RGB foram gerados por escritor PNG
// independente em Python 3 (zlib + filtros da spec), não por este código.
const FILTRADO_RGB = [0, 0, 255, 0, 90, 195, 17, 180, 135, 34, 1, 40, 230, 130, 90, 196, 17, 90, 196, 17, 2, 40, 231, 130, 40, 231, 130, 40, 231, 130, 3, 80, 78, 132, 65, 214, 74, 193, 214, 74, 4, 40, 231, 130, 40, 231, 17, 40, 231, 17];
const ESPERADO_RGB = [0, 255, 0, 90, 195, 17, 180, 135, 34, 40, 230, 130, 130, 170, 147, 220, 110, 164, 80, 205, 4, 170, 145, 21, 4, 85, 38, 120, 180, 134, 210, 120, 151, 44, 60, 168, 160, 155, 8, 250, 95, 25, 84, 35, 42];

test('PNG tipo 2 (RGB) com os filtros 0–4 decodifica para os valores literais', () => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(3, 0);
  ihdr.writeUInt32BE(5, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const png = montarPng([
    { tipo: 'IHDR', dados: ihdr },
    { tipo: 'IDAT', dados: zlib.deflateSync(Buffer.from(FILTRADO_RGB)) },
    { tipo: 'IEND', dados: Buffer.alloc(0) },
  ]);
  const img = decodePng(png);
  assert.equal(img.width, 3);
  assert.equal(img.height, 5);
  const esperado = [];
  for (let i = 0; i < ESPERADO_RGB.length; i += 3) esperado.push(ESPERADO_RGB[i], ESPERADO_RGB[i + 1], ESPERADO_RGB[i + 2], 255);
  assert.deepEqual(Array.from(img.data), esperado);
});

test('PNG: Paeth com empate pb = pc < pa escolhe b (literal, decodificador e codificador)', () => {
  // RGBA 2×2. Linha 0 sem filtro: (10,0,0,255) (6,0,0,255). Linha 1 com Paeth (filtro 4).
  // Pixel (1,1), canal R: a = 12 (esquerda reconstruída), b = 6 (cima), c = 10 (diagonal).
  // p = 8; pa = |8−12| = 4; pb = |8−6| = 2; pc = |8−10| = 2 ⇒ pb ≤ pc ⇒ preditor = b = 6.
  // Filtrado 3 ⇒ reconstruído 3 + 6 = 9. Com c no lugar de b daria 13; com a daria 15.
  const raw = Buffer.from([0, 10, 0, 0, 255, 6, 0, 0, 255, 4, 2, 0, 0, 0, 3, 0, 0, 0]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = montarPng([
    { tipo: 'IHDR', dados: ihdr },
    { tipo: 'IDAT', dados: zlib.deflateSync(raw) },
    { tipo: 'IEND', dados: Buffer.alloc(0) },
  ]);
  const img = decodePng(png);
  assert.deepEqual(Array.from(img.data), [10, 0, 0, 255, 6, 0, 0, 255, 12, 0, 0, 255, 9, 0, 0, 255]);

  // Codificador com filtro 4: o byte filtrado do pixel (1,1) canal R na linha 1 é 9 − 6 = 3.
  const enc = chunks(encodePng(img, { filter: 4 })).find((c) => c.tipo === 'IDAT').dados;
  const bruto = zlib.inflateSync(enc);
  assert.equal(bruto[9 + 1 + 4], 3);
});

// ---------------------------------------------------------------------------
// 7. CLI: exit 0 com imagens idênticas e exit 2 com tamanhos diferentes.
// ---------------------------------------------------------------------------

function rodarCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 120_000 });
}

test('CLI: idênticas saem 0 com ssim 1 e deltaE.mean 0; tamanhos diferentes saem 2', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-render-compare-'));
  try {
    const a = path.join(dir, 'a.png');
    const igual = path.join(dir, 'igual.png');
    const menor = path.join(dir, 'menor.png');
    const gradiente = imagem(64, 64, (x, y) => [(x * 4) % 256, (y * 4) % 256, 128]);
    writeFileSync(a, encodePng(gradiente, { filter: 4 }));
    writeFileSync(igual, encodePng(gradiente, { filter: 0 }));
    writeFileSync(menor, encodePng(solida(32, 32, [128, 128, 128]), { filter: 0 }));

    const out = path.join(dir, 'out');
    const ok = rodarCli([a, igual, '--out', out]);
    assert.equal(ok.status, 0, ok.stderr);
    const metricas = JSON.parse(readFileSync(path.join(out, 'metrics.json'), 'utf8'));
    assert.equal(metricas.ssim, 1);
    assert.equal(metricas.deltaE.mean, 0);
    assert.ok(existsSync(path.join(out, 'deltaE-heatmap.png')));
    assert.ok(existsSync(path.join(out, 'report.html')));
    assert.equal(metricas.histograma.diferencaStops.p50, 0);

    // Determinismo: a mesma execução duas vezes gera os mesmos bytes nos três arquivos.
    const out1b = path.join(dir, 'out-b');
    assert.equal(rodarCli([a, igual, '--out', out1b]).status, 0);
    for (const arq of ['metrics.json', 'deltaE-heatmap.png', 'report.html']) {
      assert.ok(readFileSync(path.join(out, arq)).equals(readFileSync(path.join(out1b, arq))), `${arq} varia entre execuções`);
    }

    const divergente = rodarCli([a, menor, '--out', path.join(dir, 'out2')]);
    assert.equal(divergente.status, 2);
    assert.match(divergente.stderr, /as imagens têm tamanhos diferentes \(64x64 × 32x32\)/);
    assert.match(divergente.stderr, /a comparação só vale para o mesmo enquadramento/);

    const sumido = rodarCli([path.join(dir, 'nao-existe.png'), a, '--out', path.join(dir, 'out3')]);
    assert.equal(sumido.status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 8. Relatório HTML: veredito e exatamente 3 piores janelas.
// ---------------------------------------------------------------------------

test('montarRelatorio: traz o veredito e exatamente 3 piores janelas em 128×128', () => {
  const a = imagem(128, 128, (x, y) => [(x * 2) % 256, (y * 2) % 256, 128]);
  const b = imagem(128, 128, (x, y) =>
    x < 64 && y < 64 ? [Math.min(255, x * 2 + 40), (y * 2) % 256, 128] : [(x * 2) % 256, (y * 2) % 256, 128],
  );
  const mapa = deltaEMap(a, b);
  const histA = histogramLog2(a);
  const histB = histogramLog2(b);
  const pa = percentileStops(a, [1, 50, 99]);
  const pb = percentileStops(b, [1, 50, 99]);
  const trio = (v) => ({ p1: v[0], p50: v[1], p99: v[2] });
  const metricas = {
    arquivos: { a: 'a.png', b: 'b.png' },
    ssim: ssimY(a, b),
    deltaE: deltaEStats(a, b),
    histograma: {
      bhattacharyya: bhattacharyya(histA, histB),
      percentis: { a: trio(pa), b: trio(pb) },
      diferencaStops: { p1: pb[0] - pa[0], p50: pb[1] - pa[1], p99: pb[2] - pa[2] },
    },
  };

  const html = montarRelatorio({ a, b, metricas, mapa });
  assert.match(html, /Veredito do revisor: ______ \(aprovado \/ reprovado, com motivo\)/);

  const janelas = html.match(/data-janela="/g) ?? [];
  assert.equal(janelas.length, 3, `esperado exatamente 3 janelas, achei ${janelas.length}`);
  assert.match(html, /64×64/);
  assert.match(html, /Diferença B − A/);
});

// ---------------------------------------------------------------------------
// 9. Heat map com escala fixa, ordem das piores janelas e casos de borda do histograma.
// ---------------------------------------------------------------------------

test('pintarHeatmap: escala fixa 0–10 com cores literais e saturação em branco', () => {
  const img = pintarHeatmap(Float32Array.from([0, 2.5, 5, 10, 25, NaN]), 6, 1);
  const cor = (i) => Array.from(img.data.subarray(i * 4, i * 4 + 4));
  assert.deepEqual(cor(0), [0, 0, 0, 255]); // 0 -> preto
  assert.deepEqual(cor(1), [0, 0, 255, 255]); // 2,5 -> azul
  assert.deepEqual(cor(2), [0, 255, 255, 255]); // 5 -> ciano
  assert.deepEqual(cor(3), [255, 255, 255, 255]); // 10 -> branco
  assert.deepEqual(cor(4), [255, 255, 255, 255]); // 25 satura em branco
  assert.deepEqual(cor(5), [255, 255, 255, 255]); // NaN pinta no topo
});

test('pioresJanelas: média literal e desempate por (y, x) em 128×128', () => {
  // ΔE 10 no quadrado x,y ∈ [32, 96). Médias: (32,32) = 10; (32,0), (0,32), (64,32), (32,64) = 5.
  const W = 128;
  const mapa = new Float32Array(W * W);
  for (let y = 32; y < 96; y++) for (let x = 32; x < 96; x++) mapa[y * W + x] = 10;
  const piores = pioresJanelas(mapa, W, W);
  assert.equal(piores.length, 3);
  assert.deepEqual(piores.map((j) => [j.x, j.y]), [[32, 32], [32, 0], [0, 32]]);
  assert.equal(piores[0].media, 10);
  assert.equal(piores[1].media, 5);
});

test('histogramLog2 e percentileStops de preto e branco caem nos limites da faixa', () => {
  const preto = solida(4, 4, [0, 0, 0]);
  assert.equal(histogramLog2(preto)[0], 1); // L = 0 -> primeira caixa
  assert.deepEqual(percentileStops(preto), [-12, -12, -12]);

  const branco = solida(4, 4, [255, 255, 255]);
  assert.equal(histogramLog2(branco)[48], 1); // log2(1) = 0 -> (0 + 12) × 4 = 48
  assert.deepEqual(percentileStops(branco), [0, 0, 0]);
});
