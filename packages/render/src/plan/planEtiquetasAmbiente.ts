import { enclosedRooms, resolveRooms } from '@hestia/engine';
import type { Project } from '@hestia/model';
import { pointInPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import { FONTE_ETIQUETA_MM, type EtiquetaMep } from './planEtiquetasMep.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import type { FillOp, LabelOp, StrokeOp } from './types.ts';

/*
 * Posicionamento das etiquetas de ponto elétrico do lado do ambiente (ficha elet-etiq): a direção inicial sai da face da
 * parede (contorno do ambiente) para dentro da sala, em mm de papel; os passos de deslocamento seguem os eixos local da
 * parede e normal, e a caixa inteira precisa caber no polígono do ambiente.
 */

/** Margem (mm de papel) entre a face da parede (ou o símbolo) e a caixa da etiqueta. */
const MARGEM_ETIQUETA_MM = 2;
/** Passo base (mm de papel) do deslocamento local. */
const PASSO_LOCAL_MM = 3.5;
/** Anéis de passos locais (tangente e normal) procurados antes de desistir da etiqueta. */
const ANEIS_LOCAIS = 12;
/** Distância máxima (m) do ponto até o contorno do ambiente para usar a normal da parede. */
const ALCANCE_PAREDE_M = 0.45;
/** Lado máximo (m) da caixa de um símbolo que passa a servir de obstáculo (tubos e móveis compridos ficam de fora). */
const LADO_MAX_OBSTACULO_M = 1.5;

const DIR_PADRAO: Vec2 = { x: Math.SQRT1_2, y: Math.SQRT1_2 };

function distanciaAoSegmento(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

interface AmbienteNoPonto {
  poligono: Polygon;
  normal?: Vec2;
}

/** Ambiente da sala e, se o ponto está junto da parede, a normal da face apontando para dentro do ambiente. */
function ambienteNoPonto(poligonos: readonly Polygon[], at: Vec2): AmbienteNoPonto | null {
  let melhor: { poligono: Polygon; dist: number; normal: Vec2 } | null = null;
  for (const poligono of poligonos) {
    for (const ring of poligono) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const dist = distanciaAoSegmento(at, a, b);
        if (melhor && dist >= melhor.dist - 1e-12) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-9) continue;
        const n1: Vec2 = { x: -dy / len, y: dx / len };
        const meio: Vec2 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const eps = 0.01;
        const ladoPositivo = pointInPolygon({ x: meio.x + n1.x * eps, y: meio.y + n1.y * eps }, poligono);
        const normal: Vec2 = ladoPositivo ? n1 : { x: -n1.x, y: -n1.y };
        melhor = { poligono, dist, normal };
      }
    }
  }
  if (melhor && melhor.dist <= ALCANCE_PAREDE_M) return { poligono: melhor.poligono, normal: melhor.normal };
  const contem = poligonos.find((q) => pointInPolygon(at, q));
  return contem ? { poligono: contem } : null;
}

/** Passos locais em mm de papel (tangente primeiro, depois a normal para dentro do ambiente), por direção. */
const CACHE_PASSOS = new Map<string, readonly (readonly [number, number])[]>();

function passosPara(direcao: Vec2): readonly (readonly [number, number])[] {
  const key = `${Math.round(direcao.x * 1e4)}|${Math.round(direcao.y * 1e4)}`;
  const guardado = CACHE_PASSOS.get(key);
  if (guardado) return guardado;
  // Eixos no modelo: normal para dentro (direcao) e tangente ao longo da parede. `desvio` usa y da tela (para baixo).
  const ux = direcao.x;
  const uy = -direcao.y;
  const tx = -uy;
  const ty = ux;
  const pares: Array<[number, number, number]> = [];
  for (let a = -ANEIS_LOCAIS; a <= ANEIS_LOCAIS; a++) {
    for (let b = -ANEIS_LOCAIS; b <= ANEIS_LOCAIS; b++) {
      if (a === 0 && b === 0) continue;
      const peso = Math.abs(a) + Math.abs(b) * 1.15 + (b < 0 ? 0.05 : 0);
      pares.push([a, b, peso]);
    }
  }
  pares.sort((p, q) => p[2] - q[2] || Math.abs(p[1]) - Math.abs(q[1]) || q[0] - p[0] || p[1] - q[1]);
  const out = pares.map(([a, b]): [number, number] => [
    (tx * a + ux * b) * PASSO_LOCAL_MM,
    (ty * a + uy * b) * PASSO_LOCAL_MM,
  ]);
  if (CACHE_PASSOS.size > 128) CACHE_PASSOS.clear();
  CACHE_PASSOS.set(key, out);
  return out;
}

/** Desvio inicial (mm de papel) que deixa a caixa da etiqueta inteira do lado de dentro, a `MARGEM` da face/símbolo. */
function desvioParaDentro(label: LabelOp, direcao: Vec2): { mm: number; ux: number; uy: number } {
  const fontMm = label.papel?.fontMm ?? FONTE_ETIQUETA_MM;
  const ux = direcao.x;
  const uy = -direcao.y;
  const w = Math.max(1, label.text.length) * fontMm * 0.6;
  const h = fontMm * 1.2;
  const t = ((label.rotation ?? 0) * Math.PI) / 180;
  const hx = (Math.abs(w * Math.cos(t)) + Math.abs(h * Math.sin(t))) / 2;
  const hy = (Math.abs(w * Math.sin(t)) + Math.abs(h * Math.cos(t))) / 2;
  const extensao = Math.abs(ux) * hx + Math.abs(uy) * hy;
  return { mm: MARGEM_ETIQUETA_MM + extensao, ux, uy };
}

/**
 * Ajusta as etiquetas de ponto elétrico ao ambiente do nível: desvio inicial em mm de papel para dentro da sala e
 * restrição de caixa dentro do polígono do ambiente com passos locais. Etiquetas sem ponto de origem (tubo, conexão)
 * passam intactas.
 */
export function ajustarEtiquetasAoAmbiente(p: Project, levelId: string, itens: readonly EtiquetaMep[]): EtiquetaMep[] {
  if (itens.length === 0) return [];
  const rooms = !itens.some((it) => it.componenteId !== undefined)
    ? []
    : (() => {
        const resolvidos = resolveRooms(p, levelId).flatMap((r) => (r.polygon ? [r.polygon] : []));
        return resolvidos.length > 0 ? resolvidos : enclosedRooms(p, levelId);
      })();
  const ambientes = new Map<string, AmbienteNoPonto | null>();
  return itens.map((it) => {
    const id = it.componenteId;
    if (!id || !it.campo || !it.label.papel) return it;
    const e = p.elements[id];
    if (e?.kind !== 'component') return it;
    let ambiente = ambientes.get(id);
    if (ambiente === undefined) {
      ambiente = rooms.length > 0 ? ambienteNoPonto(rooms, { x: e.x, y: e.y }) : null;
      ambientes.set(id, ambiente);
    }
    const direcao = ambiente?.normal ?? DIR_PADRAO;
    const label: LabelOp = {
      ...it.label,
      papel: { ...it.label.papel, desvio: desvioParaDentro(it.label, direcao) },
    };
    const posicionamento = {
      ...(ambiente ? { poligono: ambiente.poligono } : {}),
      passos: passosPara(direcao),
    };
    return { ...it, label, posicionamento };
  });
}

/** Caixa (m) das ops novas de um componente, se o desenho for pequeno o bastante para contar como símbolo. */
export function caixaDasOpsDoComponente(
  fills: readonly FillOp[],
  strokes: readonly StrokeOp[],
  inicioFills: number,
  inicioAereos: number,
  aereos: readonly FillOp[],
  inicioStrokes: number,
): CaixaRotulo | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const ponto = (q: Vec2): void => {
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
  };
  const poligonos = (lista: readonly FillOp[], inicio: number): void => {
    for (let i = inicio; i < lista.length; i++) {
      for (const poly of lista[i]!.polygons) for (const ring of poly) for (const q of ring) ponto(q);
    }
  };
  poligonos(fills, inicioFills);
  poligonos(aereos, inicioAereos);
  for (let i = inicioStrokes; i < strokes.length; i++) {
    for (const q of strokes[i]!.pts) ponto(q);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  if (maxX - minX > LADO_MAX_OBSTACULO_M || maxY - minY > LADO_MAX_OBSTACULO_M) return null;
  return { minX, minY, maxX, maxY };
}
