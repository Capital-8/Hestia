import type { Vec2 } from '@hestia/geom';
import {
  apoiosIntermediariosDaViga,
  beamAxisPolyline,
  beamElevationSpan,
  beamLength,
  columnPolygon,
  findBeamType,
  findColumnType,
  isBeam,
  isColumn,
  type ArmaduraBarra,
  type Beam,
  type BeamType,
  type Column,
  type Project,
} from '@hestia/model';

/**
 * Leitura dos dados do app para o desenho da viga: quadro de projeção (mundo para s ao longo do eixo, n lateral e h acima
 * da face de baixo), apoios, barras projetadas e zonas de estribo. Nada aqui calcula armadura: só reposiciona as barras
 * que o gerador do app já produziu.
 */

export interface PontoVista {
  /** Posição ao longo do eixo (m, 0 no apoio inicial). */
  s: number;
  /** Deslocamento lateral (m, positivo à esquerda do sentido a para b). */
  n: number;
  /** Altura acima da face de baixo da viga (m). */
  h: number;
}

export interface QuadroViga {
  L: number;
  z0: number;
  altura: number;
  proj: (p: readonly [number, number, number]) => PontoVista;
}

export function quadroDaViga(project: Project, beam: Beam, tipo: BeamType): QuadroViga {
  const span = beamElevationSpan(project, beam, tipo);
  const L = beamLength(beam);
  const eixo = beamAxisPolyline(beam, 0);
  const acum: number[] = [0];
  for (let i = 1; i < eixo.length; i++) acum.push(acum[i - 1]! + Math.hypot(eixo[i]!.x - eixo[i - 1]!.x, eixo[i]!.y - eixo[i - 1]!.y));
  const proj = (p: readonly [number, number, number]): PontoVista => {
    let melhor = { d2: Infinity, s: 0, n: 0 };
    for (let i = 0; i + 1 < eixo.length; i++) {
      const a = eixo[i]!;
      const b = eixo[i + 1]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-12) continue;
      const tBruto = ((p[0] - a.x) * dx + (p[1] - a.y) * dy) / len;
      // A barra longitudinal pode atravessar o apoio e entrar no vão vizinho (além da ponta A/B): prolonga o eixo
      // linearmente no primeiro/último trecho, em vez de prender a projeção à ponta.
      const prolonga = (i === 0 && tBruto < 0) || (i === eixo.length - 2 && tBruto > len);
      const t = prolonga ? tBruto : Math.max(0, Math.min(len, tBruto));
      const cx = a.x + (dx / len) * t;
      const cy = a.y + (dy / len) * t;
      const d2 = (p[0] - cx) ** 2 + (p[1] - cy) ** 2;
      if (d2 < melhor.d2) {
        const n = ((p[0] - cx) * -dy + (p[1] - cy) * dx) / len;
        melhor = { d2, s: acum[i]! + t, n };
      }
    }
    return { s: melhor.s, n: melhor.n, h: p[2] - span.z0 };
  };
  return { L, z0: span.z0, altura: span.depth, proj };
}

export interface ApoioViga {
  /** Pilar ou viga de apoio (as pontas são sempre pilares quando há pilar sob a ponta). */
  tipo?: 'pilar' | 'viga';
  /** Posição do eixo do apoio ao longo da viga (m). */
  s: number;
  /** Largura do apoio ao longo da viga (m). */
  larguraM: number;
  nome: string;
  /** Para apoio em viga: altura real do apoio (m), para desenhar a seção dela no lugar de um pilar. */
  alturaM?: number;
  /** Para apoio em viga: face inferior do apoio relativa à face inferior da viga apoiada (m). */
  fundoM?: number;
}

/** Viga vizinha alinhada que recebe uma barra prolongada além de uma ponta (desenho do trecho de entrada). */
export interface VizinhoViga {
  lado: 'inicio' | 'fim';
  nome: string;
  /** Trecho desenhado, em coordenadas de s da viga apoiada (m, 0 em a e L em b). */
  deM: number;
  ateM: number;
  /** Altura real da viga vizinha (m) e face inferior relativa à face inferior desta viga (m). */
  alturaM: number;
  fundoM: number;
}

const COLUNAS_POR_ELEMENTOS = new WeakMap<object, Column[]>();

function colunasDoProjeto(project: Project): Column[] {
  let lista = COLUNAS_POR_ELEMENTOS.get(project.elements);
  if (!lista) {
    lista = Object.values(project.elements).filter(isColumn);
    COLUNAS_POR_ELEMENTOS.set(project.elements, lista);
  }
  return lista;
}

/** Pilares que apoiam as pontas da viga (o mais próximo de cada ponta, se a ponta cai na pegada dele). */
export function colunasDeApoio(project: Project, beam: Beam): [Column | null, Column | null] {
  const achar = (p: Vec2): Column | null => {
    let melhor: Column | null = null;
    let dMin = Infinity;
    for (const c of colunasDoProjeto(project)) {
      const t = findColumnType(project, c.typeId);
      const raio = Math.hypot(t.width, t.depth) / 2 + 0.02;
      const d = Math.hypot(c.at.x - p.x, c.at.y - p.y);
      if (d <= raio && d < dMin) {
        dMin = d;
        melhor = c;
      }
    }
    return melhor;
  };
  return [achar(beam.a), achar(beam.b)];
}

const CELULA_VIGA_M = 4;
interface IndiceVigas { celulas: Map<string, Beam[]> }
const INDICE_VIGAS = new WeakMap<object, IndiceVigas>();

function indiceDeVigas(project: Project): IndiceVigas {
  let ind = INDICE_VIGAS.get(project.elements);
  if (ind) return ind;
  const celulas = new Map<string, Beam[]>();
  for (const e of Object.values(project.elements)) {
    if (!isBeam(e)) continue;
    const x0 = Math.floor((Math.min(e.a.x, e.b.x) - 0.1) / CELULA_VIGA_M);
    const x1 = Math.floor((Math.max(e.a.x, e.b.x) + 0.1) / CELULA_VIGA_M);
    const y0 = Math.floor((Math.min(e.a.y, e.b.y) - 0.1) / CELULA_VIGA_M);
    const y1 = Math.floor((Math.max(e.a.y, e.b.y) + 0.1) / CELULA_VIGA_M);
    for (let i = x0; i <= x1; i++) {
      for (let j = y0; j <= y1; j++) {
        const k = `${i},${j}`;
        const l = celulas.get(k);
        if (l) l.push(e);
        else celulas.set(k, [e]);
      }
    }
  }
  ind = { celulas };
  INDICE_VIGAS.set(project.elements, ind);
  return ind;
}

/** Vigas candidatas perto de um ponto (célula espacial): evita varrer o projeto inteiro a cada ponta. */
function vigasPertoDe(project: Project, p: Vec2): Beam[] {
  const { celulas } = indiceDeVigas(project);
  const x0 = Math.floor((p.x - 0.12) / CELULA_VIGA_M);
  const x1 = Math.floor((p.x + 0.12) / CELULA_VIGA_M);
  const y0 = Math.floor((p.y - 0.12) / CELULA_VIGA_M);
  const y1 = Math.floor((p.y + 0.12) / CELULA_VIGA_M);
  const out = new Set<Beam>();
  for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) for (const b of celulas.get(`${i},${j}`) ?? []) out.add(b);
  return [...out];
}

const APOIOS_PONTAS = new WeakMap<Beam, { elementos: object; tipos: object | undefined; colunas: object | undefined; apoios: (ApoioViga | null)[] }>();

/** Viga vizinha alinhada que continua a linha desta além da ponta (para desenhar a barra que entra nela). */
export function vizinhoAlinhadoNaPonta(
  project: Project,
  beam: Beam,
  L: number,
  lado: 'inicio' | 'fim',
  extensao: { min: number; max: number },
): VizinhoViga | null {
  const tipo = findBeamType(project, beam.typeId);
  const span = beamElevationSpan(project, beam, tipo);
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9)) return null;
  const ux = dx / len;
  const uy = dy / len;
  const ponta = lado === 'inicio' ? beam.a : beam.b;
  const alvoS = lado === 'inicio' ? 0 : L;
  const foraLimite = lado === 'inicio' ? extensao.min - 0.15 : extensao.max + 0.15;
  let melhor: { v: VizinhoViga; d: number } | null = null;
  for (const otra of vigasPertoDe(project, ponta)) {
    if (otra.id === beam.id || otra === beam) continue;
    const tt = findBeamType(project, otra.typeId);
    const ux2 = otra.b.x - otra.a.x;
    const uy2 = otra.b.y - otra.a.y;
    const len2 = Math.hypot(ux2, uy2);
    if (!(len2 > 1e-9)) continue;
    const orient = Math.abs((ux * uy2 - uy * ux2) / len2);
    if (orient > 0.05) continue;
    const da = Math.hypot(otra.a.x - ponta.x, otra.a.y - ponta.y);
    const db = Math.hypot(otra.b.x - ponta.x, otra.b.y - ponta.y);
    const q = da <= db ? otra.a : otra.b;
    const outro = da <= db ? otra.b : otra.a;
    const dPonta = Math.min(da, db);
    if (dPonta > 0.12) continue;
    const perp = (p: Vec2): number => Math.abs((p.x - beam.a.x) * uy - (p.y - beam.a.y) * ux);
    if (perp(q) > 0.12 || perp(outro) > 0.12) continue;
    const sQ = (q.x - beam.a.x) * ux + (q.y - beam.a.y) * uy;
    const sOutro = (outro.x - beam.a.x) * ux + (outro.y - beam.a.y) * uy;
    if (Math.abs(sQ - alvoS) > 0.12) continue;
    if (lado === 'inicio' ? !(sOutro < alvoS - 1e-6) : !(sOutro > alvoS + 1e-6)) continue;
    const es = beamElevationSpan(project, otra, tt);
    const sobre = Math.min(es.z1, span.z1) - Math.max(es.z0, span.z0);
    if (sobre < Math.min(tt.depth, span.depth) * 0.25) continue;
    const deM = lado === 'inicio' ? Math.max(sOutro, foraLimite) : Math.min(sQ, L);
    const ateM = lado === 'inicio' ? Math.max(sQ, 0) : Math.min(sOutro, foraLimite);
    if (!(ateM > deM + 1e-6)) continue;
    if (lado === 'inicio' ? deM > extensao.min + 1e-6 : ateM < extensao.max - 1e-6) continue;
    const d = dPonta + perp(outro);
    if (melhor && d >= melhor.d) continue;
    melhor = {
      d,
      v: {
        lado,
        nome: otra.marca ?? (otra.mark || otra.id),
        deM,
        ateM,
        alturaM: tt.depth,
        fundoM: es.z0 - span.z0,
      },
    };
  }
  return melhor?.v ?? null;
}

/** Viga de apoio sob uma ponta sem pilar: cruza/toca o eixo da ponta, é mais alta e mantém o mesmo nível. */
function vigaDeApoioNaPonta(project: Project, beam: Beam, L: number, ponta: 0 | 1): ApoioViga | null {
  const tipo = findBeamType(project, beam.typeId);
  const span = beamElevationSpan(project, beam, tipo);
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9)) return null;
  const ux = dx / len;
  const uy = dy / len;
  const alvo = ponta === 0 ? 0 : L;
  let melhor: { a: ApoioViga; d: number; profundidade: number } | null = null;
  for (const otra of vigasPertoDe(project, ponta === 0 ? beam.a : beam.b)) {
    if (otra.id === beam.id || otra === beam) continue;
    const tt = findBeamType(project, otra.typeId);
    if (!(tt.depth > tipo.depth + 0.005)) continue;
    const es = beamElevationSpan(project, otra, tt);
    if (Math.min(es.z1, span.z1) - Math.max(es.z0, span.z0) < 0.05) continue;
    const ox = otra.b.x - otra.a.x;
    const oy = otra.b.y - otra.a.y;
    const olen = Math.hypot(ox, oy);
    if (!(olen > 1e-9)) continue;
    const vx = ox / olen;
    const vy = oy / olen;
    const den = ux * vy - uy * vx;
    if (Math.abs(den) < 1e-9) continue;
    const ang = Math.abs(den);
    if (ang < 0.3) continue;
    const wx = otra.a.x - beam.a.x;
    const wy = otra.a.y - beam.a.y;
    const t = (wx * vy - wy * vx) / den;
    const uOutra = (wx * uy - wy * ux) / den / olen;
    const tolOutra = 0.05 / olen;
    if (uOutra < -tolOutra || uOutra > 1 + tolOutra) continue;
    const d = Math.abs(t - alvo);
    if (d > 0.06) continue;
    if (melhor && (d > melhor.d + 1e-9 || (Math.abs(d - melhor.d) <= 1e-9 && tt.depth <= melhor.profundidade))) continue;
    const nome = otra.marca ?? (otra.mark || otra.id);
    melhor = {
      a: {
        tipo: 'viga',
        s: alvo,
        larguraM: Math.max(0.05, tt.width / Math.max(ang, 0.3)),
        nome,
        alturaM: tt.depth,
        fundoM: es.z0 - span.z0,
      },
      d,
      profundidade: tt.depth,
    };
  }
  return melhor?.a ?? null;
}

function apoiosDePonta(project: Project, beam: Beam, L: number): (ApoioViga | null)[] {
  const salvo = APOIOS_PONTAS.get(beam);
  if (salvo && salvo.elementos === project.elements && salvo.tipos === project.beamTypes && salvo.colunas === project.columnTypes) return salvo.apoios;
  const [c0, c1] = colunasDeApoio(project, beam);
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const dePilar = (c: Column | null, i: number): ApoioViga | null => {
    if (!c) return null;
    const t = findColumnType(project, c.typeId);
    const poly = columnPolygon(c, t);
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of poly) {
      const v = p.x * ux + p.y * uy;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    const nome = c.marca ?? (c.mark || `P${i + 1}`);
    return { tipo: 'pilar', s: i === 0 ? 0 : L, larguraM: Math.max(0.05, hi - lo), nome };
  };
  const apoios = [
    dePilar(c0, 0) ?? vigaDeApoioNaPonta(project, beam, L, 0),
    dePilar(c1, 1) ?? vigaDeApoioNaPonta(project, beam, L, 1),
  ];
  APOIOS_PONTAS.set(beam, { elementos: project.elements, tipos: project.beamTypes, colunas: project.columnTypes, apoios });
  return apoios;
}

/** Apoios da viga nas pontas (pilar ou, sem pilar, a viga que recebe a ponta), com a largura ao longo do eixo. */
export function apoiosDaViga(project: Project, beam: Beam, L: number): ApoioViga[] {
  return apoiosDePonta(project, beam, L).filter((a): a is ApoioViga => a !== null);
}

export interface BarraProjetada {
  barra: ArmaduraBarra;
  pts: PontoVista[];
}

export function projetarBarras(q: QuadroViga, barras: readonly ArmaduraBarra[]): BarraProjetada[] {
  return barras.map((barra) => ({ barra, pts: barra.pontos.map((p) => q.proj(p)) }));
}

/** Ponto (n, h) em que a barra cruza o plano de corte em `s`; `null` se a barra não passa por ele. */
export function cruzamentoNoCorte(b: BarraProjetada, s: number): { n: number; h: number } | null {
  for (let i = 0; i + 1 < b.pts.length; i++) {
    const p = b.pts[i]!;
    const q = b.pts[i + 1]!;
    const lo = Math.min(p.s, q.s);
    const hi = Math.max(p.s, q.s);
    if (hi - lo < 1e-6) continue;
    if (s >= lo - 1e-9 && s <= hi + 1e-9) {
      const t = (s - p.s) / (q.s - p.s);
      return { n: p.n + (q.n - p.n) * t, h: p.h + (q.h - p.h) * t };
    }
  }
  return null;
}

export interface ZonaEstribo {
  /** Número de estribos da zona. */
  n: number;
  sIni: number;
  sFim: number;
  /** Espaçamento medido entre estribos (m); 0 com um só estribo. */
  passoM: number;
  barras: BarraProjetada[];
}

/** Agrupa estribos (ordenados por s) em zonas de espaçamento constante. */
export function zonasDeEstribo(estribos: readonly BarraProjetada[]): ZonaEstribo[] {
  const lista = estribos
    .map((b) => ({ b, s: b.pts.reduce((a, p) => a + p.s, 0) / Math.max(1, b.pts.length) }))
    .sort((a, b) => a.s - b.s);
  const zonas: ZonaEstribo[] = [];
  let i = 0;
  while (i < lista.length) {
    let j = i;
    if (i + 1 < lista.length) {
      const g0 = lista[i + 1]!.s - lista[i]!.s;
      j = i + 1;
      while (j + 1 < lista.length && Math.abs(lista[j + 1]!.s - lista[j]!.s - g0) <= Math.max(0.002, 0.02 * g0)) j++;
    }
    const grupo = lista.slice(i, j + 1);
    zonas.push({
      n: grupo.length,
      sIni: grupo[0]!.s,
      sFim: grupo[grupo.length - 1]!.s,
      passoM: grupo.length > 1 ? (grupo[grupo.length - 1]!.s - grupo[0]!.s) / (grupo.length - 1) : 0,
      barras: grupo.map((g) => g.b),
    });
    i = j + 1;
  }
  return zonas;
}

/**
 * Espaçamento nominal (cm) a escrever na faixa de uma zona de estribos: o da regra quando o passo medido fica a menos
 * de 10% dele; senão (zona com espaçamento próprio) o passo medido arredondado a 0,5 cm. Só apresenta o que o app gerou.
 */
export function espacamentoNominalCm(z: ZonaEstribo, regraCm: number | undefined): number | undefined {
  if (z.n < 2) return regraCm;
  const medido = z.passoM * 100;
  if (regraCm !== undefined && Math.abs(medido - regraCm) <= regraCm * 0.1) return regraCm;
  const inteiro = Math.round(medido);
  if (Math.abs(medido - inteiro) <= inteiro * 0.06) return inteiro;
  return Math.round(medido * 2) / 2;
}

/** Apoios intermediários (pilares e vigas de apoio que cruzam o eixo), no formato dos apoios do desenho. */
export function apoiosIntermediariosDoDesenho(project: Project, beam: Beam): ApoioViga[] {
  const tipo = findBeamType(project, beam.typeId);
  const span = beamElevationSpan(project, beam, tipo);
  return apoiosIntermediariosDaViga(project, beam).map((a) => {
    const base: ApoioViga = { tipo: a.tipo, s: a.s, larguraM: a.larguraM, nome: a.nome };
    if (a.tipo !== 'viga') return base;
    const el = project.elements[a.id];
    if (!el || !isBeam(el)) return base;
    const tt = findBeamType(project, el.typeId);
    const es = beamElevationSpan(project, el, tt);
    return { ...base, alturaM: tt.depth, fundoM: es.z0 - span.z0 };
  });
}
