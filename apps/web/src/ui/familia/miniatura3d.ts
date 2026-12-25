import { resolverFamilia, type CorpoResolvido } from '@hestia/engine';
import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import { VisualizadorFamilia } from '@hestia/render';
import { texturas3d } from '../../editor/texturas3d.ts';
import { useUi } from '../../editor/state.ts';
import { montarMateriaisFamilia } from './familiaMateriais3d.ts';

/*
 * Miniatura 3D da galeria "Novo componente": o MESMO visualizador do editor de móveis, com os mesmos materiais da
 * biblioteca única (cor, textura e rugosidade), uma única vez por modelo (cache). Só os geradores (que desenham corpos)
 * usam a miniatura 3D; o resto da galeria continua com a elevação esquemática.
 */

const cache = new Map<string, string>();
const CACHE_MAX = 128;
let canvas: HTMLCanvasElement | null = null;
let visualizador: VisualizadorFamilia | null = null;

export function temMiniatura3d(_f: Familia): boolean {
  return typeof document !== 'undefined' && webglDisponivel();
}

let webgl: boolean | null = null;
function webglDisponivel(): boolean {
  if (webgl === null) {
    // A planta principal já subiu um contexto WebGL: sondar de novo criaria um contexto descartável (centenas de ms em GPU lenta).
    const gpu = useUi.getState().gpu;
    if (gpu === 'webgl2') {
      webgl = true;
      return webgl;
    }
    try {
      webgl = document.createElement('canvas').getContext('webgl2') !== null || document.createElement('canvas').getContext('webgl') !== null;
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

export function miniatura3dEmCache(f: Familia): string | null {
  return cache.get(f.id) ?? null;
}

/** Gera (ou devolve do cache) a imagem 3D do tipo padrão da família; `null` sem WebGL. */
export function miniatura3dDaFamilia(f: Familia, largura = 520, altura = 360): string | null {
  const guardada = cache.get(f.id);
  if (guardada !== undefined) {
    cache.delete(f.id);
    cache.set(f.id, guardada);
    return guardada;
  }
  try {
    if (typeof document === 'undefined') return null;
    const mats = montarMateriaisFamilia();
    const r = resolverFamilia(f, { biblioteca: (id: string) => familiaDaBiblioteca(id) });
    if (canvas === null || visualizador === null) {
      canvas = document.createElement('canvas');
      canvas.width = largura;
      canvas.height = altura;
      visualizador = new VisualizadorFamilia(canvas, { materiais: mats.cores, materiaisVisuais: mats.porId, texturas: texturas3d });
    }
    visualizador.redimensionar(largura, altura);
    visualizador.definirMateriais(mats.cores);
    visualizador.definirMateriaisVisuais(mats.porId, texturas3d, mats.projeto);
    visualizador.definirPecas(r.pecas);
    visualizador.definirCorpos((r.corpos ?? []) as CorpoResolvido[]);
    visualizador.definirSubstituirPecasPorCorpos(f.corposSubstituemPecas3d === true);
    visualizador.vista('iso');
    // Desenha e enquadra direto do canvas: a imagem recortada é a que vale. O PNG do quadro inteiro (`capturar`) só é gerado se o
    // recorte falhar (antes era codificado sempre, e depois descartado: um PNG a mais por miniatura).
    if (!visualizador.desenharAgora()) return null;
    let url = enquadrarImagem(canvas);
    if (url === null) {
      const bruta = visualizador.capturar();
      if (bruta === '' || bruta === 'data:,') return null;
      url = bruta;
    }
    if (cache.size >= CACHE_MAX) {
      const primeira = cache.keys().next().value;
      if (primeira !== undefined) cache.delete(primeira);
    }
    cache.set(f.id, url);
    return url;
  } catch {
    return null;
  }
}

/** Esquece a imagem do modelo (ex.: quando chegam as texturas): a galeria gera de novo com o material completo. */
export function limparMiniatura3d(f: Familia): void {
  cache.delete(f.id);
}

/** Recorta o fundo liso ao redor do objeto e o amplia para preencher a miniatura (o enquadramento do editor deixa margem). */
function enquadrarImagem(origem: HTMLCanvasElement): string | null {
  const destino = document.createElement('canvas');
  const w = origem.width;
  const h = origem.height;
  // O canvas WebGL não lê pixels em 2D; copia para um canvas 2D antes de medir.
  const copia = document.createElement('canvas');
  copia.width = w;
  copia.height = h;
  const c2 = copia.getContext('2d');
  if (c2 === null) return null;
  c2.drawImage(origem, 0, 0);
  const dados = c2.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if ((dados[i + 3] ?? 0) > 16) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0 || y1 < y0) return null;
  const margem = 10;
  x0 = Math.max(0, x0 - margem);
  y0 = Math.max(0, y0 - margem);
  x1 = Math.min(w - 1, x1 + margem);
  y1 = Math.min(h - 1, y1 + margem);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const k = Math.min(w / cw, h / ch);
  destino.width = w;
  destino.height = h;
  const d2 = destino.getContext('2d');
  if (d2 === null) return null;
  d2.drawImage(copia, x0, y0, cw, ch, (w - cw * k) / 2, (h - ch * k) / 2, cw * k, ch * k);
  return destino.toDataURL('image/png');
}
