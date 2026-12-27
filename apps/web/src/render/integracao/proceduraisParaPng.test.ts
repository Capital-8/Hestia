/**
 * B3.5 — texturas procedurais em PNG determinístico (`MATERIAL-UNICO.md §3`).
 *
 * Os pixels de `comp_carvalho` são os do gerador do 3D (`texturasMobiliario.ts`, 256×256): a mesma madeira que o
 * `DataTexture` mostra. Os de `proc:brick|tile` vêm do desenho de `texturasProcedurais3d.ts` (juntas de 6 px), calculados
 * à mão a partir das constantes. Os hashes são o retrato do PNG (regressão se os bytes mudarem).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blake3Hex } from '@hestia/model';
import { TEXTURA_LADO_MAX, TEXTURA_LIMITE_BYTES } from './limitesTextura.ts';
import {
  desenharAzulejoRgba,
  desenharTijoloRgba,
  gerarPngProcedural,
  gerarRgbaProcedural,
  TAMANHO_PROCEDURAL_PROC,
  decodificadorWebpDoWebview,
  type DecodificadorWebp,
  type RgbaDecodificado,
} from './proceduraisParaPng.ts';

/** Lê o PNG determinístico (IDAT com zlib em blocos armazenados, filtro 0 por linha). */
function lerPng(bytes: Uint8Array): { largura: number; altura: number; rgba: Uint8Array } {
  const u32 = (p: number): number => ((bytes[p]! << 24) | (bytes[p + 1]! << 16) | (bytes[p + 2]! << 8) | bytes[p + 3]!) >>> 0;
  let p = 8;
  let largura = 0;
  let altura = 0;
  const idat: number[] = [];
  while (p < bytes.length) {
    const tamanho = u32(p);
    const tipo = String.fromCharCode(bytes[p + 4]!, bytes[p + 5]!, bytes[p + 6]!, bytes[p + 7]!);
    const dados = bytes.subarray(p + 8, p + 8 + tamanho);
    if (tipo === 'IHDR') {
      largura = u32(p + 8);
      altura = u32(p + 12);
    } else if (tipo === 'IDAT') for (const b of dados) idat.push(b);
    p += 12 + tamanho;
  }
  // Infla os blocos armazenados: cabeçalho zlib (2 bytes), então BFINAL/BTYPE + LEN/NLEN + bytes; trailer Adler-32.
  const cru: number[] = [];
  let q = 2;
  for (;;) {
    const cabecalho = idat[q]!;
    q += 1;
    const n = idat[q]! | (idat[q + 1]! << 8);
    q += 4;
    for (let i = 0; i < n; i++) cru.push(idat[q + i]!);
    q += n;
    if ((cabecalho & 1) === 1) break;
  }
  const rgba = new Uint8Array(largura * altura * 4);
  for (let y = 0; y < altura; y++) {
    const linha = y * (1 + largura * 4);
    expect(cru[linha]).toBe(0); // filtro None
    rgba.set(cru.slice(linha + 1, linha + 1 + largura * 4), y * largura * 4);
  }
  return { largura, altura, rgba };
}

/** BLAKE3 do PNG de `comp_carvalho` (262 488 bytes): o retrato dos pixels do gerador do 3D em 256×256. */
const HASH_CARVALHO = '53d51588fed2f00382c78a33a04d6a3012da997548c443cbfb402f9b3c2807e6';

const pixel = (r: { largura: number; rgba: Uint8Array }, x: number, y: number): number[] =>
  Array.from(r.rgba.slice((y * r.largura + x) * 4, (y * r.largura + x) * 4 + 4));

/** Decodificador falso de `.webp` (o teste não depende de canvas): devolve o RGBA pedido. */
function decodificadorFalso(rgba: RgbaDecodificado): DecodificadorWebp {
  return async () => rgba;
}

describe('B3.5 — procedurais em PNG determinístico', () => {
  it('acabamento comp_carvalho: 256×256 e 4 pixels literais do gerador do 3D', async () => {
    const r = await gerarPngProcedural('comp_carvalho');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const png = lerPng(r.bytes);
    expect([png.largura, png.altura]).toEqual([256, 256]);
    expect(pixel(png, 0, 0)).toEqual([183, 141, 98, 255]);
    expect(pixel(png, 1, 0)).toEqual([183, 141, 98, 255]);
    expect(pixel(png, 64, 64)).toEqual([211, 173, 130, 255]);
    expect(pixel(png, 127, 127)).toEqual([191, 150, 107, 255]);
  });

  it('PNG do acabamento tem hash estável em 3 gerações (bytes idênticos)', async () => {
    const hashes: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await gerarPngProcedural('comp_carvalho');
      expect(r.ok).toBe(true);
      if (r.ok) hashes.push(blake3Hex(r.bytes));
    }
    expect(hashes).toEqual([HASH_CARVALHO, HASH_CARVALHO, HASH_CARVALHO]);
  });

  it('proc:brick: 256×256 com juntas de 6 px (pixels literais do desenho)', async () => {
    const r = await gerarPngProcedural('proc:brick:#a84e38:#d6cfc4');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const png = lerPng(r.bytes);
    expect([png.largura, png.altura]).toEqual([256, 256]);
    expect(pixel(png, 0, 0)).toEqual([214, 207, 196, 255]); // junta (canto)
    expect(pixel(png, 3, 10)).toEqual([168, 78, 56, 255]); // tijolo da fileira par
    expect(pixel(png, 125, 10)).toEqual([214, 207, 196, 255]); // junta central
    expect(pixel(png, 10, 80)).toEqual([168, 78, 56, 255]); // metade do tijolo na fileira ímpar
  });

  it('proc:tile: 256×256 com azulejos de 122 px e juntas de 6 px', async () => {
    const r = await gerarPngProcedural('proc:tile:#f2f1ed:#d4d2cc');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const png = lerPng(r.bytes);
    expect(pixel(png, 2, 10)).toEqual([212, 210, 204, 255]); // junta
    expect(pixel(png, 3, 10)).toEqual([242, 241, 237, 255]); // peça
    expect(pixel(png, 124, 10)).toEqual([242, 241, 237, 255]);
    expect(pixel(png, 125, 10)).toEqual([212, 210, 204, 255]);
  });

  it('basica: sem decodificador cai em procedural_falhou (o material fica na cor, sem lançar)', async () => {
    const r = await gerarPngProcedural('basica:Wood022', { decodificarWebp: async () => null });
    expect(r).toEqual({
      ok: false,
      codigo: 'procedural_falhou',
      detalhe: 'textura procedural basica:Wood022 indisponível: sem decodificador WebP (só no webview)',
    });
  });

  it('basica: com decodificador injetado vira PNG com os pixels decodificados', async () => {
    const rgba = Uint8Array.from([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
    const r = await gerarPngProcedural('basica:Wood022', { decodificarWebp: decodificadorFalso({ largura: 2, altura: 2, rgba }) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const png = lerPng(r.bytes);
    expect([png.largura, png.altura]).toEqual([2, 2]);
    expect(pixel(png, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(pixel(png, 1, 1)).toEqual([100, 110, 120, 255]);
  });

  it('receita desconhecida (sem gerador) falha sem lançar', async () => {
    const r = await gerarPngProcedural('comp_nao_existe');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.codigo).toBe('procedural_falhou');
  });

  it('limites: 8193 px de lado e acima do teto de bytes falham com o código próprio', async () => {
    const grande = await gerarPngProcedural('basica:Grande', {
      decodificarWebp: decodificadorFalso({ largura: 8193, altura: 1, rgba: new Uint8Array(8193 * 4) }),
    });
    expect(grande).toMatchObject({ ok: false, codigo: 'dimensao_acima_do_limite' });
    expect(TEXTURA_LADO_MAX).toBe(8192);

    // 4096×2048 = exatamente 32 MiB de RGBA; o PNG (sem compressão) passa do teto de 33 554 432 bytes.
    const bytes = await gerarPngProcedural('basica:Enorme', {
      decodificarWebp: decodificadorFalso({ largura: 4096, altura: 2048, rgba: new Uint8Array(4096 * 2048 * 4) }),
    });
    expect(bytes).toMatchObject({ ok: false, codigo: 'acima_do_limite' });
    expect(TEXTURA_LIMITE_BYTES).toBe(33_554_432);
  });

  it('desenho puro confere com o canvas do 3D nas bordas (tijolo e azulejo)', async () => {
    const rgba = new Uint8Array(TAMANHO_PROCEDURAL_PROC * TAMANHO_PROCEDURAL_PROC * 4);
    desenharTijoloRgba(rgba, [168, 78, 56, 255], [214, 207, 196, 255]);
    const jarra = (x: number, y: number) => Array.from(rgba.slice((y * TAMANHO_PROCEDURAL_PROC + x) * 4, (y * TAMANHO_PROCEDURAL_PROC + x) * 4 + 4));
    expect(jarra(0, 10)).toEqual([214, 207, 196, 255]);
    expect(jarra(2, 10)).toEqual([214, 207, 196, 255]);
    expect(jarra(3, 10)).toEqual([168, 78, 56, 255]);
    expect(jarra(252, 10)).toEqual([168, 78, 56, 255]);
    expect(jarra(253, 10)).toEqual([214, 207, 196, 255]);

    const azulejo = new Uint8Array(TAMANHO_PROCEDURAL_PROC * TAMANHO_PROCEDURAL_PROC * 4);
    desenharAzulejoRgba(azulejo, [242, 241, 237, 255], [212, 210, 204, 255]);
    const p = (x: number, y: number) => Array.from(azulejo.slice((y * TAMANHO_PROCEDURAL_PROC + x) * 4, (y * TAMANHO_PROCEDURAL_PROC + x) * 4 + 4));
    expect(p(2, 2)).toEqual([212, 210, 204, 255]);
    expect(p(3, 3)).toEqual([242, 241, 237, 255]);
    expect(p(252, 252)).toEqual([242, 241, 237, 255]);
    expect(p(253, 253)).toEqual([212, 210, 204, 255]);
  });

  it('gerarRgbaProcedural devolve as dimensões de cada família', async () => {
    expect(await gerarRgbaProcedural('comp_nogueira')).toMatchObject({ largura: 256, altura: 256 });
    expect(await gerarRgbaProcedural('proc:brick:#a84e38:#d6cfc4')).toMatchObject({ largura: 256, altura: 256 });
    expect(await gerarRgbaProcedural('proc:wood:#b68452:#8c5f32')).toBeNull();
    expect(await gerarRgbaProcedural('proc:brick:vermelho:#d6cfc4')).toBeNull();
  });
});

describe('decodificador do webview sem WebCodecs de imagem', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('decodifica pelo createImageBitmap, pedindo os bytes do arquivo (a textura não vira cor lisa)', async () => {
    const pixels = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]);
    const opcoes: unknown[] = [];
    vi.stubGlobal('ImageDecoder', undefined);
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }));
    vi.stubGlobal('createImageBitmap', async (_b: Blob, o: unknown) => {
      opcoes.push(o);
      return { width: 2, height: 1, close: () => undefined };
    });
    const contexto = { drawImage: () => undefined, getImageData: () => ({ data: pixels }) };
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => contexto }) });

    const r = await decodificadorWebpDoWebview('basica:Wood022');
    expect(r).toMatchObject({ largura: 2, altura: 1 });
    expect(Array.from(r!.rgba)).toEqual(Array.from(pixels));
    expect(opcoes).toEqual([{ premultiplyAlpha: 'none', colorSpaceConversion: 'none' }]);
  });

  it('sem createImageBitmap (node, web/WASM) continua devolvendo null', async () => {
    vi.stubGlobal('ImageDecoder', undefined);
    vi.stubGlobal('createImageBitmap', undefined);
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }));
    expect(await decodificadorWebpDoWebview('basica:Wood022')).toBeNull();
  });
});
