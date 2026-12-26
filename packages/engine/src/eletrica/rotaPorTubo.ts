import type { Vec2 } from '@hestia/geom';
import { wallsOnLevel, type Id, type Project } from '@hestia/model';
import { tangenteDoCanto } from '../componentes/curvaturaFlexivel.ts';
import { planejarCaminhoEmbutido, type PontoDeEletroduto } from './eletrodutoEmbutido.ts';
import {
  ALCANCE_LIGACAO_M, arranque, buscar, CUSTO_DENTRO, CUSTO_DENTRO_ALHEIO, CUSTO_LIGA, dentroDoCorpo, EPS, FOLGA_FACE_M, Grafo,
  intersecaoSegmentos, MAX_TENTATIVAS, modeloDaParede, RAIO_PADRAO_M, TRECHO_MINIMO_RIGIDO_M,
  type Arco, type ModeloParede, type Regra, type V3,
} from './rotaPorTuboBase.ts';

/*
 * Rota do eletroduto por TIPO DE TUBO (rígido × flexível), igual para qualquer par de pontas (luminária, caixa, tomada, interruptor,
 * quadro, ponto genérico): quem decide o caminho é o método de instalação do tubo, não o elemento das pontas. Ordem de preferência:
 *   1. embutido dentro da espessura de UMA parede (o planejador da mesma parede);
 *   2. embutido/margeando pela rede de paredes: o caminho corre por dentro das paredes na profundidade das portas, ou por fora,
 *      encostado nas faces (afastado só o necessário para o tubo), e atravessa a parede em linha reta (furo) quando precisa trocar
 *      de lado. Nunca há trecho em diagonal livre pelo ar: todo trecho está dentro de uma parede ou colado a uma face.
 * Paredes curvas viram trechos retos (segmentação) e paredes inclinadas em planta (chanfros, ângulos quaisquer) são seguidas pelo
 * próprio ângulo. No rígido cada mudança de direção é um joelho de 90° (ou alinhada); com curva de 45° no tipo, também 45°.
 * No flexível o canto é um arco de raio mínimo do tipo: cada trecho tem de caber as tangentes dos dois cantos.
 * Função pura: unidades em metros; nada aqui altera o projeto.
 */

export { nivelTemParedeObliqua, modeloDaParede as modeloDaParedeDoTubo } from './rotaPorTuboBase.ts';

export type ModoDaRotaDoTubo = 'embutido' | 'margeando' | 'atravessando';

export interface RotaDoTubo {
  pontos: V3[];
  modo: ModoDaRotaDoTubo;
  /** Quantas vezes o caminho atravessa uma parede de um lado ao outro. */
  furos: number;
  /** Rígido: vértices onde entra uma caixa de passagem (nenhuma curva do tipo serve, ou a soma de curvas passaria de 270°). */
  caixas?: CaixaNaRota[];
}

export interface CaixaNaRota {
  /** Índice do vértice em `pontos`. */
  indice: number;
  /** Desvio (graus) da saída em relação à chegada, no plano: positivo à esquerda. */
  angulo: number;
}

/** Soma máxima (graus) de curvas entre duas caixas (ou da porta à primeira caixa). */
export const SOMA_MAXIMA_CURVAS = 270;

export interface OpcoesRotaDoTubo {
  flexivel: boolean;
  /** Raio mínimo de curvatura (m) do flexível; sem valor, 0,12 m. */
  raioMinimoM?: number;
  /** O tipo do tubo tem curva de 45° (rígido): juntas de 45° passam a valer. */
  curva45?: boolean;
  /** Trecho mínimo entre dois joelhos no rígido (m); padrão 0,16. */
  trechoMinimoM?: number;
  /** Rígido: onde nenhuma curva serve (ou a soma de curvas passa de 270°) entra uma caixa de passagem em vez de desistir. */
  caixas?: boolean;
}

/**
 * Caixas de passagem de uma rota rígida: nos cantos sem curva do tipo (90° e 45° quando há a peça) e quando a soma de curvas desde a
 * última caixa passaria de 270°. Devolve `null` se um canto sem peça não é horizontal (a caixa só vira no plano).
 */
function marcarCaixas(pts: readonly V3[], curva45: boolean): CaixaNaRota[] | null {
  const out: CaixaNaRota[] = [];
  let soma = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const u = [pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1], pts[i]![2] - pts[i - 1]![2]];
    const v = [pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1], pts[i + 1]![2] - pts[i]![2]];
    const nu = Math.hypot(u[0]!, u[1]!, u[2]!);
    const nv = Math.hypot(v[0]!, v[1]!, v[2]!);
    const ang = (Math.acos(Math.max(-1, Math.min(1, (u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / (nu * nv)))) * 180) / Math.PI;
    if (ang < 2) continue;
    const peca = Math.abs(ang - 90) <= 2 || (curva45 && Math.abs(ang - 45) <= 2);
    if (peca && soma + ang <= SOMA_MAXIMA_CURVAS + 1e-6) {
      soma += ang;
      continue;
    }
    if (Math.abs(u[2]! / nu) > 0.05 || Math.abs(v[2]! / nv) > 0.05) return null;
    const sinal = Math.sign(u[0]! * v[1]! - u[1]! * v[0]!) || 1;
    out.push({ indice: i, angulo: sinal * ang });
    soma = 0;
  }
  return out;
}

const sobePontos = (pts: V3[]): V3[] => {
  const semDup: V3[] = [];
  for (const q of pts) {
    const u = semDup[semDup.length - 1];
    if (!u || Math.hypot(q[0] - u[0], q[1] - u[1], q[2] - u[2]) > 1e-4) semDup.push(q);
  }
  const out: V3[] = [];
  for (let i = 0; i < semDup.length; i++) {
    const cur = semDup[i]!;
    const ant = out[out.length - 1];
    const prox = semDup[i + 1];
    if (ant && prox) {
      const a0: V3 = [cur[0] - ant[0], cur[1] - ant[1], cur[2] - ant[2]];
      const a1: V3 = [prox[0] - cur[0], prox[1] - cur[1], prox[2] - cur[2]];
      const n0 = Math.hypot(...a0);
      const n1 = Math.hypot(...a1);
      if (n0 > EPS && n1 > EPS && (a0[0] * a1[0] + a0[1] * a1[1] + a0[2] * a1[2]) / (n0 * n1) > 0.99999) continue;
    }
    out.push(cur);
  }
  return out;
};

/** Primeiro trecho (índice) que não cabe os dois cantos (tangente do flexível ou trecho mínimo entre joelhos do rígido); -1 se todos cabem. */
function trechoRuim(pts: readonly V3[], flexivel: boolean, raioM: number, minimoRigido: number): number {
  const n = pts.length;
  const dir = (i: number): V3 => {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
  };
  const tang: number[] = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const u = dir(i - 1);
    const v = dir(i);
    const ang = (Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * 180) / Math.PI;
    tang[i] = flexivel ? tangenteDoCanto(raioM * 1000, ang) / 1000 : ang > 1 ? minimoRigido / 2 : 0;
  }
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (l + 1e-9 < tang[i]! + tang[i + 1]!) return i;
  }
  return -1;
}

/**
 * Rotas do eletroduto entre as portas `de` e `para` (a primeira é a preferida), ou lista vazia quando as paredes do pavimento não
 * levam o caminho. `de.direcao`/`para.direcao` apontam para FORA da porta (como nas ligações); sem direção a rota sai/chega livre.
 */
export function planejarRotasDoTubo(p: Project, nivelId: Id, de: PontoDeEletroduto, para: PontoDeEletroduto, opcoes: OpcoesRotaDoTubo): RotaDoTubo[] {
  const flexivel = opcoes.flexivel;
  const raio = opcoes.raioMinimoM ?? RAIO_PADRAO_M;
  const minimoRigido = opcoes.trechoMinimoM ?? TRECHO_MINIMO_RIGIDO_M;
  const regra: Regra = { flexivel, curva45: opcoes.curva45 === true, caixas: !flexivel && opcoes.caixas === true };

  // 1. Embutido na espessura de uma parede só.
  const unica = planejarCaminhoEmbutido(p, nivelId, de, para, { flexivel });
  if (unica && unica.pontos.length >= 2 && trechoRuim(unica.pontos, flexivel, raio, minimoRigido) < 0) {
    return [{ pontos: unica.pontos, modo: 'embutido', furos: 0 }];
  }

  const paredes = wallsOnLevel(p, nivelId).map((w) => modeloDaParede(p, w)).filter((m): m is ModeloParede => m !== null);
  if (paredes.length === 0) return [];

  const passo = flexivel ? 2 * raio + 0.01 : Math.max(0.12, minimoRigido * 0.75);
  const a0 = arranque(de.xyz, de.direcao, passo);
  const b0 = arranque(para.xyz, para.direcao, passo);
  const E0 = a0.saida;
  const E1 = b0.saida;
  // O percurso entra na porta de destino contra a direção de saída dela.
  const rumoFim: [number, number] | null = b0.rumo ? [-b0.rumo[0], -b0.rumo[1]] : null;

  const cantos = [E0, E1];

  // 2. Estações ao longo de cada parede e linhas (profundidades) de cada uma.
  interface Linhas { m: ModeloParede; ss: number[]; ts: number[]; t0: number; t1: number }
  // Numa quina ou encontro em T as linhas de uma parede entram no corpo da vizinha: o prolongamento permite o caminho passar de uma
  // para a outra por dentro (ou colado às faces) sem salto curto.
  const noCorpoVizinho = (m: ModeloParede, q: Vec2): boolean => paredes.some((o) => {
    if (o === m) return false;
    const { t, s } = o.proj(q);
    return t >= -0.03 && t <= o.comprimento + 0.03 && Math.abs(s) <= o.meia + 0.03;
  });
  const dados: Linhas[] = paredes.map((m) => {
    const off = Math.max(m.meia + FOLGA_FACE_M, flexivel ? raio + 0.005 : 0);
    const ss = new Set<number>([0, off, -off]);
    for (const q of cantos) {
      const { t, s } = m.proj({ x: q[0], y: q[1] });
      if (t >= -1e-6 && t <= m.comprimento + 1e-6 && Math.abs(s) < m.meia) ss.add(Math.round(s * 1e4) / 1e4);
    }
    const ext = 2 * m.meia + 0.1;
    const t0 = noCorpoVizinho(m, m.ponto(0, 0)) ? -ext : 0;
    const t1 = noCorpoVizinho(m, m.ponto(m.comprimento, 0)) ? m.comprimento + ext : m.comprimento;
    return { m, ss: [...ss].sort((x, y) => x - y), ts: [t0, ...m.amostras, t1], t0, t1 };
  });

  // Interseções entre linhas de paredes diferentes geram estações nas duas.
  const polilinha = (d: Linhas, s: number): Vec2[] => d.ts.map((t) => d.m.ponto(t, s));
  for (let i = 0; i < dados.length; i++) {
    for (let j = i + 1; j < dados.length; j++) {
      const A = dados[i]!;
      const B = dados[j]!;
      const novosA: number[] = [];
      const novosB: number[] = [];
      for (const sa of A.ss) {
        const pa = polilinha(A, sa);
        for (const sb of B.ss) {
          const pb = polilinha(B, sb);
          for (let u = 0; u < pa.length - 1; u++) {
            for (let v = 0; v < pb.length - 1; v++) {
              const x = intersecaoSegmentos(pa[u]!, pa[u + 1]!, pb[v]!, pb[v + 1]!);
              if (!x) continue;
              novosA.push(A.m.proj(x).t);
              novosB.push(B.m.proj(x).t);
            }
          }
        }
      }
      A.ts.push(...novosA);
      B.ts.push(...novosB);
    }
  }
  // Pés das saídas (onde o arranque encontra cada parede).
  for (const d of dados) {
    for (const q of cantos) {
      const { t, s } = d.m.proj({ x: q[0], y: q[1] });
      if (t >= 0 && t <= d.m.comprimento && Math.abs(s) <= d.m.meia + ALCANCE_LIGACAO_M) d.ts.push(t);
    }
    const ord = d.ts.filter((t) => t >= d.t0 - 1e-9 && t <= d.t1 + 1e-9).map((t) => Math.min(d.t1, Math.max(d.t0, t))).sort((x, y) => x - y);
    d.ts = ord.filter((t, k) => k === 0 || t - ord[k - 1]! > 1e-3);
  }

  // 3. Grafo. Só corre por DENTRO das paredes quem tem ponta embutida (a porta já está dentro do corpo de uma parede); com as duas
  // pontas soltas no ambiente o caminho margeia as faces e só entra na parede para atravessá-la de um lado ao outro.
  const portaDentro = (q: readonly number[]): boolean => paredes.some((m) => dentroDoCorpo(m, { x: q[0] ?? 0, y: q[1] ?? 0 }, 0));
  const semDentro = !portaDentro(de.xyz) && !portaDentro(para.xyz);
  const g = new Grafo();
  const alheio = (d: Linhas, q: Vec2): boolean => dados.some((o) => o !== d && dentroDoCorpo(o.m, q));
  for (const d of dados) {
    const nosPorLinha = d.ss.map((s) => d.ts.map((t) => g.no(d.m.ponto(t, s))));
    d.ss.forEach((s, li) => {
      const eixoInterno = Math.abs(s) < d.m.meia - 1e-6;
      for (let k = 0; k < d.ts.length - 1; k++) {
        const a = nosPorLinha[li]![k]!;
        const b = nosPorLinha[li]![k + 1]!;
        const pa = g.nos[a]!;
        const pb = g.nos[b]!;
        const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        const meio = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
        const lg = Math.sign(s);
        if (eixoInterno) { if (!semDentro) g.aresta(a, b, l * CUSTO_DENTRO, 'dentro'); }
        else if (alheio(d, meio)) { if (!semDentro) g.aresta(a, b, l * CUSTO_DENTRO_ALHEIO, 'dentro'); }
        else g.aresta(a, b, l, 'face', false, [lg, lg]);
      }
    });
    // Ligações entre linhas vizinhas na mesma estação.
    for (let li = 0; li < d.ss.length - 1; li++) {
      for (let k = 0; k < d.ts.length; k++) {
        const a = nosPorLinha[li]![k]!;
        const b = nosPorLinha[li + 1]![k]!;
        const sa = d.ss[li]!;
        const sb = d.ss[li + 1]!;
        const fora = (x: number): number => (Math.abs(x) >= d.m.meia - 1e-6 ? Math.sign(x) : 0);
        g.aresta(a, b, Math.abs(sb - sa) + CUSTO_LIGA, 'liga', false, [fora(sa), fora(sb)]);
      }
    }
  }
  // Saídas ligam por perpendicular às linhas das paredes próximas.
  const ligar = (q: V3): number => {
    const n = g.no({ x: q[0], y: q[1] });
    const cand: Array<{ alvo: number; l: number; furo: boolean; fora: number }> = [];
    for (const d of dados) {
      const { t, s } = d.m.proj({ x: q[0], y: q[1] });
      if (t < -1e-6 || t > d.m.comprimento + 1e-6) continue;
      if (Math.abs(s) > d.m.meia + ALCANCE_LIGACAO_M) continue;
      for (const sl of d.ss) {
        const alvo = g.no(d.m.ponto(Math.min(d.m.comprimento, Math.max(0, t)), sl));
        if (alvo === n) continue;
        const pt = g.nos[alvo]!;
        const l = Math.hypot(pt.x - q[0], pt.y - q[1]);
        if (l > ALCANCE_LIGACAO_M) continue;
        // O conector não pode atravessar o corpo de OUTRA parede.
        let livre = true;
        for (let k = 1; k <= 5 && livre; k++) {
          const f = k / 6;
          const ponto = { x: q[0] + (pt.x - q[0]) * f, y: q[1] + (pt.y - q[1]) * f };
          if (dados.some((o) => o !== d && dentroDoCorpo(o.m, ponto))) livre = false;
        }
        if (!livre) continue;
        // Furo: o conector entra no corpo da própria parede vindo de fora e sai do outro lado.
        if (semDentro && Math.abs(sl) < d.m.meia - 1e-6) continue;
        const furo = Math.abs(s) >= d.m.meia && Math.abs(sl) >= d.m.meia && Math.sign(s) !== Math.sign(sl);
        cand.push({ alvo, l, furo, fora: Math.abs(sl) >= d.m.meia - 1e-6 ? Math.sign(sl) : 0 });
      }
    }
    cand.sort((x, y) => x.l - y.l);
    for (const c of cand.slice(0, 8)) g.aresta(n, c.alvo, c.l + 0.15, 'conector', c.furo, [0, c.fora]);
    return n;
  };
  const n0 = ligar(E0);
  const n1 = ligar(E1);

  // 4. Busca com banimento de arestas curtas demais para os cantos.
  const banidas = new Set<number>();
  const rotas: RotaDoTubo[] = [];
  for (let tentativa = 0; tentativa < MAX_TENTATIVAS; tentativa++) {
    const arcos = buscar(g, n0, a0.rumo, a0.dir ? passo : 0, n1, rumoFim, banidas, regra, raio, minimoRigido);
    if (!arcos) break;
    // Polilinha: porta, saída, nós do caminho, (descida), saída de destino, porta.
    const z0 = E0[2];
    const nosCaminho: V3[] = [[g.nos[n0]!.x, g.nos[n0]!.y, z0]];
    for (const a of arcos) {
      const q = g.nos[a.para]!;
      nosCaminho.push([q.x, q.y, z0]);
    }
    const dz = E1[2] - z0;
    const bruto: V3[] = [[de.xyz[0] ?? 0, de.xyz[1] ?? 0, de.xyz[2] ?? 0], ...(a0.dir ? [E0] : []), ...nosCaminho];
    if (Math.abs(dz) > 5e-3) {
      const ult = nosCaminho[nosCaminho.length - 1]!;
      bruto.push([ult[0], ult[1], E1[2]]);
    }
    bruto.push([E1[0], E1[1], E1[2]]);
    if (b0.dir) bruto.push([para.xyz[0] ?? 0, para.xyz[1] ?? 0, para.xyz[2] ?? 0]);
    else {
      const u = bruto[bruto.length - 1]!;
      bruto[bruto.length - 1] = [para.xyz[0] ?? 0, para.xyz[1] ?? 0, u[2]];
    }
    const pts = sobePontos(bruto);
    pts[0] = [de.xyz[0] ?? 0, de.xyz[1] ?? 0, de.xyz[2] ?? 0];
    pts[pts.length - 1] = [para.xyz[0] ?? 0, para.xyz[1] ?? 0, para.xyz[2] ?? 0];
    if (pts.length < 2) break;
    const ruim = trechoRuim(pts, flexivel, raio, minimoRigido);
    if (ruim < 0) {
      let furos = arcos.filter((a) => a.furo).length;
      let lado = 0;
      let passou = false;
      for (const a of arcos) {
        const chega = a.lado[1];
        if (a.tipo === 'dentro' || (a.tipo !== 'face' && chega === 0)) passou = true;
        else {
          if (lado !== 0 && passou && chega !== lado) furos++;
          lado = chega;
          passou = false;
        }
      }
      const usaFace = arcos.some((a) => a.tipo === 'face');
      const caixas = regra.caixas ? marcarCaixas(pts, regra.curva45) : [];
      if (caixas === null) {
        const pior0 = arcos.find((a) => a.tipo !== 'conector') ?? arcos[0];
        if (pior0) banidas.add(pior0.aresta);
        continue;
      }
      rotas.push({ pontos: pts, modo: furos > 0 ? 'atravessando' : usaFace ? 'margeando' : 'embutido', furos, ...(caixas.length > 0 ? { caixas } : {}) });
      break;
    }
    // Bane a aresta do grafo que sustenta o trecho ruim: a mais curta entre as que o cobrem.
    const a = pts[ruim]!;
    const b = pts[ruim + 1]!;
    let pior: Arco | null = null;
    let menor = Infinity;
    for (const arc of arcos) {
      const pa = g.nos[arc.de]!;
      const pb = g.nos[arc.para]!;
      const m = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
      const dentroDoTrecho = Math.abs((b[0] - a[0]) * (m.y - a[1]) - (b[1] - a[1]) * (m.x - a[0])) < 1e-3 && m.x >= Math.min(a[0], b[0]) - 1e-3 && m.x <= Math.max(a[0], b[0]) + 1e-3 && m.y >= Math.min(a[1], b[1]) - 1e-3 && m.y <= Math.max(a[1], b[1]) + 1e-3;
      if (!dentroDoTrecho) continue;
      const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      if (l < menor) { menor = l; pior = arc; }
    }
    if (!pior) break;
    banidas.add(pior.aresta);
  }
  return rotas;
}
