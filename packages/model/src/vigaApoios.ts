/* eslint-disable max-lines -- índice espacial, cache incremental e regras de vãos/apoios no mesmo módulo. */
import type { Vec2 } from '@hestia/geom';
import { current, isDraft } from 'immer';
import type { ArmaduraDef, ArmaduraZona } from './armadura.ts';
import { beamElevationSpan, beamLength, findBeamType, type Beam, type BeamType } from './beam.ts';
import { columnElevationSpan, columnPolygon, findColumnType, type ColumnType } from './column.ts';
import { isBeam, isColumn, type Column, type Id, type Project } from './types.ts';

/**
 * Vão e apoios de uma viga que atravessa vários pilares (apresentação e lançamento, sem cálculo estrutural).
 *
 * A viga é UM elemento só, de A até B. Os apoios intermediários — pilares cujo contorno cruza o eixo e vigas de apoio
 * (mais altas) que tocam ou cruzam o eixo — dividem a viga em VÃOS derivados (V1a, V1b, V1c: o sufixo não é gravado).
 * A armadura negativa sobre cada apoio intermediário é um item opcional da viga (`negativasApoio`) que o app só desenha,
 * cota, chama e contabiliza na tabela de ferros: a quantidade, a bitola e os comprimentos são os que o usuário lança.
 */

/** Armadura negativa (superior) lançada sobre um apoio intermediário. Campo opcional e aditivo da viga. */
export interface NegativaApoio {
  /** Id do pilar ou da viga de apoio a que o item pertence. Ausente = vale só a posição `s`. */
  apoioId?: Id;
  /** Posição do eixo do apoio ao longo da viga (m, a partir do ponto A): reserva quando o apoio some ou muda. */
  s: number;
  /** Número de barras e bitola (mm). */
  quantidade: number;
  bitolaMm: number;
  /** Camada (0 = mais externa), opcional. */
  camada?: number;
  /** Comprimento (m) para cada lado do eixo do apoio. Sem lado (extremidade) a barra termina na ponta com gancho. */
  esquerdaM: number;
  direitaM: number;
}

export type TipoApoioViga = 'pilar' | 'viga';

export interface ApoioIntermediarioViga {
  tipo: TipoApoioViga;
  id: Id;
  /** Marca do pilar ou da viga (ou o id quando não tem marca). */
  nome: string;
  /** Posição do eixo do apoio ao longo da viga (m, a partir do ponto A). */
  s: number;
  /** Largura do apoio medida ao longo do eixo (m). */
  larguraM: number;
}

export interface VaoViga {
  indice: number;
  /** Posições (m) dos eixos de apoio que limitam o vão (0 e L nas pontas). */
  de: number;
  ate: number;
  /** Nome derivado (`V1a`, `V1b`, ...); a viga de um vão só mantém o nome da viga. */
  nome: string;
}

const MARGEM_PONTA = 0.05;
const TOL_NIVEL = 0.04;
const FUSAO_APOIOS = 0.15;

const marcaDe = (e: { marca?: string; mark?: string; id: string }): string => (typeof e.marca === 'string' && e.marca.trim() !== '' ? e.marca.trim() : e.mark || e.id);

/** Sufixo derivado do vão: a, b, ..., z, aa, ab, ... */
export function sufixoDoVao(i: number): string {
  let n = i;
  let s = '';
  do {
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

const TAM_CELULA = 4;
const TOL_CAIXA = 0.02;

interface PilarNoIndice {
  tipo: 'pilar';
  seq: number;
  e: Column;
  z0: number;
  z1: number;
  tp: ColumnType;
  poly: Vec2[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
interface VigaNoIndice {
  tipo: 'viga';
  seq: number;
  e: Beam;
  z0: number;
  z1: number;
  tv: BeamType;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
type RegistroApoio = PilarNoIndice | VigaNoIndice;

interface CuboDeNivel {
  celulas: Map<string, RegistroApoio[]>;
  zMin: number;
  zMax: number;
}

interface IndiceDeApoios {
  porNivel: Map<Id, CuboDeNivel>;
}

interface CacheDaViga {
  resultado: ApoioIntermediarioViga[];
  deps: unknown[];
  /** Índice do projeto para o qual `deps` foi validado: consultas repetidas no mesmo snapshot nem revalidam. */
  indice?: IndiceDeApoios;
}

const INDICES = new WeakMap<Project, IndiceDeApoios>();
const CACHE = new WeakMap<Beam, CacheDaViga>();
const estatisticas = { calculos: 0, reaproveitamentos: 0, indices: 0 };

/** Contadores do índice e do cálculo de apoios (para testes de fluidez). */
export function estatisticasApoiosViga(): { calculos: number; reaproveitamentos: number; indices: number } {
  return { ...estatisticas };
}

/** Zera os contadores (não apaga índices nem caches). */
export function zerarEstatisticasApoiosViga(): void {
  estatisticas.calculos = 0;
  estatisticas.reaproveitamentos = 0;
  estatisticas.indices = 0;
}

function eixoReto(beam: Beam): { ux: number; uy: number; L: number } | null {
  if ((beam.sag ?? 0) !== 0) return null;
  const L = beamLength(beam);
  if (!(L > 0)) return null;
  return { ux: (beam.b.x - beam.a.x) / L, uy: (beam.b.y - beam.a.y) / L, L };
}

function intersecaoEixos(a: Vec2, b: Vec2, c: Vec2, d: Vec2): { t: number; u: number } | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return { t, u };
}

function adicionarAoIndice(porNivel: Map<Id, CuboDeNivel>, rec: RegistroApoio, levelId: Id): void {
  let cubo = porNivel.get(levelId);
  if (!cubo) {
    cubo = { celulas: new Map(), zMin: rec.z0, zMax: rec.z1 };
    porNivel.set(levelId, cubo);
  } else {
    if (rec.z0 < cubo.zMin) cubo.zMin = rec.z0;
    if (rec.z1 > cubo.zMax) cubo.zMax = rec.z1;
  }
  const x0 = Math.floor(rec.minX / TAM_CELULA);
  const x1 = Math.floor(rec.maxX / TAM_CELULA);
  const y0 = Math.floor(rec.minY / TAM_CELULA);
  const y1 = Math.floor(rec.maxY / TAM_CELULA);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const chave = `${x},${y}`;
      const lista = cubo.celulas.get(chave);
      if (lista) lista.push(rec);
      else cubo.celulas.set(chave, [rec]);
    }
  }
}

function construirIndice(project: Project): IndiceDeApoios {
  const porNivel = new Map<Id, CuboDeNivel>();
  let seq = 0;
  for (const e of Object.values(project.elements)) {
    if (!e) continue;
    if (isColumn(e)) {
      const tp = findColumnType(project, e.typeId);
      const cs = columnElevationSpan(project, e);
      const poly = columnPolygon(e, tp);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const q of poly) {
        if (q.x < minX) minX = q.x;
        if (q.x > maxX) maxX = q.x;
        if (q.y < minY) minY = q.y;
        if (q.y > maxY) maxY = q.y;
      }
      adicionarAoIndice(porNivel, { tipo: 'pilar', seq: seq++, e, z0: cs.z0, z1: cs.z1, tp, poly, minX, maxX, minY, maxY }, e.levelId);
    } else if (isBeam(e)) {
      const tv = findBeamType(project, e.typeId);
      const es = beamElevationSpan(project, e, tv);
      const minX = Math.min(e.a.x, e.b.x);
      const maxX = Math.max(e.a.x, e.b.x);
      const minY = Math.min(e.a.y, e.b.y);
      const maxY = Math.max(e.a.y, e.b.y);
      adicionarAoIndice(porNivel, { tipo: 'viga', seq: seq++, e, z0: es.z0, z1: es.z1, tv, minX, maxX, minY, maxY }, e.levelId);
    }
  }
  return { porNivel };
}

function indiceDoProjeto(project: Project): IndiceDeApoios {
  let indice = INDICES.get(project);
  if (!indice) {
    indice = construirIndice(project);
    estatisticas.indices += 1;
    INDICES.set(project, indice);
  }
  return indice;
}

/** Candidatos da viga: só os pilares e vigas de apoio que de fato tocariam o eixo e ficariam entre as pontas. */
function candidatosDaViga(
  indice: IndiceDeApoios,
  beam: Beam,
  eixo: { ux: number; uy: number; L: number },
  tipo: BeamType,
  span: { z0: number; z1: number },
): RegistroApoio[] {
  const { ux, uy, L } = eixo;
  const bx0 = Math.min(beam.a.x, beam.b.x);
  const bx1 = Math.max(beam.a.x, beam.b.x);
  const by0 = Math.min(beam.a.y, beam.b.y);
  const by1 = Math.max(beam.a.y, beam.b.y);
  const x0 = Math.floor((bx0 - TOL_CAIXA) / TAM_CELULA);
  const x1 = Math.floor((bx1 + TOL_CAIXA) / TAM_CELULA);
  const y0 = Math.floor((by0 - TOL_CAIXA) / TAM_CELULA);
  const y1 = Math.floor((by1 + TOL_CAIXA) / TAM_CELULA);
  const zMin = span.z0 - TOL_NIVEL;
  const zMax = span.z1 + TOL_NIVEL;
  const porSeq = new Map<number, RegistroApoio>();
  for (const cubo of indice.porNivel.values()) {
    if (cubo.zMax < zMin || cubo.zMin > zMax) continue;
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const lista = cubo.celulas.get(`${x},${y}`);
        if (!lista) continue;
        for (const rec of lista) {
          if (rec.e === beam || porSeq.has(rec.seq)) continue;
          if (rec.maxX < bx0 - TOL_CAIXA || rec.minX > bx1 + TOL_CAIXA || rec.maxY < by0 - TOL_CAIXA || rec.minY > by1 + TOL_CAIXA) continue;
          if (rec.tipo === 'pilar') {
            const sobre = Math.min(rec.z1, span.z1) - Math.max(rec.z0, span.z0);
            if (sobre < -TOL_NIVEL) continue;
            let lo = Infinity;
            let hi = -Infinity;
            let nMin = Infinity;
            let nMax = -Infinity;
            for (const q of rec.poly) {
              const dx = q.x - beam.a.x;
              const dy = q.y - beam.a.y;
              const s = dx * ux + dy * uy;
              const n = -dx * uy + dy * ux;
              lo = Math.min(lo, s);
              hi = Math.max(hi, s);
              nMin = Math.min(nMin, n);
              nMax = Math.max(nMax, n);
            }
            if (nMin > 0.005 || nMax < -0.005) continue;
            const s = (lo + hi) / 2;
            const larguraM = Math.max(0.05, hi - lo);
            if (!(s - larguraM / 2 > MARGEM_PONTA && s + larguraM / 2 < L - MARGEM_PONTA)) continue;
          } else {
            // Viga de apoio precisa ser mais alta que esta; as demais não influenciam no resultado.
            if (!(rec.tv.depth > tipo.depth + 0.005)) continue;
            const sobre = Math.min(rec.z1, span.z1) - Math.max(rec.z0, span.z0);
            if (sobre < 0.05) continue;
            const hit = intersecaoEixos(beam.a, beam.b, rec.e.a, rec.e.b);
            if (!hit) continue;
            const lenE = Math.hypot(rec.e.b.x - rec.e.a.x, rec.e.b.y - rec.e.a.y);
            const tolU = lenE > 0 ? 0.05 / lenE : 0;
            if (hit.u < -tolU || hit.u > 1 + tolU) continue;
            const ang = Math.abs((rec.e.b.x - rec.e.a.x) * uy - (rec.e.b.y - rec.e.a.y) * ux) / (lenE || 1);
            if (ang < 0.3) continue;
            const s = hit.t * L;
            const larguraM = Math.max(0.05, rec.tv.width / Math.max(ang, 0.3));
            if (!(s - larguraM / 2 > MARGEM_PONTA && s + larguraM / 2 < L - MARGEM_PONTA)) continue;
          }
          porSeq.set(rec.seq, rec);
        }
      }
    }
  }
  const out = [...porSeq.values()];
  out.sort((a, b) => a.seq - b.seq);
  return out;
}

function depsDaViga(beam: Beam, tipo: BeamType, span: { z0: number; z1: number }, candidatos: readonly RegistroApoio[]): unknown[] {
  const deps: unknown[] = [beam.a.x, beam.a.y, beam.b.x, beam.b.y, tipo, span.z0, span.z1];
  for (const rec of candidatos) {
    if (rec.tipo === 'pilar') {
      deps.push(rec.e, rec.e.id, rec.e.typeId, rec.e.at.x, rec.e.at.y, rec.e.rotation, rec.e.marca, rec.e.mark, rec.z0, rec.z1, rec.tp);
    } else {
      deps.push(rec.e, rec.e.id, rec.e.typeId, rec.e.a.x, rec.e.a.y, rec.e.b.x, rec.e.b.y, rec.e.marca, rec.e.mark, rec.z0, rec.z1, rec.tv);
    }
  }
  return deps;
}

function mesmasDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

function calcular(beam: Beam, tipo: BeamType, span: { z0: number; z1: number }, candidatos: readonly RegistroApoio[]): ApoioIntermediarioViga[] {
  estatisticas.calculos += 1;
  const eixo = eixoReto(beam);
  if (!eixo) return [];
  const { ux, uy, L } = eixo;
  const achados: (ApoioIntermediarioViga & { sobreposicao: number })[] = [];
  for (const rec of candidatos) {
    if (rec.tipo === 'pilar') {
      const e = rec.e;
      const sobre = Math.min(rec.z1, span.z1) - Math.max(rec.z0, span.z0);
      if (sobre < -TOL_NIVEL) continue;
      const poly = rec.poly;
      let lo = Infinity;
      let hi = -Infinity;
      let nMin = Infinity;
      let nMax = -Infinity;
      for (const q of poly) {
        const dx = q.x - beam.a.x;
        const dy = q.y - beam.a.y;
        const s = dx * ux + dy * uy;
        const n = -dx * uy + dy * ux;
        lo = Math.min(lo, s);
        hi = Math.max(hi, s);
        nMin = Math.min(nMin, n);
        nMax = Math.max(nMax, n);
      }
      if (nMin > 0.005 || nMax < -0.005) continue;
      achados.push({ tipo: 'pilar', id: e.id, nome: marcaDe(e), s: (lo + hi) / 2, larguraM: Math.max(0.05, hi - lo), sobreposicao: sobre });
    } else {
      const e = rec.e;
      const bt = rec.tv;
      const sobre = Math.min(rec.z1, span.z1) - Math.max(rec.z0, span.z0);
      if (sobre < 0.05) continue;
      // Viga de apoio: mais alta que esta e com o eixo tocando ou cruzando o eixo desta, fora das pontas.
      if (!(bt.depth > tipo.depth + 0.005)) continue;
      const hit = intersecaoEixos(beam.a, beam.b, e.a, e.b);
      if (!hit) continue;
      const lenE = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
      const tolU = lenE > 0 ? 0.05 / lenE : 0;
      if (hit.u < -tolU || hit.u > 1 + tolU) continue;
      const s = hit.t * L;
      const ang = Math.abs((e.b.x - e.a.x) * uy - (e.b.y - e.a.y) * ux) / (lenE || 1);
      if (ang < 0.3) continue;
      achados.push({ tipo: 'viga', id: e.id, nome: marcaDe(e), s, larguraM: Math.max(0.05, bt.width / Math.max(ang, 0.3)), sobreposicao: sobre });
    }
  }
  // Fora das extremidades (os apoios das pontas já são os da viga) e sem repetir o mesmo apoio (lances empilhados, pilar sob viga).
  const dentro = achados.filter((a) => a.s - a.larguraM / 2 > MARGEM_PONTA && a.s + a.larguraM / 2 < L - MARGEM_PONTA).sort((a, b) => a.s - b.s || (a.tipo === b.tipo ? 0 : a.tipo === 'pilar' ? -1 : 1));
  const out: (ApoioIntermediarioViga & { sobreposicao: number })[] = [];
  for (const a of dentro) {
    const ult = out[out.length - 1];
    if (ult && Math.abs(ult.s - a.s) < FUSAO_APOIOS) {
      if (a.tipo === 'pilar' && ult.tipo === 'viga') out[out.length - 1] = a;
      else if (a.tipo === ult.tipo && a.sobreposicao > ult.sobreposicao) out[out.length - 1] = a;
      continue;
    }
    out.push(a);
  }
  return out.map(({ sobreposicao: _s, ...r }) => r);
}

/** Apoios intermediários da viga (pilares e vigas de apoio que tocam o eixo), do ponto A ao B. Vigas em arco não têm. */
export function apoiosIntermediariosDaViga(project: Project, beamEntrada: Beam): ApoioIntermediarioViga[] {
  // Calcula sobre o estado plano: dentro de um rascunho do immer o proxy encarece cada leitura e quebra a identidade do cache.
  const projeto = isDraft(project) ? (current(project) as Project) : project;
  const beam = isDraft(beamEntrada) ? ((projeto.elements[beamEntrada.id] ?? (current(beamEntrada) as Beam)) as Beam) : beamEntrada;
  const eixo = eixoReto(beam);
  if (!eixo) {
    const deps = [beam.a.x, beam.a.y, beam.b.x, beam.b.y, beam.sag ?? 0];
    const hit = CACHE.get(beam);
    if (hit && mesmasDeps(hit.deps, deps)) {
      estatisticas.reaproveitamentos += 1;
      return hit.resultado;
    }
    estatisticas.calculos += 1;
    const resultado: ApoioIntermediarioViga[] = [];
    CACHE.set(beam, { resultado, deps });
    return resultado;
  }
  const indice = indiceDoProjeto(projeto);
  const hit = CACHE.get(beam);
  if (hit && hit.indice === indice) {
    estatisticas.reaproveitamentos += 1;
    return hit.resultado;
  }
  const tipo = findBeamType(projeto, beam.typeId);
  const span = beamElevationSpan(projeto, beam, tipo);
  const candidatos = candidatosDaViga(indice, beam, eixo, tipo, span);
  const deps = depsDaViga(beam, tipo, span, candidatos);
  if (hit && mesmasDeps(hit.deps, deps)) {
    hit.indice = indice;
    estatisticas.reaproveitamentos += 1;
    return hit.resultado;
  }
  const r = calcular(beam, tipo, span, candidatos);
  CACHE.set(beam, { resultado: r, deps, indice });
  return r;
}

/** Vãos derivados dos apoios intermediários: `V1a`, `V1b`, ... (um vão só = o nome da viga). */
export function vaosDaViga(beam: Beam, apoios: readonly Pick<ApoioIntermediarioViga, 's'>[]): VaoViga[] {
  const L = beamLength(beam);
  const marca = marcaDe(beam);
  const cortes = [0, ...apoios.map((a) => a.s), L];
  const n = cortes.length - 1;
  return cortes.slice(0, -1).map((de, i) => ({ indice: i, de, ate: cortes[i + 1]!, nome: n === 1 ? marca : `${marca}${sufixoDoVao(i)}` }));
}

const arredonda5cm = (m: number): number => Math.round(m * 20) / 20;

/**
 * Negativa sugerida para um apoio: um quarto do vão adjacente de cada lado (editável), com duas barras Ø10. É só um
 * ponto de partida de lançamento; o app não dimensiona nada.
 */
export function negativaSugerida(beam: Beam, apoios: readonly ApoioIntermediarioViga[], indice: number, padrao: { quantidade?: number; bitolaMm?: number } = {}): NegativaApoio {
  const L = beamLength(beam);
  const a = apoios[indice]!;
  const antes = indice > 0 ? apoios[indice - 1]!.s : 0;
  const depois = indice + 1 < apoios.length ? apoios[indice + 1]!.s : L;
  return {
    apoioId: a.id,
    s: a.s,
    quantidade: padrao.quantidade ?? 2,
    bitolaMm: padrao.bitolaMm ?? 10,
    esquerdaM: arredonda5cm((a.s - antes) / 4),
    direitaM: arredonda5cm((depois - a.s) / 4),
  };
}

export type SituacaoNegativa = 'ok' | 'apoio-movido' | 'apoio-removido';

export interface NegativaConferida {
  negativa: NegativaApoio;
  situacao: SituacaoNegativa;
  /** Apoio atual correspondente (por id, senão por posição), quando existe. */
  apoio?: ApoioIntermediarioViga;
}

/** Confere cada negativa lançada com os apoios de hoje: o mesmo id em outra posição = movido; sem apoio = removido. */
export function conferirNegativas(beam: Beam, apoios: readonly ApoioIntermediarioViga[]): NegativaConferida[] {
  return (beam.negativasApoio ?? []).map((negativa) => {
    const porId = negativa.apoioId ? apoios.find((a) => a.id === negativa.apoioId) : undefined;
    const apoio = porId ?? apoios.find((a) => Math.abs(a.s - negativa.s) <= 0.05);
    if (!apoio) return { negativa, situacao: 'apoio-removido' as const };
    return { negativa, apoio, situacao: Math.abs(apoio.s - negativa.s) > 0.02 ? ('apoio-movido' as const) : ('ok' as const) };
  });
}

/**
 * Regras de armadura (superior, trecho parcial) que representam as negativas lançadas: entram no gerador de armadura da
 * viga como qualquer outra regra e, por isso, aparecem na tabela de ferros e no resumo de aço. Sem lado (a ponta da
 * viga) a barra termina na ponta com gancho; do outro lado termina reta.
 */
export function negativasComoRegras(beam: Beam): ArmaduraDef[] {
  const L = beamLength(beam);
  const out: ArmaduraDef[] = [];
  for (const n of beam.negativasApoio ?? []) {
    if (!(n.quantidade >= 1) || !(n.bitolaMm > 0) || !Number.isFinite(n.s)) continue;
    const ini = n.s - Math.max(0, n.esquerdaM);
    const fim = n.s + Math.max(0, n.direitaM);
    if (!(fim - Math.max(0, ini) > 0.05)) continue;
    const naPontaIni = ini <= 0.001;
    const naPontaFim = fim >= L - 0.001;
    out.push({
      papel: 'longitudinal',
      face: 'superior',
      bitolaMm: n.bitolaMm,
      quantidade: Math.round(n.quantidade),
      ...(n.camada !== undefined ? { camada: n.camada } : {}),
      inicioParcial: Math.max(0, ini),
      fimParcial: Math.min(L, fim),
      unidadeParcial: 'distancia',
      ganchoInicio: naPontaIni ? 90 : 0,
      ganchoFim: naPontaFim ? 90 : 0,
      observacao: `negativa${n.apoioId ? `:${n.apoioId}` : ''}`,
    });
  }
  return out;
}

/** Valida a lista `negativasApoio` de um comando de edição (números finitos, quantidade inteira ≥ 1, bitola > 0). Nunca lança. */
export function validarNegativasApoio(lista: unknown): string | null {
  if (lista === undefined) return null;
  if (!Array.isArray(lista)) return 'negativasApoio deve ser uma lista.';
  for (const n of lista as Partial<NegativaApoio>[]) {
    if (!n || typeof n !== 'object') return 'negativasApoio: item inválido.';
    if (![n.s, n.quantidade, n.bitolaMm, n.esquerdaM, n.direitaM].every((v) => typeof v === 'number' && Number.isFinite(v))) return 'negativasApoio: valores numéricos inválidos.';
    if ((n.quantidade as number) < 1 || (n.bitolaMm as number) <= 0 || (n.esquerdaM as number) < 0 || (n.direitaM as number) < 0) return 'negativasApoio: quantidade, bitola e comprimentos devem ser positivos.';
    if (n.camada !== undefined && (!Number.isInteger(n.camada) || n.camada < 0)) return 'negativasApoio: camada inválida.';
    if (n.apoioId !== undefined && typeof n.apoioId !== 'string') return 'negativasApoio: apoio inválido.';
  }
  return null;
}

/** Troca (ou inclui, ou remove com `null`) a negativa do apoio na lista da viga; devolve uma lista nova. */
export function comNegativaNoApoio(lista: readonly NegativaApoio[] | undefined, apoio: Pick<ApoioIntermediarioViga, 'id' | 's'>, nova: NegativaApoio | null): NegativaApoio[] {
  const resto = (lista ?? []).filter((n) => !(n.apoioId ? n.apoioId === apoio.id : Math.abs(n.s - apoio.s) <= 0.05));
  return nova ? [...resto, { ...nova, apoioId: apoio.id, s: apoio.s }].sort((a, b) => a.s - b.s) : resto;
}

/** Remove os itens de negativa sem apoio (apoio removido) e leva ao novo ponto os de apoio movido. */
export function reconciliarNegativas(beam: Beam, apoios: readonly ApoioIntermediarioViga[]): NegativaApoio[] {
  const out: NegativaApoio[] = [];
  for (const c of conferirNegativas(beam, apoios)) {
    if (c.situacao === 'apoio-removido') continue;
    out.push(c.apoio ? { ...c.negativa, apoioId: c.apoio.id, s: c.apoio.s } : c.negativa);
  }
  return out;
}


/** Espaçamento (cm) do estribo no vão [de, ate]: o da zona que o cobre por inteiro, senão o da regra. */
export function espacamentoDoEstriboNoVao(regra: ArmaduraDef, de: number, ate: number): number | undefined {
  const z = (regra.zonas ?? []).find((q) => q.espacamentoCm !== undefined && (q.de ?? 0) <= de + 0.011 && (q.ate ?? Infinity) >= ate - 0.011);
  return z?.espacamentoCm ?? regra.espacamentoCm;
}

/** Zonas da regra com o vão [de, ate] no espaçamento pedido: as zonas anteriores são recortadas fora dele. */
export function zonasComVao(zonas: readonly ArmaduraZona[] | undefined, de: number, ate: number, espacamentoCm: number, comprimento: number): ArmaduraZona[] {
  const out: ArmaduraZona[] = [];
  for (const z of zonas ?? []) {
    const a = z.de ?? 0;
    const b = z.ate ?? comprimento;
    if (b <= de + 1e-6 || a >= ate - 1e-6) {
      out.push(z);
      continue;
    }
    if (a < de - 1e-6) out.push({ ...z, de: a, ate: de });
    if (b > ate + 1e-6) out.push({ ...z, de: ate, ate: b });
  }
  out.push({ de, ate, espacamentoCm });
  return out.sort((x, y) => (x.de ?? 0) - (y.de ?? 0));
}

/** Regras com o espaçamento do estribo do vão trocado (sobrescrita por vão, em zonas); sem estribo devolve as mesmas. */
export function comEstriboNoVao(regras: readonly ArmaduraDef[], vao: Pick<VaoViga, 'de' | 'ate'>, espacamentoCm: number, comprimento: number): ArmaduraDef[] {
  return regras.map((r) => (r.papel === 'estribo' && !r.observacao ? { ...r, zonas: zonasComVao(r.zonas, vao.de, vao.ate, espacamentoCm, comprimento) } : r));
}

const marcaReforco = (vao: Pick<VaoViga, 'de' | 'ate'>): string => `positivaVao:${vao.de.toFixed(2)}-${vao.ate.toFixed(2)}`; // units-ok: identificador estável do reforço, nunca exibido

/** Reforço positivo lançado no vão (barras inferiores só entre os apoios do vão), quando existe. */
export function reforcoPositivoDoVao(regras: readonly ArmaduraDef[], vao: Pick<VaoViga, 'de' | 'ate'>): ArmaduraDef | undefined {
  const m = marcaReforco(vao);
  return regras.find((r) => r.observacao === m);
}

/** Inclui, troca ou remove (quantidade 0) o reforço positivo do vão. */
export function comReforcoPositivoNoVao(regras: readonly ArmaduraDef[], vao: Pick<VaoViga, 'de' | 'ate'>, quantidade: number, bitolaMm: number): ArmaduraDef[] {
  const m = marcaReforco(vao);
  const resto = regras.filter((r) => r.observacao !== m);
  if (!(quantidade >= 1) || !(bitolaMm > 0)) return resto;
  return [
    ...resto,
    { papel: 'longitudinal', face: 'inferior', bitolaMm, quantidade: Math.round(quantidade), camada: 1, inicioParcial: vao.de, fimParcial: vao.ate, unidadeParcial: 'distancia', ganchoInicio: 0, ganchoFim: 0, observacao: m },
  ];
}
