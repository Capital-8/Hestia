import type { Familia } from '@hestia/model';
import { resolverNo, type TipoParaNo } from './resolvedorNo.ts';

/*
 * Nó de DESVIO (fase 4, ficha F6b): dois trechos de eixos PARALELOS com deslocamento lateral, de pontas que se encaram, não se tocam: o
 * resolvedor entrega o desvio com DUAS CURVAS (de 90°, em Z) ou DUAS DE 45° (quando o tipo tem curva45 e o desvio cabe) com tubo curto da F1
 * entre elas, ou bloqueia com motivo e o MÍNIMO viável. Eixos que só se cruzam sem se tocar não geram conexão (`classificarEixos`).
 * Função PURA e determinística. Unidades: pontos em metros, DN em mm, direções unitárias.
 */

type V3 = readonly [number, number, number];

const sub = (u: V3, v: V3): V3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
const dot = (u: V3, v: V3): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const norma = (u: V3): number => Math.hypot(u[0], u[1], u[2]);
const mais = (p: V3, u: V3, k: number): [number, number, number] => [p[0] + u[0] * k, p[1] + u[1] * k, p[2] + u[2] * k];
const unit = (u: V3): V3 => {
  const n = norma(u) || 1;
  return [u[0] / n, u[1] / n, u[2] / n];
};
const neg = (u: V3): V3 => [-u[0], -u[1], -u[2]];
const cruz = (u: V3, v: V3): V3 => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const mmTxt = (m: number): string => String(Math.ceil(m * 1000 - 1e-6)); // units-ok: mensagens em mm

/** Tolerância angular (seno) para eixos paralelos e lateral (m) para colineares ou concorrentes. */
const TOL_ANGULO = 0.0087;
const TOL_LATERAL = 0.001;

export type RelacaoDeEixos = 'colineares' | 'paralelos_deslocados' | 'concorrentes' | 'cruzados_sem_tocar';

/** Menor distância (m) entre os segmentos `p1`–`q1` e `p2`–`q2` (algoritmo de Ericson, com os parâmetros presos em [0, 1]). */
function distanciaEntreSegmentos(p1: V3, q1: V3, p2: V3, q2: V3): number {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  const c = dot(d1, r);
  const b = dot(d1, d2);
  const preso = (x: number): number => Math.max(0, Math.min(1, x));
  let s = 0;
  let t = 0;
  const den = a * e - b * b;
  if (a < 1e-12 && e < 1e-12) return norma(r);
  if (a < 1e-12) t = preso(f / e);
  else if (e < 1e-12) s = preso(-c / a);
  else {
    s = den > 1e-12 ? preso((b * f - c * e) / den) : 0;
    t = (b * s + f) / e;
    if (t < 0) {
      t = 0;
      s = preso(-c / a);
    } else if (t > 1) {
      t = 1;
      s = preso((b - c) / a);
    }
  }
  return norma(sub(mais(p1, d1, s), mais(p2, d2, t)));
}

/**
 * Relação entre os eixos de dois trechos retos: 'colineares' (mesma reta), 'paralelos_deslocados' (desvio lateral), 'concorrentes' (os
 * segmentos se tocam: tê, junção ou curva) ou 'cruzados_sem_tocar' (reversos ou retas que se cruzam fora dos segmentos: NÃO geram conexão).
 */
export function classificarEixos(a: { a: V3; b: V3 }, b: { a: V3; b: V3 }): RelacaoDeEixos {
  const ua = unit(sub(a.b, a.a));
  const ub = unit(sub(b.b, b.a));
  if (norma(cruz(ua, ub)) <= TOL_ANGULO) return norma(cruz(sub(b.a, a.a), ua)) <= TOL_LATERAL ? 'colineares' : 'paralelos_deslocados';
  return distanciaEntreSegmentos(a.a, a.b, b.a, b.b) <= TOL_LATERAL ? 'concorrentes' : 'cruzados_sem_tocar';
}

/** Ponta de tubo que entra no desvio: o ponto e a direção UNITÁRIA para fora do tubo (rumo ao desvio). */
export interface PontaDeDesvio {
  xyz: V3;
  saida: V3;
}

export interface EntradaDesvio {
  tipo: TipoParaNo;
  /** DN (mm) do desvio, igual nos dois lados. */
  dn: number;
  a: PontaDeDesvio;
  b: PontaDeDesvio;
  /** Tubo curto mínimo (m) entre duas conexões vizinhas (ficha F1). */
  minimoTubo: number;
  familias?: Readonly<Record<string, Familia>>;
}

export type ModoDeDesvio = 'duas_curvas' | 'duas_curvas_45';

export type SolucaoDesvio =
  | { status: 'nenhum' }
  | { status: 'ok'; modo: ModoDeDesvio; pontos: [[number, number, number], [number, number, number]]; deslocamento: number }
  | { status: 'bloqueado'; motivo: string; sugestao: string; minimo: number };

/** Recuos (m) da curva do nó entre a direção `d1` e a direção `d2` (saindo do nó rumo a cada trecho); `null` se o tipo não tem a peça. */
function recuosDaCurva(e: EntradaDesvio, d1: V3, d2: V3): [number, number] | null {
  const s = resolverNo({ tipo: e.tipo, no: { tipo: 'encontro', trechos: [{ direcao: d1, dn: e.dn }, { direcao: d2, dn: e.dn }] }, ...(e.familias ? { familias: e.familias } : {}) });
  return s.status === 'ok' ? [s.recuos[0] ?? 0, s.recuos[1] ?? 0] : null;
}

interface Candidato {
  modo: ModoDeDesvio;
  /** Lateral mínimo (m), longitudinal necessário (m) para esse lateral, e os pontos quando cabe. */
  minLateral: number;
  longitudinal: (d: number) => number;
  pontos: (d: number, s: number) => [[number, number, number], [number, number, number]];
}

function candidatos(e: EntradaDesvio, u: V3, n: V3, w: V3, A: V3): Candidato[] {
  const lista: Candidato[] = [];
  const s2 = Math.SQRT1_2;
  const diag: V3 = [(u[0] + n[0]) * s2, (u[1] + n[1]) * s2, (u[2] + n[2]) * s2];
  const regras = e.tipo.regras;
  const c1_45 = regras.curva45 !== '' ? recuosDaCurva(e, neg(u), diag) : null;
  const c2_45 = regras.curva45 !== '' ? recuosDaCurva(e, neg(diag), u) : null;
  if (c1_45 && c2_45) {
    lista.push({
      modo: 'duas_curvas_45',
      minLateral: (c1_45[1] + c2_45[0] + e.minimoTubo) * s2,
      longitudinal: (d) => d + c1_45[0] + c2_45[1],
      pontos: (d, s) => {
        const s1 = c1_45[0] + (s - d - c1_45[0] - c2_45[1]) / 2;
        const p1 = mais(A, u, s1);
        return [p1, mais(mais(p1, u, d), w, 1)];
      },
    });
  }
  const c1 = regras.curva90 !== '' ? recuosDaCurva(e, neg(u), n) : null;
  const c2 = regras.curva90 !== '' ? recuosDaCurva(e, neg(n), u) : null;
  if (c1 && c2) {
    lista.push({
      modo: 'duas_curvas',
      minLateral: c1[1] + c2[0] + e.minimoTubo,
      longitudinal: () => c1[0] + c2[1],
      pontos: (_d, s) => {
        const p1 = mais(A, u, c1[0] + (s - c1[0] - c2[1]) / 2);
        return [p1, mais(p1, w, 1)];
      },
    });
  }
  return lista;
}

/**
 * Resolve o desvio entre as pontas `a` e `b` (de saída uma para a outra). `nenhum`: as pontas não se encaram em eixos paralelos, ou já estão
 * no mesmo eixo (a luva ou o tubo direto resolve). Preferência: duas curvas de 45° quando o tipo tem curva45 e o desvio cabe, senão duas de 90°.
 */
export function resolverDesvio(e: EntradaDesvio): SolucaoDesvio {
  const u = unit(e.a.saida);
  const ub = unit(e.b.saida);
  if (norma(cruz(u, ub)) > TOL_ANGULO || dot(u, ub) > 0) return { status: 'nenhum' };
  const v = sub(e.b.xyz, e.a.xyz);
  const s = dot(v, u);
  const w0: V3 = sub(v, [u[0] * s, u[1] * s, u[2] * s]);
  const d = norma(w0);
  if (d <= TOL_LATERAL || s <= 0) return { status: 'nenhum' };
  const n = unit(w0);
  const cands = candidatos(e, u, n, w0, e.a.xyz);
  if (cands.length === 0) return { status: 'bloqueado', motivo: `Este tipo de tubulação não tem curva para o desvio entre os dois eixos (deslocamento de ${mmTxt(d)} mm).`, sugestao: 'Sugestão: alinhe os dois trechos no mesmo eixo ou escolha um tipo com curva de 90° ou de 45°.', minimo: 0 };
  for (const c of cands) {
    if (d + 1e-9 >= c.minLateral && s + 1e-9 >= c.longitudinal(d)) {
      return { status: 'ok', modo: c.modo, pontos: c.pontos(d, s), deslocamento: d };
    }
  }
  const melhor = cands.reduce((m, c) => (c.minLateral < m.minLateral ? c : m));
  if (d + 1e-9 < melhor.minLateral) {
    return { status: 'bloqueado', motivo: `Deslocamento de ${mmTxt(d)} mm pequeno demais para as curvas e o tubo curto do tipo: o mínimo viável é ${mmTxt(melhor.minLateral)} mm.`, sugestao: `Sugestão: afaste os dois eixos para pelo menos ${mmTxt(melhor.minLateral)} mm de deslocamento.`, minimo: melhor.minLateral };
  }
  const preciso = Math.min(...cands.map((c) => c.longitudinal(d)));
  return { status: 'bloqueado', motivo: `Distância entre as pontas de ${mmTxt(s)} mm curta demais para o desvio de ${mmTxt(d)} mm com as curvas do tipo: precisa de pelo menos ${mmTxt(preciso)} mm.`, sugestao: `Sugestão: afaste as pontas para pelo menos ${mmTxt(preciso)} mm ao longo do eixo.`, minimo: melhor.minLateral };
}
