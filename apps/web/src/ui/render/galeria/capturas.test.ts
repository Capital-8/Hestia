/**
 * Funções puras da galeria (W10c): IHDR do PNG, ordenação determinística e formatação.
 *
 * Todos os valores de referência são literais: o cabeçalho de 24 bytes do IHDR foi montado à mão
 * (3840 = 0x00000F00, 2160 = 0x00000870), as datas usam um fuso fixo (`UTC`) e os tamanhos seguem a
 * base 1024 com o separador decimal do idioma.
 */

import { describe, expect, it } from 'vitest';
import {
  extensaoDaCaptura,
  formatarData,
  formatarResolucao,
  formatarTamanho,
  lerIhdrPng,
  ordenarCapturas,
  previsualizavel,
  type Captura,
} from './capturas.ts';

/** Cabeçalho de um PNG 3840×2160 (assinatura + IHDR), montado byte a byte. */
const IHDR_3840x2160 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x0f, 0x00,
  0x00, 0x00, 0x08, 0x70,
]);

const captura = (nome: string, modificadoEpochMs: number, tamanhoBytes = 1_024): Captura => ({
  nome,
  tamanhoBytes,
  modificadoEpochMs,
});

describe('lerIhdrPng', () => {
  it('lê 3840×2160 do cabeçalho IHDR literal', () => {
    expect(lerIhdrPng(IHDR_3840x2160)).toEqual({ largura: 3840, altura: 2160 });
  });

  it('lê 32×32 do cabeçalho real de desktop/src-tauri/icons/32x32.png', () => {
    // Primeiros 24 bytes do ícone do app (`xxd -l 24`): largura e altura 0x00000020.
    const cabecalho = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x20,
      0x00, 0x00, 0x00, 0x20,
    ]);
    expect(lerIhdrPng(cabecalho)).toEqual({ largura: 32, altura: 32 });
  });

  it('recusa assinatura errada, cabeçalho curto, chunk que não é IHDR e dimensões zero', () => {
    const assinatura = IHDR_3840x2160.slice();
    assinatura[0] = 0x88;
    expect(lerIhdrPng(assinatura)).toBeNull();
    expect(lerIhdrPng(IHDR_3840x2160.slice(0, 23))).toBeNull();
    const idat = IHDR_3840x2160.slice();
    idat.set([0x49, 0x44, 0x41, 0x54], 12);
    expect(lerIhdrPng(idat)).toBeNull();
    const zero = IHDR_3840x2160.slice();
    zero.set([0, 0, 0, 0], 16);
    expect(lerIhdrPng(zero)).toBeNull();
  });
});

describe('ordenarCapturas', () => {
  const a = captura('a.png', 1_000);
  const b = captura('b.png', 3_000);
  const c = captura('c.exr', 2_000);
  const d = captura('d.png', 3_000);
  const lista = [a, b, c, d];

  it('recentes primeiro, empate pelo nome', () => {
    expect(ordenarCapturas(lista, 'recentes').map((item) => item.nome)).toEqual(['b.png', 'd.png', 'c.exr', 'a.png']);
  });

  it('antigas primeiro, empate pelo nome', () => {
    expect(ordenarCapturas(lista, 'antigas').map((item) => item.nome)).toEqual(['a.png', 'c.exr', 'b.png', 'd.png']);
  });

  it('por nome e sem mutar a lista de entrada', () => {
    const copia = [...lista];
    expect(ordenarCapturas(lista, 'nome').map((item) => item.nome)).toEqual(['a.png', 'b.png', 'c.exr', 'd.png']);
    expect(lista).toEqual(copia);
    expect(ordenarCapturas(lista, 'recentes')).not.toBe(lista);
  });
});

describe('formatarTamanho', () => {
  it('usa base 1024 e o separador decimal do idioma', () => {
    expect(formatarTamanho(0, 'pt')).toBe('0 B');
    expect(formatarTamanho(512, 'pt')).toBe('512 B');
    expect(formatarTamanho(1_536, 'pt')).toBe('1,5 KB');
    expect(formatarTamanho(1_536, 'en')).toBe('1.5 KB');
    expect(formatarTamanho(1_048_576, 'pt')).toBe('1,0 MB');
    expect(formatarTamanho(-5, 'pt')).toBe('—');
  });
});

describe('formatarData', () => {
  it('mostra data e hora no formato do idioma (fuso fixo para o teste)', () => {
    // 2026-11-23T12:00:00Z
    const quando = 1_795_435_200_000;
    expect(formatarData(quando, 'pt', 'UTC')).toBe('23/11/2026, 12:00');
    expect(formatarData(quando, 'de', 'UTC')).toBe('23.11.26, 12:00');
    expect(formatarData(quando, 'en', 'UTC')).toBe('11/23/26, 12:00 PM');
    expect(formatarData(0, 'pt')).toBe('—');
  });
});

describe('extensão, resolução e prévia', () => {
  it('aceita png/exr e ignora o resto', () => {
    expect(extensaoDaCaptura('render-20261123-120000.png')).toBe('png');
    expect(extensaoDaCaptura('captura.EXR')).toBe('exr');
    expect(extensaoDaCaptura('nota.txt')).toBeNull();
    expect(extensaoDaCaptura('png')).toBeNull();
    expect(extensaoDaCaptura('.png')).toBeNull();
  });

  it('só PNG abre em <img>; EXR é HDR linear', () => {
    expect(previsualizavel('a.png')).toBe(true);
    expect(previsualizavel('a.exr')).toBe(false);
  });

  it('resolução formatada como na UI', () => {
    expect(formatarResolucao({ largura: 3840, altura: 2160 })).toBe('3840 × 2160');
    expect(formatarResolucao(null)).toBe('—');
  });
});
