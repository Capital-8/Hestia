import type { PontoSegmento } from '@hestia/engine';
import type { ModoCota } from './tuboPrumada.ts';

/*
 * Caminho em 90° que RESPEITA a direção das entradas (ficha C8a). Uma entrada de caixa ou dispositivo só encaixa o eletroduto que
 * chega de frente para ela (`ligacoesCompativeis`: direções opostas): o primeiro trecho sai da entrada de partida no sentido dela e
 * o último chega à entrada de destino no sentido contrário ao dela. Antes o traçado ignorava isso (ia direto, ou subia primeiro) e a
 * rede acusava "incompatível". Aqui o caminho vem de uma busca: sequências de trechos em eixos (±X, ±Y, ±Z) com cada joelho de
 * 90°, a primeira e a última direção fixadas pelas entradas, o menor número de trechos primeiro. O número de trechos e de curvas
 * é RESULTADO do cálculo, não uma regra: lateral → lateral com desnível dá horizontal, vertical e horizontal (2 curvas); lateral →
 * base ou topo dá horizontal e vertical (1 curva); entradas que não se enxergam ganham um desvio em U ou em Z.
 */

/** Vetor unitário de um eixo do mundo. */
export type Eixo = readonly [number, number, number];

const DIRECOES: readonly Eixo[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** Componente (m) abaixo da qual o desvio ao longo de um eixo é tratado como nulo (a última perna termina no ponto exato). */
const TOLERANCIA = 0.005;
/** Máximo de trechos procurados (5 joelhos). Acima disso não há caminho e o traçado cai no comportamento de antes, com aviso. */
const MAXIMO_TRECHOS = 6;
/** Cosseno mínimo para tratar uma direção como um eixo do mundo (2,56°, a mesma tolerância da compatibilidade de ligações). */
const COSSENO_EIXO = 0.999;

/** Eixo do mundo mais próximo de `d` (unitário), ou null se a direção não é axial (peça girada fora de múltiplos de 90°). */
export function eixoDaDirecao(d: readonly [number, number, number]): Eixo | null {
  return DIRECOES.find((e) => e[0] * d[0] + e[1] * d[1] + e[2] * d[2] >= COSSENO_EIXO) ?? null;
}

/** Eixo oposto a `e` (o mesmo objeto da tabela, para a comparação por identidade da busca). */
export function eixoOposto(e: Eixo): Eixo {
  return DIRECOES.find((x) => x[0] === -e[0] && x[1] === -e[1] && x[2] === -e[2]) ?? e;
}

/** Caminho calculado: pontos intermediários (cada um vira um joelho) e o número de trechos. */
export interface CaminhoOrtogonal {
  intermediarios: PontoSegmento[];
  trechos: number;
  /** Algum eixo é percorrido nos dois sentidos (U ou Z): só serve quando as direções fixadas pelas entradas o exigem (ficha F5). */
  desvio?: boolean;
}

/** Sequência viável de trechos, antes da ordenação por `modo` (a soma dos índices dos trechos verticais decide a preferência). */
export interface CandidatoCaminho {
  caminho: CaminhoOrtogonal;
  comprimento: number;
  somaVerticais: number;
}

const eixoDe = (e: Eixo): number => (e[0] !== 0 ? 0 : e[1] !== 0 ? 1 : 2);
const sinalDe = (e: Eixo): number => e[eixoDe(e)] ?? 0;

/**
 * Comprimentos dos trechos de uma sequência de direções que levam `a` a `b`, ou null se a sequência não serve. Por eixo: um trecho
 * leva todo o desvio; vários no mesmo sentido dividem o desvio por igual; sentidos contrários (U ou Z) fazem o contrário andar
 * `desvio` e o outro compensar. Todo trecho precisa ter pelo menos `minimo` (cabe a curva em cada ponta).
 */
function comprimentos(seq: readonly Eixo[], delta: readonly number[], minimo: number, desvio: number): number[] | null {
  const out = new Array<number>(seq.length).fill(0);
  for (let eixo = 0; eixo < 3; eixo++) {
    const idx = seq.flatMap((e, i) => (eixoDe(e) === eixo ? [i] : []));
    const d = delta[eixo] ?? 0;
    if (idx.length === 0) {
      if (Math.abs(d) > TOLERANCIA) return null;
      continue;
    }
    const pos = idx.filter((i) => sinalDe(seq[i] as Eixo) > 0);
    const neg = idx.filter((i) => sinalDe(seq[i] as Eixo) < 0);
    const unico = seq.length === 1;
    const piso = unico ? TOLERANCIA : minimo;
    if (pos.length === 0 || neg.length === 0) {
      const sinal = pos.length > 0 ? 1 : -1;
      const parte = (d * sinal) / idx.length;
      if (parte < piso) return null;
      for (const i of idx) out[i] = parte;
    } else {
      const extraNeg = d >= 0 ? desvio : (-d + pos.length * desvio) / neg.length;
      const extraPos = d >= 0 ? (d + neg.length * desvio) / pos.length : desvio;
      if (Math.min(extraNeg, extraPos) < piso) return null;
      for (const i of pos) out[i] = extraPos;
      for (const i of neg) out[i] = extraNeg;
    }
  }
  return out;
}

/**
 * Enumera as sequências de trechos em 90° de `a` a `b` (m) que cabem nas restrições, sem ordenar. A busca é a mesma para os dois
 * `modo`s: quem a chama uma vez e ordena duas vezes (`ordenarCaminhosOrtogonais`) não repete a enumeração.
 * `saidas` = sentidos permitidos ao primeiro trecho (null = livre); `chegadas` = sentidos permitidos ao último (null = livre).
 * `minimo` (m) é o menor trecho que cabe com as curvas; `desvio` (m), o quanto um desvio em U ou em Z anda para fora.
 */
export function enumerarCaminhosOrtogonais(a: PontoSegmento, b: PontoSegmento, saidas: readonly Eixo[] | null, chegadas: readonly Eixo[] | null, minimo: number, desvio: number): CandidatoCaminho[] {
  const delta = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const todos: CandidatoCaminho[] = [];
  const avaliar = (seq: readonly Eixo[]): void => {
    if (chegadas && !chegadas.includes(seq[seq.length - 1] as Eixo)) return;
    const ls = comprimentos(seq, delta, minimo, desvio);
    if (!ls) return;
    const pontos: PontoSegmento[] = [];
    let p: PontoSegmento = [a[0], a[1], a[2]];
    seq.slice(0, -1).forEach((e, i) => {
      const l = ls[i] as number;
      p = [p[0] + e[0] * l, p[1] + e[1] * l, p[2] + e[2] * l];
      pontos.push(p);
    });
    let soma = 0;
    for (let i = 0; i < seq.length; i++) if (eixoDe(seq[i] as Eixo) === 2) soma += i;
    const temDesvio = [0, 1, 2].some((eixo) => seq.some((e) => eixoDe(e) === eixo && sinalDe(e) > 0) && seq.some((e) => eixoDe(e) === eixo && sinalDe(e) < 0));
    todos.push({ caminho: { intermediarios: pontos, trechos: seq.length, desvio: temDesvio }, comprimento: ls.reduce((s, l) => s + l, 0), somaVerticais: soma });
  };
  const gerar = (seq: Eixo[]): void => {
    if (seq.length > 0) avaliar(seq);
    if (seq.length >= MAXIMO_TRECHOS) return;
    for (const e of DIRECOES) {
      const ultimo = seq[seq.length - 1];
      // Joelho de 90°: o trecho seguinte é perpendicular ao anterior; o primeiro sai num dos sentidos permitidos.
      if (ultimo ? eixoDe(ultimo) === eixoDe(e) : saidas !== null && !saidas.includes(e)) continue;
      gerar([...seq, e]);
    }
  };
  gerar([]);
  return todos;
}

/**
 * Ordena as sequências enumeradas do melhor para o pior: menos trechos, depois menor comprimento, depois o `modo` (subir antes ou
 * depois), e devolve as `maximo` primeiras.
 */
export function ordenarCaminhosOrtogonais(todos: readonly CandidatoCaminho[], modo: ModoCota, maximo: number): CaminhoOrtogonal[] {
  const verticalidade = (c: CandidatoCaminho): number => (modo === 'andar_primeiro' ? -c.somaVerticais : c.somaVerticais);
  return [...todos]
    .sort((x, y) => x.caminho.trechos - y.caminho.trechos || (Math.abs(x.comprimento - y.comprimento) > 1e-9 ? x.comprimento - y.comprimento : verticalidade(x) - verticalidade(y)))
    .slice(0, maximo)
    .map((c) => c.caminho);
}

/**
 * Lista os caminhos em 90° de `a` a `b` (m), do melhor para o pior: menos trechos, depois menor comprimento, depois o `modo` (subir antes
 * ou depois). `saidas` = sentidos permitidos ao primeiro trecho (null = livre); `chegadas` = sentidos permitidos ao último (null = livre).
 * `minimo` (m) é o menor trecho que cabe com as curvas; `desvio` (m), o quanto um desvio em U ou em Z anda para fora. Ficha F5: a rota
 * a partir do meio de um tubo (tê) admite os sentidos perpendiculares à corrida, não um só.
 */
export function listarCaminhosOrtogonais(a: PontoSegmento, b: PontoSegmento, saidas: readonly Eixo[] | null, chegadas: readonly Eixo[] | null, modo: ModoCota, minimo: number, desvio: number, maximo = 16): CaminhoOrtogonal[] {
  return ordenarCaminhosOrtogonais(enumerarCaminhosOrtogonais(a, b, saidas, chegadas, minimo, desvio), modo, maximo);
}

/**
 * Planeja `a`→`b` (m) em 90°. `saida` = sentido em que o primeiro trecho deixa `a` (direção da entrada de partida, ou null se `a` é
 * livre); `chegada` = sentido do último trecho ao chegar em `b` (oposto à direção da entrada de destino, ou null). Devolve o melhor
 * caminho de `listarCaminhosOrtogonais` ou null sem caminho. Empate de trechos: menor comprimento total, depois o `modo`.
 */
export function planejarCaminhoOrtogonal(a: PontoSegmento, b: PontoSegmento, saida: Eixo | null, chegada: Eixo | null, modo: ModoCota, minimo: number, desvio: number): CaminhoOrtogonal | null {
  const melhor = listarCaminhosOrtogonais(a, b, saida ? [saida] : null, chegada ? [chegada] : null, modo, minimo, desvio, 1)[0];
  return melhor ? { intermediarios: melhor.intermediarios, trechos: melhor.trechos } : null;
}

/** Os seis sentidos do mundo (os mesmos objetos que a busca compara por identidade). */
export const EIXOS: readonly Eixo[] = DIRECOES;

const dot3 = (u: readonly number[], v: readonly number[]): number =>
  (u[0] ?? 0) * (v[0] ?? 0) + (u[1] ?? 0) * (v[1] ?? 0) + (u[2] ?? 0) * (v[2] ?? 0);

function unit3(v: readonly number[]): [number, number, number] {
  const n = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0) || 1;
  return [(v[0] ?? 0) / n, (v[1] ?? 0) / n, (v[2] ?? 0) / n];
}

function cross3(u: readonly number[], v: readonly number[]): [number, number, number] {
  return [
    (u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0),
    (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0),
    (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0),
  ];
}

/**
 * T4: planeja caminho em 90° alinhado à direção oblíqua da porta de saída/chegada (ex.: aparelho ou caixa em parede inclinada).
 */
export function planejarCaminhoNaBase(
  a: PontoSegmento,
  b: PontoSegmento,
  dirSaida: readonly number[] | null,
  dirChegada: readonly number[] | null,
  modo: ModoCota,
  minimo: number,
  desvio: number,
): CaminhoOrtogonal | null {
  const ref = dirSaida ?? (dirChegada ? [-(dirChegada[0] ?? 0), -(dirChegada[1] ?? 0), -(dirChegada[2] ?? 0)] : null);
  if (!ref) return null;
  const ex = unit3(ref);
  const up: readonly [number, number, number] = Math.abs(ex[2]) < 0.99 ? [0, 0, 1] : [0, 1, 0];
  const ey = unit3(cross3(up, ex));
  const ez = cross3(ex, ey);
  const dW = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const locB: PontoSegmento = [dot3(dW, ex), dot3(dW, ey), dot3(dW, ez)];
  const paraLocal = (d: readonly number[]): [number, number, number] => [dot3(d, ex), dot3(d, ey), dot3(d, ez)];
  const saidaLoc = dirSaida ? eixoDaDirecao(paraLocal(dirSaida)) : null;
  const chegLoc = dirChegada ? eixoDaDirecao(paraLocal([-(dirChegada[0] ?? 0), -(dirChegada[1] ?? 0), -(dirChegada[2] ?? 0)])) : null;
  const local = planejarCaminhoOrtogonal([0, 0, 0], locB, saidaLoc, chegLoc, modo, minimo, desvio);
  if (!local) return null;
  return {
    trechos: local.trechos,
    intermediarios: local.intermediarios.map((q): PontoSegmento => [
      a[0] + q[0] * ex[0] + q[1] * ey[0] + q[2] * ez[0],
      a[1] + q[0] * ex[1] + q[1] * ey[1] + q[2] * ez[1],
      a[2] + q[0] * ex[2] + q[1] * ey[2] + q[2] * ez[2],
    ]),
  };
}
