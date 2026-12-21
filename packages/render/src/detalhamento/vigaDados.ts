import type { Vec2 } from '@hestia/geom';
import {
  apoiosIntermediariosDaViga,
  beamAxisPolyline,
  beamElevationSpan,
  beamLength,
  columnPolygon,
  findColumnType,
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
      const t = Math.max(0, Math.min(len, ((p[0] - a.x) * dx + (p[1] - a.y) * dy) / len));
      const cx = a.x + (dx / len) * t;
      const cy = a.y + (dy / len) * t;
      const d2 = (p[0] - cx) ** 2 + (p[1] - cy) ** 2;
      if (d2 < melhor.d2) {
        const n = ((p[0] - cx) * -dy + (p[1] - cy) * dx) / len;
        melhor = { d2, s: acum[i]! + t, n };
      }
    }
    // Fora das pontas (ganchos que passam do eixo): prolonga linearmente pelo mesmo critério (s fixo na ponta).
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

/** Apoios da viga com a largura do pilar medida ao longo do eixo; vigas sem pilar na ponta não têm apoio nela. */
export function apoiosDaViga(project: Project, beam: Beam, L: number): ApoioViga[] {
  const [c0, c1] = colunasDeApoio(project, beam);
  const out: ApoioViga[] = [];
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  [c0, c1].forEach((c, i) => {
    if (!c) return;
    const t = findColumnType(project, c.typeId);
    const poly = columnPolygon(c, t);
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of poly) {
      const v = p.x * ux + p.y * uy;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    out.push({ tipo: 'pilar', s: i === 0 ? 0 : L, larguraM: Math.max(0.05, hi - lo), nome: c.marca ?? (c.mark || `P${i + 1}`) });
  });
  return out;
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
  return apoiosIntermediariosDaViga(project, beam).map((a) => ({ tipo: a.tipo, s: a.s, larguraM: a.larguraM, nome: a.nome }));
}
