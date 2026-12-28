/**
 * Resolução de dependências para edição de parede (Bloco 2).
 *
 * Ao mover ou editar uma parede `W`, identifica apenas o conjunto afetado:
 * - a própria parede `W`;
 * - vizinhas de junção (encostando nas pontas antigas ou novas de `W`);
 * - portas/janelas hospedadas nessas paredes;
 * - pisos, lajes, forros, telhados e cortinas cuja caixa 2D toca a parede afetada (ou anexados ao telhado).
 *
 * Elementos fora do conjunto mantêm as malhas e referências anteriores sem reconstrução.
 * Controlado por `usarParedeRust` (`?paredeRust=0` desativa para fallback/comparação).
 */

import { isOpening, isWall, type Element, type Id, type Project, type Wall } from '@hestia/model';

const TOL_JUNCAO_M = 0.05;
const TOL_TOQUE_PLANO_M = 0.15;

function lerChaveInicial(): boolean {
  try {
    const search = (globalThis as { location?: { search?: string } }).location?.search;
    if (search && new URLSearchParams(search).get('paredeRust') === '0') return false;
  } catch {
    /* ambiente sem location */
  }
  return true;
}

let paredeRustAtiva = lerChaveInicial();

export function usarParedeRust(): boolean {
  return paredeRustAtiva;
}

export function definirParedeRust(ativa: boolean): void {
  paredeRustAtiva = ativa;
}

interface Caixa2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function expandir(c: Caixa2D, pad: number): Caixa2D {
  return { minX: c.minX - pad, minY: c.minY - pad, maxX: c.maxX + pad, maxY: c.maxY + pad };
}

function sobrepoe(a: Caixa2D, b: Caixa2D): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function caixaParede(w: Wall): Caixa2D {
  const half = Math.max(0.05, ((w as unknown as { thickness?: number }).thickness ?? 0.2) * 0.5);
  return {
    minX: Math.min(w.a.x, w.b.x) - half,
    minY: Math.min(w.a.y, w.b.y) - half,
    maxX: Math.max(w.a.x, w.b.x) + half,
    maxY: Math.max(w.a.y, w.b.y) + half,
  };
}

function pontosTocam(a: { x: number; y: number }, b: { x: number; y: number }, tol = TOL_JUNCAO_M): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tol;
}

function paredesTocam(a: Wall, b: Wall): boolean {
  return (
    pontosTocam(a.a, b.a) ||
    pontosTocam(a.a, b.b) ||
    pontosTocam(a.b, b.a) ||
    pontosTocam(a.b, b.b) ||
    sobrepoe(expandir(caixaParede(a), TOL_JUNCAO_M), caixaParede(b))
  );
}

function caixaDoElemento(el: Element): Caixa2D | null {
  const r = el as unknown as Record<string, unknown>;
  const poly = (r.outline ?? r.boundary ?? r.polygon) as Array<{ x: number; y: number }> | undefined;
  if (Array.isArray(poly) && poly.length >= 2) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }
  if (isWall(el)) return caixaParede(el);
  return null;
}

function elPareceCortina(el: Element): boolean {
  const k = el.kind as string;
  if (k === 'curtainWall' || k === 'curtain') return true;
  return isWall(el) && el.curtain !== undefined;
}

/** Parede elegível ao gerador rápido em Rust (reta, vertical e sem anexo de telhado/cortina). */
export function paredeElegivelParaRust(w: Wall): boolean {
  const r = w as unknown as Record<string, unknown>;
  if (r.arc !== undefined && r.arc !== null) return false;
  if (typeof r.bulge === 'number' && Math.abs(r.bulge) > 1e-6) return false;
  if (typeof r.tiltDeg === 'number' && Math.abs(r.tiltDeg) > 1e-6) return false;
  if (typeof r.slope === 'number' && Math.abs(r.slope) > 1e-6) return false;
  if (w.attachTopToRoof || w.attachTopRoofId || w.attachTopToCeilingId || w.attachBottomToFloor || w.attachTopToFloor) return false;
  if (w.curtain !== undefined) return false;
  return Number.isFinite(w.a.x) && Number.isFinite(w.a.y) && Number.isFinite(w.b.x) && Number.isFinite(w.b.y) && Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 1e-4;
}

export interface DependenciasParede {
  /** IDs de elementos que precisam ser reconstruídos (parede, vizinhas, vãos e apoios). */
  afetados: Set<Id>;
  /** Níveis tocados pela edição. */
  niveisAfetados: Set<Id>;
  /** Subconjunto elegível ao gerador nativo em Rust (paredes retas simples). */
  paredesRust: Id[];
  /** Paredes que exigem caminho TS completo (curva, inclinada, cortina, anexada a telhado). */
  paredesFallbackTs: Id[];
}

/**
 * Calcula o conjunto mínimo de elementos afetados por uma edição que alterou apenas paredes
 * (e/ou vãos hospedados). Devolve `null` se outros tipos de elemento mudaram.
 */
export function resolverDependenciasParede(antes: Project | null, agora: Project): DependenciasParede | null {
  if (!antes || antes === agora || antes.elements === agora.elements) return null;
  const a = antes as unknown as Record<string, unknown>;
  const b = agora as unknown as Record<string, unknown>;
  for (const chave of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (chave === 'elements' || chave === 'render' || chave === 'vento') continue;
    if (a[chave] !== b[chave]) return null;
  }

  const alteradas: Wall[] = [];
  const afetados = new Set<Id>();
  const niveisAfetados = new Set<Id>();
  const todosIds = new Set([...Object.keys(antes.elements), ...Object.keys(agora.elements)]);

  for (const id of todosIds) {
    const prev = antes.elements[id];
    const next = agora.elements[id];
    if (prev === next) continue;
    if (prev && next && isWall(prev) && isWall(next)) {
      alteradas.push(prev, next);
      afetados.add(id);
      if (prev.levelId) niveisAfetados.add(prev.levelId);
      if (next.levelId) niveisAfetados.add(next.levelId);
      continue;
    }
    if (!prev && next && isWall(next)) {
      alteradas.push(next);
      afetados.add(id);
      if (next.levelId) niveisAfetados.add(next.levelId);
      continue;
    }
    if (prev && !next && isWall(prev)) {
      alteradas.push(prev);
      afetados.add(id);
      if (prev.levelId) niveisAfetados.add(prev.levelId);
      continue;
    }
    if (prev && next && isOpening(prev) && isOpening(next) && prev.hostId === next.hostId) {
      const host = agora.elements[next.hostId];
      if (host && isWall(host)) {
        alteradas.push(host);
        afetados.add(id);
        afetados.add(host.id);
        if (host.levelId) niveisAfetados.add(host.levelId);
        continue;
      }
    }
    return null;
  }

  if (alteradas.length === 0) return null;

  // Vizinhas de junção (tocando pontas antigas ou novas).
  const caixas = alteradas.map((w) => expandir(caixaParede(w), TOL_TOQUE_PLANO_M));
  const paredesAfetadas = new Set<Id>();
  for (const w of alteradas) paredesAfetadas.add(w.id);

  for (const el of Object.values(agora.elements)) {
    if (isWall(el)) {
      if (alteradas.some((w) => w.levelId === el.levelId && paredesTocam(w, el))) {
        afetados.add(el.id);
        paredesAfetadas.add(el.id);
      }
      continue;
    }
    if (isOpening(el)) {
      if (paredesAfetadas.has(el.hostId)) afetados.add(el.id);
      continue;
    }
    if (el.kind === 'floor' || el.kind === 'slab' || el.kind === 'ceiling' || el.kind === 'roof' || elPareceCortina(el)) {
      const c = caixaDoElemento(el);
      if (c && caixas.some((wBox) => sobrepoe(wBox, c))) {
        afetados.add(el.id);
        const lv = (el as { levelId?: Id }).levelId;
        if (lv) niveisAfetados.add(lv);
      }
    }
  }

  // Garante inclusão dos vãos hospedados pelas vizinhas descobertas na passada anterior.
  for (const el of Object.values(agora.elements)) {
    if (isOpening(el) && paredesAfetadas.has(el.hostId)) afetados.add(el.id);
  }

  const paredesRust: Id[] = [];
  const paredesFallbackTs: Id[] = [];
  for (const wid of paredesAfetadas) {
    const el = agora.elements[wid];
    if (!el || !isWall(el)) continue;
    if (paredeRustAtiva && paredeElegivelParaRust(el)) paredesRust.push(wid);
    else paredesFallbackTs.push(wid);
  }
  paredesRust.sort();
  paredesFallbackTs.sort();

  return { afetados, niveisAfetados, paredesRust, paredesFallbackTs };
}
