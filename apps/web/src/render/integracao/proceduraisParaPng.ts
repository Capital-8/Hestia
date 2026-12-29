/**
 * Texturas PROCEDURAIS do render em PNG determinístico (B3.5, `MATERIAL-UNICO.md §3`).
 *
 * O 3D mostra madeira/mármore nos acabamentos da biblioteca (`comp_*`), tijolo/azulejo em `proc:` e as texturas
 * básicas empacotadas em `basica:`. O contrato do sidecar só aceita arquivo com hash (`blake3:`), nunca `data:`; aqui a
 * receita vira RGBA e depois PNG com `codificarPngRgba` (zlib em blocos armazenados, bytes iguais em qualquer motor).
 *
 *  - `comp_*`: a MESMA geração pura do 3D (`gerarRgbaAcabamento`, `texturasMobiliario.ts`), 128×128.
 *  - `proc:<tipo>:<cor1>:<cor2>`: retângulos sem suavização, 256×256, com o MESMO desenho de
 *    `texturasProcedurais3d.ts` (`desenharTijolo`/`desenharAzulejo`), recalculado em RGBA puro.
 *  - `basica:<id>`: `.webp` empacotado no app; só decodifica no webview, por um decodificador INJETÁVEL (padrão:
 *    `ImageDecoder` do WebCodecs; o webview do Linux não o tem, e então o arquivo passa por `decodificarImagemNavegador`).
 *    Sem nenhum dos dois (node, web/WASM), a geração falha com `procedural_falhou` e o material cai na cor — nada lança.
 *
 * Limites: lado máximo `TEXTURA_LADO_MAX` (8192 px) e arquivo até `TEXTURA_LIMITE_BYTES` (32 MiB), os mesmos do contrato.
 */

import { codificarPngRgba, gerarRgbaAcabamento } from '@hestia/render';
import { decodificarImagemNavegador } from '../../editor/decodificarImagem.ts';
import { TEXTURA_LADO_MAX, TEXTURA_LIMITE_BYTES } from './limitesTextura.ts';

/** Lado da textura `proc:` (o mesmo `TAM` de `texturasProcedurais3d.ts`). */
export const TAMANHO_PROCEDURAL_PROC = 256;

/** RGBA decodificado de uma textura (o que o decodificador de `.webp` devolve). */
export interface RgbaDecodificado {
  largura: number;
  altura: number;
  rgba: Uint8Array;
}

/** Decodificador de `basica:<id>` injetável (webview por padrão; `null` em node/teste sem injeção). */
export type DecodificadorWebp = (receita: string) => Promise<RgbaDecodificado | null>;

/** Código de falha da geração (o mesmo vocabulário de `avisosTextura.ts`, nunca lança para a UI). */
export type CodigoFalhaProcedural = 'procedural_falhou' | 'acima_do_limite' | 'dimensao_acima_do_limite';

/** Resultado da materialização: PNG pronto ou o motivo de o material ficar na cor. */
export type ResultadoPngProcedural =
  | { ok: true; bytes: Uint8Array; largura: number; altura: number }
  | { ok: false; codigo: CodigoFalhaProcedural; detalhe: string };

/** Dependências injetáveis (teste usa decodificador falso; produção usa o do webview). */
export interface OpcoesProcedurais {
  /** Decodificador de `.webp`; ausente = `decodificadorWebpDoWebview` (que devolve `null` fora do navegador). */
  decodificarWebp?: DecodificadorWebp;
  /** Teto do arquivo em bytes; padrão `TEXTURA_LIMITE_BYTES` (33 554 432). */
  limiteBytes?: number;
  /** Lado máximo; padrão `TEXTURA_LADO_MAX` (8192 px). */
  ladoMax?: number;
}

const HEX = /^#[0-9a-f]{6}$/i;
const HEX_CURTO = /^#[0-9a-f]{3}$/i;

/** `#rrggbb` ou `#rgb` (as formas que o canvas do 3D aceita no id `proc:`); o resto falha. */
function hexRgba(hex: string): [number, number, number, number] {
  const completo = HEX_CURTO.test(hex) ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  if (!HEX.test(completo)) throw new Error(`cor inválida: ${hex}`);
  return [parseInt(completo.slice(1, 3), 16), parseInt(completo.slice(3, 5), 16), parseInt(completo.slice(5, 7), 16), 255];
}

/** Preenche um retângulo alinhado ao pixel (mesma semântica de `fillRect`, sem suavização). */
function retangulo(rgba: Uint8Array, tam: number, cor: [number, number, number, number], x: number, y: number, w: number, h: number): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(tam, Math.floor(x + w));
  const y1 = Math.min(tam, Math.floor(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const i = (py * tam + px) * 4;
      rgba[i] = cor[0];
      rgba[i + 1] = cor[1];
      rgba[i + 2] = cor[2];
      rgba[i + 3] = cor[3];
    }
  }
}

/**
 * Tijolo 8 × 2 com juntas de 6 px: fileiras pares com dois tijolos de 122 px e ímpares com metade em cada borda.
 * Cópia fiel do desenho de `texturasProcedurais3d.desenharTijolo`, em RGBA puro.
 */
export function desenharTijoloRgba(rgba: Uint8Array, cor1: [number, number, number, number], cor2: [number, number, number, number]): void {
  const tam = TAMANHO_PROCEDURAL_PROC;
  const rows = 4;
  const cols = 2;
  const rowH = tam / rows;
  const colW = tam / cols;
  const junta = 6;
  const halfJ = junta / 2;
  const h = rowH - junta;
  const halfBrick = colW / 2 - halfJ;
  retangulo(rgba, tam, cor2, 0, 0, tam, tam);
  for (let r = 0; r < rows; r++) {
    const y = r * rowH + halfJ;
    if (r % 2 === 0) {
      for (let c = 0; c < cols; c++) retangulo(rgba, tam, cor1, c * colW + halfJ, y, colW - junta, h);
    } else {
      retangulo(rgba, tam, cor1, 0, y, halfBrick, h);
      retangulo(rgba, tam, cor1, colW / 2 + halfJ, y, colW - junta, h);
      retangulo(rgba, tam, cor1, tam - halfBrick, y, halfBrick, h);
    }
  }
}

/** Azulejo 2 × 2 com juntas de 6 px (o mesmo desenho de `texturasProcedurais3d.desenharAzulejo`). */
export function desenharAzulejoRgba(rgba: Uint8Array, cor1: [number, number, number, number], cor2: [number, number, number, number]): void {
  const tam = TAMANHO_PROCEDURAL_PROC;
  const n = 2;
  const step = tam / n;
  const junta = 6;
  const halfJ = junta / 2;
  const lado = step - junta;
  retangulo(rgba, tam, cor2, 0, 0, tam, tam);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) retangulo(rgba, tam, cor1, c * step + halfJ, r * step + halfJ, lado, lado);
}

/** Subconjunto da `VideoFrame` do WebCodecs usado aqui (sem depender do lib DOM do TypeScript). */
interface QuadroDecodificadoWebCodecs {
  codedWidth: number;
  codedHeight: number;
  displayWidth: number;
  displayHeight: number;
  copyTo(destino: BufferSource, opcoes?: { format?: string }): Promise<Array<{ offset: number; stride: number }> | undefined>;
  close(): void;
}

interface DecodificadorImagemWebCodecs {
  tracks: { ready: Promise<void> };
  decode(opcoes?: { frameIndex?: number }): Promise<{ image: QuadroDecodificadoWebCodecs }>;
  close(): void;
}

type GlobaisWebCodecs = {
  ImageDecoder?: new (init: { data: BufferSource; type: string }) => DecodificadorImagemWebCodecs;
};

/** Decodificação pelo `createImageBitmap` (webview sem WebCodecs de imagem; funciona em Worker via `OffscreenCanvas`). */
async function decodificarPorBitmap(bytes: Uint8Array<ArrayBuffer>): Promise<RgbaDecodificado | null> {
  if (typeof createImageBitmap !== 'function' || (typeof OffscreenCanvas !== 'function' && typeof document === 'undefined')) return null;
  const { width, height, rgba8 } = await decodificarImagemNavegador(new Blob([bytes], { type: 'image/webp' }), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  return { largura: width, altura: height, rgba: new Uint8Array(rgba8.buffer, rgba8.byteOffset, rgba8.byteLength) };
}

/**
 * Decodificador do webview: baixa `/texturas-basicas/<id>.webp` e decodifica com `ImageDecoder` (WebCodecs), lendo o RGBA
 * por `VideoFrame.copyTo`; onde o WebCodecs de imagem não existe (WebKitGTK), por `decodificarPorBitmap`. Fora do
 * navegador (node, web/WASM) nenhum dos dois existe e devolve `null` (o material fica na cor, com aviso).
 */
export const decodificadorWebpDoWebview: DecodificadorWebp = (receita) =>
  decodificarBasicaWebp(receita, typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : '/');

/** O mesmo leitor com o endereço base dado por quem chama (o worker de texturas recebe o da página). */
export async function decodificarBasicaWebp(receita: string, base: string): ReturnType<DecodificadorWebp> {
  const id = receita.startsWith('basica:') ? receita.slice('basica:'.length) : '';
  if (!id) return null;
  const g = globalThis as unknown as GlobaisWebCodecs;
  if (typeof fetch !== 'function') return null;
  const uri = `${base.replace(/\/+$/, '')}/texturas-basicas/${id}.webp`;
  try {
    const resposta = await fetch(uri);
    if (!resposta.ok) return null;
    const bytes = new Uint8Array(await resposta.arrayBuffer());
    if (typeof g.ImageDecoder !== 'function') return await decodificarPorBitmap(bytes);
    const decodificador = new g.ImageDecoder({ data: bytes, type: 'image/webp' });
    try {
      await decodificador.tracks.ready;
      const { image } = await decodificador.decode({ frameIndex: 0 });
      try {
        const largura = image.displayWidth || image.codedWidth;
        const altura = image.displayHeight || image.codedHeight;
        if (!largura || !altura) return null;
        // O destino é compacto (largura × 4); se o quadro vier com passo maior, as linhas são recopiadas abaixo.
        const rgba = new Uint8Array(largura * altura * 4);
        const planos = await image.copyTo(rgba, { format: 'RGBA' });
        const passo = planos?.[0]?.stride ?? largura * 4;
        const deslocamento = planos?.[0]?.offset ?? 0;
        if (passo === largura * 4 && deslocamento === 0) return { largura, altura, rgba };
        const compacto = new Uint8Array(largura * altura * 4);
        for (let y = 0; y < altura; y++) {
          const inicio = deslocamento + y * passo;
          compacto.set(rgba.subarray(inicio, inicio + largura * 4), y * largura * 4);
        }
        return { largura, altura, rgba: compacto };
      } finally {
        image.close();
      }
    } finally {
      decodificador.close();
    }
  } catch {
    return null;
  }
}

/** Divide `proc:<tipo>:<cor1>:<cor2>` e desenha o tipo conhecido; `null` para tipo/cores inválidos. */
function rgbaDaReceitaProc(receita: string): RgbaDecodificado | null {
  const [, tipo = '', cor1 = '', cor2 = ''] = receita.split(':');
  if (!(HEX.test(cor1) || HEX_CURTO.test(cor1)) || !(HEX.test(cor2) || HEX_CURTO.test(cor2))) return null;
  const rgba = new Uint8Array(TAMANHO_PROCEDURAL_PROC * TAMANHO_PROCEDURAL_PROC * 4);
  if (tipo === 'brick') desenharTijoloRgba(rgba, hexRgba(cor1), hexRgba(cor2));
  else if (tipo === 'tile') desenharAzulejoRgba(rgba, hexRgba(cor1), hexRgba(cor2));
  else return null;
  return { largura: TAMANHO_PROCEDURAL_PROC, altura: TAMANHO_PROCEDURAL_PROC, rgba };
}

/**
 * RGBA de uma receita procedural, pela mesma geração do 3D: `comp_*` (puro em `@hestia/render`), `proc:brick|tile`
 * (retângulos puros) e `basica:<id>` (decodificador injetável). `null` = receita desconhecida ou sem decodificador.
 */
export async function gerarRgbaProcedural(receita: string, decodificarWebp: DecodificadorWebp = decodificadorWebpDoWebview): Promise<RgbaDecodificado | null> {
  if (receita.startsWith('proc:')) return rgbaDaReceitaProc(receita);
  if (receita.startsWith('basica:')) return decodificarWebp(receita);
  const acabamento = gerarRgbaAcabamento(receita);
  return acabamento ? { largura: acabamento.largura, altura: acabamento.altura, rgba: acabamento.rgba } : null;
}

/**
 * Materializa a receita em PNG. Nunca lança: devolve `{ ok:false, codigo }` para o chamador (o armazém de texturas) emitir
 * `procedural_falhou`/`acima_do_limite`/`dimensao_acima_do_limite` e deixar o material na cor.
 */
export async function gerarPngProcedural(receita: string, opcoes: OpcoesProcedurais = {}): Promise<ResultadoPngProcedural> {
  const ladoMax = opcoes.ladoMax ?? TEXTURA_LADO_MAX;
  const limiteBytes = opcoes.limiteBytes ?? TEXTURA_LIMITE_BYTES;
  let rgba: RgbaDecodificado | null;
  try {
    rgba = await gerarRgbaProcedural(receita, opcoes.decodificarWebp ?? decodificadorWebpDoWebview);
  } catch (erro) {
    return { ok: false, codigo: 'procedural_falhou', detalhe: `textura procedural ${receita} indisponível: ${erro instanceof Error ? erro.message : String(erro)}` };
  }
  if (!rgba) {
    const motivo = receita.startsWith('basica:') ? 'sem decodificador WebP (só no webview)' : 'sem receita procedural';
    return { ok: false, codigo: 'procedural_falhou', detalhe: `textura procedural ${receita} indisponível: ${motivo}` };
  }
  if (!Number.isInteger(rgba.largura) || !Number.isInteger(rgba.altura) || rgba.largura <= 0 || rgba.altura <= 0) {
    return { ok: false, codigo: 'procedural_falhou', detalhe: `textura procedural ${receita}: dimensões inválidas ${rgba.largura}×${rgba.altura}` };
  }
  if (rgba.largura > ladoMax || rgba.altura > ladoMax) {
    return { ok: false, codigo: 'dimensao_acima_do_limite', detalhe: `textura procedural ${receita}: ${rgba.largura}×${rgba.altura} acima de ${ladoMax} px de lado` };
  }
  let bytes: Uint8Array;
  try {
    bytes = codificarPngRgba(rgba.largura, rgba.altura, rgba.rgba);
  } catch (erro) {
    return { ok: false, codigo: 'procedural_falhou', detalhe: `textura procedural ${receita} indisponível: ${erro instanceof Error ? erro.message : String(erro)}` };
  }
  if (bytes.byteLength > limiteBytes) {
    return { ok: false, codigo: 'acima_do_limite', detalhe: `textura procedural ${receita}: ${bytes.byteLength} bytes acima do limite de ${limiteBytes}` };
  }
  return { ok: true, bytes, largura: rgba.largura, altura: rgba.altura };
}
