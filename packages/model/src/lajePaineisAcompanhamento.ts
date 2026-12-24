import { boxOf, difference, intersection, multiArea, union, type Box, type MultiPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import { findBeamType } from './beam.ts';
import { dividirLajePorVigas } from './lajePaineis.ts';
import { copiarAnel, normalizarPoligono } from './lajePaineisGeometria.ts';
import { isBeam, isSlab, type Beam, type Id, type Project, type Slab } from './types.ts';

const EPS_AREA = 1e-7;
const EPS_CONTATO = 1e-6;
const TOL_LINHA_CONTATO = 1e-5;

type VigaRef = Pick<Beam, 'a' | 'b' | 'justify' | 'typeId' | 'levelId' | 'zOffset' | 'sag'>;
type DadosPainel = Omit<
  Slab,
  | 'id'
  | 'boundary'
  | 'holes'
  | 'apoiosBorda'
  | 'balanco'
  | 'grupoLancamento'
  | 'grupoContorno'
  | 'grupoFuros'
  | 'contornoEditado'
  | 'avisoPainelUnido'
  | 'order'
>;

let supressaoAcompanhamento = 0;

/** Executa um lote sem refazer grupos de laje no meio (o lote já traz os painéis prontos). */
export function semAcompanhamentoVigas<T>(fn: () => T): T {
  supressaoAcompanhamento += 1;
  try {
    return fn();
  } finally {
    supressaoAcompanhamento -= 1;
  }
}

interface GrupoAtivo {
  id: string;
  paineis: Slab[];
  niveis: Set<Id>;
  caixa: Box;
}

function expandirCaixa(caixa: Box, pontos: readonly Vec2[]): void {
  for (const q of pontos) {
    if (q.x < caixa.minX) caixa.minX = q.x;
    if (q.x > caixa.maxX) caixa.maxX = q.x;
    if (q.y < caixa.minY) caixa.minY = q.y;
    if (q.y > caixa.maxY) caixa.maxY = q.y;
  }
}

function caixasTocam(a: Box, b: Box, folga = 0): boolean {
  return !(a.maxX + folga < b.minX || a.minX - folga > b.maxX || a.maxY + folga < b.minY || a.minY - folga > b.maxY);
}

function caixaDaViga(p: Project, viga: VigaRef): Box & { levelId: Id } {
  const tipo = findBeamType(p, viga.typeId);
  const folga = Math.max(0.05, (tipo?.width ?? 0.2) / 2 + 0.05) + Math.abs(viga.sag ?? 0);
  const box: Box = {
    minX: Math.min(viga.a.x, viga.b.x) - folga,
    minY: Math.min(viga.a.y, viga.b.y) - folga,
    maxX: Math.max(viga.a.x, viga.b.x) + folga,
    maxY: Math.max(viga.a.y, viga.b.y) + folga,
  };
  return { ...box, levelId: viga.levelId };
}

function gruposAtivos(p: Project): Map<string, GrupoAtivo> {
  const out = new Map<string, GrupoAtivo>();
  for (const id in p.elements) {
    const e = p.elements[id];
    if (!isSlab(e) || e.grupoLancamento === undefined || e.contornoEditado === true) continue;
    let g = out.get(e.grupoLancamento);
    if (!g) {
      g = {
        id: e.grupoLancamento,
        paineis: [],
        niveis: new Set(),
        caixa: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
      };
      out.set(e.grupoLancamento, g);
    }
    g.paineis.push(e);
    g.niveis.add(e.levelId);
    expandirCaixa(g.caixa, e.boundary);
    if (e.grupoContorno) expandirCaixa(g.caixa, e.grupoContorno);
  }
  return out;
}

function maiorPoligono(m: MultiPolygon): Polygon | null {
  let melhor: Polygon | null = null;
  let areaMelhor = 0;
  for (const poly of m) {
    if (!poly[0] || poly[0].length < 3) continue;
    const area = multiArea([poly]);
    if (area > areaMelhor) {
      melhor = poly;
      areaMelhor = area;
    }
  }
  return melhor;
}

function contornoDosPaineis(paineis: readonly Slab[]): { boundary: Vec2[]; holes: Vec2[][] } | null {
  if (paineis.length === 0) return null;
  const uni = union(...paineis.map((s) => [normalizarPoligono(s.boundary, s.holes)]));
  const poly = maiorPoligono(uni);
  if (!poly) return null;
  return { boundary: copiarAnel(poly[0]!), holes: poly.slice(1).map(copiarAnel) };
}

function recortarSegmentoCaixa(a: Vec2, b: Vec2, caixa: Box): { a: Vec2; b: Vec2 } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - caixa.minX, caixa.maxX - a.x, a.y - caixa.minY, caixa.maxY - a.y];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i++) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (Math.abs(pi) < 1e-12) {
      if (qi < -1e-9) return null;
      continue;
    }
    const r = qi / pi;
    if (pi < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  if (t1 - t0 < 1e-9) return null;
  return {
    a: { x: a.x + dx * t0, y: a.y + dy * t0 },
    b: { x: a.x + dx * t1, y: a.y + dy * t1 },
  };
}

function dadosDoPainel(s: Slab): DadosPainel {
  const {
    id: _id,
    boundary: _boundary,
    holes: _holes,
    apoiosBorda: _apoios,
    balanco: _balanco,
    grupoLancamento: _grupo,
    grupoContorno: _contorno,
    grupoFuros: _furos,
    contornoEditado: _editado,
    avisoPainelUnido: _aviso,
    order: _order,
    ...dados
  } = s;
  return dados;
}

function idLivre(p: Project, base: string, usados: Set<Id>): Id {
  let id = base;
  let n = 2;
  while (usados.has(id) || p.elements[id]) {
    id = `${base}_${n}`;
    n += 1;
  }
  return id;
}

/** Comprimento de contato ao longo das arestas coincidentes de dois contornos. */
function contatoEntre(a: readonly Vec2[], b: readonly Vec2[]): number {
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i]!;
    const a1 = a[(i + 1) % a.length]!;
    const dax = a1.x - a0.x;
    const day = a1.y - a0.y;
    const la = Math.hypot(dax, day);
    if (la < 1e-9) continue;
    const ux = dax / la;
    const uy = day / la;
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j]!;
      const b1 = b[(j + 1) % b.length]!;
      const dbx = b1.x - b0.x;
      const dby = b1.y - b0.y;
      const lb = Math.hypot(dbx, dby);
      if (lb < 1e-9) continue;
      const vx = dbx / lb;
      const vy = dby / lb;
      if (Math.abs(ux * vy - uy * vx) > 1e-4) continue;
      const distLinha = Math.abs((b0.x - a0.x) * uy - (b0.y - a0.y) * ux);
      if (distLinha > TOL_LINHA_CONTATO) continue;
      const t0 = (b0.x - a0.x) * ux + (b0.y - a0.y) * uy;
      const t1 = (b1.x - a0.x) * ux + (b1.y - a0.y) * uy;
      const ini = Math.max(0, Math.min(t0, t1));
      const fim = Math.min(la, Math.max(t0, t1));
      if (fim - ini > 1e-7) total += fim - ini;
    }
  }
  return total;
}

function redividirGrupo(p: Project, grupo: GrupoAtivo): void {
  const antigos = grupo.paineis
    .slice()
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  if (antigos.length === 0) return;
  const base = antigos[0]!;
  const comContorno = antigos.find((s) => Array.isArray(s.grupoContorno) && s.grupoContorno.length >= 3);
  let fonteContorno: { boundary: Vec2[]; holes: Vec2[][] } | null = comContorno && comContorno.grupoContorno
    ? { boundary: copiarAnel(comContorno.grupoContorno), holes: (comContorno.grupoFuros ?? []).map(copiarAnel) }
    : contornoDosPaineis(antigos);
  if (!fonteContorno) return;

  // Painéis que saíram do acompanhamento continuam ocupando o lugar: a parte acompanhada é o contorno menos eles.
  let fonteMulti: MultiPolygon = [normalizarPoligono(fonteContorno.boundary, fonteContorno.holes)];
  let houveDetached = false;
  for (const id in p.elements) {
    const e = p.elements[id];
    if (!isSlab(e) || e.grupoLancamento !== grupo.id || e.contornoEditado !== true || e.levelId !== base.levelId) continue;
    houveDetached = true;
    fonteMulti = difference(fonteMulti, [normalizarPoligono(e.boundary, e.holes)]);
    if (fonteMulti.length === 0) return;
  }
  const fonte = maiorPoligono(fonteMulti);
  if (!fonte) return;
  const boundary = copiarAnel(fonte[0]!);
  const holes = fonte.slice(1).map(copiarAnel);
  fonteContorno = { boundary, holes };

  const entrada: Parameters<typeof dividirLajePorVigas>[1] = {
    boundary: copiarAnel(boundary),
    holes: holes.map(copiarAnel),
    typeId: base.typeId,
    levelId: base.levelId,
    heightOffset: base.heightOffset,
    grupoLancamento: grupo.id,
    dividir: true,
    ignorarGrupoVizinho: grupo.id,
  };
  if (houveDetached) {
    const caixa = boxOf(boundary);
    const vigas: Beam[] = [];
    for (const id in p.elements) {
      const e = p.elements[id];
      if (!isBeam(e) || e.levelId !== base.levelId) continue;
      if (e.sag) {
        vigas.push(e);
        continue;
      }
      const recorte = recortarSegmentoCaixa(e.a, e.b, caixa);
      if (!recorte) continue;
      vigas.push({ ...e, a: recorte.a, b: recorte.b });
    }
    entrada.vigas = vigas;
  }
  const res = dividirLajePorVigas(p, entrada);
  const novos = res.paineis;
  if (novos.length === 0) return;

  const m = antigos.length;
  const n = novos.length;
  const shapesAntigos = antigos.map((s) => [normalizarPoligono(s.boundary, s.holes)]);
  const shapesNovos = novos.map((s) => [normalizarPoligono(s.boundary, s.holes)]);
  const boxesAntigos = antigos.map((s) => boxOf(s.boundary));
  const boxesNovos = novos.map((s) => boxOf(s.boundary));
  const comum = Array.from({ length: m }, () => new Float64Array(n));
  const pares: Array<{ oi: number; ni: number; area: number }> = [];
  for (let oi = 0; oi < m; oi++) {
    for (let ni = 0; ni < n; ni++) {
      if (!caixasTocam(boxesAntigos[oi]!, boxesNovos[ni]!)) continue;
      const area = multiArea(intersection(shapesAntigos[oi]!, shapesNovos[ni]!));
      if (!(area > EPS_AREA)) continue;
      comum[oi]![ni] = area;
      pares.push({ oi, ni, area });
    }
  }
  pares.sort((a, b) => b.area - a.area || a.ni - b.ni || a.oi - b.oi);
  const casouAntigo = new Int32Array(m).fill(-1);
  const casouNovo = new Int32Array(n).fill(-1);
  for (const par of pares) {
    if (casouAntigo[par.oi]! >= 0 || casouNovo[par.ni]! >= 0) continue;
    casouAntigo[par.oi] = par.ni;
    casouNovo[par.ni] = par.oi;
  }

  // Painéis sumidos que caíram dentro de um novo painel: dois (ou mais) viraram um, com aviso.
  const unidos = new Uint8Array(n);
  for (let oi = 0; oi < m; oi++) {
    if (casouAntigo[oi]! >= 0) continue;
    for (let ni = 0; ni < n; ni++) {
      if (comum[oi]![ni]! > 1e-5) unidos[ni] = 1;
    }
  }

  const dados = new Array<DadosPainel | null>(n).fill(null);
  const ids = new Array<Id | null>(n).fill(null);
  const ordens = new Array<number | null>(n).fill(null);
  const avisos = new Array<boolean>(n).fill(false);
  let resolvidos = 0;
  for (let ni = 0; ni < n; ni++) {
    const oi = casouNovo[ni]!;
    if (oi < 0) continue;
    const velho = antigos[oi]!;
    dados[ni] = dadosDoPainel(velho);
    ids[ni] = velho.id;
    ordens[ni] = velho.order;
    avisos[ni] = velho.avisoPainelUnido === true;
    resolvidos += 1;
  }
  for (let ni = 0; ni < n; ni++) if (unidos[ni]) avisos[ni] = true;

  const contatos = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (!caixasTocam(boxesNovos[i]!, boxesNovos[j]!, 1e-4)) continue;
      const c = contatoEntre(novos[i]!.boundary, novos[j]!.boundary);
      contatos[i]![j] = c;
      contatos[j]![i] = c;
    }
  }
  while (resolvidos < n) {
    let melhorI = -1;
    let melhorJ = -1;
    let melhorContato = EPS_CONTATO;
    for (let i = 0; i < n; i++) {
      if (dados[i]) continue;
      for (let j = 0; j < n; j++) {
        if (!dados[j]) continue;
        const c = contatos[i]![j]!;
        if (c > melhorContato) {
          melhorContato = c;
          melhorI = i;
          melhorJ = j;
        }
      }
    }
    if (melhorI < 0) {
      // Sem contato com painel já resolvido: herda os dados do painel de base do grupo.
      const i = dados.findIndex((x) => !x);
      if (i < 0) break;
      dados[i] = dadosDoPainel(base);
      resolvidos += 1;
      continue;
    }
    dados[melhorI] = dados[melhorJ]!;
    resolvidos += 1;
  }

  const usados = new Set<Id>();
  for (const velho of antigos) usados.add(velho.id);
  const finais: Array<{ id: Id; slab: Slab }> = [];
  for (let ni = 0; ni < n; ni++) {
    const id = ids[ni] ?? idLivre(p, `${base.id}_${ni + 1}`, usados);
    usados.add(id);
    const ordem = ordens[ni] ?? p.nextOrder++;
    const data = dados[ni] ?? dadosDoPainel(base);
    const panel = novos[ni]!;
    const slab: Slab = {
      ...data,
      kind: 'slab',
      id,
      boundary: copiarAnel(panel.boundary),
      holes: panel.holes.map(copiarAnel),
      apoiosBorda: panel.apoiosBorda.map((a) => ({ ...a })),
      ...(panel.balanco ? { balanco: true } : {}),
      grupoLancamento: grupo.id,
      grupoContorno: copiarAnel(fonteContorno.boundary),
      grupoFuros: fonteContorno.holes.map(copiarAnel),
      order: ordem,
      ...(avisos[ni] ? { avisoPainelUnido: true } : {}),
    };
    finais.push({ id, slab });
  }
  const idsFinais = new Set(finais.map((x) => x.id));
  for (const velho of antigos) if (!idsFinais.has(velho.id)) delete p.elements[velho.id];
  for (const { id, slab } of finais) p.elements[id] = slab;
}

/** Refaz a divisão dos grupos de laje afetados pelas vigas (posições antigas e/ou novas). */
export function acompanharVigasAlteradas(
  p: Project,
  vigas: readonly VigaRef[],
  opcoes: { ignorarGrupos?: ReadonlySet<string> } = {},
): void {
  if (supressaoAcompanhamento > 0 || vigas.length === 0) return;
  const grupos = gruposAtivos(p);
  if (grupos.size === 0) return;
  const caixas = vigas.map((v) => caixaDaViga(p, v));
  for (const grupo of grupos.values()) {
    if (opcoes.ignorarGrupos?.has(grupo.id)) continue;
    const afetado = caixas.some((c) => grupo.niveis.has(c.levelId) && caixasTocam(grupo.caixa, c));
    if (!afetado) continue;
    redividirGrupo(p, grupo);
  }
}

/**
 * Acompanha uma transformação sem cópia: painéis transformados junto com as vigas continuam no grupo;
 * painel movido só (ou com apenas parte do grupo) sai do acompanhamento. Depois refaz os grupos das vigas movidas.
 */
export function acompanharTransformacaoVigas(p: Project, ids: readonly Id[], vigasAntes: readonly Beam[]): void {
  if (supressaoAcompanhamento > 0) return;
  const vigasNovas: Beam[] = [];
  for (const id of ids) {
    const e = p.elements[id];
    if (isBeam(e)) vigasNovas.push(e);
  }
  const movidos = new Map<string, Slab[]>();
  for (const id of ids) {
    const e = p.elements[id];
    if (!isSlab(e) || e.grupoLancamento === undefined || e.contornoEditado === true) continue;
    const lista = movidos.get(e.grupoLancamento) ?? [];
    lista.push(e);
    movidos.set(e.grupoLancamento, lista);
  }
  const ignorarGrupos = new Set<string>();
  if (movidos.size > 0) {
    const grupos = gruposAtivos(p);
    for (const [gid, paineisMovidos] of movidos) {
      const total = grupos.get(gid)?.paineis.length ?? paineisMovidos.length;
      if (vigasNovas.length > 0 && paineisMovidos.length === total) {
        ignorarGrupos.add(gid);
        continue;
      }
      for (const painel of paineisMovidos) {
        const atual = p.elements[painel.id];
        if (!isSlab(atual)) continue;
        p.elements[atual.id] = { ...atual, contornoEditado: true };
      }
    }
  }
  if (vigasAntes.length > 0 || vigasNovas.length > 0) {
    acompanharVigasAlteradas(p, [...vigasAntes, ...vigasNovas], { ignorarGrupos });
  }
}
