/**
 * Galeria do modo Render (W10c): metadados de uma captura, leitura do cabeçalho IHDR do PNG,
 * ordenação determinística e formatação de tamanho/data no idioma ativo.
 *
 * Funções puras: o host (`desktop/src-tauri/src/render.rs`) só entrega `nome`/`tamanho`/`mtime`;
 * resolução vem do próprio arquivo, nunca de pixels copiados de canvas (`check-render-contracts`).
 * A miniatura usa Blob URL de `<img>`; nada aqui toca no DOM.
 */

import { fmtNum, type Lang } from '../../../editor/i18n.ts';
import type { MetadadosCaptura } from '../../../render/captura/metadados.ts';

/** Extensões que a galeria aceita (as mesmas de `validar_nome_captura` no host). */
export type ExtensaoCaptura = 'png' | 'exr' | 'mp4';

/** Uma captura no disco, como o host a descreve. */
export interface Captura {
  nome: string;
  tamanhoBytes: number;
  modificadoEpochMs: number;
  /** Largura lida apenas dos 24 bytes de IHDR pelo host (PNG). */
  largura?: number;
  /** Altura lida apenas dos 24 bytes de IHDR pelo host (PNG). */
  altura?: number;
  /** `true` quando `.thumbs/<nome>` já existe em disco. */
  temMiniatura?: boolean;
  /** W35b: `<nome>.json` ao lado (pose, sol, nuvens, qualidade); ausente em capturas antigas. */
  metadados?: MetadadosCaptura | null;
}

/** Ordem da grade (`UI §8.1`): mais recente (padrão), mais antiga ou nome. */
export type OrdemCapturas = 'recentes' | 'antigas' | 'nome';

/** Resolução lida do IHDR (só PNG; EXR não tem cabeçalho IHDR). */
export interface MedidaCaptura {
  largura: number;
  altura: number;
}

/** Tag BCP-47 por idioma (mesma tabela usada pelo `Intl` do resto do app). */
const BCP47: Record<Lang, string> = { pt: 'pt-BR', en: 'en-US', es: 'es-ES', de: 'de-DE', fr: 'fr-FR', it: 'it-IT', pl: 'pl-PL' };

const UNIDADES = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
/** Base binária do tamanho de arquivo (KB = 1024 B), a mesma do gerenciador de arquivos. */
const BASE_BYTES = 1024;

/** Assinatura de 8 bytes do PNG. */
const ASSINATURA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** `IHDR` em ASCII: tipo do primeiro chunk, que sempre carrega largura/altura. */
const TIPO_IHDR = [0x49, 0x48, 0x44, 0x52];
/** Assinatura + tamanho (4) + tipo (4) + largura e altura (8 bytes). */
export const CABECALHO_IHDR_BYTES = 24;

/** Extensão aceita de um nome de arquivo (`null` para qualquer outra); não valida o resto do nome. */
export function extensaoDaCaptura(nome: string): ExtensaoCaptura | null {
  const ponto = nome.lastIndexOf('.');
  if (ponto <= 0 || ponto === nome.length - 1) return null;
  const extensao = nome.slice(ponto + 1).toLowerCase();
  return extensao === 'png' || extensao === 'exr' || extensao === 'mp4' ? extensao : null;
}

/** `true` quando a captura pode ser exibida em `<img>` (só PNG; EXR é HDR linear e MP4 é vídeo). */
export function previsualizavel(nome: string): boolean {
  return extensaoDaCaptura(nome) === 'png';
}

/** `true` quando a captura é um vídeo MP4 (abre no player, nunca em `<img>`). */
export function ehVideo(nome: string): boolean {
  return extensaoDaCaptura(nome) === 'mp4';
}

function lerU32(bytes: Uint8Array, inicio: number): number {
  return ((bytes[inicio]! << 24) >>> 0) + (bytes[inicio + 1]! << 16) + (bytes[inicio + 2]! << 8) + bytes[inicio + 3]!;
}

/**
 * Largura/altura do cabeçalho `IHDR` de um PNG (bytes 16..24, big-endian).
 *
 * Devolve `null` quando os bytes não são um PNG, quando faltam os 24 bytes do cabeçalho ou quando
 * o primeiro chunk não é `IHDR`. Nunca decodifica a imagem: só lê o cabeçalho.
 */
export function lerIhdrPng(bytes: Uint8Array): MedidaCaptura | null {
  if (bytes.length < CABECALHO_IHDR_BYTES) return null;
  if (!ASSINATURA_PNG.every((valor, i) => bytes[i] === valor)) return null;
  if (!TIPO_IHDR.every((valor, i) => bytes[12 + i] === valor)) return null;
  const largura = lerU32(bytes, 16);
  const altura = lerU32(bytes, 20);
  if (largura === 0 || altura === 0) return null;
  return { largura, altura };
}

/** Comparação por code point: determinística, independente do idioma (regra 10). */
function compararNome(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Ordena sem mutar a lista; empate na data cai no nome, então 3 execuções dão a mesma saída. */
export function ordenarCapturas(lista: readonly Captura[], ordem: OrdemCapturas): Captura[] {
  const copia = [...lista];
  if (ordem === 'nome') return copia.sort((a, b) => compararNome(a.nome, b.nome));
  const sinal = ordem === 'antigas' ? 1 : -1;
  return copia.sort(
    (a, b) => (a.modificadoEpochMs - b.modificadoEpochMs) * sinal || compararNome(a.nome, b.nome),
  );
}

/** Tamanho legível: base 1024, uma casa decimal no idioma ativo (`1,5 KB` / `1.5 KB`). */
export function formatarTamanho(bytes: number, lang: Lang): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < BASE_BYTES) return `${Math.round(bytes)} B`;
  let valor = bytes;
  let unidade = 0;
  while (valor >= BASE_BYTES && unidade < UNIDADES.length - 1) {
    valor /= BASE_BYTES;
    unidade += 1;
  }
  return `${fmtNum(valor, 1, lang)} ${UNIDADES[unidade]}`;
}

/** Data e hora no idioma ativo; `fuso` existe para o teste ser determinístico (o app usa o local). */
export function formatarData(epochMs: number, lang: Lang, fuso?: string): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '—';
  const opcoes: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' };
  if (fuso) opcoes.timeZone = fuso;
  return new Intl.DateTimeFormat(BCP47[lang], opcoes).format(new Date(epochMs));
}

/** Resolução conhecida pelos metadados de listagem (IHDR do host ou `.json` lateral), sem ler o PNG cheio. */
export function medidaDaCaptura(captura: Captura): MedidaCaptura | null {
  if (
    typeof captura.largura === 'number'
    && typeof captura.altura === 'number'
    && captura.largura > 0
    && captura.altura > 0
  ) {
    return { largura: captura.largura, altura: captura.altura };
  }
  const res = captura.metadados?.resolucao;
  if (res && res.largura > 0 && res.altura > 0) {
    return { largura: res.largura, altura: res.altura };
  }
  return null;
}

/** Resolução no formato da UI (`3840 × 2160`); `null` quando ainda não foi lida do arquivo. */
export function formatarResolucao(medida: MedidaCaptura | null | undefined): string {
  return medida ? `${medida.largura} × ${medida.altura}` : '—';
}
