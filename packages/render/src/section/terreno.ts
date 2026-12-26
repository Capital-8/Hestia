/* eslint-disable max-lines -- desenho do terreno no corte com a geometria/cache da faixa de solo no mesmo módulo (ficha solo-corte). */
import { difference, differenceClipper, intersection, offsetMulti, pointInMulti, unionClipper, type MultiPolygon, type Ring } from '@hestia/geom';
import { emSegmentosDoCorte, guardaCorpoNoPonto, mapaCorteAterroLigado, guardaCorposNaCaixa, linhasVisiveisGC, planoDaSecao, recortarLinhaTerrenoAoLance, servicoTerreno, ServicoTerreno, type LinhaCorteTN, type LinhaVistaGC, type SectionLine, type SectionResult } from '@hestia/engine';
import { materialDeSolo, materialDoCatalogoUnico, soloDoTerreno, wallThicknessOf, type HatchKind, type Id, type Material, type Project, type SectionView, type Terrain } from '@hestia/model';
import { mix } from '../plan/color.ts';
import { ALFA_MAPA, COR_ATERRO, COR_CORTE } from '../plan/terrenoMapa.ts';
import type { PlanPaint } from '../plan/style.ts';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';

type Pt = { x: number; y: number };

/** Cor do solo sem material nem cor própria (a mesma do 3D). */
export const COR_PADRAO_TERRENO = '#b5a27a';
/** [traço, vão] do perfil do terreno existente (papel 1), em px. */
export const TRACO_PERFIL_EXISTENTE: [number, number] = [6, 4];
/** Altura da faixa de solo abaixo da linha do terreno, em mm de papel. */
export const FAIXA_TERRENO_MM = 8;
/** Largura da faixa de solo em volta das peças enterradas cortadas, em mm de papel. */
export const FAIXA_PECA_MM = 5;

/**
 * Terreno no corte e na elevação (ficha V3): as linhas vêm do kernel (`terreno_corte`) em `(s, z)` do plano da vista, as mesmas coordenadas do resto
 * do desenho, e o mecanismo é o do guarda-corpo (`section/guardaCorpo.ts`): camada própria fora do `SectionResult`, visibilidade pelo `hidden` e
 * pela categoria, seleção e realce sobre as mesmas linhas desenhadas. Nenhum caminho TS gera o perfil: sem kernel pronto nada é desenhado. O lote
 * não entra, e a região só altera o perfil (superfície proposta); nenhuma das duas é desenhada como elemento.
 * Papel 0 (cortado): contorno de corte da categoria `site` e preenchimento (hachura do material, senão cor sólida); papel 1 (perfil existente):
 * tracejado fino; papel 2 (silhueta): linha fina; papel 3 (silhueta do existente): tracejado fino, como o papel 1.
 * Com o mapa de corte e aterro ligado, o perfil proposto e o existente do mesmo terreno delimitam polígonos de corte (existente acima) e de aterro
 * (proposto acima), nas cores e na transparência do mapa da planta (`corteAterroNaSecaoOps`).
 */

/** Como a vista pinta (vêm do desenho do corte: arame e detalhe grosso sem preenchimento, hachura com o zoom mínimo, meio-tom da categoria). */
export interface OpcoesTerrenoCorte {
  noFill: boolean;
  hatchFor: (kind: HatchKind | undefined, color: string, paint?: PlanPaint) => FillOp['hatch'];
  halftone: (color: string, paint: PlanPaint) => string;
  /** Cor do preenchimento do solo cortado; padrão `halftone` (estilo de prancha devolve o papel). */
  fillColor?: (color: string, paint: PlanPaint) => string;
  /** Cor da hachura do solo cortado; padrão `halftone` (estilo de prancha devolve o cinza neutro). */
  hatchColor?: (color: string, paint: PlanPaint) => string;
  /** Cor do contorno do solo cortado; padrão `halftone` (estilo de prancha devolve a tinta cheia). */
  cutLineColor?: (color: string, paint: PlanPaint) => string;
  /** Região em (s, z) que o solo cortado não ocupa (a caixa da piscina cortada): o preenchimento e o contorno do solo saem recortados por ela. */
  recorte?: MultiPolygon;
  /** Denominador da escala da vista (100 = 1:100); ausente usa `paint.escala` ou 100. */
  escala?: number;
}

export interface OpsTerrenoCorte {
  fills: FillOp[];
  strokes: StrokeOp[];
  /** Contorno azul do modo Reveal, para entrar depois do desenho (como o das outras categorias). */
  reveal: StrokeOp[];
}

const ORDEM_PAPEL = { silhuetaExistente: 0, silhueta: 1, perfilExistente: 2, cortado: 3 } as const;

/**
 * Linhas do terreno visíveis no plano da vista: vazias sem terreno no projeto, sem plano, sem kernel pronto ou com o terreno oculto. O corte não
 * depende do nível: todo terreno do projeto aparece. Ordenadas do mais longe ao mais perto (silhueta, perfil existente, cortado).
 */
const deslocarLinhaTerreno = (l: LinhaCorteTN, offset: number): LinhaCorteTN => ({
  ...l,
  pontos: offset === 0 ? l.pontos : l.pontos.map((q) => ({ s: q.s + offset, z: q.z })),
});

/** Corte do terreno pelo plano (reto ou segmentado), já no eixo `s` acumulado do edifício. */
function corteTerrenoNoPlano(p: Project, plano: SectionLine): LinhaCorteTN[] | null {
  return emSegmentosDoCorte(
    plano,
    (seg) => servicoTerreno().corte(p, { x: seg.a.x, y: seg.a.y }, { x: seg.b.x - seg.a.x, y: seg.b.y - seg.a.y }, seg.depth, null),
    deslocarLinhaTerreno,
    recortarLinhaTerrenoAoLance,
  );
}

export function linhasDoTerrenoNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined): LinhaCorteTN[] {
  if (!ServicoTerreno.temTerreno(p)) return [];
  const plano = planoDaSecao(s);
  if (!plano) return [];
  const r = corteTerrenoNoPlano(p, plano);
  if (!r) return [];
  return r.filter((l) => l.pontos.length >= 2 && !hidden?.has(l.terrenoId)).sort((a, b) => ORDEM_PAPEL[a.papel] - ORDEM_PAPEL[b.papel]);
}

const emPlano = (l: LinhaCorteTN): Pt[] => l.pontos.map((q) => ({ x: q.s, y: q.z }));

/** Linhas de corte do kernel antes do filtro de visibilidade (identidade da resposta do serviço é a chave do cache). */
function linhasBrutasDoTerreno(p: Project, s: SectionResult): LinhaCorteTN[] | null {
  if (!ServicoTerreno.temTerreno(p)) return null;
  const plano = planoDaSecao(s);
  if (!plano) return null;
  return corteTerrenoNoPlano(p, plano);
}

type OrigemGeometrica = { footingId?: Id; pileId?: Id; beamId?: Id; poolId?: Id; wallId?: Id };

/** Peças enterradas cortadas que ganham a faixa de 5 mm: sapata/bloco, baldrame/viga, estaca, piscina e muro de arrimo. */
const origemEnterrada = (o: OrigemGeometrica): boolean =>
  o.footingId !== undefined || o.pileId !== undefined || o.beamId !== undefined || o.poolId !== undefined || o.wallId !== undefined;

/** Polígonos das peças enterradas cortadas (já visíveis no resultado do corte). */
function poligonosEnterrados(s: SectionResult): MultiPolygon[] {
  const out: MultiPolygon[] = [];
  for (const r of s.cut) {
    if (r.parts) {
      for (const part of r.parts) if (origemEnterrada(part.origin as OrigemGeometrica)) out.push(part.polygons);
    } else if (r.sources.some((o) => origemEnterrada(o as OrigemGeometrica))) out.push(r.polygons);
  }
  return out;
}

/** Faixa de solo de `altura` abaixo do perfil do terreno, limitada à base do corpo cortado. Degraus verticais separam trechos. */
function faixasDaSuperficie(perfil: readonly Pt[], baseZ: number, altura: number): MultiPolygon {
  const out: MultiPolygon = [];
  let trecho: Pt[] = [];
  const fechar = (): void => {
    if (trecho.length >= 2) {
      const anel: Ring = [];
      for (const q of trecho) anel.push({ x: q.x, y: q.y });
      for (let i = trecho.length - 1; i >= 0; i--) {
        const q = trecho[i]!;
        anel.push({ x: q.x, y: Math.max(baseZ, q.y - altura) });
      }
      if (anel.length >= 3) out.push([anel]);
    }
    trecho = [];
  };
  for (let i = 0; i + 1 < perfil.length; i++) {
    const a = perfil[i]!, b = perfil[i + 1]!;
    if (Math.abs(b.x - a.x) < 1e-12) { fechar(); continue; }
    if (trecho.length === 0) trecho.push(a);
    else {
      const ultimo = trecho[trecho.length - 1]!;
      if (Math.abs(ultimo.x - a.x) > 1e-12 || Math.abs(ultimo.y - a.y) > 1e-12) trecho.push(a);
    }
    trecho.push(b);
  }
  fechar();
  return out;
}

/** Parâmetros (0..1) em que o segmento a→b cruza as arestas do recorte, mais os toques colineares das pontas. */
function parametrosNoRecorte(a: Pt, b: Pt, recorte: MultiPolygon): number[] {
  const ts = [0, 1];
  const rx = b.x - a.x, ry = b.y - a.y;
  const len2 = rx * rx + ry * ry;
  if (len2 < 1e-24) return ts;
  const add = (t: number): void => {
    if (t > 1e-12 && t < 1 - 1e-12) ts.push(t);
  };
  for (const poly of recorte) for (const ring of poly) {
    for (let i = 0; i < ring.length; i++) {
      const c = ring[i]!, d = ring[(i + 1) % ring.length]!;
      const sx = d.x - c.x, sy = d.y - c.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) > 1e-12) {
        const qx = c.x - a.x, qy = c.y - a.y;
        const t = (qx * sy - qy * sx) / den;
        const u = (qx * ry - qy * rx) / den;
        if (t > 1e-12 && t < 1 - 1e-12 && u >= -1e-9 && u <= 1 + 1e-9) add(t);
      } else if (Math.abs(rx * (c.y - a.y) - ry * (c.x - a.x)) < 1e-9) {
        for (const q of [c, d]) add(((q.x - a.x) * rx + (q.y - a.y) * ry) / len2);
      }
    }
  }
  ts.sort((x, y) => x - y);
  const out: number[] = [];
  for (const t of ts) if (out.length === 0 || Math.abs(t - out[out.length - 1]!) > 1e-10) out.push(t);
  return out;
}

/** Polilinhas da linha do terreno fora do recorte (a caixa da piscina cortada). */
function recortarPolilinha(pts: readonly Pt[], recorte: MultiPolygon | undefined): Pt[][] {
  if (!recorte || recorte.length === 0) return pts.length >= 2 ? [pts.map((q) => ({ ...q }))] : [];
  const out: Pt[][] = [];
  let atual: Pt[] | null = null;
  const mesmo = (p: Pt, q: Pt): boolean => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;
  const fechar = (): void => {
    if (atual && atual.length >= 2) out.push(atual);
    atual = null;
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    const ts = parametrosNoRecorte(a, b, recorte);
    let ultimoFim: Pt = a;
    let teve = false;
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k]!, t1 = ts[k + 1]!;
      const tm = (t0 + t1) / 2;
      const mid = { x: a.x + (b.x - a.x) * tm, y: a.y + (b.y - a.y) * tm };
      if (pointInMulti(mid, recorte)) continue;
      const p = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
      const q = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
      if (!atual) atual = [p, q];
      else if (mesmo(atual[atual.length - 1]!, p)) atual.push(q);
      else { fechar(); atual = [p, q]; }
      ultimoFim = q;
      teve = true;
    }
    if (teve && !mesmo(ultimoFim, b)) fechar();
  }
  fechar();
  return out;
}

type Caixa = { minX: number; minY: number; maxX: number; maxY: number };

function caixaDe(m: MultiPolygon): Caixa {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of m) for (const ring of poly) for (const q of ring) {
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
  }
  return { minX, minY, maxX, maxY };
}

const caixasTocam = (a: Caixa, b: Caixa, eps = 1e-9): boolean =>
  a.minX <= b.maxX + eps && b.minX <= a.maxX + eps && a.minY <= b.maxY + eps && b.minY <= a.maxY + eps;

/** As peças só precisam de união booleana se alguma caixa se toca; peças separadas já são um multipolígono válido. */
function separarPecas(list: MultiPolygon[]): MultiPolygon {
  const boxes = list.map(caixaDe);
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) if (caixasTocam(boxes[i]!, boxes[j]!)) return unionClipper(...list);
  return list.flatMap((m) => m);
}

/** Um polígono (com furos) está inteiramente dentro do solo abaixo do perfil e acima da base? */
function dentroDoSolo(poly: MultiPolygon, topo: readonly Pt[], baseZ: number): boolean {
  const b = caixaDe(poly);
  if (!Number.isFinite(b.minX) || b.minY < baseZ - 1e-9) return false;
  const primeiro = topo[0]!, ultimo = topo[topo.length - 1]!;
  const x0 = Math.min(primeiro.x, ultimo.x), x1 = Math.max(primeiro.x, ultimo.x);
  if (b.minX < x0 - 1e-9 || b.maxX > x1 + 1e-9) return false;
  let menorTopo = Infinity;
  for (let i = 0; i + 1 < topo.length; i++) {
    const a = topo[i]!, c = topo[i + 1]!;
    const lo = Math.max(b.minX, Math.min(a.x, c.x));
    const hi = Math.min(b.maxX, Math.max(a.x, c.x));
    if (hi < lo - 1e-9) continue;
    if (Math.abs(c.x - a.x) < 1e-12) {
      menorTopo = Math.min(menorTopo, a.y, c.y);
      continue;
    }
    const za = (x: number): number => a.y + ((c.y - a.y) * (x - a.x)) / (c.x - a.x);
    menorTopo = Math.min(menorTopo, za(lo), za(hi));
  }
  return b.maxY <= menorTopo + 1e-9;
}

interface FaixaDaLinha {
  /** Perfil do terreno cortado, sem os dois pontos da base. */
  topo: Pt[];
  /** Massa inteira do solo cortado, fechada (polígono do kernel). */
  inteiro: MultiPolygon;
  /** Faixa de solo (terreno + peças enterradas unidas), sem o recorte da piscina. */
  faixa: MultiPolygon;
}

interface GeometriaTerrenoCache {
  p: Project;
  settings: Project['settings'];
  materials: Project['materials'];
  elements: Project['elements'];
  /** Resposta bruta do kernel e escala da folha que produziram a geometria. */
  brutas: LinhaCorteTN[] | null;
  scale: number;
  linhas: LinhaCorteTN[];
  porLinha: Map<LinhaCorteTN, FaixaDaLinha>;
}

const cacheGeometriaTerreno = new WeakMap<SectionResult, GeometriaTerrenoCache>();
const statsFaixa = { builds: 0, reuses: 0 };

/** Contadores do cálculo geométrico da faixa de solo (um por vista/escala; os quadros seguintes reutilizam). */
export function estatisticasFaixaTerreno(): { builds: number; reuses: number } {
  return { ...statsFaixa };
}

/** Zera os contadores da faixa de solo. */
export function zerarEstatisticasFaixaTerreno(): void {
  statsFaixa.builds = 0;
  statsFaixa.reuses = 0;
}

function escalaValida(n: number | undefined): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 100;
}

/**
 * Geometria da faixa de solo do corte/elevação: calculada uma vez por resultado de seção e escala e guardada em cache
 * (WeakMap pela identidade do `SectionResult`). Pan, zoom, seleção e cursor reutilizam a mesma malha; só a pintura muda.
 */
function geometriaDoTerrenoNoCorte(p: Project, s: SectionResult, scale: number): GeometriaTerrenoCache {
  const hit = cacheGeometriaTerreno.get(s);
  if (hit && hit.p === p && hit.scale === scale && hit.settings === p.settings && hit.materials === p.materials && hit.elements === p.elements) {
    statsFaixa.reuses++;
    return hit;
  }
  const brutasRaw = linhasBrutasDoTerreno(p, s);
  statsFaixa.builds++;
  const brutas = brutasRaw ?? [];
  const linhas = brutas.filter((l) => l.pontos.length >= 2).sort((a, b) => ORDEM_PAPEL[a.papel] - ORDEM_PAPEL[b.papel]);
  const pecasBrutas = poligonosEnterrados(s);
  const pecas = pecasBrutas.length > 0 ? separarPecas(pecasBrutas) : [];
  const anelPecas = pecas.length > 0 ? differenceClipper(offsetMulti(pecas, (FAIXA_PECA_MM * scale) / 1000), pecas) : [];
  const caixaPecas = pecas.length > 0 ? caixaDe(pecas) : null;
  const altura = (FAIXA_TERRENO_MM * scale) / 1000;
  const porLinha = new Map<LinhaCorteTN, FaixaDaLinha>();
  for (const l of linhas) {
    if (l.papel !== 'cortado') continue;
    const pts = emPlano(l);
    const topo = l.pontos.slice(0, Math.max(0, l.pontos.length - 2)).map((q) => ({ x: q.s, y: q.z }));
    const baseZ = l.pontos.length >= 2 ? l.pontos[l.pontos.length - 1]!.z : Math.min(...topo.map((q) => q.y));
    const inteiro: MultiPolygon = [[pts]];
    let faixa = faixasDaSuperficie(topo, baseZ, altura);
    if (anelPecas.length > 0) {
      let anel: MultiPolygon = [];
      const dentro: MultiPolygon = [];
      const cruzando: MultiPolygon = [];
      for (const poly of anelPecas) (dentroDoSolo([poly], topo, baseZ) ? dentro : cruzando).push(poly);
      if (cruzando.length > 0) {
        const cruz = intersection(cruzando, inteiro);
        anel = dentro.length > 0 ? unionClipper(dentro, cruz) : cruz;
      } else anel = dentro;
      if (anel.length > 0) {
        if (faixa.length === 0) faixa = anel;
        else faixa = caixasTocam(caixaDe(faixa), caixaDe(anel)) ? unionClipper(faixa, anel) : [...faixa, ...anel];
      }
    }
    if (pecas.length > 0 && faixa.length > 0 && caixaPecas && caixasTocam(caixaDe(faixa), caixaPecas)) faixa = differenceClipper(faixa, pecas);
    porLinha.set(l, { topo, inteiro, faixa });
  }
  const entry: GeometriaTerrenoCache = { p, settings: p.settings, materials: p.materials, elements: p.elements, brutas: brutasRaw, scale, linhas, porLinha };
  cacheGeometriaTerreno.set(s, entry);
  return entry;
}

/** Recorte do solo cortado pela caixa das piscinas cortadas (união dos polígonos do corte com origem em piscina). */
export function recorteDasPiscinasNoCorte(s: SectionResult): MultiPolygon | undefined {
  const polys: MultiPolygon[] = [];
  for (const c of s.cut) if (c.sources.some((o) => o.poolId !== undefined)) for (const pg of c.polygons) polys.push([pg]);
  return polys.length > 0 ? unionClipper(...polys) : undefined;
}

export interface FaixaSoloDxf {
  terrenoId: Id;
  hatch: HatchKind;
  /** Cor de base do solo (a do material/cor/tipo, ou a padrão). */
  color: string;
  faixa: MultiPolygon;
}

/** Faixa de solo do corte já com aparência, para o DXF (mesma geometria em cache da tela, prancha e PDF). */
export function faixasDoSoloNoCorte(p: Project, s: SectionResult, scale: number): FaixaSoloDxf[] {
  const esc = escalaValida(scale);
  const geo = geometriaDoTerrenoNoCorte(p, s, esc);
  const recorte = recorteDasPiscinasNoCorte(s);
  const paint = { color: null } as unknown as PlanPaint;
  const out: FaixaSoloDxf[] = [];
  for (const l of geo.linhas) {
    if (l.papel !== 'cortado') continue;
    const dados = geo.porLinha.get(l);
    if (!dados || dados.faixa.length === 0) continue;
    const faixa = recorte ? difference(dados.faixa, recorte) : dados.faixa;
    if (faixa.length === 0) continue;
    const bruto = p.elements[l.terrenoId] as Terrain | undefined;
    const ap = aparenciaDoSoloCorte(p, bruto, paint);
    out.push({ terrenoId: l.terrenoId, hatch: ap.hatch, color: ap.base, faixa });
  }
  return out;
}

/** Caixa das faces externas das paredes (fachada): as elevações usam essa linha para medir o terreno junto à casa. */
function caixaDasParedes(p: Project): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let ok = false;
  // A linha do terreno encostado na fachada é medida no pavimento térreo (paredes do nível mais baixo), não no
  // balanço do pavimento superior que avança sobre a rua.
  let nivelChao: number | null = null;
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'wall') continue;
    const elev = p.levels.find((l) => l.id === e.levelId)?.elevation ?? 0;
    if (nivelChao === null || elev < nivelChao) nivelChao = elev;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'wall') continue;
    const elev = p.levels.find((l) => l.id === e.levelId)?.elevation ?? 0;
    if (nivelChao !== null && elev > nivelChao + 1e-6) continue;
    const tipo = p.wallTypes[e.typeId];
    const half = (tipo ? wallThicknessOf(tipo) : 0) / 2;
    for (const q of [e.a, e.b]) {
      minX = Math.min(minX, q.x - half);
      maxX = Math.max(maxX, q.x + half);
      minY = Math.min(minY, q.y - half);
      maxY = Math.max(maxY, q.y + half);
      ok = true;
    }
  }
  return ok ? { minX, minY, maxX, maxY } : null;
}

/**
 * Perfil do terreno junto à fachada (na face externa das paredes), no mesmo `s` da elevação. A elevação não mostra o
 * terreno distante projetado nem o solo cortado: só a linha do terreno que encosta na casa.
 */
function perfisDoTerrenoNaFachada(p: Project, view: SectionView, plano: SectionLine): Pt[][] | null {
  if (view.kind !== 'elevation' || !view.role) return null;
  const caixa = caixaDasParedes(p);
  if (!caixa) return null;
  const alvo =
    view.role === 'south' ? { eixo: 'y' as const, valor: caixa.minY } :
    view.role === 'north' ? { eixo: 'y' as const, valor: caixa.maxY } :
    view.role === 'east' ? { eixo: 'x' as const, valor: caixa.maxX } :
    { eixo: 'x' as const, valor: caixa.minX };
  const a = alvo.eixo === 'y' ? { x: plano.a.x, y: alvo.valor } : { x: alvo.valor, y: plano.a.y };
  const b = alvo.eixo === 'y' ? { x: plano.b.x, y: alvo.valor } : { x: alvo.valor, y: plano.b.y };
  const linha: SectionLine = { a, b, depth: 0.01 };
  const brutas = corteTerrenoNoPlano(p, linha);
  if (!brutas) return null;
  const topos: Pt[][] = [];
  for (const l of brutas) {
    if (l.papel !== 'cortado' || l.pontos.length < 4) continue;
    const topo = l.pontos.slice(0, l.pontos.length - 2).map((q) => ({ x: q.s, y: q.z }));
    if (topo.length >= 2) topos.push(topo);
  }
  return topos;
}

export interface OpsTerrenoElevacao {
  strokes: StrokeOp[];
  /** Perfis (s, z) do terreno na fachada: usados para esconder o que fica abaixo do solo na elevação. */
  topos: Pt[][];
}

/**
 * Terreno na elevação (fachada): uma única linha, o terreno junto à fachada, recortada pelo contorno da casa; nada de
 * solo cortado, faixa de terra ou terreno distante por trás do edifício.
 */
export function terrenoElevacaoOps(
  p: Project,
  s: SectionResult,
  view: SectionView | undefined,
  theme: PlanTheme,
  dark: boolean,
  hidden: ReadonlySet<Id> | undefined,
  paint: PlanPaint,
  opcoes: Pick<OpcoesTerrenoCorte, 'noFill' | 'hatchFor' | 'halftone' | 'fillColor' | 'hatchColor' | 'cutLineColor' | 'escala'>,
): OpsTerrenoElevacao {
  const out: OpsTerrenoElevacao = { strokes: [], topos: [] };
  if (!paint.visible || !view || view.kind !== 'elevation' || !ServicoTerreno.temTerreno(p)) return out;
  if (hidden && Object.keys(p.elements).some((id) => p.elements[id]?.kind === 'terrain' && hidden.has(id) && ServicoTerreno.temTerreno(p))) {
    // Ocultar um terreno específico não impede a linha dos demais; o filtro fica abaixo por id.
  }
  const plano = planoDaSecao(s);
  if (!plano) return out;
  const topos = perfisDoTerrenoNaFachada(p, view, plano);
  if (!topos || topos.length === 0) return out;
  const papel = dark ? theme.bg : '#ffffff';
  const { halftone } = opcoes;
  const cor = halftone(mix(paint.color ?? theme.ink, papel, 0.2), paint);
  const ocultos = hidden;
  const terrenos = Object.values(p.elements).filter((e): e is Terrain => e.kind === 'terrain');
  for (let i = 0; i < topos.length; i++) {
    const topo = topos[i]!;
    const terreno = terrenos[i];
    if (ocultos && terreno && ocultos.has(terreno.id)) continue;
    out.topos.push(topo);
    // A linha do terreno junto à fachada acompanha o perfil inteiro, inclusive os rebaixos de deck/degrau; fica na
    // frente do desenho (é desenhada depois do recorte) e não é escondida pela silhueta do edifício.
    if (topo.length >= 2) out.strokes.push({ pts: topo, closed: false, ...paint.proj, color: cor, alpha: 1 });
  }
  return out;
}

/** Valor z do perfil no x dado (interpolação linear; degraus verticais valem pelo lado direito). */
function alturaNoPerfil(topo: readonly Pt[], x: number): number {
  if (topo.length === 0) return -Infinity;
  if (x <= topo[0]!.x) return topo[0]!.y;
  for (let i = 0; i + 1 < topo.length; i++) {
    const a = topo[i]!, b = topo[i + 1]!;
    if (x < a.x || x > b.x) {
      if (Math.abs(b.x - a.x) > 1e-12 && x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x)) {
        return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
      }
      continue;
    }
    if (Math.abs(b.x - a.x) < 1e-12) return Math.max(a.y, b.y);
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return topo[topo.length - 1]!.y;
}

function alturaDosPerfis(topos: readonly Pt[][], x: number): number {
  let z = -Infinity;
  for (const t of topos) z = Math.max(z, alturaNoPerfil(t, x));
  return z;
}

/** Parâmetros t em (0,1) em que o segmento a→b cruza algum segmento dos perfis. */
function cruzamentosComPerfis(a: Pt, b: Pt, topos: readonly Pt[][]): number[] {
  const ts: number[] = [0, 1];
  const rx = b.x - a.x, ry = b.y - a.y;
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
  for (const topo of topos) {
    for (let i = 0; i + 1 < topo.length; i++) {
      const c = topo[i]!, d = topo[i + 1]!;
      if (Math.max(c.x, d.x) < minX - 1e-12 || Math.min(c.x, d.x) > maxX + 1e-12) continue;
      if (Math.max(c.y, d.y) < minY - 1e-12 || Math.min(c.y, d.y) > maxY + 1e-12) continue;
      const sx = d.x - c.x, sy = d.y - c.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-15) continue;
      const qx = c.x - a.x, qy = c.y - a.y;
      const t = (qx * sy - qy * sx) / den;
      const u = (qx * ry - qy * rx) / den;
      if (t > 1e-12 && t < 1 - 1e-12 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
    }
  }
  ts.sort((x, y) => x - y);
  const out: number[] = [];
  for (const t of ts) if (out.length === 0 || Math.abs(t - out[out.length - 1]!) > 1e-10) out.push(t);
  return out;
}

/** Recorta uma polilinha à região acima dos perfis: devolve trechos (fechados só quando a polilinha inteira fica acima). */
function polilinhaAcima(pts: readonly Pt[], closed: boolean, topos: readonly Pt[][]): Array<{ pts: Pt[]; closed: boolean }> {
  if (pts.length < 2) return [];
  const segs: Array<[Pt, Pt]> = [];
  for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i]!, pts[i + 1]!]);
  if (closed && pts.length >= 3) segs.push([pts[pts.length - 1]!, pts[0]!]);
  const out: Array<{ pts: Pt[]; closed: boolean }> = [];
  let atual: Pt[] | null = null;
  const fechar = (): void => {
    if (atual && atual.length >= 2) out.push({ pts: atual, closed: false });
    atual = null;
  };
  for (const [a, b] of segs) {
    const ts = cruzamentosComPerfis(a, b, topos);
    const dx = b.x - a.x, dy = b.y - a.y;
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k]!, t1 = ts[k + 1]!;
      if (t1 - t0 <= 1e-12) continue;
      const tm = (t0 + t1) / 2;
      const xm = a.x + dx * tm, zm = a.y + dy * tm;
      if (zm <= alturaDosPerfis(topos, xm) + 1e-9) {
        fechar();
        continue;
      }
      const p0 = { x: a.x + dx * t0, y: a.y + dy * t0 };
      const p1 = { x: a.x + dx * t1, y: a.y + dy * t1 };
      if (!atual) atual = [p0, p1];
      else {
        const ult = atual[atual.length - 1]!;
        if (Math.abs(ult.x - p0.x) < 1e-9 && Math.abs(ult.y - p0.y) < 1e-9) atual.push(p1);
        else {
          out.push({ pts: atual, closed: false });
          atual = [p0, p1];
        }
      }
    }
  }
  if (atual) out.push({ pts: atual, closed: false });
  if (closed && out.length === 1 && out[0]!.pts.length === pts.length + 1) {
    const first = out[0]!.pts[0]!;
    const last = out[0]!.pts[out[0]!.pts.length - 1]!;
    if (Math.abs(first.x - last.x) < 1e-9 && Math.abs(first.y - last.y) < 1e-9) {
      out[0]!.pts.pop();
      out[0]!.closed = true;
    }
  }
  return out;
}

function mascaraAbaixo(topos: readonly Pt[][]): MultiPolygon {
  const out: MultiPolygon = [];
  for (const topo of topos) {
    if (topo.length < 2) continue;
    const base = -1e6;
    const ring: Ring = [];
    for (const q of topo) ring.push({ x: q.x, y: q.y });
    ring.push({ x: topo[topo.length - 1]!.x, y: base });
    ring.push({ x: topo[0]!.x, y: base });
    out.push([ring]);
  }
  return out;
}

/** Recorta polígonos à região acima do perfil do terreno (mesma máscara do recorte da vista). */
export function recortarPoligonosAcimaDoPerfil(poly: MultiPolygon, topos: readonly Pt[][]): MultiPolygon {
  if (topos.length === 0 || poly.length === 0) return poly;
  return difference(poly, mascaraAbaixo(topos));
}

/**
 * No corte, o que fica além do plano também é cortado pelo perfil do terreno: peças enterradas/lance de obra
 * rebaixado que passariam abaixo da linha do solo não aparecem por cima do solo (a elevação já recorta tudo abaixo).
 */
export function recortarSecaoAcimaDoTerreno(
  p: Project,
  s: SectionResult,
  view: SectionView | undefined,
  hidden: ReadonlySet<Id> | undefined,
): SectionResult {
  if (view?.kind === 'elevation' || s.beyond.length === 0) return s;
  const topos = linhasDoTerrenoNoCorte(p, s, hidden)
    .filter((l) => l.papel === 'cortado' && l.pontos.length >= 4)
    .map((l) => l.pontos.slice(0, l.pontos.length - 2).map((q) => ({ x: q.s, y: q.z })))
    .filter((t) => t.length >= 2);
  if (topos.length === 0) return s;
  let changed = false;
  const beyond = s.beyond
    .map((b) => {
      const polygons = recortarPoligonosAcimaDoPerfil(b.polygons, topos);
      if (polygons !== b.polygons) changed = true;
      return polygons.length > 0 ? { ...b, polygons } : null;
    })
    .filter((b): b is SectionResult['beyond'][number] => b !== null);
  return changed ? { ...s, beyond } : s;
}

/**
 * Esconde tudo o que fica abaixo do perfil do terreno (ou da linha de limite da vista): preenchimentos são
 * recortados pela região acima e traços são cortados nos cruzamentos com o perfil.
 */
export function recortarAbaixoDoPerfil(fills: FillOp[], strokes: StrokeOp[], topos: readonly Pt[][], manter?: ReadonlySet<FillOp | StrokeOp>): void {
  if (topos.length === 0) return;
  const mask = mascaraAbaixo(topos);
  for (let i = fills.length - 1; i >= 0; i--) {
    const f = fills[i]!;
    if (manter?.has(f)) continue;
    const recortado = difference(f.polygons, mask);
    if (recortado.length === 0) {
      fills.splice(i, 1);
      continue;
    }
    if (recortado !== f.polygons) fills[i] = { ...f, polygons: recortado };
  }
  const novos: StrokeOp[] = [];
  for (const st of strokes) {
    if (manter?.has(st)) { novos.push(st); continue; }
    const partes = polilinhaAcima(st.pts, st.closed === true, topos);
    if (partes.length === 0) continue;
    if (partes.length === 1 && partes[0]!.pts.length === st.pts.length && partes[0]!.closed === st.closed) {
      novos.push(st);
      continue;
    }
    for (const p of partes) novos.push({ ...st, pts: p.pts, closed: p.closed });
  }
  strokes.length = 0;
  strokes.push(...novos);
}

/** Aparência do solo cortado: o solo do tipo vence; sem ele, material próprio do terreno só vale se for de solo; senão terra/padrão. */
function aparenciaDoSoloCorte(p: Project, bruto: Terrain | undefined, paint: PlanPaint): { hatch: HatchKind; base: string; material: Material | undefined } {
  const materialDoId = (id: Id | undefined): Material | undefined => (id ? (p.materials[id] ?? materialDoCatalogoUnico(id)) : undefined);
  const solo = bruto ? soloDoTerreno(p.settings, bruto) : undefined;
  const proprio = materialDoId(bruto?.materialId);
  const proprioDeSolo = proprio && materialDeSolo(proprio) ? proprio : undefined;
  // Solo com material no tipo vence sempre (inclusive o material próprio do terreno).
  if (solo?.materialId !== undefined) {
    const material = materialDoId(solo.materialId);
    return { hatch: material?.hatch ?? 'earth', base: paint.color ?? material?.color ?? solo.color ?? COR_PADRAO_TERRENO, material };
  }
  // Solo só com cor no tipo manda na cor; o material de solo do próprio terreno ainda define a hachura.
  if (solo?.color !== undefined) {
    return { hatch: proprioDeSolo?.hatch ?? 'earth', base: paint.color ?? solo.color, material: proprioDeSolo };
  }
  if (proprioDeSolo) return { hatch: proprioDeSolo.hatch, base: paint.color ?? proprioDeSolo.color ?? COR_PADRAO_TERRENO, material: proprioDeSolo };
  return { hatch: 'earth', base: paint.color ?? COR_PADRAO_TERRENO, material: undefined };
}

/**
 * Desenho do terreno no corte e na elevação, para ir ANTES dos elementos do edifício (fica atrás). `paint` é o da categoria `site`; com ela
 * desligada nada sai.
 */
export function terrenoCorteOps(
  p: Project,
  s: SectionResult,
  theme: PlanTheme,
  dark: boolean,
  hidden: ReadonlySet<Id> | undefined,
  paint: PlanPaint,
  opcoes: OpcoesTerrenoCorte,
  revelados?: ReadonlySet<Id>,
): OpsTerrenoCorte {
  const out: OpsTerrenoCorte = { fills: [], strokes: [], reveal: [] };
  if (!paint.visible) return out;
  const papel = dark ? theme.bg : '#ffffff';
  const { noFill, hatchFor, halftone } = opcoes;
  const fillColor = opcoes.fillColor ?? halftone;
  const hatchColor = opcoes.hatchColor ?? halftone;
  const cutLineColor = opcoes.cutLineColor ?? halftone;
  const scale = escalaValida(opcoes.escala ?? paint.escala);
  const geo = geometriaDoTerrenoNoCorte(p, s, scale);
  const linhas = geo.linhas.filter((l) => !hidden?.has(l.terrenoId));
  const recorte = opcoes.recorte && opcoes.recorte.length > 0 ? opcoes.recorte : undefined;
  for (const l of linhas) {
    const pts = emPlano(l);
    const bruto = p.elements[l.terrenoId] as Terrain | undefined;
    if (l.papel === 'cortado') {
      const dados = geo.porLinha.get(l);
      if (!dados) continue;
      const { base, hatch } = aparenciaDoSoloCorte(p, bruto, paint);
      const faixa = recorte ? difference(dados.faixa, recorte) : dados.faixa;
      if (!noFill && faixa.length > 0 && dados.topo.length >= 2) {
        const cor = paint.visual === 'shaded' ? base : mix(base, papel, dark ? 0.5 : 0.58);
        const padrao = hatchFor(hatch, hatchColor(mix(base, dark ? '#ffffff' : '#000000', 0.45), paint), paint);
        out.fills.push({ polygons: faixa, color: fillColor(cor, paint), alpha: paint.alpha, hatch: padrao });
      }
      const contorno = paint.cut;
      const cor = cutLineColor(paint.color ?? mix(theme.ink, papel, 0.35), paint);
      const trechos = recortarPolilinha(dados.topo, recorte);
      for (const trecho of trechos) if (trecho.length >= 2) out.strokes.push({ pts: trecho, closed: false, ...contorno, color: cor, alpha: 1 });
      if (revelados?.has(l.terrenoId)) out.reveal.push({ pts, closed: true, widthPx: 2, color: '#2563eb', alpha: 1 });
    } else if (l.papel === 'perfilExistente' || l.papel === 'silhuetaExistente') {
      out.strokes.push({ pts, closed: false, ...paint.proj, color: halftone(mix(paint.color ?? theme.ink, papel, 0.45), paint), alpha: 1, dash: TRACO_PERFIL_EXISTENTE });
      if (revelados?.has(l.terrenoId)) out.reveal.push({ pts, closed: false, widthPx: 2, color: '#2563eb', alpha: 1 });
    } else {
      out.strokes.push({ pts, closed: false, ...paint.proj, color: halftone(mix(paint.color ?? theme.ink, papel, 0.2), paint), alpha: 1 });
      if (revelados?.has(l.terrenoId)) out.reveal.push({ pts, closed: false, widthPx: 2, color: '#2563eb', alpha: 1 });
    }
  }
  if (mapaCorteAterroLigado()) out.fills.push(...corteAterroNaSecaoOps(linhas));
  return out;
}

const EPS_Z = 1e-9;
const EPS_S = 1e-9;

/**
 * Cota de uma polilinha em `s` crescente nas pontas do intervalo `[a, b]` (`a < b`), que cai inteiro dentro de um segmento não vertical: assim um degrau
 * (vértices com o mesmo `s`) dá a cota da esquerda e a da direita, e não uma rampa. `k` é o índice do segmento (só avança).
 */
function cotasNoIntervalo(pts: readonly Pt[], k: { i: number }, a: number, b: number): [number, number] {
  while (k.i < pts.length - 2 && (pts[k.i + 1]!.x - pts[k.i]!.x < EPS_S || pts[k.i + 1]!.x <= a + EPS_S)) k.i++;
  const p = pts[k.i]!;
  const q = pts[k.i + 1]!;
  const f = (x: number): number => (q.x - p.x < EPS_S ? p.y : p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x));
  return [f(a), f(b)];
}

/** Aresta do polígono de um trecho do perfil proposto: os pontos do solo cortado sem os dois da base (fechamento por baixo). */
const perfilDeCortado = (l: LinhaCorteTN): Pt[] => l.pontos.slice(0, Math.max(0, l.pontos.length - 2)).map((q) => ({ x: q.s, y: q.z }));

/** Área absoluta (laço de Gauss) de um anel. */
function areaDoAnel(r: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!;
    const q = r[(i + 1) % r.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** Polígonos de corte e de aterro entre um trecho de P e um de E (`s` crescente, os dois), na faixa de `s` em que ambos existem. */
function poligonosEntre(P: readonly Pt[], E: readonly Pt[], corte: Pt[][], aterro: Pt[][]): void {
  if (P.length < 2 || E.length < 2) return;
  const lo = Math.max(P[0]!.x, E[0]!.x);
  const hi = Math.min(P[P.length - 1]!.x, E[E.length - 1]!.x);
  if (hi - lo < EPS_S) return;
  const ss = [...new Set([lo, hi, ...P.map((q) => q.x), ...E.map((q) => q.x)].filter((x) => x >= lo && x <= hi))].sort((a, b) => a - b);
  // Pontos (s, zP, zE): dois por intervalo (cota à direita do começo e à esquerda do fim), com os cruzamentos de sinal de zE - zP inseridos como
  // pontos de diferença nula (dentro do intervalo ou num degrau).
  const amostras: Array<{ s: number; zp: number; ze: number }> = [];
  const poe = (x: number, zp: number, ze: number): void => {
    const prev = amostras[amostras.length - 1];
    if (prev) {
      const d0 = prev.ze - prev.zp;
      const d1 = ze - zp;
      if ((d0 > EPS_Z && d1 < -EPS_Z) || (d0 < -EPS_Z && d1 > EPS_Z)) {
        const t = d0 / (d0 - d1);
        const zc = prev.zp + (zp - prev.zp) * t;
        amostras.push({ s: prev.s + (x - prev.s) * t, zp: zc, ze: zc });
      }
    }
    amostras.push({ s: x, zp, ze });
  };
  const kp = { i: 0 };
  const ke = { i: 0 };
  for (let n = 0; n + 1 < ss.length; n++) {
    const a = ss[n]!;
    const b = ss[n + 1]!;
    if (b - a < EPS_S) continue;
    const [p0, p1] = cotasNoIntervalo(P, kp, a, b);
    const [e0, e1] = cotasNoIntervalo(E, ke, a, b);
    poe(a, p0, e0);
    poe(b, p1, e1);
  }
  const sinal = (a: { zp: number; ze: number }): number => (a.ze - a.zp > EPS_Z ? 1 : a.ze - a.zp < -EPS_Z ? -1 : 0);
  let i = 0;
  while (i < amostras.length) {
    const sg = sinal(amostras[i]!);
    if (sg === 0) { i++; continue; }
    let j = i;
    while (j + 1 < amostras.length && sinal(amostras[j + 1]!) === sg) j++;
    const trecho = amostras.slice(Math.max(0, i - 1), Math.min(amostras.length, j + 2));
    // Corte: E acima de P (o solo existente sai); aterro: P acima de E (solo acrescentado).
    const baixo = trecho.map((a): Pt => ({ x: a.s, y: sg > 0 ? a.zp : a.ze }));
    const alto = trecho.map((a): Pt => ({ x: a.s, y: sg > 0 ? a.ze : a.zp })).reverse();
    const anel: Pt[] = [];
    for (const q of [...baixo, ...alto]) {
      const u = anel[anel.length - 1];
      if (!u || Math.abs(u.x - q.x) > EPS_S || Math.abs(u.y - q.y) > EPS_Z) anel.push(q);
    }
    if (anel.length >= 3 && areaDoAnel(anel) > 1e-9) (sg > 0 ? corte : aterro).push(anel);
    i = j + 1;
  }
}

/**
 * Corte e aterro no corte e na elevação: por terreno, une o perfil proposto P (topo do solo cortado, papel 0) e o existente E (papel 1) por `s`, insere
 * os cruzamentos de sinal de `z_E - z_P` e fecha um polígono por trecho de mesmo sinal. Corte onde E está acima de P, aterro onde P está acima de E,
 * com as cores e a transparência do mapa da planta. Sem papel 1 (terreno sem plataforma nem região nivelada) E = P e nada sai. Saem no máximo dois
 * preenchimentos (corte e aterro) com um polígono por trecho. Quem chama decide se o mapa está ligado e entrega só as linhas visíveis.
 */
export function corteAterroNaSecaoOps(linhas: readonly LinhaCorteTN[]): FillOp[] {
  const corte: Pt[][] = [];
  const aterro: Pt[][] = [];
  const terrenos = new Set(linhas.map((l) => l.terrenoId));
  for (const id of terrenos) {
    const Ps = linhas.filter((l) => l.terrenoId === id && l.papel === 'cortado').map(perfilDeCortado);
    const Es = linhas.filter((l) => l.terrenoId === id && l.papel === 'perfilExistente').map(emPlano);
    for (const P of Ps) for (const E of Es) poligonosEntre(P, E, corte, aterro);
  }
  const out: FillOp[] = [];
  if (corte.length > 0) out.push({ polygons: corte.map((r) => [r]), color: COR_CORTE, alpha: ALFA_MAPA });
  if (aterro.length > 0) out.push({ polygons: aterro.map((r) => [r]), color: COR_ATERRO, alpha: ALFA_MAPA });
  return out;
}

/** Realce do terreno selecionado ou sob o cursor (decisão 0016): contorno na cor de seleção, e preenchimento 0,25 no solo cortado. Vai por último. */
export function terrenoCorteRealce(
  p: Project,
  s: SectionResult,
  theme: PlanTheme,
  hidden: ReadonlySet<Id> | undefined,
  paint: PlanPaint,
  highlight: { selection: readonly Id[]; hover: Id | null } | undefined,
): { fills: FillOp[]; strokes: StrokeOp[] } {
  const out = { fills: [] as FillOp[], strokes: [] as StrokeOp[] };
  if (!paint.visible || !highlight || (highlight.selection.length === 0 && highlight.hover === null)) return out;
  const selecionados = new Set<Id>(highlight.selection);
  for (const l of linhasDoTerrenoNoCorte(p, s, hidden)) {
    const pts = emPlano(l);
    const fechada = l.papel === 'cortado';
    if (selecionados.has(l.terrenoId)) {
      if (fechada && pts.length >= 3) out.fills.push({ polygons: [[pts]], color: theme.select, alpha: 0.25 });
      out.strokes.push({ pts, closed: fechada, widthPx: 2, color: theme.select, alpha: 1 });
    } else if (highlight.hover === l.terrenoId) {
      out.strokes.push({ pts, closed: fechada, widthPx: 1.5, color: theme.select, alpha: 0.55 });
    }
  }
  return out;
}

/** As linhas do terreno no formato das do guarda-corpo, para usar a mesma seleção: o solo cortado é peça fechada (papel 0), o resto polilinha (255). */
function comoLinhasVista(ls: readonly LinhaCorteTN[]): LinhaVistaGC[] {
  return ls.map((l) => ({ guardaId: l.terrenoId, papel: l.papel === 'cortado' ? 0 : 255, estilo: l.papel === 'cortado' ? 0 : 1, pontos: emPlano(l) }));
}

/**
 * Terreno sob o ponto (s, z) do corte ou da elevação: o solo cortado vale no interior e na borda; o perfil existente e a silhueta, pela distância à
 * linha (`tolerance`, em unidades do desenho). Oculto ou categoria desligada não é alvo. Quem chama deve preferir o elemento do edifício a este.
 */
export function pickTerrenoNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, point: Pt, tolerance: number): Id | null {
  if (!paint.visible) return null;
  return guardaCorpoNoPonto(comoLinhasVista(linhasDoTerrenoNoCorte(p, s, hidden)), new Set<Id>(), point, tolerance);
}

/** Terrenos visíveis no desenho do corte ou da elevação (sem repetição). */
export function terrenosVisiveisNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint): Id[] {
  if (!paint.visible) return [];
  return [...new Set(linhasVisiveisGC(comoLinhasVista(linhasDoTerrenoNoCorte(p, s, hidden)), new Set<Id>()).map((l) => l.guardaId))];
}

/**
 * Terrenos que a caixa de seleção pega (coordenadas (s, z)): janela (`b.x >= a.x`) = todas as linhas dele dentro; cruzamento = alguma linha toca a caixa.
 * A seleção do guarda-corpo ignora polilinhas abertas; aqui o perfil e a silhueta entram como polígono de área nula (ida e volta), que tem as mesmas
 * arestas e vértices.
 */
export function terrenosNaCaixaDoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, a: Pt, b: Pt): Id[] {
  if (!paint.visible) return [];
  const linhas = comoLinhasVista(linhasDoTerrenoNoCorte(p, s, hidden)).map((l): LinhaVistaGC => (l.papel === 0 ? l : { ...l, papel: 0, pontos: [...l.pontos, ...l.pontos.slice(1, -1).reverse()] }));
  return guardaCorposNaCaixa(linhas, new Set<Id>(), a, b);
}
