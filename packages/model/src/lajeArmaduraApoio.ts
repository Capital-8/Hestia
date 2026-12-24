/* eslint-disable max-lines -- regras, índices e geometria da armadura de apoio/balanço da laje no mesmo módulo puro. */
import type { Vec2 } from '@hestia/geom';
import type { ArmaduraDef } from './armadura.ts';
import { beamElevationSpan, findBeamType } from './beam.ts';
import { levelElevation } from './queries.ts';
import { slabRiseAt } from './slab.ts';
import { faixaEstrutural } from './wallType.ts';
import {
  isBeam,
  type ApoioBordaLaje,
  type ArmaduraApoioLaje,
  type ArmaduraBalancoLaje,
  type Id,
  type Project,
  type Slab,
  type SlabType,
} from './types.ts';

export type LadoApoioLaje = 'eixo' | 'face';

/** Ponto de partida editável da armadura superior sobre uma borda de laje apoiada em viga. */
export const ARMADURA_APOIO_LAJE_INICIAL = {
  bitolaMm: 8,
  espacamentoCm: 15,
  esquerdaM: 0.5,
  direitaM: 0.5,
} as const;

/** Ponto de partida editável do balanço: principal superior + distribuição. */
export const ARMADURA_BALANCO_LAJE_INICIAL = {
  bitolaMm: 8,
  espacamentoCm: 15,
  dentroPainelM: 0.5,
  dobraPontaM: 0.05,
  distBitolaMm: 6.3,
  distEspacamentoCm: 20,
} as const;

export function valoresIniciaisArmaduraApoioLaje(tipo: LadoApoioLaje): { bitolaMm: number; espacamentoCm: number; esquerdaM: number; direitaM: number } {
  return {
    ...ARMADURA_APOIO_LAJE_INICIAL,
    ...(tipo === 'face' ? { direitaM: 0 } : {}),
  };
}

export function valoresIniciaisArmaduraBalancoLaje(): ArmaduraBalancoLaje {
  return { ...ARMADURA_BALANCO_LAJE_INICIAL };
}

const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Valida a lista opcional `armadurasApoio` da laje. Nunca lança. */
export function validarArmadurasApoioLaje(v: unknown): string | null {
  if (v === undefined) return null;
  if (!Array.isArray(v)) return 'armadurasApoio deve ser uma lista.';
  for (const item of v as Array<Partial<ArmaduraApoioLaje>>) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return 'armadurasApoio: item inválido.';
    if (![item.bitolaMm, item.espacamentoCm, item.esquerdaM, item.direitaM].every(finito)) {
      return 'armadurasApoio: valores numéricos inválidos.';
    }
    if (!(item.bitolaMm! > 0 && item.bitolaMm! <= 40) || !(item.espacamentoCm! >= 5 && item.espacamentoCm! <= 50)) {
      return 'armadurasApoio: bitola e espaçamento fora da faixa.';
    }
    if (item.esquerdaM! < 0 || item.direitaM! < 0) return 'armadurasApoio: comprimentos não podem ser negativos.';
    if (item.camada !== undefined && (!Number.isInteger(item.camada) || item.camada < 0)) return 'armadurasApoio: camada inválida.';
    if (item.borda !== undefined && (!Number.isInteger(item.borda) || item.borda < 0)) return 'armadurasApoio: borda inválida.';
    if (item.vigaId !== undefined && typeof item.vigaId !== 'string') return 'armadurasApoio: viga inválida.';
  }
  return null;
}

/** Valida o campo opcional `armaduraBalanco` da laje. Nunca lança. */
export function validarArmaduraBalancoLaje(v: unknown): string | null {
  if (v === undefined) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'armaduraBalanco deve ser um objeto.';
  const b = v as Partial<Slab['armaduraBalanco']> & Record<string, unknown>;
  if (![b.bitolaMm, b.espacamentoCm, b.dentroPainelM, b.dobraPontaM, b.distBitolaMm, b.distEspacamentoCm].every(finito)) {
    return 'armaduraBalanco: valores numéricos inválidos.';
  }
  if (!(b.bitolaMm! > 0 && b.bitolaMm! <= 40) || !(b.distBitolaMm! > 0 && b.distBitolaMm! <= 40)) {
    return 'armaduraBalanco: bitola fora da faixa.';
  }
  if (!(b.espacamentoCm! >= 5 && b.espacamentoCm! <= 50) || !(b.distEspacamentoCm! >= 5 && b.distEspacamentoCm! <= 50)) {
    return 'armaduraBalanco: espaçamento fora da faixa.';
  }
  if (b.dentroPainelM! < 0 || b.dobraPontaM! < 0) return 'armaduraBalanco: comprimentos não podem ser negativos.';
  return null;
}

/** Troca, inclui ou remove (`null`) a armadura do apoio; devolve lista nova. */
export function comArmaduraNoApoioLaje(
  lista: readonly NonNullable<Slab['armadurasApoio']>[number][] | undefined,
  apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'>,
  nova: NonNullable<Slab['armadurasApoio']>[number] | null,
): NonNullable<Slab['armadurasApoio']> {
  const mesmo = (n: { borda?: number; vigaId?: Id }): boolean =>
    apoio.vigaId !== undefined && n.vigaId === apoio.vigaId ? true : n.borda === apoio.borda && (n.vigaId === undefined || apoio.vigaId === undefined);
  const resto = [...(lista ?? [])].filter((n) => !mesmo(n));
  if (!nova) return resto;
  return [
    ...resto,
    { ...nova, borda: apoio.borda, ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}) },
  ].sort((a, b) => (a.borda ?? 0) - (b.borda ?? 0));
}

export interface ApoioArmaduraLaje {
  apoio: ApoioBordaLaje;
  item: NonNullable<Slab['armadurasApoio']>[number];
  explicito: boolean;
}

function combinaApoio(item: { borda?: number; vigaId?: Id }, apoio: ApoioBordaLaje): boolean {
  if (item.vigaId !== undefined && apoio.vigaId !== undefined) return item.vigaId === apoio.vigaId;
  return item.borda === apoio.borda;
}

/** Itens efetivos de armadura de apoio: os explícitos quando o campo existe, senão o ponto de partida de cada borda apoiada. */
export function armadurasEfetivasApoioLaje(slab: Slab): ApoioArmaduraLaje[] {
  const apoios = slab.apoiosBorda ?? [];
  if (slab.armadurasApoio !== undefined) {
    const out: ApoioArmaduraLaje[] = [];
    for (const apoio of apoios) {
      if (apoio.tipo === 'livre') continue;
      const item = slab.armadurasApoio.find((x) => combinaApoio(x, apoio));
      if (item) out.push({ apoio, item, explicito: true });
    }
    return out;
  }
  return apoios
    .filter((a) => a.tipo !== 'livre')
    .map((apoio) => ({
      apoio,
      item: {
        ...valoresIniciaisArmaduraApoioLaje(apoio.tipo === 'face' ? 'face' : 'eixo'),
        borda: apoio.borda,
        ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}),
      },
      explicito: false,
    }));
}

export function lajeTemArmaduraApoio(slab: {
  kind: string;
  apoiosBorda?: readonly ApoioBordaLaje[];
  armadurasApoio?: readonly ArmaduraApoioLaje[];
  balanco?: boolean;
}): boolean {
  if (slab.balanco === true) return true;
  if (slab.armadurasApoio !== undefined) return slab.armadurasApoio.length > 0;
  return (slab.apoiosBorda ?? []).some((a) => a.tipo !== 'livre');
}

/** Envoltório de armadura da laje para validação de comandos (mesmo nome usado no plugin). */
export function validarCamposArmaduraApoioLaje(patch: { armadurasApoio?: unknown; armaduraBalanco?: unknown }): string | null {
  if ('armadurasApoio' in patch) {
    const erro = validarArmadurasApoioLaje(patch.armadurasApoio);
    if (erro) return erro;
  }
  if ('armaduraBalanco' in patch) {
    const erro = validarArmaduraBalancoLaje(patch.armaduraBalanco);
    if (erro) return erro;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Índice e geometria (compartilhados pela geração e pelo cache)
// ---------------------------------------------------------------------------------------------------------------------

export interface ApoioIndexadoLaje {
  slab: Slab;
  apoio: ApoioBordaLaje;
}

const INDICE_APOIOS = new WeakMap<object, Map<Id, ApoioIndexadoLaje[]>>();

function indiceDeApoios(project: Project): Map<Id, ApoioIndexadoLaje[]> {
  const chave = project.elements as object;
  let indice = INDICE_APOIOS.get(chave);
  if (indice) return indice;
  indice = new Map();
  for (const e of Object.values(project.elements)) {
    if (!e || e.kind !== 'slab') continue;
    for (const apoio of e.apoiosBorda ?? []) {
      if (apoio.tipo === 'livre' || !apoio.vigaId) continue;
      const l = indice.get(apoio.vigaId) ?? [];
      l.push({ slab: e, apoio });
      indice.set(apoio.vigaId, l);
    }
  }
  INDICE_APOIOS.set(chave, indice);
  return indice;
}

export interface GeometriaApoioLaje {
  a: Vec2;
  b: Vec2;
  u: Vec2;
  nInt: Vec2;
  comprimento: number;
  areaSinal: number;
}

export function geometriaDaBorda(slab: Slab, borda: number): GeometriaApoioLaje | null {
  const n = slab.boundary.length;
  if (!Number.isInteger(borda) || borda < 0 || borda >= n) return null;
  const a = slab.boundary[borda]!;
  const b = slab.boundary[(borda + 1) % n]!;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const comprimento = Math.hypot(dx, dy);
  if (!(comprimento > 1e-9)) return null;
  const u = { x: dx / comprimento, y: dy / comprimento };
  let areaSinal = 0;
  for (let i = 0; i < n; i++) {
    const p = slab.boundary[i]!;
    const q = slab.boundary[(i + 1) % n]!;
    areaSinal += p.x * q.y - q.x * p.y;
  }
  const esquerda = { x: -u.y, y: u.x };
  const nInt = areaSinal >= 0 ? esquerda : { x: -esquerda.x, y: -esquerda.y };
  return { a, b, u, nInt, comprimento, areaSinal };
}

function projecao(q: Vec2, origem: Vec2, dir: Vec2): number {
  return (q.x - origem.x) * dir.x + (q.y - origem.y) * dir.y;
}

export interface VizinhoApoioLaje {
  slab: Slab;
  apoio: ApoioBordaLaje;
  /** Intervalo ao longo da borda do dono (m, medido do ponto `a`). */
  de: number;
  ate: number;
  sobreposicao: number;
}

/** Lajes do lado oposto da mesma viga, com a borda sobreposta à borda do dono. */
export function vizinhosDoApoioLaje(project: Project, slab: Slab, apoio: ApoioBordaLaje): VizinhoApoioLaje[] {
  if (!apoio.vigaId) return [];
  const geo = geometriaDaBorda(slab, apoio.borda);
  if (!geo) return [];
  const candidatos = indiceDeApoios(project).get(apoio.vigaId) ?? [];
  const out: VizinhoApoioLaje[] = [];
  for (const c of candidatos) {
    if (c.slab.id === slab.id) continue;
    const g = geometriaDaBorda(c.slab, c.apoio.borda);
    if (!g) continue;
    const da0 = projecao(g.a, geo.a, geo.u);
    const da1 = projecao(g.b, geo.a, geo.u);
    const lo = Math.max(0, Math.min(da0, da1));
    const hi = Math.min(geo.comprimento, Math.max(da0, da1));
    const sobreposicao = hi - lo;
    if (!(sobreposicao > 0.02)) continue;
    // A borda vizinha precisa estar na mesma reta (a mesma viga) e a laje do lado oposto.
    const nDistA = Math.abs(projecao(g.a, geo.a, geo.nInt));
    const nDistB = Math.abs(projecao(g.b, geo.a, geo.nInt));
    if (Math.max(nDistA, nDistB) > 0.06) continue;
    if (g.nInt.x * geo.nInt.x + g.nInt.y * geo.nInt.y > -0.5) continue;
    out.push({ slab: c.slab, apoio: c.apoio, de: lo, ate: hi, sobreposicao });
  }
  return out;
}

export function topoDaLajeEm(project: Project, slab: Slab, pt: Vec2): number {
  return levelElevation(project, slab.levelId) + slab.heightOffset + slabRiseAt(slab.slope, pt);
}

function copiaSlabTopo(project: Project, slab: Slab, pt: Vec2): number {
  return topoDaLajeEm(project, slab, pt);
}

export interface DepsArmaduraApoioLaje {
  itens: unknown[];
}

function depDaBorda(project: Project, slab: Slab, apoio: ApoioBordaLaje): unknown[] {
  const deps: unknown[] = [slab.id, slab.levelId, slab.heightOffset, slab.boundary, slab.slope, slab.typeId, slab.apoiosBorda];
  if (apoio.vigaId) {
    const viga = project.elements[apoio.vigaId];
    if (isBeam(viga)) {
      const tipo = findBeamType(project, viga.typeId);
      deps.push(viga.id, viga.a, viga.b, viga.typeId, viga.zOffset, viga.levelId, viga.justify, viga.sag ?? 0, tipo);
    }
  }
  return deps;
}

/** Dependências externas da armadura de apoio/balanço (para o cache por elemento). */
export function dependenciasArmaduraApoioLaje(project: Project, slab: Slab): unknown[] {
  const deps: unknown[] = [slab.armadurasApoio, slab.armaduraBalanco, slab.balanco];
  for (const { apoio } of armadurasEfetivasApoioLaje(slab)) {
    deps.push(...depDaBorda(project, slab, apoio));
    for (const v of vizinhosDoApoioLaje(project, slab, apoio)) {
      deps.push(
        v.slab.id,
        v.slab.levelId,
        v.slab.heightOffset,
        v.slab.slope,
        v.slab.boundary,
        v.slab.typeId,
        v.apoio.borda,
        v.slab.armadurasApoio,
      );
    }
  }
  return deps;
}

export interface BarraAdicionalLaje {
  regra: ArmaduraDef;
  face: 'superior';
  pontos: [number, number, number][];
  camada?: number;
}

type P3 = [number, number, number];

function coalescePush(lista: P3[], p: P3): void {
  const ult = lista[lista.length - 1];
  if (ult && Math.hypot(ult[0] - p[0], ult[1] - p[1], ult[2] - p[2]) < 1e-9) return;
  lista.push(p);
}

function estacoesPorEspacamento(inicio: number, fim: number, espacamentoM: number): number[] {
  const span = fim - inicio;
  if (!(span > 1e-9)) return [];
  const sp = Math.max(1e-4, espacamentoM);
  const n = Math.max(1, Math.ceil(span / sp));
  return Array.from({ length: n + 1 }, (_, i) => inicio + (span * i) / n);
}

function pontoDentroAnel(pt: Vec2, ring: readonly Vec2[]): boolean {
  let dentro = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

function pontoNaLaje(slab: Slab, pt: Vec2): boolean {
  if (!pontoDentroAnel(pt, slab.boundary)) return false;
  return !(slab.holes ?? []).some((h) => pontoDentroAnel(pt, h));
}

function intersecaoRaioSegmento(o: Vec2, dir: Vec2, a: Vec2, b: Vec2): { t: number; u: number } | null {
  const rx = dir.x;
  const ry = dir.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const qx = a.x - o.x;
  const qy = a.y - o.y;
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  if (u < -1e-7 || u > 1 + 1e-7) return null;
  return { t, u };
}

function sairDaLaje(slab: Slab, origem: Vec2, dir: Vec2): number | null {
  let best = Infinity;
  for (const ring of [slab.boundary, ...(slab.holes ?? [])]) {
    for (let i = 0; i < ring.length; i++) {
      const hit = intersecaoRaioSegmento(origem, dir, ring[i]!, ring[(i + 1) % ring.length]!);
      if (hit && hit.t > 1e-6 && hit.t < best) best = hit.t;
    }
  }
  return Number.isFinite(best) ? best : null;
}

function intervalosNaLinha(slab: Slab, origem: Vec2, dir: Vec2): Array<{ de: number; ate: number }> {
  const vals: number[] = [];
  for (const ring of [slab.boundary, ...(slab.holes ?? [])]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const hit = intersecaoRaioSegmento(origem, dir, a, b);
      if (hit) vals.push(hit.t);
    }
  }
  vals.sort((a, b) => a - b);
  const out: Array<{ de: number; ate: number }> = [];
  for (let i = 0; i + 1 < vals.length; i++) {
    const de = vals[i]!;
    const ate = vals[i + 1]!;
    if (!(ate - de > 1e-6)) continue;
    const mid = { x: origem.x + dir.x * ((de + ate) / 2), y: origem.y + dir.y * ((de + ate) / 2) };
    if (pontoNaLaje(slab, mid)) out.push({ de, ate });
  }
  return out;
}

function coberturaDaLaje(slab: Slab, tipo: SlabType | undefined): number {
  const mm = slab.recobrimentoMm ?? tipo?.recobrimentoMm ?? 25;
  return (typeof mm === 'number' && Number.isFinite(mm) && mm > 0 ? mm : 25) / 1000;
}

function espessuraEstruturalDaLaje(tipo: SlabType | undefined): number {
  if (!tipo) return 0.12;
  const faixa = faixaEstrutural(tipo);
  return faixa.espessura > 0 ? faixa.espessura : 0.12;
}

function regraMalha(bitolaMm: number, espacamentoCm: number, recobrimentoMm: number, observacao: string): ArmaduraDef {
  return {
    papel: 'malha',
    face: 'superior',
    bitolaMm,
    espacamentoCm,
    recobrimentoMm,
    material: 'CA-50',
    observacao,
  };
}

interface DadosViga {
  largura: number;
  profundidade: number;
  z0: number;
  z1: number;
}

function dadosDaViga(project: Project, vigaId: Id | undefined): DadosViga | null {
  if (!vigaId) return null;
  const viga = project.elements[vigaId];
  if (!viga || !isBeam(viga)) return null;
  const tipo = findBeamType(project, viga.typeId);
  const span = beamElevationSpan(project, viga, tipo);
  return { largura: tipo.width, profundidade: span.depth, z0: span.z0, z1: span.z1 };
}

function chavePrioridade(slab: Slab, explicito: boolean): [number, number, string] {
  return [explicito ? 0 : 1, slab.order ?? 0, slab.id];
}

function menorChave(a: [number, number, string], b: [number, number, string]): boolean {
  if (a[0] !== b[0]) return a[0] < b[0];
  if (a[1] !== b[1]) return a[1] < b[1];
  return a[2] < b[2];
}

/**
 * Gera as barras adicionais da laje (armadura sobre vigas e balanço) já em coordenadas de mundo.
 * Nunca lança; devolve as barras e os avisos (mudança de nível/rebaixo, etc.).
 */
export function gerarBarrasDeApoioLaje(
  project: Project,
  slab: Slab,
  avisos: string[] = [],
): BarraAdicionalLaje[] {
  const tipo = project.slabTypes[slab.typeId] as SlabType | undefined;
  const cover = coberturaDaLaje(slab, tipo);
  const espessura = espessuraEstruturalDaLaje(tipo);
  const coverMm = Math.round(cover * 1000);
  const barras: BarraAdicionalLaje[] = [];

  const itens = armadurasEfetivasApoioLaje(slab);
  const geoPorApoio = new Map<number, GeometriaApoioLaje>();
  for (const { apoio } of itens) {
    const g = geometriaDaBorda(slab, apoio.borda);
    if (g) geoPorApoio.set(apoio.borda, g);
  }

  // Balanço: escolhe a borda de apoio mais longa (normalmente a viga do apoio do painel).
  const bordaBalanco: number | null =
    slab.balanco === true
      ? (() => {
          let melhor: { borda: number; comprimento: number } | null = null;
          for (const a of slab.apoiosBorda ?? []) {
            if (a.tipo === 'livre') continue;
            const g = geometriaDaBorda(slab, a.borda);
            if (!g) continue;
            if (!melhor || g.comprimento > melhor.comprimento) melhor = { borda: a.borda, comprimento: g.comprimento };
          }
          return melhor?.borda ?? null;
        })()
      : null;

  for (const { apoio, item, explicito } of itens) {
    const geo = geoPorApoio.get(apoio.borda);
    if (!geo) continue;
    // O balanço tem a sua armadura principal própria; na borda de apoio dele não entra a negativa genérica.
    if (slab.balanco === true && bordaBalanco === apoio.borda) continue;
    const rad = item.bitolaMm / 2000;
    const margem = cover + rad;
    const estacoes = estacoesPorEspacamento(margem, geo.comprimento - margem, item.espacamentoCm / 100);
    if (estacoes.length === 0) continue;
    const viga = dadosDaViga(project, apoio.vigaId);
    const obs = `laje:apoio:${apoio.vigaId ?? apoio.borda}`;
    const regra = regraMalha(item.bitolaMm, item.espacamentoCm, coverMm, obs);
    const vizinhos = apoio.tipo === 'eixo' ? vizinhosDoApoioLaje(project, slab, apoio) : [];
    const meu = chavePrioridade(slab, explicito);
    let avisouRebaixo = false;

    for (const t of estacoes) {
      const p = { x: geo.a.x + geo.u.x * t, y: geo.a.y + geo.u.y * t };
      const viz = vizinhos.find((v) => t >= v.de - 1e-6 && t <= v.ate + 1e-6) ?? null;
      if (viz) {
        // Se o painel vizinho é o balanço, a armadura do balanço já cobre essa ligação.
        if (viz.slab.balanco === true) continue;
        const itemViz = armadurasEfetivasApoioLaje(viz.slab).find((x) => x.apoio.vigaId === apoio.vigaId);
        if (itemViz) {
          const chaveViz = chavePrioridade(viz.slab, itemViz.explicito);
          if (menorChave(chaveViz, meu)) continue;
        }
      }
      const topoDono = copiaSlabTopo(project, slab, p);
      const zDono = topoDono - cover - rad;
      const rebaixo = viz ? Math.abs(topoDaLajeEm(project, viz.slab, p) - topoDono) > 0.005 : false;

      if (apoio.tipo === 'face') {
        const bend = { x: p.x + geo.nInt.x * margem, y: p.y + geo.nInt.y * margem };
        const fim = { x: bend.x + geo.nInt.x * item.esquerdaM, y: bend.y + geo.nInt.y * item.esquerdaM };
        if (item.esquerdaM <= 1e-6) continue;
        const zFim = copiaSlabTopo(project, slab, fim) - cover - rad;
        const zBend = copiaSlabTopo(project, slab, bend) - cover - rad;
        const pontos: P3[] = [
          [fim.x, fim.y, zFim],
          [bend.x, bend.y, zBend],
        ];
        if (viga) {
          const zFundo = viga.z0 + cover + rad;
          if (zBend > zFundo + 1e-6) coalescePush(pontos, [bend.x, bend.y, zFundo]);
        }
        barras.push({ regra, face: 'superior', pontos });
        continue;
      }

      // Borda em viga interna (eixo): atravessa para o outro painel ou, em rebaixo, termina na viga de cada lado.
      if (rebaixo && viz) {
        if (!avisouRebaixo) {
          avisouRebaixo = true;
          const nomeViga = apoio.vigaId ?? '';
          avisos.push(
            `Elemento ${slab.id}: mudança de nível (rebaixo) no apoio da viga ${nomeViga}; a armadura superior não atravessa e termina na viga em cada lado.`,
          );
        }
        const zFundo = (viga ? viga.z0 : topoDono - espessura) + cover + rad;
        if (item.esquerdaM > 1e-6) {
          const fim = { x: p.x + geo.nInt.x * item.esquerdaM, y: p.y + geo.nInt.y * item.esquerdaM };
          const pontos: P3[] = [
            [fim.x, fim.y, copiaSlabTopo(project, slab, fim) - cover - rad],
            [p.x, p.y, zDono],
          ];
          if (zDono > zFundo + 1e-6) coalescePush(pontos, [p.x, p.y, zFundo]);
          barras.push({ regra, face: 'superior', pontos });
        }
        const radViz = item.bitolaMm / 2000;
        const coverViz = coberturaDaLaje(
          viz.slab,
          project.slabTypes[viz.slab.typeId] as SlabType | undefined,
        );
        const zViz = copiaSlabTopo(project, viz.slab, p) - coverViz - radViz;
        if (item.direitaM > 1e-6) {
          const fimViz = { x: p.x - geo.nInt.x * item.direitaM, y: p.y - geo.nInt.y * item.direitaM };
          const vigaViz = dadosDaViga(project, apoio.vigaId) ?? viga;
          const zFundoViz = (vigaViz ? vigaViz.z0 : zViz - espessura) + coverViz + radViz;
          const pontosViz: P3[] = [
            [fimViz.x, fimViz.y, copiaSlabTopo(project, viz.slab, fimViz) - coverViz - radViz],
            [p.x, p.y, zViz],
          ];
          if (zViz > zFundoViz + 1e-6) coalescePush(pontosViz, [p.x, p.y, zFundoViz]);
          const regraViz = regraMalha(item.bitolaMm, item.espacamentoCm, Math.round(coverViz * 1000), obs);
          barras.push({ regra: regraViz, face: 'superior', pontos: pontosViz });
        }
        continue;
      }

      const fim = { x: p.x + geo.nInt.x * item.esquerdaM, y: p.y + geo.nInt.y * item.esquerdaM };
      const outro = { x: p.x - geo.nInt.x * item.direitaM, y: p.y - geo.nInt.y * item.direitaM };
      if (item.esquerdaM + item.direitaM <= 1e-6) continue;
      const z = zDono;
      const pontos: P3[] = [];
      if (item.esquerdaM > 1e-6) coalescePush(pontos, [fim.x, fim.y, z]);
      coalescePush(pontos, [p.x, p.y, z]);
      if (item.direitaM > 1e-6) coalescePush(pontos, [outro.x, outro.y, z]);
      if (pontos.length >= 2) barras.push({ regra, face: 'superior', pontos });
    }
  }

  if (slab.balanco === true && bordaBalanco !== null) {
    const geo = geometriaDaBorda(slab, bordaBalanco);
    const apoio = (slab.apoiosBorda ?? []).find((a) => a.borda === bordaBalanco);
    if (geo && apoio) {
      const b = slab.armaduraBalanco ?? { ...valoresIniciaisArmaduraBalancoLaje() };
      const radMain = b.bitolaMm / 2000;
      const marginMain = cover + radMain;
      const estacoes = estacoesPorEspacamento(marginMain, geo.comprimento - marginMain, b.espacamentoCm / 100);
      const profundidades: Array<{ t: number; base: Vec2; profundidade: number }> = [];
      for (const t of estacoes) {
        const base = { x: geo.a.x + geo.u.x * t, y: geo.a.y + geo.u.y * t };
        const prof = sairDaLaje(slab, base, geo.nInt);
        if (prof !== null && prof > 1e-6) profundidades.push({ t, base, profundidade: prof });
      }
      const maxDepth = profundidades.reduce((m, x) => Math.max(m, x.profundidade), 0);
      const vizinhos = vizinhosDoApoioLaje(project, slab, apoio);
      let avisouRebaixoBalanco = false;
      const regraMain = regraMalha(b.bitolaMm, b.espacamentoCm, coverMm, `laje:balanco:${apoio.vigaId ?? bordaBalanco}`);
      const viga = dadosDaViga(project, apoio.vigaId);
      const maxDobra = Math.max(0, espessura - 2 * marginMain);
      const dobra = Math.min(Math.max(0, b.dobraPontaM), maxDobra);
      for (const { base, profundidade } of profundidades) {
        const tip = { x: base.x + geo.nInt.x * profundidade, y: base.y + geo.nInt.y * profundidade };
        const zTip = copiaSlabTopo(project, slab, tip) - cover - radMain;
        const topoBase = copiaSlabTopo(project, slab, base);
        const rebaixoBalanco = vizinhos.some(
          (v) => Math.abs(topoDaLajeEm(project, v.slab, base) - topoBase) > 0.005,
        );
        const pontos: P3[] = [];
        if (dobra > 1e-6) coalescePush(pontos, [tip.x, tip.y, zTip - dobra]);
        coalescePush(pontos, [tip.x, tip.y, zTip]);
        if (rebaixoBalanco) {
          if (!avisouRebaixoBalanco) {
            avisouRebaixoBalanco = true;
            avisos.push(
              `Elemento ${slab.id}: mudança de nível (rebaixo) no apoio do balanço; a armadura superior termina na viga.`,
            );
          }
          coalescePush(pontos, [base.x, base.y, zTip]);
          if (viga) {
            const zFundo = viga.z0 + cover + radMain;
            if (zTip > zFundo + 1e-6) coalescePush(pontos, [base.x, base.y, zFundo]);
          }
        } else {
          const fim = { x: base.x - geo.nInt.x * b.dentroPainelM, y: base.y - geo.nInt.y * b.dentroPainelM };
          const zFim = copiaSlabTopo(project, slab, fim) - cover - radMain;
          coalescePush(pontos, [fim.x, fim.y, zFim]);
        }
        if (pontos.length >= 2) barras.push({ regra: regraMain, face: 'superior', pontos });
      }

      // Distribuição: barras paralelas à viga de apoio, entre a borda de apoio e a ponta livre.
      const radDist = b.distBitolaMm / 2000;
      const marginDist = cover + radDist;
      if (maxDepth > 2 * marginDist && b.distEspacamentoCm > 0) {
        const regraDist = regraMalha(b.distBitolaMm, b.distEspacamentoCm, coverMm, `laje:balanco-dist:${apoio.vigaId ?? bordaBalanco}`);
        const dEst = estacoesPorEspacamento(marginDist, maxDepth - marginDist, b.distEspacamentoCm / 100);
        const zDistBase = cover + 2 * radMain + radDist;
        for (const d of dEst) {
          const origem = { x: geo.a.x + geo.nInt.x * d, y: geo.a.y + geo.nInt.y * d };
          for (const iv of intervalosNaLinha(slab, origem, geo.u)) {
            const de = iv.de + marginDist;
            const ate = iv.ate - marginDist;
            if (!(ate - de > 1e-6)) continue;
            const p0 = { x: origem.x + geo.u.x * de, y: origem.y + geo.u.y * de };
            const p1 = { x: origem.x + geo.u.x * ate, y: origem.y + geo.u.y * ate };
            const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
            const topo = copiaSlabTopo(project, slab, mid);
            const z = topo - zDistBase;
            const pontos: P3[] = [
              [p0.x, p0.y, copiaSlabTopo(project, slab, p0) - zDistBase],
              [p1.x, p1.y, copiaSlabTopo(project, slab, p1) - zDistBase],
            ];
            if (z < topo - espessura + cover + radDist - 1e-6) continue;
            barras.push({ regra: regraDist, face: 'superior', pontos });
          }
        }
      }
    }
  }

  return barras;
}
