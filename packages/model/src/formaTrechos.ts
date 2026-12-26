import type { Vec2 } from '@hestia/geom';
import { verticesRebatidosDaBarra } from './formaRebatida.ts';
import { formaDaBarra } from './tabelaFerros.ts';

/**
 * Forma de uma barra desdobrada, trecho a trecho: a polilinha 3D que o app gerou vira uma sequência de trechos retos e de
 * dobras.
 *
 * CRITÉRIO DE MEDIDA (o mesmo no desenho, na tabela, no peso e nas chamadas): as demais barras são medidas PELO EIXO DA
 * BARRA; estribos e grampos fechados são medidos pela FACE EXTERNA. Nas barras comuns a cota de cada trecho é o reto mais
 * meia curva de cada dobra vizinha, e a soma das cotas é o comprimento unitário C.
 *
 * Estribo/grampo retangular fechado: a cota de cada lado é a medida externa (seção menos o cobrimento dos dois lados),
 * sem desconto de dobra; os ganchos mantêm a parcela atual (a cota da ponta, reto mais a parte curva que o gancho tem a
 * mais que um canto, ao centímetro). C é a soma dos lados externos mais a parcela dos ganchos, e os lados recebem o que
 * falta para C em passos de meio centímetro, com os lados opostos iguais. No estribo circular a medida do anel é o
 * diâmetro externo, então C = perímetro externo (π·D) + as duas pontas, cada uma com o reto e o arco inteiro do gancho
 * (o anel dá a volta completa, não há canto que absorva parte do arco). A geometria 3D não muda.
 */
export interface TrechoForma {
  /** Comprimento exato do trecho (mm), com meio arco de cada dobra vizinha. */
  mm: number;
  /** Cota impressa (cm inteiro) que fecha a conta com as demais. */
  cm: number;
  /** Texto no lugar da cota (trecho de comprimento variável). */
  texto?: string;
}

export interface DobraForma {
  /** Quanto a barra muda de direção (0..180°). */
  deflexaoGraus: number;
  /** Ângulo da dobra como se lê no ferro: quanto o trecho gira (90°, 135° do gancho do estribo, 180°); no desvio, a inclinação da rampa. */
  anguloGraus: number;
  /** Desvio suave (rampa, < 30°): o ângulo impresso é o da inclinação. */
  desvio: boolean;
}

export interface FormaTrechos {
  trechos: TrechoForma[];
  /** `trechos.length - 1` dobras, na ordem. */
  dobras: DobraForma[];
  totalMm: number;
  totalCm: number;
  /** Vértices da barra desdobrada no plano (metros reais), um por ponta de trecho; o trecho mais longo é horizontal. */
  vertices: Vec2[];
  /** Barra em anel (estribo circular): raio (m) do círculo do eixo da barra; os trechos retos não descrevem a forma. */
  anelRaioM?: number;
  /** Diâmetro externo do anel (m): diâmetro do eixo mais a bitola; é a medida cotada e a que entra em C. */
  anelDiametroExternoM?: number;
  /** Ângulo do gancho do estribo circular (graus; 0 = anel sem gancho). */
  anelGanchoGraus?: number;
  /** Caminho real do anel no seu plano (m, centrado no círculo), com os ganchos. */
  anelPontos?: Vec2[];
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const graus = (rad: number): number => (rad * 180) / Math.PI;

const CACHE = new WeakMap<object, FormaTrechos | null>();

/**
 * Distribui inteiros pelo maior resto para que a soma seja `alvo`. Trechos de mesmo comprimento (lados opostos de um
 * estribo, as duas pernas de um U) sobem juntos: quando sobra 1 cm para um par, cada um leva meio centímetro (34,5 + 34,5),
 * para lados iguais nunca saírem com cotas diferentes.
 */
function fechaConta(valores: readonly number[], alvo: number): number[] {
  const base = valores.map((v) => Math.floor(v + 1e-6));
  let falta = alvo - base.reduce((s, v) => s + v, 0);
  const grupos: { r: number; v: number; ids: number[] }[] = [];
  valores.forEach((v, i) => {
    const g = grupos.find((x) => Math.abs(x.v - v) < 0.06);
    if (g) g.ids.push(i);
    else grupos.push({ r: v - base[i]!, v, ids: [i] });
  });
  grupos.sort((a, b) => b.r - a.r || b.v - a.v);
  for (const g of grupos) {
    if (falta < g.ids.length) continue;
    for (const i of g.ids) base[i]! += 1;
    falta -= g.ids.length;
  }
  if (falta === 1) {
    const par = grupos.find((g) => g.ids.length === 2 && g.r > 1e-6);
    if (par) {
      for (const i of par.ids) base[i]! += 0.5;
      falta = 0;
    }
  }
  // Sobra que não fecha em grupos inteiros (ou diferença maior que 1 cm): vai de um em um, do maior trecho para o menor.
  const ordem = valores.map((v, i) => ({ i, v })).sort((a, b) => b.v - a.v);
  for (let k = 0; falta > 0 && ordem.length > 0; k = (k + 1) % ordem.length, falta--) base[ordem[k]!.i]! += 1;
  for (let k = 0; falta < 0 && ordem.length > 0; k = (k + 1) % ordem.length) {
    if (base[ordem[k]!.i]! <= 0) continue;
    base[ordem[k]!.i]! -= 1;
    falta++;
  }
  return base;
}

/** Ponta, quatro cantos de 90° e ponta, com ganchos de 135° ou mais nas duas extremidades. */
const estriboDeGanchos = (d: readonly DobraForma[]): boolean => d.length === 5 && d[0]!.anguloGraus >= 125 && d[4]!.anguloGraus >= 125 && d.slice(1, 4).every((x) => Math.abs(x.anguloGraus - 90) < 3);

/**
 * Índices dos quatro lados de um estribo/grampo retangular fechado com dois ganchos (trechos 1..4; os ganchos são 0 e 5):
 * os três cantos do meio são de 90° e os lados formam um retângulo (opostos paralelos, vizinhos perpendiculares).
 * Falso para qualquer outra barra (L, U, malha, poligonal etc.).
 */
function ladosDoEstriboRetangular(retos: readonly { dirIni: V3; dirFim: V3 }[], dobras: readonly DobraForma[]): number[] | null {
  if (retos.length !== 6 || dobras.length !== 5) return null;
  if (!dobras.slice(1, 4).every((x) => Math.abs(x.anguloGraus - 90) < 3)) return null;
  if (!(dobras[0]!.anguloGraus >= 75 && dobras[4]!.anguloGraus >= 75)) return null;
  const dirs = [1, 2, 3, 4].map((k) => {
    const v = retos[k]!.dirIni;
    const l = len(v);
    return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] as V3 : null;
  });
  if (dirs.some((v) => v === null)) return null;
  const d = dirs as V3[];
  const perp = (a: V3, b: V3): boolean => Math.abs(dot(a, b)) < 0.05;
  const oposto = (a: V3, b: V3): boolean => dot(a, b) < -0.995;
  if (!(oposto(d[0]!, d[2]!) && oposto(d[1]!, d[3]!))) return null;
  if (!(perp(d[0]!, d[1]!) && perp(d[1]!, d[2]!) && perp(d[2]!, d[3]!) && perp(d[3]!, d[0]!))) return null;
  return [1, 2, 3, 4];
}

/** Medida de cada lado pela face externa e pelo eixo: extensão do eixo na direção do lado, mais a bitola da barra. */
function ladosExternosMm(pts: readonly V3[], retos: readonly { dirIni: V3 }[], lados: readonly number[], bitolaMm: number): Map<number, { eixoMm: number; externoMm: number }> {
  const out = new Map<number, { eixoMm: number; externoMm: number }>();
  for (const k of lados) {
    const v = retos[k]!.dirIni;
    const l = len(v);
    if (!(l > 1e-12)) continue;
    const u: V3 = [v[0] / l, v[1] / l, v[2] / l];
    let min = Infinity;
    let max = -Infinity;
    for (const p of pts) {
      const q = dot(p, u);
      if (q < min) min = q;
      if (q > max) max = q;
    }
    if (max > min) {
      const eixoMm = (max - min) * 1000;
      out.set(k, { eixoMm, externoMm: eixoMm + bitolaMm });
    }
  }
  return out;
}

/** Cotas (cm) de um estribo de ganchos: pontas fixas ao centímetro, lados opostos iguais (ver o critério no topo). */
function cotasDoFecho(cm: readonly number[], alvo: number): number[] | null {
  if (cm.length !== 6) return null;
  const pontas = [Math.round(cm[0]! + 1e-6), Math.round(cm[5]! + 1e-6)];
  const resto = alvo - pontas[0]! - pontas[1]!;
  const w = (cm[1]! + cm[3]!) / 2;
  const h = (cm[2]! + cm[4]!) / 2;
  if (Math.abs(w - h) < 0.1) {
    const quarto = resto / 4;
    const lado = Math.round(quarto * 2) / 2;
    if (Math.abs(4 * lado - resto) < 1e-9) return [pontas[0]!, lado, lado, lado, lado, pontas[1]!];
    // Resto ímpar em cm: um par fica meio centímetro acima/abaixo do outro, mantendo lados opostos iguais e a soma exata.
    const menor = Math.floor(quarto * 2) / 2;
    const maior = resto / 2 - menor;
    return [pontas[0]!, maior, menor, maior, menor, pontas[1]!];
  }
  // o lado menor fica no meio centímetro mais próximo; o maior absorve o arredondamento
  const par = Math.round(2 * Math.min(w, h));
  const menor = par / 2;
  const maior = (resto - par) / 2;
  const [a, b] = w >= h ? [maior, menor] : [menor, maior];
  return [pontas[0]!, a, b, a, b, pontas[1]!];
}

/** Comprimento unitário (m) que desenho, tabela e peso usam: o caminho, a não ser que as cotas fechem em outro valor. */
export function comprimentoImpressoM(barra: Parameters<typeof formaTrechosDaBarra>[0], caminhoM: number): number {
  const f = formaTrechosDaBarra(barra);
  return f && f.totalCm !== Math.round(caminhoM * 100) ? f.totalCm / 100 : caminhoM;
}

const AJUSTADAS = new WeakMap<object, Map<number, FormaTrechos>>();

/**
 * A forma da barra com os trechos fechando EXATAMENTE o comprimento unitário (cm) da posição: é a fonte única das cotas
 * de trecho (detalhe de dobramento, tabela, elevação, seção e planta), para nenhum desenho mostrar número que não soma.
 */
export function formaDaPosicao(barra: Parameters<typeof formaTrechosDaBarra>[0], comprimentoCm: number): FormaTrechos | null {
  const f = formaTrechosDaBarra(barra);
  if (!f || f.totalCm === comprimentoCm) return f;
  let porCm = AJUSTADAS.get(barra);
  if (!porCm) AJUSTADAS.set(barra, (porCm = new Map()));
  let r = porCm.get(comprimentoCm);
  if (!r) {
    const cms = fechaConta(f.trechos.map((t) => t.mm / 10), comprimentoCm);
    r = { ...f, totalCm: comprimentoCm, trechos: f.trechos.map((t, k) => ({ mm: t.mm, cm: cms[k]! })) };
    porCm.set(comprimentoCm, r);
  }
  return r;
}

/** Cotas de uma barra longitudinal com até duas pernas: trecho principal e pernas (cm), na ordem dos pontos da barra. */
export interface CotasPernas {
  inicio?: number;
  principal: number;
  fim?: number;
}

/** `null` quando a forma tem mais de três trechos ou é um anel (aí só o detalhe de dobramento a descreve). */
export function cotasComPernas(f: FormaTrechos | null): CotasPernas | null {
  if (!f || f.anelRaioM || f.trechos.length > 3) return null;
  const t = f.trechos;
  let main = 0;
  t.forEach((x, k) => {
    if (x.mm > t[main]!.mm) main = k;
  });
  if (t.length === 3) main = 1;
  return {
    principal: t[main]!.cm,
    ...(main > 0 ? { inicio: t[main - 1]!.cm } : {}),
    ...(main + 1 < t.length ? { fim: t[main + 1]!.cm } : {}),
  };
}

/** Cotas de um estribo retangular: os dois lados de cada direção (cm) e os ganchos. `null` para outra forma. */
export interface CotasEstribo {
  larguras: number[];
  alturas: number[];
  ganchos: number[];
}

export function cotasDoEstribo(f: FormaTrechos | null, larguraMm: number, alturaMm: number): CotasEstribo | null {
  if (!f || f.anelRaioM || (f.trechos.length !== 4 && f.trechos.length !== 6)) return null;
  const com = f.trechos.length === 6;
  const lados = com ? f.trechos.slice(1, 5) : f.trechos;
  const a = [lados[0]!, lados[2]!];
  const b = [lados[1]!, lados[3]!];
  const aMaior = a[0]!.mm + a[1]!.mm >= b[0]!.mm + b[1]!.mm;
  const maiores = (aMaior ? a : b).map((t) => t.cm);
  const menores = (aMaior ? b : a).map((t) => t.cm);
  const emPe = alturaMm >= larguraMm;
  return {
    alturas: emPe ? maiores : menores,
    larguras: emPe ? menores : maiores,
    ganchos: com ? [f.trechos[0]!.cm, f.trechos[5]!.cm] : [],
  };
}

/**
 * Trechos e dobras de uma barra. `diametroMm` dá o limite entre arco da dobra (segmentos curtos) e trecho reto. Guarda o
 * resultado por objeto de barra (a barra é imutável no cache de armadura).
 */
export function formaTrechosDaBarra(barra: { pontos: readonly (readonly [number, number, number])[]; bitolaMm: number; ganchos?: readonly { anguloGraus: number; comprimentoRetoM: number; raioDobraM: number }[] }): FormaTrechos | null {
  const hit = CACHE.get(barra);
  if (hit !== undefined) return hit;
  const r = calcular(barra);
  if (r) {
    // Só o estribo circular vira anel: os cantos arredondados (densos) de um estribo quadrado também passam no ajuste.
    const anel = anelDaBarra(barra);
    if (anel && formaDaBarra(barra as Parameters<typeof formaDaBarra>[0]).codigo === 'estriboCircular') {
      r.anelRaioM = anel.raioM;
      r.anelDiametroExternoM = 2 * anel.raioM + barra.bitolaMm / 1000;
      r.anelGanchoGraus = barra.ganchos?.[0]?.anguloGraus ?? 0;
      r.anelPontos = barra.pontos.map((q) => ({ x: q[anel.eixos[0]]! - anel.centro.x, y: q[anel.eixos[1]]! - anel.centro.y }));
      // C = perímetro externo do anel (diâmetro externo) + as duas pontas, cada uma com o reto mais o arco inteiro do
      // gancho: o anel dá a volta completa, então não há dobra de canto para absorver parte do arco (diferente do
      // estribo retangular).
      const pontas = (barra.ganchos ?? []).map((g) => Math.round((g.comprimentoRetoM + (g.raioDobraM * g.anguloGraus * Math.PI) / 180) * 100));
      r.totalCm = Math.round(Math.PI * r.anelDiametroExternoM * 100) + pontas.reduce((a, v) => a + v, 0);
      r.totalMm = r.totalCm * 10;
      const cms = fechaConta(r.trechos.map((t) => t.mm / 10), r.totalCm);
      r.trechos = r.trechos.map((t, k) => ({ mm: t.mm, cm: cms[k]! }));
    }
  }
  CACHE.set(barra, r);
  return r;
}

/** Quadro local do elemento que orienta a forma (não persistido; definido como propriedade não enumerável na barra). */
export interface QuadroDaFormaBarra { tipo: 'viga' | 'coluna' | 'sapata' | 'laje' | 'piso' | 'escada' | 'estaca'; u: [number, number, number]; v: [number, number, number] }

const normalizar3 = (v: V3): V3 | null => { const l = len(v); return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : null; };
const projPlano = (v: V3, n: V3): V3 => { const d = dot(v, n); return [v[0] - n[0] * d, v[1] - n[1] * d, v[2] - n[2] * d]; };
const horizontalPositiva = (h: V3): V3 => { const sx = Math.abs(h[0]) > 1e-4 ? (h[0] < 0 ? -1 : 1) : h[1] < 0 ? -1 : 1; return [h[0] * sx, h[1] * sx, h[2] * sx]; };

/**
 * Orientação da forma desdobrada, usada pela célula, pelo desenho grande e pela elevação: projeta o caminho 3D no
 * plano da barra com a vertical do projeto para cima e a mesma lateral da vista (elevação/corte) em que a barra aparece.
 * Sem quadro do elemento, escolhe o lado canônico dos eixos do projeto. Barras cujo trecho principal é vertical ficam
 * deitadas com o topo do projeto para a direita (sem espelhar).
 */
export function orientacaoDaBarra(
  barra: { pontos: readonly (readonly [number, number, number])[]; __quadroForma?: QuadroDaFormaBarra },
  retos: readonly { dirIni: V3; dirFim: V3 }[],
  normalCalculado: V3,
): { r: V3; u: V3 } {
  const Z: V3 = [0, 0, 1];
  const n = len(normalCalculado) > 1e-9 ? normalizar3(normalCalculado) : null;
  const q = barra.__quadroForma;
  let iMax = 0;
  for (let k = 1; k < retos.length; k++) if (len(retos[k]!.dirIni) >= len(retos[iMax]!.dirIni)) iMax = k;
  const principal = normalizar3(retos[iMax]?.dirIni ?? [0, 0, 0]) ?? normalizar3(retos[iMax]?.dirFim ?? [0, 0, 0]) ?? [1, 0, 0];
  // Estribo fechado (retângulo com ganchos) não deita: o lado maior vertical do projeto fica vertical, como na seção.
  const pts0 = barra.pontos;
  let fechada = false;
  if (pts0.length >= 4 && retos.length >= 5) {
    const a = pts0[0]!, b = pts0[pts0.length - 1]!;
    const diag = Math.hypot(...[0, 1, 2].map((k) => Math.max(...pts0.map((p) => p[k]!)) - Math.min(...pts0.map((p) => p[k]!))));
    fechada = diag > 1e-9 && Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < diag * 0.25;
  }
  let r: V3 | null = null;
  let u: V3 | null = null;
  const U = q ? normalizar3([q.u[0], q.u[1], 0]) : null, V = q ? normalizar3([q.v[0], q.v[1], 0]) : null;
  if (q && n && U && V) {
    const nz = Math.abs(n[2]), dU = Math.abs(dot(n, U)), dV = Math.abs(dot(n, V));
    if (nz < 0.5) {
      const escolha = q.tipo === 'viga' ? (dU >= dV ? ([-V[0], -V[1], 0] as V3) : U)
        : q.tipo === 'coluna' || q.tipo === 'sapata' ? (dU >= dV ? V : U)
          : q.tipo === 'laje' || q.tipo === 'piso' || q.tipo === 'escada' ? (dV >= dU ? U : V) : null;
      if (escolha) { r = escolha; u = Z; }
    } else if (nz > 0.7 && q.tipo !== 'escada') { r = U; u = V; }
  }
  if (!r || !u) {
    if (n && Math.abs(n[2]) < 0.5) {
      const uu = normalizar3(projPlano(Z, n)) ?? Z;
      const h = normalizar3(cross(n, uu)) ?? normalizar3(cross(uu, n));
      if (h) { r = horizontalPositiva(h); u = uu; }
    } else if (n && Math.abs(n[2]) > 0.7) {
      r = [1, 0, 0]; u = [0, 1, 0];
    } else if (n) {
      const uu = normalizar3(projPlano(Z, n)) ?? [0, 1, 0];
      const h = normalizar3(projPlano([1, 0, 0], n)) ?? normalizar3(projPlano([0, 1, 0], n)) ?? normalizar3(cross(n, uu));
      if (h) { r = horizontalPositiva(h); u = uu; }
    }
  }
  if (!r || !u) { r = [1, 0, 0]; u = [0, 0, 1]; }
  // Trecho principal vertical (pilar, arranque, estaca): deita com o topo do projeto para a direita, sem espelhar.
  if (!fechada && Math.abs(u[2]) > 0.8 && Math.abs(principal[2]) > 0.8) {
    const r2 = r; r = u; u = [-r2[0], -r2[1], -r2[2]];
  }
  return { r, u };
}

/** Vértices (m) da barra desdobrada, na orientação calculada do caminho 3D. */
function verticesDaForma(
  barra: { pontos: readonly (readonly [number, number, number])[]; __quadroForma?: QuadroDaFormaBarra },
  retos: readonly { dirIni: V3; dirFim: V3 }[],
  trechosMm: readonly number[],
  normal: V3,
): Vec2[] {
  const { r, u } = orientacaoDaBarra(barra, retos, normal);
  const rebatidos = verticesRebatidosDaBarra(barra.pontos, retos, r, u, trechosMm);
  if (rebatidos) return rebatidos;
  const vertices: Vec2[] = [{ x: 0, y: 0 }];
  for (let k = 0; k < trechosMm.length; k++) {
    const d = retos[k]?.dirIni ?? retos[k]?.dirFim ?? [1, 0, 0];
    const px = dot(d, r), py = dot(d, u);
    const l = Math.hypot(px, py);
    const p = vertices[vertices.length - 1]!;
    vertices.push({ x: p.x + ((l > 1e-9 ? px / l : 1) * trechosMm[k]!) / 1000, y: p.y + ((l > 1e-9 ? py / l : 0) * trechosMm[k]!) / 1000 });
  }
  return vertices;
}

function calcular(barra: { pontos: readonly (readonly [number, number, number])[]; bitolaMm: number }): FormaTrechos | null {
  const pts: V3[] = [];
  for (const q of barra.pontos) {
    const p: V3 = [q[0], q[1], q[2]];
    if (pts.length === 0 || len(sub(p, pts[pts.length - 1]!)) > 1e-6) pts.push(p);
  }
  if (pts.length < 2) return null;
  const segs = pts.slice(1).map((p, i) => ({ v: sub(p, pts[i]!), l: len(sub(p, pts[i]!)) }));
  const total = segs.reduce((s, x) => s + x.l, 0);
  const limiteArco = Math.max(0.02, (barra.bitolaMm / 1000) * 2);
  // Segmento "de arco": curto e ligado a um vizinho por uma mudança suave de direção.
  const ang = (i: number): number => {
    if (i < 0 || i + 1 >= segs.length) return 0;
    const c = dot(segs[i]!.v, segs[i + 1]!.v) / (segs[i]!.l * segs[i + 1]!.l);
    return graus(Math.acos(Math.max(-1, Math.min(1, c))));
  };
  const ehArco = segs.map((s, i) => s.l < limiteArco && (ang(i - 1) > 1 || ang(i) > 1) && Math.max(ang(i - 1), ang(i)) < 60 && i > 0 && i < segs.length - 1);
  // Elementos em sequência: trecho reto (segmentos juntos de mesma direção) ou arco (corrida de segmentos de arco).
  interface El { tipo: 'reto' | 'arco'; l: number; dir: V3; primeiro: number; ultimo: number }
  const els: El[] = [];
  let i = 0;
  while (i < segs.length) {
    if (ehArco[i]) {
      let j = i;
      let l = 0;
      while (j < segs.length && ehArco[j]) l += segs[j++]!.l;
      els.push({ tipo: 'arco', l, dir: segs[i]!.v, primeiro: i, ultimo: j - 1 });
      i = j;
    } else {
      // Junta segmentos consecutivos praticamente colineares (pontos intermediários numa reta).
      let j = i + 1;
      let l = segs[i]!.l;
      while (j < segs.length && !ehArco[j] && ang(j - 1) < 0.5) l += segs[j++]!.l;
      els.push({ tipo: 'reto', l, dir: segs[i]!.v, primeiro: i, ultimo: j - 1 });
      i = j;
    }
  }
  // Arcos nas pontas viram parte do trecho vizinho (não são dobra).
  const retos: { l: number; dirIni: V3; dirFim: V3 }[] = [];
  const arcosEntre: number[] = [];
  let pend = 0;
  for (const e of els) {
    if (e.tipo === 'reto') {
      if (retos.length > 0) arcosEntre.push(pend);
      retos.push({ l: e.l, dirIni: segs[e.primeiro]!.v, dirFim: segs[e.ultimo]!.v });
      pend = 0;
    } else pend += e.l;
  }
  if (retos.length === 0) return null;
  const trechosMm = retos.map((q, k) => (q.l + (k > 0 ? arcosEntre[k - 1]! / 2 : 0) + (k < retos.length - 1 ? arcosEntre[k]! / 2 : 0)) * 1000);
  // Os arcos soltos nas pontas entram no primeiro/último trecho.
  const primeiroEl = els[0]!;
  const ultimoEl = els[els.length - 1]!;
  if (primeiroEl.tipo === 'arco') trechosMm[0]! += primeiroEl.l * 1000;
  if (ultimoEl.tipo === 'arco') trechosMm[trechosMm.length - 1]! += ultimoEl.l * 1000;
  // Estribo fechado com ganchos: o lado vizinho do gancho ganharia meia curva a mais que o lado oposto; essa sobra é do
  // gancho (é nele que se mede), e os lados opostos saem com a mesma cota.
  if (trechosMm.length === 6) {
    const iguala = (lado: number, oposto: number, gancho: number): void => {
      const sobra = trechosMm[lado]! - trechosMm[oposto]!;
      if (sobra > 0 && sobra < 20) {
        trechosMm[lado]! -= sobra;
        trechosMm[gancho]! += sobra;
      }
    };
    iguala(1, 3, 0);
    iguala(4, 2, 5);
  }
  const normal = (() => {
    let melhor: V3 = [0, 0, 0];
    for (let k = 0; k + 1 < retos.length; k++) {
      const c = cross(retos[k]!.dirFim, retos[k + 1]!.dirIni);
      if (len(c) > len(melhor)) melhor = c;
    }
    return melhor;
  })();
  const dobras: DobraForma[] = [];
  for (let k = 0; k + 1 < retos.length; k++) {
    const a = retos[k]!.dirFim;
    const b = retos[k + 1]!.dirIni;
    const c = Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b))));
    const defl = graus(Math.acos(c));
    const desvio = defl < 30;
    dobras.push({ deflexaoGraus: defl, anguloGraus: defl > 165 ? 180 : defl, desvio });
  }
  let totalMm = total * 1000;
  let totalCm = Math.round(totalMm / 10);
  const ladosEstribo = ladosDoEstriboRetangular(retos, dobras);
  let fecho: number[] | null = null;
  if (ladosEstribo) {
    // Estribo/grampo retangular: lados pela face externa (eixo na direção do lado mais a bitola), sem desconto de
    // dobra; os ganchos mantêm a parcela atual, que é o que sobra do caminho de hoje depois dos quatro lados
    // medidos pelo eixo, dividida entre os dois ganchos.
    const lados = ladosExternosMm(pts, retos, ladosEstribo, barra.bitolaMm);
    if (lados.size === ladosEstribo.length) {
      const caminhoMm = trechosMm.reduce((s, v) => s + v, 0);
      const eixoLadosMm = ladosEstribo.reduce((s, k) => s + lados.get(k)!.eixoMm, 0);
      const externoLadosMm = ladosEstribo.reduce((s, k) => s + lados.get(k)!.externoMm, 0);
      const ganchosMm = Math.max(0, caminhoMm - eixoLadosMm);
      const antes = [trechosMm[0]!, trechosMm[5]!];
      const somaAntes = antes[0]! + antes[1]!;
      const reparte = antes.map((v) => (somaAntes > 1e-9 ? (ganchosMm * v) / somaAntes : ganchosMm / 2));
      for (const k of ladosEstribo) trechosMm[k] = lados.get(k)!.externoMm;
      trechosMm[0] = reparte[0]!;
      trechosMm[5] = reparte[1]!;
      totalMm = externoLadosMm + ganchosMm;
      totalCm = Math.round(totalMm / 10);
      fecho = cotasDoFecho(trechosMm.map((v) => v / 10), totalCm);
    }
  } else if (estriboDeGanchos(dobras)) {
    fecho = cotasDoFecho(trechosMm.map((v) => v / 10), totalCm);
  }
  const cms = fecho ?? fechaConta(trechosMm.map((v) => v / 10), totalCm);
  if (fecho) totalCm = fecho.reduce((a, v) => a + v, 0);
  // Desdobra no plano com a orientação do projeto (mesma vista da elevação/corte): o trecho mais longo não é
  // forçado para a horizontal, e as pernas ficam do lado real (para cima/baixo conforme o caminho 3D).
  const vertices = verticesDaForma(barra, retos, trechosMm, normal);
  return { trechos: trechosMm.map((mm, k) => ({ mm, cm: cms[k]! })), dobras, totalMm, totalCm, vertices };
}

/** Barra circular (estribo de pilar redondo ou de estaca): diâmetro do anel no eixo da barra e comprimento desenvolvido. */
export function anelDaBarra(barra: { pontos: readonly (readonly [number, number, number])[] }): { raioM: number; eixos: [0 | 1 | 2, 0 | 1 | 2]; centro: Vec2 } | null {
  const pts = barra.pontos;
  if (pts.length < 24) return null;
  // Plano do anel: descarta o eixo de menor extensão e ajusta um círculo (mínimos quadrados) nos outros dois;
  // um segundo ajuste só com os pontos do arco deixa os ganchos de fora.
  const ext = [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k]!)) - Math.min(...pts.map((q) => q[k]!)));
  const solta = ext.indexOf(Math.min(...ext));
  const [i, j] = [0, 1, 2].filter((k) => k !== solta) as [0 | 1 | 2, 0 | 1 | 2];
  const todos = pts.map((q) => ({ x: q[i]!, y: q[j]! }));
  const ajusta = (ps: readonly { x: number; y: number }[]): { x: number; y: number; r: number } | null => {
    const n = ps.length;
    const mu = ps.reduce((s, q) => s + q.x, 0) / n;
    const mv = ps.reduce((s, q) => s + q.y, 0) / n;
    let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
    for (const q of ps) {
      const x = q.x - mu;
      const y = q.y - mv;
      suu += x * x; suv += x * y; svv += y * y; suuu += x * x * x; svvv += y * y * y; suvv += x * y * y; svuu += y * x * x;
    }
    const det = suu * svv - suv * suv;
    if (Math.abs(det) < 1e-12) return null;
    const b1 = 0.5 * (suuu + suvv);
    const b2 = 0.5 * (svvv + svuu);
    const uc = (b1 * svv - b2 * suv) / det;
    const vc = (suu * b2 - suv * b1) / det;
    return { x: mu + uc, y: mv + vc, r: Math.sqrt(uc * uc + vc * vc + (suu + svv) / n) };
  };
  let c = ajusta(todos);
  if (!c) return null;
  const dentro = (k: { x: number; y: number; r: number }, tol: number): { x: number; y: number }[] => todos.filter((q) => Math.abs(Math.hypot(q.x - k.x, q.y - k.y) - k.r) <= k.r * tol);
  const arco = dentro(c, 0.06);
  if (arco.length >= 12) c = ajusta(arco) ?? c;
  const fino = dentro(c, 0.015);
  if (fino.length >= 12) c = ajusta(fino) ?? c;
  if (!(c.r > 0.03)) return null;
  if (dentro(c, 0.03).length < pts.length * 0.8) return null;
  let comp = 0;
  for (let k = 1; k < pts.length; k++) comp += Math.hypot(pts[k]![0] - pts[k - 1]![0], pts[k]![1] - pts[k - 1]![1], pts[k]![2] - pts[k - 1]![2]);
  // O desenvolvido é a circunferência mais a sobra dos ganchos/transpasse: nunca menor, e não muito maior.
  const circ = 2 * Math.PI * c.r;
  return comp >= circ * 0.98 && comp <= circ * 1.6 ? { raioM: c.r, eixos: [i, j], centro: { x: c.x, y: c.y } } : null;
}
