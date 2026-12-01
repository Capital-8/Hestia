import { safeGet, safeRemove, safeSet } from '../../editor/storage.ts';
import type { Retangulo } from './geometria.ts';

/** Chave do retângulo guardado de uma janela. O `id` precisa ser estável entre idiomas (não use o título traduzido). */
export const chaveJanela = (id: string): string => `hestia.janela.${id}`;

const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Valida o texto guardado: lixo, JSON quebrado ou medidas inválidas viram `null` (a janela abre no padrão). */
export function lerRetangulo(texto: string | null): Retangulo | null {
  if (texto === null) return null;
  try {
    const o: unknown = JSON.parse(texto);
    if (typeof o !== 'object' || o === null) return null;
    const { x, y, w, h } = o as Record<string, unknown>;
    if (!finito(x) || !finito(y) || !finito(w) || !finito(h) || w < 1 || h < 1) return null;
    return { x, y, w, h };
  } catch {
    return null;
  }
}

export const carregarJanela = (id: string): Retangulo | null => lerRetangulo(safeGet(chaveJanela(id)));

export function guardarJanela(id: string, r: Retangulo): void {
  safeSet(chaveJanela(id), JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }));
}

export const esquecerJanela = (id: string): void => safeRemove(chaveJanela(id));
