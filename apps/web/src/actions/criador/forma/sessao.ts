/**
 * Referências abertas na conversa: imagem, câmera e curvas traçadas. Ficam SÓ na memória do app, nunca no projeto.
 * A leitura e a escrita de PNG/JPEG são do navegador; o teste troca as duas.
 */

import { ActionError } from '@hestia/action-api';
import type { JsonObject } from '../../content/common.ts';
import type { Rotulo } from './desenho.ts';
import { gradiente, type Gradiente, type Raster } from './imagem.ts';
import type { V2, V3 } from './linear.ts';
import type { Mapa } from './partes/mapa.ts';
import type { CameraFoto, Vista } from './vista.ts';

export interface Plano {
  eixo: 'x' | 'y' | 'z';
  valor: number;
}

export interface Curva {
  id: string;
  refId: string;
  /** Traçado na foto (px). */
  px: V2[];
  plano?: Plano;
  /** Polilinha densa em mm (só com plano). */
  mm?: V3[];
  fechada: boolean;
  /** Pontos de controle com marca de quina, no plano. */
  controle?: { p: V2; quina: boolean }[];
}

export interface Referencia {
  id: string;
  raster: Raster;
  vista?: Vista;
  /** Câmera recuperada da foto (desenho ortogonal não tem). */
  camera?: CameraFoto;
  /** Borda calculada na primeira vez que se traça. */
  borda?: Gradiente;
}

/** Imagem devolvida por uma ação: vai no campo `imagemBase64` do resultado (PNG). */
export interface ImagemPng {
  imagemBase64: string;
  width: number;
  height: number;
}

const MAX_BASE64 = 8_000_000;
const MAX_REFERENCIAS = 24;

/** Receita de um corpo gerado pelos contornos, para recortar e ajustar sem repetir tudo. */
export interface CorpoGuardado {
  spec: JsonObject;
  ids: string[];
}

const corposGerados = new Map<string, CorpoGuardado>();
export const guardarCorpo = (familiaId: string, id: string, c: CorpoGuardado): void => void corposGerados.set(`${familiaId}/${id}`, c);
export const lerCorpo = (familiaId: string, id: string): CorpoGuardado | undefined => corposGerados.get(`${familiaId}/${id}`);

const referencias = new Map<string, Referencia>();
/** Mapa de partes de cada referência (criador.mapear). */
export const mapas = new Map<string, Mapa>();
const curvas = new Map<string, Curva>();
const anexos = new Map<string, string>();

type Decodificador = (bytes: Uint8Array, mime: string) => Promise<Raster>;
type Codificador = (r: Raster, rotulos: readonly Rotulo[]) => Promise<ImagemPng>;

async function decodificarNoNavegador(bytes: Uint8Array, mime: string): Promise<Raster> {
  const imagem = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }));
  const escala = Math.min(1, 2000 / Math.max(imagem.width, imagem.height));
  const w = Math.round(imagem.width * escala);
  const h = Math.round(imagem.height * escala);
  const tela = new OffscreenCanvas(w, h);
  const c = tela.getContext('2d')!;
  c.drawImage(imagem, 0, 0, w, h);
  const d = c.getImageData(0, 0, w, h).data;
  const rgb = new Uint8ClampedArray(w * h * 3);
  for (let i = 0; i < w * h; i++) rgb.set([d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!], i * 3);
  return { largura: w, altura: h, rgb };
}

async function codificarNoNavegador(r: Raster, rotulos: readonly Rotulo[]): Promise<ImagemPng> {
  const tela = new OffscreenCanvas(r.largura, r.altura);
  const c = tela.getContext('2d')!;
  const dados = c.createImageData(r.largura, r.altura);
  for (let i = 0; i < r.largura * r.altura; i++) dados.data.set([r.rgb[i * 3]!, r.rgb[i * 3 + 1]!, r.rgb[i * 3 + 2]!, 255], i * 4);
  c.putImageData(dados, 0, 0);
  c.font = 'bold 15px sans-serif';
  c.lineWidth = 3;
  c.strokeStyle = '#000';
  for (const t of rotulos) {
    c.strokeText(t.texto, t.em[0] + 5, t.em[1] - 5);
    c.fillStyle = `rgb(${t.cor.join(',')})`;
    c.fillText(t.texto, t.em[0] + 5, t.em[1] - 5);
  }
  // PNG reduzido: cabe no limite de imagem da conversa e no canal do MCP.
  const escala = Math.min(1, 1100 / r.largura);
  const [w, h] = [Math.round(r.largura * escala), Math.round(r.altura * escala)];
  const menor = new OffscreenCanvas(w, h);
  menor.getContext('2d')!.drawImage(tela, 0, 0, w, h);
  const bytes = new Uint8Array(await (await menor.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let texto = '';
  for (let i = 0; i < bytes.length; i += 32768) texto += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { imagemBase64: btoa(texto), width: w, height: h };
}

let decodificador: Decodificador = decodificarNoNavegador;
let codificador: Codificador = codificarNoNavegador;

export function definirCodecs(d: Decodificador, c: Codificador): void {
  decodificador = d;
  codificador = c;
}

export const codificar = (r: Raster, rotulos: readonly Rotulo[]): Promise<ImagemPng> => codificador(r, rotulos);

/** Para o chat: guarda uma imagem anexada na conversa; a IA a abre com `criador.referencia {anexo}`. */
export function registrarImagemReferencia(nome: string, base64: string): void {
  anexos.set(nome, base64);
}

export function limparReferencias(): void {
  referencias.clear();
  curvas.clear();
  anexos.clear();
  corposGerados.clear();
  mapas.clear();
}

/** PNG ou JPEG em base64 (pelos primeiros bytes, não pela extensão). */
export async function lerImagem(dados: string | undefined, anexo: string | undefined): Promise<Raster> {
  const base64 = dados ?? (anexo === undefined ? undefined : anexos.get(anexo));
  if (base64 === undefined) {
    throw new ActionError('invalid_params', anexo === undefined ? 'mande a imagem ("caminho" no MCP, "anexo" na conversa)' : `anexo "${anexo}" não existe nesta conversa`);
  }
  if (base64.length > MAX_BASE64) throw new ActionError('invalid_params', 'imagem grande demais (máximo 6 MB); reduza e tente de novo');
  const limpo = base64.replace(/^data:[^,]*,/, '');
  const mime = limpo.startsWith('iVBORw0KGgo') ? 'image/png' : limpo.startsWith('/9j/') ? 'image/jpeg' : null;
  if (!mime) throw new ActionError('invalid_params', 'só PNG ou JPEG');
  try {
    return await decodificador(Uint8Array.from(atob(limpo), (c) => c.charCodeAt(0)), mime);
  } catch (e) {
    throw new ActionError('invalid_params', `não consegui ler a imagem: ${(e as Error).message}`);
  }
}

export function guardarReferencia(r: Referencia): void {
  referencias.delete(r.id);
  referencias.set(r.id, r);
  while (referencias.size > MAX_REFERENCIAS) referencias.delete(referencias.keys().next().value!);
}

export function lerReferencia(id: string): Referencia {
  const r = referencias.get(id);
  if (!r) throw new ActionError('not_found', `referência "${id}" não está aberta (abertas: ${[...referencias.keys()].join(', ') || 'nenhuma'}). Use criador.referencia.`);
  return r;
}

export const referenciasAbertas = (): Referencia[] => [...referencias.values()];

export const bordaDe = (r: Referencia): Gradiente => (r.borda ??= gradiente(r.raster));

export function guardarCurva(c: Curva): void {
  curvas.set(c.id, c);
}

export function lerCurva(id: string): Curva {
  const c = curvas.get(id);
  if (!c) throw new ActionError('not_found', `curva "${id}" não existe (traçadas: ${[...curvas.keys()].join(', ') || 'nenhuma'}). Use criador.tracar.`);
  return c;
}

export const curvasDe = (refId: string): Curva[] => [...curvas.values()].filter((c) => c.refId === refId);
