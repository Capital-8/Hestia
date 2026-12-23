import { hachuraSimplificada, type HachuraDeTela, type SheetGroup, type ViewportParts } from '@hestia/render';
import { misturar } from './SheetGroupContent.tsx';

export type ConteudoCamada2d = Pick<SheetGroup, 'fills' | 'paths' | 'texts' | 'images'> & Pick<ViewportParts, 'hachuras'>;

/** Superfície mínima de contexto 2D usada pelo pintor (facilita testes em Node). */
export interface ContextoCamada2d {
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  fill(fillRule?: CanvasFillRule): void;
  stroke(): void;
  setLineDash(segments: number[]): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  fillText(text: string, x: number, y: number): void;
  drawImage?(img: unknown, x: number, y: number, w: number, h: number): void;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  globalAlpha: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
}

export interface OpcoesPintorCamada2d {
  larguraPx: number;
  alturaPx: number;
  vbX: number;
  vbY: number;
  vbW: number;
  vbH: number;
  H: number;
  zoomPxPorMm: number;
  aoCarregarImagem?: () => void;
  relogio?: () => number;
}

export interface PintorCamada2d {
  /** Executa fatias até atingir `orcamentoMs`. Devolve `true` enquanto restar trabalho; `false` ao concluir. */
  avancar(orcamentoMs?: number): boolean;
  readonly concluido: boolean;
}

const cacheImagens = new Map<string, HTMLImageElement>();

function obterImagem(src: string, aoCarregar?: () => void): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  const hit = cacheImagens.get(src);
  if (hit) {
    if (!hit.complete && aoCarregar) hit.addEventListener('load', aoCarregar, { once: true });
    return hit.complete && hit.naturalWidth > 0 ? hit : null;
  }
  const img = new Image();
  if (aoCarregar) img.addEventListener('load', aoCarregar, { once: true });
  img.src = src;
  cacheImagens.set(src, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function tracarPoligonos(ctx: ContextoCamada2d, polygons: readonly (readonly (readonly { x: number; y: number }[])[])[], H: number): void {
  ctx.beginPath();
  for (const poly of polygons) {
    for (const ring of poly) {
      if (ring.length === 0) continue;
      ctx.moveTo(ring[0]!.x, H - ring[0]!.y);
      for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i]!.x, H - ring[i]!.y);
      ctx.closePath();
    }
  }
}

/**
 * Pintor progressivo em `<canvas>` 2D para vistas de prancha muito densas.
 * Reproduz a mesma ordem de pintura, simplificação de hachuras e coordenadas do SVG (`GroupContent`),
 * cedendo a thread principal a cada 64 primitivos quando o orçamento do quadro é atingido.
 */
export function criarPintorCamada2d(
  ctx: ContextoCamada2d,
  g: ConteudoCamada2d,
  op: OpcoesPintorCamada2d,
): PintorCamada2d {
  const relogio = op.relogio ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const { larguraPx, alturaPx, vbX, vbY, vbW, vbH, H, zoomPxPorMm } = op;
  const sx = vbW > 0 ? larguraPx / vbW : 1;
  const sy = vbH > 0 ? alturaPx / vbH : 1;

  const hachuras = g.hachuras ?? [];
  let nHatchPaths = 0;
  for (const x of hachuras) nHatchPaths = Math.max(nHatchPaths, x.pathStart + x.pathCount);
  const simplificadas = hachuras.length > 0 ? hachuras.map((x) => hachuraSimplificada(x.pitchMm, zoomPxPorMm)) : null;
  const algumaSimples = simplificadas?.some(Boolean) ?? false;
  const pularFill = new Set<number>();
  const corDoFill = new Map<number, string>();
  const mediosSemBase: HachuraDeTela[] = [];
  if (algumaSimples && simplificadas) {
    hachuras.forEach((x, i) => {
      if (!simplificadas[i]) return;
      for (let k = x.fillStart; k < x.fillStart + x.fillCount; k++) pularFill.add(k);
      if (x.omitir) return;
      if (x.afterFill >= 0) {
        const base = corDoFill.get(x.afterFill) ?? g.fills[x.afterFill]?.color ?? '#ffffff';
        corDoFill.set(x.afterFill, misturar(base, x.color, x.cobertura));
      } else {
        mediosSemBase.push(x);
      }
    });
  }

  const fillsBase: number[] = [];
  const fillsArmadura: number[] = [];
  for (let k = 0; k < g.fills.length; k++) {
    if (pularFill.has(k)) continue;
    if ((g.fills[k]?.role ?? '').startsWith('armadura:')) fillsArmadura.push(k);
    else fillsBase.push(k);
  }
  const hatchEnd = Math.min(nHatchPaths, g.paths.length);
  const imagens = g.images ?? [];

  let iniciado = false;
  // Etapas: 0=mediosSemBase, 1=fillsBase, 2=images, 3=hatchPaths, 4=fillsArmadura, 5=paths, 6=texts, 7=fim
  let etapa = 0;
  let idx = 0;
  let estiloAtual = '';
  let pathAberto = false;
  let done = false;

  const fecharTraco = (): void => {
    if (pathAberto) {
      ctx.stroke();
      pathAberto = false;
    }
  };

  const garantirTransform = (): void => {
    if (!iniciado) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, larguraPx, alturaPx);
      ctx.setTransform(sx, 0, 0, sy, -vbX * sx, -vbY * sy);
      ctx.lineJoin = 'butt';
      ctx.lineCap = 'butt';
      iniciado = true;
    }
  };

  const desenharTraco = (s: SheetGroup['paths'][number]): void => {
    if (s.pts.length === 0) return;
    const d0 = s.dashMm ? s.dashMm[0] : 0;
    const d1 = s.dashMm ? s.dashMm[1] : 0;
    const chave = `${s.color}|${s.widthMm}|${s.dashMm ? `${d0},${d1}` : ''}`;
    if (chave !== estiloAtual) {
      fecharTraco();
      estiloAtual = chave;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.widthMm;
      ctx.setLineDash(s.dashMm ? [d0, d1] : []);
      ctx.beginPath();
      pathAberto = true;
    }
    ctx.moveTo(s.pts[0]!.x, H - s.pts[0]!.y);
    for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i]!.x, H - s.pts[i]!.y);
    if (s.closed) ctx.closePath();
  };

  return {
    get concluido(): boolean {
      return done;
    },
    avancar(orcamentoMs = 10): boolean {
      if (done) return false;
      garantirTransform();
      const t0 = relogio();
      let passos = 0;
      const deveCeder = (): boolean => {
        passos++;
        if (passos < 64 && orcamentoMs > 0) return false;
        passos = 0;
        return relogio() - t0 >= orcamentoMs;
      };

      while (etapa < 7) {
        if (etapa === 0) {
          if (idx >= mediosSemBase.length) { etapa = 1; idx = 0; continue; }
          const x = mediosSemBase[idx++]!;
          ctx.save();
          ctx.globalAlpha = x.cobertura;
          ctx.fillStyle = x.color;
          tracarPoligonos(ctx, x.polygons, H);
          ctx.fill('evenodd');
          ctx.restore();
          if (deveCeder()) return true;
        } else if (etapa === 1) {
          if (idx >= fillsBase.length) { etapa = 2; idx = 0; continue; }
          const k = fillsBase[idx++]!;
          const f = g.fills[k]!;
          ctx.fillStyle = corDoFill.get(k) ?? f.color;
          tracarPoligonos(ctx, f.polygons, H);
          ctx.fill('evenodd');
          if (deveCeder()) return true;
        } else if (etapa === 2) {
          if (idx >= imagens.length) {
            etapa = algumaSimples ? 4 : 3;
            idx = 0;
            estiloAtual = '';
            continue;
          }
          const im = imagens[idx++]!;
          const img = obterImagem(im.src, op.aoCarregarImagem);
          if (img && ctx.drawImage) ctx.drawImage(img, im.at.x, H - im.at.y - im.h, im.w, im.h);
          if (deveCeder()) return true;
        } else if (etapa === 3) {
          if (idx >= hatchEnd) { fecharTraco(); etapa = 4; idx = 0; continue; }
          desenharTraco(g.paths[idx++]!);
          if (deveCeder()) { fecharTraco(); estiloAtual = ''; return true; }
        } else if (etapa === 4) {
          if (idx >= fillsArmadura.length) { etapa = 5; idx = hatchEnd; estiloAtual = ''; continue; }
          const k = fillsArmadura[idx++]!;
          const f = g.fills[k]!;
          ctx.fillStyle = corDoFill.get(k) ?? f.color;
          tracarPoligonos(ctx, f.polygons, H);
          ctx.fill('evenodd');
          if (deveCeder()) return true;
        } else if (etapa === 5) {
          if (idx >= g.paths.length) { fecharTraco(); etapa = 6; idx = 0; ctx.setLineDash([]); continue; }
          desenharTraco(g.paths[idx++]!);
          if (deveCeder()) { fecharTraco(); estiloAtual = ''; return true; }
        } else if (etapa === 6) {
          if (idx >= g.texts.length) { etapa = 7; break; }
          const t = g.texts[idx++]!;
          ctx.save();
          ctx.translate(t.at.x, H - t.at.y);
          if (t.rotation) ctx.rotate((-t.rotation * Math.PI) / 180);
          ctx.font = `${t.sizeMm}px Helvetica, Arial, sans-serif`;
          ctx.fillStyle = t.color;
          ctx.textAlign = t.center ? 'center' : 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(t.text, 0, 0);
          ctx.restore();
          if (deveCeder()) return true;
        }
      }

      fecharTraco();
      done = true;
      return false;
    },
  };
}
