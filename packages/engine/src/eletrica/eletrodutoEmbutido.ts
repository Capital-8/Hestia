import { notaDe, type Id, type Project } from '@hestia/model';
import { faceDaParede, localizarParedeNoPonto, type FaceDaParede, type LadoDaParede } from './paredeEletrica.ts';

/*
 * Eletroduto embutido na parede (ficha fix-embutido). Um ponto elétrico de parede tem portas de ligação que já ficam DENTRO da
 * espessura (a caixa e o dispositivo entram na parede). Entre dois pontos da MESMA parede o eletroduto pode correr todo dentro
 * dela, inclusive quando os pontos estão em FACES OPOSTAS (tomadas de costas, pela entrada de fundo): a rota não sobe até a laje
 * nem força um arranque para fora da face, e usa só a DIREÇÃO das portas para entrar e sair de frente. A diferença de
 * profundidade entre as portas vira inclinação no trecho ao longo da parede (não um pulo curto entre joelhos). O recobrimento
 * (distância do eixo à face acabada) é nota de projeto, valor típico de mercado (conferir); o valor nunca torna a rota mais rasa
 * que as próprias portas, para não precisar de um novo arranque.
 *
 * Unidades: metros, como o resto do projeto. Funções puras: nada aqui altera o projeto.
 */

/** Nota (mm) do recobrimento do eletroduto embutido, medido da face acabada da parede até o eixo do eletroduto. */
export const NOTA_RECOBRIMENTO_ELETRODUTO = 'eletroduto.recobrimentoParede';
/** Recobrimento padrão (mm): valor típico de mercado (conferir). */
export const RECOBRIMENTO_ELETRODUTO_PADRAO_MM = 20;

/** Recobrimento (m) da nota de projeto; 0 quando ausente ou inválido. */
export function recobrimentoDoEletroduto(p: Project): number {
  const v = notaDe(p, NOTA_RECOBRIMENTO_ELETRODUTO);
  return Number.isFinite(v) && v >= 0 ? v / 1000 : RECOBRIMENTO_ELETRODUTO_PADRAO_MM / 1000;
}

/** Ponto de ligação no mundo: posição e, quando houver, a direção unitária para fora da porta. */
export interface PontoDeEletroduto {
  xyz: readonly [number, number, number];
  direcao?: readonly [number, number, number];
}

/** Parede reta que contém o ponto e a profundidade dele a partir da face escolhida. */
export interface ParedeDoPontoEletrico {
  paredeId: Id;
  lado: LadoDaParede;
  face: FaceDaParede;
  /** Distância (m) do eixo da parede ao ponto, com sinal da face. */
  v: number;
  /** Distância (m) do ponto à face acabada, para dentro da parede. */
  profundidade: number;
}

/** Parede reta e vertical do nível que contém `ponto` (a até `tol` m de uma face); null se não há. */
export function paredeDoPontoEletrico(p: Project, nivelId: Id, ponto: readonly number[], tol = 0.6): ParedeDoPontoEletrico | null {
  const achada = localizarParedeNoPonto(p, nivelId, { x: ponto[0] ?? 0, y: ponto[1] ?? 0 }, tol);
  if (!achada) return null;
  const rf = faceDaParede(p, achada.paredeId, nivelId, achada.lado);
  if (!rf.ok) return null;
  const face = rf.face;
  const rx = (ponto[0] ?? 0) - face.parede.a.x;
  const ry = (ponto[1] ?? 0) - face.parede.a.y;
  const v = rx * face.nf.x + ry * face.nf.y;
  const profundidade = face.meia - v;
  if (profundidade < -1e-6 || profundidade > 2 * face.meia + 1e-6) return null;
  return { paredeId: achada.paredeId, lado: achada.lado, face, v, profundidade: Math.max(0, profundidade) };
}

/** Rota embutida planejada: pontos no mundo (o primeiro e o último são as portas) e os dados da parede usados. */
export interface CaminhoEmbutidoNaParede {
  pontos: Array<[number, number, number]>;
  paredeId: Id;
  lado: LadoDaParede;
  /** Recobrimento (m) lido da nota de projeto. */
  recobrimentoM: number;
  /** Profundidade (m) usada para o trecho corrido, contada da face acabada. */
  profundidadeM: number;
}

type EixoLocal = readonly [number, number, number];
type PontoLocal = [number, number, number];
const EIXOS_LOCAIS: readonly EixoLocal[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const TOLERANCIA = 1e-9;
const MAXIMO_TRECHOS = 5;
const EIXO_MINIMO = 0.999;
/** Trecho reto mínimo (m) para as conexões caberem: dois joelhos DN 20 recuam cerca de 138 mm. Valor típico de mercado (conferir). */
const TRECHO_MINIMO_M = 0.16;
/** Desvio de um U por eixo: em U e Z, comprimento de mercado; em profundidade, o menor possível para não furar a face. */
const DESVIOS: readonly [number, number, number] = [TRECHO_MINIMO_M, 0.005, TRECHO_MINIMO_M];
/** Tolerância angular (cosseno) do encaixe entre trechos: 90° ou alinhados; outro ângulo não tem peça no tipo rígido. */
const TOLERANCIA_ANGULO = 0.02;
/**
 * Trechos "alinhados" no rígido: só valem como luva os que são praticamente colineares (≈ 2,5°, a mesma tolerância do encaixe das
 * ligações). A folga antiga (0,02, ≈ 11°) deixava passar a inclinação que absorve o desvio de profundidade entre duas portas; no
 * eletroduto rígido esse encontro não tem curva e a ferramenta recusava a rota inteira. Sem caminho ortogonal embutido, a rota
 * automática cai no traçado externo em 90° (com os joelhos do tipo).
 */
const TOLERANCIA_ALINHADO_RIGIDO = 0.001;
const COMPRIMENTO_MINIMO_TRECHO = 0.01;

const eixoDe = (e: EixoLocal): number => (e[0] !== 0 ? 0 : e[1] !== 0 ? 1 : 2);
const sinalDe = (e: EixoLocal): number => e[eixoDe(e)] ?? 0;
const mesmoEixo = (a: EixoLocal | undefined, b: EixoLocal | null): boolean => Boolean(a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
const produto = (u: readonly number[], v: readonly number[]): number => (u[0] ?? 0) * (v[0] ?? 0) + (u[1] ?? 0) * (v[1] ?? 0) + (u[2] ?? 0) * (v[2] ?? 0);

/** Eixo local mais próximo de uma direção do mundo (unitária) no quadro da parede, ou null se não for axial. */
function eixoNoQuadro(d: readonly number[], dw: { x: number; y: number }, nw: { x: number; y: number }): EixoLocal | null {
  const cs = [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0];
  const locais = [cs[0]! * dw.x + cs[1]! * dw.y, cs[0]! * nw.x + cs[1]! * nw.y, cs[2]!];
  let melhor = 0;
  for (let i = 1; i < 3; i++) if (Math.abs(locais[i]!) > Math.abs(locais[melhor]!)) melhor = i;
  if (Math.abs(locais[melhor]!) < EIXO_MINIMO) return null;
  return EIXOS_LOCAIS.find((e) => eixoDe(e) === melhor && sinalDe(e) === Math.sign(locais[melhor]!)) ?? null;
}

/**
 * Comprimentos (m) de cada trecho de uma sequência de eixos locais que leva `delta` de `a` a `b`, ou null se a sequência
 * não serve. Mesma conta do caminho ortogonal do Tubo: cada eixo leva o desvio, vários no mesmo sentido dividem por igual e
 * um desvio em U usa o `desvio` do eixo para voltar. Todo trecho tem de ser positivo.
 */
function comprimentos(seq: readonly EixoLocal[], delta: readonly number[], desvio: number | readonly [number, number, number]): number[] | null {
  const out = new Array<number>(seq.length).fill(0);
  for (let eixo = 0; eixo < 3; eixo++) {
    const idx = seq.flatMap((e, i) => (eixoDe(e) === eixo ? [i] : []));
    const d = delta[eixo] ?? 0;
    if (idx.length === 0) {
      if (Math.abs(d) > TOLERANCIA) return null;
      continue;
    }
    const dv = typeof desvio === 'number' ? desvio : (desvio[eixo] ?? 0);
    const pos = idx.filter((i) => sinalDe(seq[i] as EixoLocal) > 0);
    const neg = idx.filter((i) => sinalDe(seq[i] as EixoLocal) < 0);
    if (pos.length === 0 || neg.length === 0) {
      const sinal = pos.length > 0 ? 1 : -1;
      const parte = (d * sinal) / idx.length;
      if (parte <= TOLERANCIA) return null;
      for (const i of idx) out[i] = parte;
    } else {
      const extraNeg = d >= 0 ? dv : (-d + pos.length * dv) / neg.length;
      const extraPos = d >= 0 ? (d + neg.length * dv) / pos.length : dv;
      if (extraNeg <= TOLERANCIA || extraPos <= TOLERANCIA) return null;
      for (const i of pos) out[i] = extraPos;
      for (const i of neg) out[i] = extraNeg;
    }
  }
  return out;
}

interface CaminhoLocal {
  /** Polilinha completa, do ponto `a` ao ponto `b`. */
  pontos: PontoLocal[];
  comprimento: number;
  trechos: number;
}

const comprimentoDaPolilinha = (pts: readonly PontoLocal[]): number => {
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    s += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return s;
};

const pontoDe = (p: readonly number[]): PontoLocal => [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];

const ehProfundidade = (a: readonly number[], b: readonly number[]): boolean =>
  Math.abs(b[0]! - a[0]!) <= TOLERANCIA && Math.abs(b[2]! - a[2]!) <= TOLERANCIA && Math.abs(b[1]! - a[1]!) > TOLERANCIA;
const ehAoLongo = (a: readonly number[], b: readonly number[]): boolean =>
  Math.abs(b[1]! - a[1]!) <= TOLERANCIA && Math.abs(b[2]! - a[2]!) <= TOLERANCIA && Math.abs(b[0]! - a[0]!) > TOLERANCIA;

/**
 * A rota cabe na parede e nos encaixes? Todos os vértices dentro da espessura, trechos com comprimento mínimo, saída e chegada
 * nas direções das portas e, no eletroduto rígido, cada encontro a 90° (ou alinhado: luva) — outro ângulo não tem peça no tipo.
 */
function validarCaminho(
  pontos: readonly PontoLocal[],
  saida: EixoLocal | null,
  chegada: EixoLocal | null,
  primeiraFixa: boolean,
  ultimaFixa: boolean,
  meia: number,
  flexivel: boolean,
): boolean {
  if (pontos.length < 2) return false;
  if (pontos.some((q) => q[1] < -meia - 1e-6 || q[1] > meia + 1e-6)) return false;
  const dirs: PontoLocal[] = [];
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    const d: PontoLocal = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const n = Math.hypot(d[0], d[1], d[2]);
    if (!(n >= COMPRIMENTO_MINIMO_TRECHO)) return false;
    dirs.push([d[0] / n, d[1] / n, d[2] / n]);
  }
  if (primeiraFixa && saida && produto(dirs[0]!, saida) < EIXO_MINIMO) return false;
  if (ultimaFixa && chegada && produto(dirs[dirs.length - 1]!, chegada) < EIXO_MINIMO) return false;
  if (!flexivel) {
    for (let i = 1; i < dirs.length; i++) {
      const dot = produto(dirs[i - 1]!, dirs[i]!);
      if (!(Math.abs(dot) <= TOLERANCIA_ANGULO || 1 - Math.abs(dot) <= TOLERANCIA_ALINHADO_RIGIDO)) return false;
    }
  }
  return true;
}

/**
 * Troca o "pulo" de profundidade (trecho só em Y, curto demais para as conexões) por uma inclinação: o desvio de profundidade
 * é distribuído no trecho ao longo da parede que fica ao lado. Os encontros continuam a 90° (rígido) ou a curva é livre
 * (flexível), e a saída/chegada nas portas não muda. Sem trecho ao longo da parede para receber o desvio, o pulo fica.
 */
function suavizarProfundidade(
  pontos: readonly PontoLocal[],
  saida: EixoLocal | null,
  chegada: EixoLocal | null,
  primeiraFixa: boolean,
  ultimaFixa: boolean,
  meia: number,
  flexivel: boolean,
): PontoLocal[] {
  let out = pontos.map(pontoDe);
  for (let iter = 0; iter < 6; iter++) {
    let idx = -1;
    for (let i = 0; i < out.length - 1; i++) {
      if (ehProfundidade(out[i]!, out[i + 1]!)) {
        idx = i;
        break;
      }
    }
    if (idx < 0) break;
    let aplicado: PontoLocal[] | null = null;
    // Próximo trecho ao longo da parede: substitui o pulo e o trecho seguinte por uma diagonal só.
    if (idx + 2 <= out.length - 1 && ehAoLongo(out[idx + 1]!, out[idx + 2]!)) {
      const cand = [...out.slice(0, idx + 1), ...out.slice(idx + 2)];
      if (validarCaminho(cand, saida, chegada, primeiraFixa, ultimaFixa, meia, flexivel)) aplicado = cand;
    }
    // Trecho anterior ao longo da parede: mesma troca, removendo o vértice do pulo.
    if (!aplicado && idx - 1 >= 0 && ehAoLongo(out[idx - 1]!, out[idx]!)) {
      const cand = [...out.slice(0, idx), ...out.slice(idx + 1)];
      if (validarCaminho(cand, saida, chegada, primeiraFixa, ultimaFixa, meia, flexivel)) aplicado = cand;
    }
    if (!aplicado) break;
    out = aplicado;
  }
  return out;
}

/** Caminhos locais entre `a` e `b`, com a saída e a chegada fixadas pelas portas (null = livre). */
function caminhosLocais(
  a: readonly number[],
  b: readonly number[],
  saida: EixoLocal | null,
  chegada: EixoLocal | null,
  meia: number,
  flexivel: boolean,
): CaminhoLocal[] {
  const delta = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const todos: CaminhoLocal[] = [];
  const avaliar = (seq: readonly EixoLocal[]): void => {
    if (chegada && !mesmoEixo(seq[seq.length - 1], chegada)) return;
    const ls = comprimentos(seq, delta, DESVIOS);
    if (!ls) return;
    const brutos: PontoLocal[] = [pontoDe(a)];
    let p = pontoDe(a);
    seq.forEach((e, i) => {
      const l = ls[i] as number;
      p = [p[0] + e[0] * l, p[1] + e[1] * l, p[2] + e[2] * l];
      brutos.push(p);
    });
    const suave = suavizarProfundidade(brutos, saida, chegada, saida !== null, chegada !== null, meia, flexivel);
    // A inclinação que absorve o desvio de profundidade é preferida (menos trechos), mas só vale se encaixa; no rígido ela costuma
    // ser recusada (o encontro deixaria de ser 0°/45°/90°) e o pulo ortogonal bruto é a alternativa embutida.
    const candidatos = suave.length === brutos.length && suave.every((q, k) => q[0] === brutos[k]?.[0] && q[1] === brutos[k]?.[1] && q[2] === brutos[k]?.[2]) ? [brutos] : [suave, brutos];
    for (const pontos of candidatos) {
      if (!validarCaminho(pontos, saida, chegada, saida !== null, chegada !== null, meia, flexivel)) continue;
      todos.push({ pontos, comprimento: comprimentoDaPolilinha(pontos), trechos: pontos.length - 1 });
      break;
    }
  };
  const gerar = (seq: EixoLocal[]): void => {
    if (seq.length > 0) avaliar(seq);
    if (seq.length >= MAXIMO_TRECHOS) return;
    for (const e of EIXOS_LOCAIS) {
      const ultimo = seq[seq.length - 1];
      if (ultimo ? eixoDe(ultimo) === eixoDe(e) : saida !== null && !mesmoEixo(e, saida)) continue;
      gerar([...seq, e]);
    }
  };
  gerar([]);
  todos.sort((x, y) => x.trechos - y.trechos || (Math.abs(x.comprimento - y.comprimento) > 1e-9 ? x.comprimento - y.comprimento : 0));
  return todos;
}

/**
 * Planeja o eletroduto entre duas portas da MESMA parede (mesma face ou faces opostas) para correr dentro da espessura. Devolve
 * `null` quando os pontos não estão na mesma parede ou quando não há caminho local em 90° que respeite a direção das portas. A
 * saída e a chegada são
 * exatamente as portas (sem trecho mínimo para fora da face): o primeiro trecho segue a direção da porta de origem e o último
 * chega de frente para a porta de destino. O recobrimento da nota é reportado como profundidade efetiva mínima; as portas já
 * ficam dentro da espessura e nunca são puxadas para fora para "melhorar" a capa.
 */
export function planejarCaminhoEmbutido(
  p: Project,
  nivelId: Id,
  de: PontoDeEletroduto,
  para: PontoDeEletroduto,
  opcoes: { flexivel?: boolean } = {},
): CaminhoEmbutidoNaParede | null {
  const pa = paredeDoPontoEletrico(p, nivelId, de.xyz);
  const pb = paredeDoPontoEletrico(p, nivelId, para.xyz);
  if (!pa || !pb || pa.paredeId !== pb.paredeId) return null;
  const face = pa.face;
  const recobrimentoM = recobrimentoDoEletroduto(p);
  if (face.meia <= 0 || pb.face.meia <= 0) return null;

  // Quadro ÚNICO da parede: u corre no eixo a→b, v é a distância com sinal a partir do eixo (face esquerda positiva) e z é a cota
  // do mundo. Assim a caixa e o quadro podem estar em FACES OPOSTAS da mesma parede (tomadas de costas) e a rota atravessa a espessura.
  const dw = face.d;
  const nw = { x: -face.d.y, y: face.d.x };
  const local = (q: readonly number[]): PontoLocal => {
    const rx = (q[0] ?? 0) - face.parede.a.x;
    const ry = (q[1] ?? 0) - face.parede.a.y;
    return [rx * dw.x + ry * dw.y, rx * nw.x + ry * nw.y, q[2] ?? 0];
  };
  const a = local(de.xyz);
  const b = local(para.xyz);
  const meia = face.meia;

  const saida = de.direcao ? eixoNoQuadro(de.direcao, dw, nw) : null;
  const chegadaBruta = para.direcao ? eixoNoQuadro(para.direcao, dw, nw) : null;
  if ((de.direcao && !saida) || (para.direcao && !chegadaBruta)) return null;
  const chegada = chegadaBruta ? (EIXOS_LOCAIS.find((e) => e[0] === -chegadaBruta[0] && e[1] === -chegadaBruta[1] && e[2] === -chegadaBruta[2]) ?? null) : null;
  const caminho = caminhosLocais(a, b, saida, chegada, meia, opcoes.flexivel ?? false)[0];
  if (!caminho) return null;

  const mundo = (q: PontoLocal): [number, number, number] => [
    face.parede.a.x + dw.x * q[0] + nw.x * q[1],
    face.parede.a.y + dw.y * q[0] + nw.y * q[1],
    q[2],
  ];
  const pontos = caminho.pontos.map(mundo);
  // O primeiro e o último ponto são EXATAMENTE as portas (a ida e volta pelo quadro local não deixa resíduo de ponto flutuante).
  pontos[0] = [de.xyz[0], de.xyz[1], de.xyz[2]];
  pontos[pontos.length - 1] = [para.xyz[0], para.xyz[1], para.xyz[2]];
  // Profundidade efetiva do trecho: a das portas, nunca menor que o recobrimento pedido (as portas já ficam dentro da parede).
  const profundidadeM = Math.max(recobrimentoM, Math.min(pa.profundidade, pb.profundidade));
  return { pontos, paredeId: pa.paredeId, lado: pa.lado, recobrimentoM, profundidadeM };
}
