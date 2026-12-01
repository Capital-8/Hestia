/**
 * Matemática pura da `Janela` do kit (arrastar, redimensionar, manter dentro da área) e o mapa de tamanhos.
 * Sem DOM: testada em `kit.test.ts`. Todas as medidas em pixels CSS; a "área" é a caixa que contém a janela
 * (a tela, ou o contêiner quando a janela é `contida`).
 */

export interface Retangulo {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Area {
  w: number;
  h: number;
}

export interface Limites {
  minW: number;
  minH: number;
  /** `Infinity` = só a própria área limita. */
  maxW: number;
  maxH: number;
}

export type Direcao = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const DIRECOES: readonly Direcao[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

export type TamanhoJanela = 'P' | 'M' | 'G' | 'XG';

/** Dimensão nominal (largura/altura máxima) e mínimo por tamanho. Espelha as classes `.t-P/.t-M/.t-G/.t-XG` do kit.css. */
export const DIMENSOES: Record<TamanhoJanela, { w: number; h: number; minW: number; minH: number }> = {
  P: { w: 520, h: 560, minW: 320, minH: 160 },
  M: { w: 700, h: 660, minW: 400, minH: 200 },
  G: { w: 900, h: 720, minW: 480, minH: 240 },
  XG: { w: 1240, h: 790, minW: 640, minH: 400 },
};

/**
 * Tamanhos antigos do `Dialog` e de `FamiliaJanela` para os do kit: narrow→P, mid/ins→M, padrão/fam/wide→G, xl→XG.
 * `wide` NÃO força mais a altura da tela inteira (a janela cresce até o limite e o corpo rola).
 */
export const TAMANHO_LEGADO: Record<string, TamanhoJanela> = {
  '': 'G',
  narrow: 'P',
  mid: 'M',
  ins: 'M',
  fam: 'G',
  wide: 'G',
  xl: 'XG',
  P: 'P',
  M: 'M',
  G: 'G',
  XG: 'XG',
};

export function tamanhoDe(valor: string | undefined): TamanhoJanela {
  return TAMANHO_LEGADO[valor ?? ''] ?? 'G';
}

/** Limites efetivos: o mínimo do tamanho (ou o pedido) nunca passa da área, e o máximo nunca fica abaixo do mínimo. */
export function limitesDe(tamanho: TamanhoJanela, area: Area, min?: Partial<Area>, max?: Partial<Area>): Limites {
  const base = DIMENSOES[tamanho];
  const minW = Math.min(min?.w ?? base.minW, area.w);
  const minH = Math.min(min?.h ?? base.minH, area.h);
  return {
    minW,
    minH,
    maxW: Math.max(minW, Math.min(max?.w ?? Infinity, area.w)),
    maxH: Math.max(minH, Math.min(max?.h ?? Infinity, area.h)),
  };
}

const entre = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Mantém o retângulo inteiro dentro da área (a largura/altura é encolhida se não couber). */
export function manterDentro(r: Retangulo, area: Area): Retangulo {
  const w = Math.min(r.w, area.w);
  const h = Math.min(r.h, area.h);
  return { x: entre(r.x, 0, area.w - w), y: entre(r.y, 0, area.h - h), w, h };
}

/** Arrasta pelo título: desloca sem sair da área. */
export function mover(r: Retangulo, dx: number, dy: number, area: Area): Retangulo {
  return manterDentro({ ...r, x: r.x + dx, y: r.y + dy }, area);
}

/**
 * Um eixo do redimensionamento. `lado` 'ini' mexe na borda esquerda/superior (a oposta fica fixa), 'fim' na direita/inferior.
 * O tamanho respeita min/max e a borda arrastada não passa da área.
 */
function eixo(pos: number, tam: number, delta: number, lado: 'ini' | 'fim', min: number, max: number, area: number): [number, number] {
  if (lado === 'fim') {
    const t = entre(tam + delta, min, Math.min(max, area - pos));
    return [pos, t];
  }
  const fim = pos + tam;
  const t = entre(tam - delta, min, Math.min(max, fim));
  return [fim - t, t];
}

/** Redimensiona por uma borda/canto (`dir`) com o deslocamento do ponteiro, respeitando limites e a área. */
export function redimensionar(r: Retangulo, dir: Direcao, dx: number, dy: number, lim: Limites, area: Area): Retangulo {
  let { x, y, w, h } = r;
  if (dir.includes('e')) [x, w] = eixo(x, w, dx, 'fim', lim.minW, lim.maxW, area.w);
  if (dir.includes('w')) [x, w] = eixo(x, w, dx, 'ini', lim.minW, lim.maxW, area.w);
  if (dir.includes('s')) [y, h] = eixo(y, h, dy, 'fim', lim.minH, lim.maxH, area.h);
  if (dir.includes('n')) [y, h] = eixo(y, h, dy, 'ini', lim.minH, lim.maxH, area.h);
  return { x, y, w, h };
}

/** Ajusta um retângulo qualquer (salvo, vindo de outra tela) aos limites e à área atual. */
export function ajustar(r: Retangulo, lim: Limites, area: Area): Retangulo {
  const w = entre(r.w, lim.minW, Math.min(lim.maxW, area.w));
  const h = entre(r.h, lim.minH, Math.min(lim.maxH, area.h));
  return manterDentro({ x: r.x, y: r.y, w, h }, area);
}
