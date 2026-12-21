import type { Vec2 } from '@hestia/geom';
import { formaDaBarra } from '@hestia/model';

/**
 * Forma de uma barra desdobrada, trecho a trecho: a polilinha 3D que o app gerou vira uma sequência de trechos retos e de
 * dobras, e o comprimento de cada trecho já inclui a metade do arco de cada dobra vizinha — por isso a SOMA dos trechos é
 * exatamente o comprimento desenvolvido da barra. As cotas inteiras em cm são distribuídas pelo maior resto, de modo que
 * a soma impressa também fecha com o comprimento unitário da tabela.
 */
export interface TrechoForma {
  /** Comprimento exato do trecho (mm), com meio arco de cada dobra vizinha. */
  mm: number;
  /** Cota impressa (cm inteiro) que fecha a conta com as demais. */
  cm: number;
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
export function formaTrechosDaBarra(barra: { pontos: readonly (readonly [number, number, number])[]; bitolaMm: number }): FormaTrechos | null {
  const hit = CACHE.get(barra);
  if (hit !== undefined) return hit;
  const r = calcular(barra);
  if (r) {
    // Só o estribo circular vira anel: os cantos arredondados (densos) de um estribo quadrado também passam no ajuste.
    const anel = anelDaBarra(barra);
    if (anel && formaDaBarra(barra as Parameters<typeof formaDaBarra>[0]).codigo === 'estriboCircular') {
      r.anelRaioM = anel.raioM;
      r.anelPontos = barra.pontos.map((q) => ({ x: q[anel.eixos[0]]! - anel.centro.x, y: q[anel.eixos[1]]! - anel.centro.y }));
    }
  }
  CACHE.set(barra, r);
  return r;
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
  const giros: number[] = [];
  for (let k = 0; k + 1 < retos.length; k++) {
    const a = retos[k]!.dirFim;
    const b = retos[k + 1]!.dirIni;
    const c = Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b))));
    const defl = graus(Math.acos(c));
    const sinal = len(normal) > 1e-9 && dot(cross(a, b), normal) < 0 ? -1 : 1;
    giros.push(sinal * defl);
    const desvio = defl < 30;
    dobras.push({ deflexaoGraus: defl, anguloGraus: defl > 165 ? 180 : defl, desvio });
  }
  const totalMm = total * 1000;
  const totalCm = Math.round(totalMm / 10);
  const cms = fechaConta(trechosMm.map((v) => v / 10), totalCm);
  // Desdobra no plano: o trecho mais longo horizontal, pernas para baixo.
  let theta = 0;
  let vertices: Vec2[] = [{ x: 0, y: 0 }];
  for (let k = 0; k < trechosMm.length; k++) {
    const p = vertices[vertices.length - 1]!;
    vertices.push({ x: p.x + (Math.cos(theta) * trechosMm[k]!) / 1000, y: p.y + (Math.sin(theta) * trechosMm[k]!) / 1000 });
    if (k < giros.length) theta += (giros[k]! * Math.PI) / 180;
  }
  let iMax = 0;
  trechosMm.forEach((v, k) => {
    if (v > trechosMm[iMax]!) iMax = k;
  });
  const a = vertices[iMax]!;
  const b = vertices[iMax + 1]!;
  const rot = -Math.atan2(b.y - a.y, b.x - a.x);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  vertices = vertices.map((q) => ({ x: (q.x - a.x) * c - (q.y - a.y) * s, y: (q.x - a.x) * s + (q.y - a.y) * c }));
  // Pernas para baixo: o lado com mais vértices abaixo do trecho principal.
  if (vertices.reduce((acc, q) => acc + q.y, 0) > 0) vertices = vertices.map((q) => ({ x: q.x, y: -q.y }));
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
  return comp >= circ * 0.98 && comp <= circ * 1.25 ? { raioM: c.r, eixos: [i, j], centro: { x: c.x, y: c.y } } : null;
}
