/**
 * Acerta a câmera da foto pelo próprio móvel antes de medir: azimute, elevação, distância, campo de visão, giro e
 * deslocamento. Sem isto o erro da câmera estimada saía como defeito de forma. Procura a partir de vários azimutes
 * (a busca curta fica presa perto do valor marcado). Puxam o encaixe as partes traçadas, o contorno de fora
 * (sem o pior quinto, para o defeito não arrastar a câmera) e os pontos firmes (rodas, pés, quinas), e cada ajuste
 * paga por se afastar da câmera que veio dos pontos marcados.
 */

import type { V2, V3 } from '../linear.ts';
import { baseDaCamera, vistaDaCamera, type CameraFoto, type Vista } from '../vista.ts';
import { bordaDaMascara, mapaDeDistancias, rasterizar } from './mascara.ts';
import { caixaDe, type CorpoVisto } from './tipos.ts';

/** Azimute e elevação (graus), ln da distância, ln da escala, giro (graus), deslocamento (fração da largura). */
export type Ajuste = [number, number, number, number, number, number, number];
export const SEM_AJUSTE: Ajuste = [0, 0, 0, 0, 0, 0, 0];
const PASSO: Ajuste = [7, 5, 0.25, 0.06, 2, 0.04, 0.04];
/** Quanto cada um costuma errar: longe disto o ajuste passa a custar caro. */
const FOLGA: Ajuste = [22, 7, 0.4, 0.09, 3, 0.2, 0.2];

export interface Achada {
  ajuste: Ajuste;
  residuo: number;
}

export interface Firme {
  /** Traçado na foto. */
  linha: readonly V2[];
  /** Candidatos (as quatro rodas): vale o que cai mais perto do traçado. */
  corpos: readonly CorpoVisto[];
}

/** Aplica o ajuste achado sobre a câmera da foto (mesma conta usada por `vistaAjustada` e `criador.comparar`). */
export function cameraFotoAjustada(c: CameraFoto, centro: V3, a: Ajuste): CameraFoto {
  const [az, el, distancia, escala, giro] = a;
  const g = Math.PI / 180;
  const k = Math.exp(distancia);
  const meio: V3 = [centro[0] / 1000, centro[1] / 1000, centro[2] / 1000];
  const eixo = [c.olho[0] - meio[0], c.olho[1] - meio[1]];
  const horizontal = Math.hypot(eixo[0]!, eixo[1]!) || 1;
  const lado: V3 = [-eixo[1]! / horizontal, eixo[0]! / horizontal, 0];
  const orbitar = (p: V3, fator: number): V3 => {
    let v: V3 = [p[0] - meio[0], p[1] - meio[1], p[2] - meio[2]];
    // Elevação em torno do eixo horizontal de lado; azimute em torno da vertical.
    const [cl, sl] = [Math.cos(-el * g), Math.sin(-el * g)];
    const escalar = lado[0] * v[0] + lado[1] * v[1];
    const cruz: V3 = [lado[1] * v[2], -lado[0] * v[2], lado[0] * v[1] - lado[1] * v[0]];
    v = [0, 1, 2].map((d) => v[d]! * cl + cruz[d]! * sl + lado[d]! * escalar * (1 - cl)) as V3;
    const [ca, sa] = [Math.cos(az * g), Math.sin(az * g)];
    return [meio[0] + (v[0] * ca - v[1] * sa) * fator, meio[1] + (v[0] * sa + v[1] * ca) * fator, meio[2] + v[2] * fator];
  };
  const olho = orbitar(c.olho, k);
  const fov = (2 * Math.atan(Math.tan((c.fov * g) / 2) / k / Math.exp(escala))) / g;
  const alvo = orbitar(c.alvo, 1);
  return { olho, alvo, giro: c.giro + giro, fov };
}

export function vistaAjustada(c: CameraFoto, centro: V3, a: Ajuste, largura: number, altura: number): Vista {
  const [, , , , , dx, dy] = a;
  const g = Math.PI / 180;
  const ajustada = cameraFotoAjustada(c, centro, a);
  const { olho, fov } = ajustada;
  const base = vistaDaCamera(ajustada, largura, altura);
  const { frente, direita, cima } = baseDaCamera(ajustada);
  const [ex, ey, ez] = [olho[0] * 1000, olho[1] * 1000, olho[2] * 1000];
  const foco = altura / 2 / Math.tan((fov * g) / 2);
  const [cx, cy] = [largura / 2 + dx * largura, altura / 2 + dy * largura];
  return {
    ...base,
    // O raio de um pixel desfaz o mesmo deslocamento que a projeção aplica: senão o que se decalca sai do lugar.
    raio: ([u, v]) => base.raio([u - dx * largura, v - dy * largura]),
    // Sem alocar vetores: o encaixe projeta milhões de pontos.
    projetar(p) {
      const [x, y, z] = [p[0] - ex, p[1] - ey, p[2] - ez];
      const prof = x * frente[0] + y * frente[1] + z * frente[2];
      return prof < 1 ? null : [cx + (foco * (x * direita[0] + y * direita[1] + z * direita[2])) / prof, cy - (foco * (x * cima[0] + y * cima[1] + z * cima[2])) / prof];
    },
  };
}

/** Malha com os vértices juntados numa grade: para o contorno em poucos pixels não faz diferença, e desenha muito mais rápido. */
function reduzirMalha(c: CorpoVisto, celula: number): CorpoVisto {
  const novo = new Map<string, number>();
  const p: V3[] = [];
  const id = c.malha.p.map((v) => {
    const k = `${Math.round(v[0] / celula)},${Math.round(v[1] / celula)},${Math.round(v[2] / celula)}`;
    let i = novo.get(k);
    if (i === undefined) novo.set(k, (i = p.push(v) - 1));
    return i;
  });
  const t = c.malha.t.flatMap((f): [number, number, number][] => {
    const [a, b, d] = [id[f[0]]!, id[f[1]]!, id[f[2]]!];
    return a === b || b === d || a === d ? [] : [[a, b, d]];
  });
  return { ...c, malha: { p, t } };
}

function caixa2(p: readonly V2[]): { w: number; h: number; meio: V2 } {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of p) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  return { w: x1 - x0, h: y1 - y0, meio: [(x0 + x1) / 2, (y0 + y1) / 2] };
}

/** Média sem o pior quinto. */
function aparada(d: number[]): number {
  d.sort((a, b) => a - b);
  const n = Math.max(1, Math.ceil(d.length * 0.8));
  let soma = 0;
  for (let i = 0; i < n; i++) soma += d[i]!;
  return soma / n;
}

export interface Encaixe {
  vista: Vista;
  ajuste: Ajuste;
  /** Outra câmera quase tão boa e bem diferente: o que muda entre as duas não se afirma. */
  outra?: Vista;
  /** O que sobrou de desencontro do contorno, em fração do tamanho do móvel na foto. */
  residuo: number;
}

export interface EntradaEncaixe {
  camera: CameraFoto;
  centro: V3;
  largura: number;
  altura: number;
  /** Contorno de fora traçado, já denso. */
  silhueta: readonly V2[];
  firmes: readonly Firme[];
  /** Partes traçadas e os corpos delas: o traçado tem de cair na borda deles. */
  partes: readonly Firme[];
  /** Câmera já achada para esta foto: vale de novo enquanto o contorno não piorar (só a forma mudou). */
  inicio?: Achada;
}

/** Semelhança 2D no quadro reduzido: q' = centro + s·(q − centro) + t. */
interface Plana {
  s: number;
  t: V2;
}

const mover = (p: Plana, c: V2, q: V2): V2 => [c[0] + p.s * (q[0] - c[0]) + p.t[0], c[1] + p.s * (q[1] - c[1]) + p.t[1]];

/** Posição em `b` do ponto mais perto de `p`, e a distância. */
function maisPerto(p: V2, b: readonly V2[]): { i: number; d: number } {
  let [i, d] = [0, Infinity];
  for (let k = 0; k < b.length; k++) {
    const x = (p[0] - b[k]![0]) ** 2 + (p[1] - b[k]![1]) ** 2;
    if (x < d) [i, d] = [k, x];
  }
  return { i, d: Math.sqrt(d) };
}

/**
 * Escala e deslocamento que assentam a borda do modelo no contorno traçado, sem o pior quinto dos pares (o defeito não
 * pode puxar o encaixe para si). Do traçado para o modelo: o que o modelo tem a mais não arrasta.
 */
function assentar(borda: readonly V2[], alvo: readonly V2[], centro: V2): Plana {
  let plana: Plana = { s: 1, t: [0, 0] };
  for (let volta = 0; volta < 3; volta++) {
    const postos = borda.map((q) => mover(plana, centro, q));
    const pares = alvo.map((p) => ({ p, ...maisPerto(p, postos) })).sort((x, y) => x.d - y.d);
    const bons = pares.slice(0, Math.ceil(pares.length * 0.8));
    const media = (v: (x: (typeof bons)[number]) => V2, k: 0 | 1): number => bons.reduce((soma, x) => soma + v(x)[k], 0) / bons.length;
    const q = (x: (typeof bons)[number]): V2 => borda[x.i]!;
    const de: V2 = [media(q, 0), media(q, 1)];
    const para: V2 = [media((x) => x.p, 0), media((x) => x.p, 1)];
    let [num, den] = [0, 0];
    for (const x of bons) {
      num += (x.p[0] - para[0]) * (q(x)[0] - de[0]) + (x.p[1] - para[1]) * (q(x)[1] - de[1]);
      den += (q(x)[0] - de[0]) ** 2 + (q(x)[1] - de[1]) ** 2;
    }
    const escala = Math.min(1.15, Math.max(0.87, num / Math.max(1e-9, den)));
    plana = { s: escala, t: [para[0] - centro[0] - escala * (de[0] - centro[0]), para[1] - centro[1] - escala * (de[1] - centro[1])] };
  }
  return plana;
}

interface Prova {
  valor: number;
  /** O ajuste pedido, com escala e deslocamento já resolvidos. */
  ajuste: Ajuste;
  contorno: number;
}

/**
 * Prova um ponto de vista (azimute, elevação, distância, giro): escala e deslocamento saem por conta própria, para a
 * busca não ficar presa trocando um pelo outro.
 */
function medidor(corpos: readonly CorpoVisto[], e: EntradaEncaixe, lado: number, pixels: number, celulas: number): (a: Ajuste) => Prova {
  const inteiros = corpos.filter((c) => !c.friso);
  // Os vivos e frisos traçados entram como estão; o resto vai reduzido.
  const usados = new Set(e.partes.flatMap((p) => p.corpos));
  const linhas = corpos.filter((c) => c.friso && usados.has(c));
  const solidos = [...inteiros.map((c) => reduzirMalha(c, lado / celulas)), ...linhas];
  const indiceDe = new Map<CorpoVisto, number>([...inteiros, ...linhas].map((c, i) => [c, i]));
  const f = Math.min(1, pixels / e.largura);
  const [w, h] = [Math.round(e.largura * f), Math.round(e.altura * f)];
  const meio: V2 = [w / 2, h / 2];
  const reduzir = ([x, y]: V2): V2 => [x * f, y * f];
  const ralo = <T>(l: readonly T[], n: number): T[] => l.filter((_, i) => i % Math.max(1, Math.floor(l.length / n)) === 0);
  const alvo = ralo(e.silhueta, 150).map(reduzir);
  const mapaAlvo = mapaDeDistancias(e.silhueta.map(reduzir), w, h);
  const caixaAlvo = caixa2(alvo);
  const dim = Math.max(caixaAlvo.w, caixaAlvo.h);
  const reduzida = (a: Ajuste): Vista => {
    const v = vistaAjustada(e.camera, e.centro, a, e.largura, e.altura);
    return {
      ...v,
      largura: w,
      altura: h,
      projetar(p) {
        const q = v.projetar(p);
        return q && [q[0] * f, q[1] * f];
      },
      raio: () => v.raio([e.largura / 2, e.altura / 2]),
    };
  };
  const firmes = e.firmes.map((x) => ({ alvo: caixa2(x.linha.map(reduzir)).meio, corpos: x.corpos }));
  const partes = e.partes.map((p) => ({ linha: ralo(p.linha, 30).map(reduzir), ids: new Set(p.corpos.flatMap((c) => indiceDe.get(c) ?? [])) }));
  const vertices = ralo(
    solidos.flatMap((c) => c.malha.p),
    1500,
  );

  return (pedido) => {
    const a = [...pedido] as Ajuste;
    [a[3], a[5], a[6]] = [0, 0, 0];
    // Primeiro pelas caixas (sem desenhar), para o móvel cair no quadro.
    const solta = reduzida(a);
    const m = caixa2(vertices.flatMap((p) => (solta.projetar(p) ? [solta.projetar(p)!] : [])));
    const s0 = Math.min(1.4, Math.max(0.7, Math.sqrt((caixaAlvo.w * caixaAlvo.h) / Math.max(1, m.w * m.h))));
    const compor = (p: Plana): void => {
      a[3] += Math.log(p.s);
      a[5] = p.s * a[5] + p.t[0] / w;
      a[6] = p.s * a[6] + p.t[1] / w;
    };
    compor({ s: s0, t: [caixaAlvo.meio[0] - meio[0] - s0 * (m.meio[0] - meio[0]), caixaAlvo.meio[1] - meio[1] - s0 * (m.meio[1] - meio[1])] });
    const vista = reduzida(a);
    const quadro = rasterizar(solidos, vista);
    const inteira = bordaDaMascara(quadro, () => true);
    if (inteira.length < 8) return { valor: 1, ajuste: a, contorno: 1 };
    const borda = ralo(inteira, 300);
    const resto = assentar(borda, alvo, meio);
    compor(resto);
    const posta = (l: readonly V2[]): V2[] => l.map((q) => mover(resto, meio, q));
    const minha = posta(borda);
    const contorno = (aparada(minha.map((p) => mapaAlvo.em(p))) + aparada(alvo.map((p) => maisPerto(p, minha).d))) / 2 / dim;
    let valor = contorno;
    if (firmes.length) {
      const v = reduzida(a);
      // Um firme traçado errado não pode mandar sozinho.
      const cada = firmes.map((x) =>
        Math.min(
          ...x.corpos.map((c) => {
            const centroDele = caixa2(c.malha.p.flatMap((q) => (v.projetar(q) ? [v.projetar(q)!] : []))).meio;
            return Math.hypot(centroDele[0] - x.alvo[0], centroDele[1] - x.alvo[1]);
          }),
        ),
      );
      valor += (0.7 * cada.reduce((soma, d) => soma + Math.min(d, dim * 0.12), 0)) / cada.length / dim;
    }
    let [soma, n] = [0, 0];
    for (const p of partes) {
      const dela = posta(ralo(bordaDaMascara(quadro, (d) => p.ids.has(d)), 250));
      if (dela.length < 8) continue;
      // Parte com forma errada não pode mandar sozinha.
      soma += Math.min(aparada(p.linha.map((q) => maisPerto(q, dela).d)), dim * 0.08);
      n++;
    }
    if (n) valor += (0.6 * soma) / n / dim;
    return { valor: valor + 0.002 * a.reduce((t, x, i) => t + (x / FOLGA[i]!) ** 2, 0), ajuste: a, contorno };
  };
}

/** Desce um parâmetro de cada vez: azimute, elevação, distância e giro. */
function descer(provar: (a: Ajuste) => Prova, inicio: Ajuste, fatores: readonly number[], voltas: number): Prova {
  let melhor = provar(inicio);
  for (const fator of fatores) {
    for (let volta = 0; volta < voltas; volta++) {
      let mudou = false;
      for (const i of [0, 1, 2, 4]) {
        for (const sinal of [1, -1]) {
          const a = [...melhor.ajuste] as Ajuste;
          a[i] = a[i]! + sinal * fator * PASSO[i]!;
          const p = provar(a);
          if (p.valor < melhor.valor - 1e-5) {
            [melhor, mudou] = [p, true];
            break;
          }
        }
      }
      if (!mudou) break;
    }
  }
  return melhor;
}

/** Azimutes de partida (graus) em volta da câmera marcada. */
const PARTIDAS = [-28, -14, 0, 14, 28];

export function encaixarCamera(corpos: readonly CorpoVisto[], e: EntradaEncaixe): Encaixe {
  const todos = corpos.flatMap((c) => (c.friso ? [] : Object.values(caixaDe(c.malha.p))));
  const { min, max } = caixaDe(todos);
  const lado = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const fino = medidor(corpos, e, lado, 260, 120);
  let achados: Prova[];
  if (e.inicio) {
    const mesma = fino(e.inicio.ajuste);
    achados = [mesma.contorno <= e.inicio.residuo * 1.15 + 0.001 ? mesma : descer(fino, e.inicio.ajuste, [0.25, 0.12], 2)];
  } else {
    const grosso = medidor(corpos, e, lado, 150, 60);
    achados = PARTIDAS.map((az) => descer(grosso, [az, 0, 0, 0, 0, 0, 0], [1, 0.5], 2))
      .sort((a, b) => a.valor - b.valor)
      .slice(0, 2)
      .map((r) => descer(fino, r.ajuste, [0.5, 0.25, 0.12], 2));
  }
  achados.sort((a, b) => a.valor - b.valor);
  const [melhor, segundo] = [achados[0]!, achados[1]];
  const de = (a: Ajuste): Vista => vistaAjustada(e.camera, e.centro, a, e.largura, e.altura);
  const difere = (a: Ajuste, b: Ajuste): boolean => Math.abs(a[0] - b[0]) > 4 || Math.abs(a[1] - b[1]) > 3 || Math.abs(a[2] - b[2]) > 0.15;
  const outra = segundo && segundo.valor < melhor.valor * 1.15 && difere(melhor.ajuste, segundo.ajuste) ? { outra: de(segundo.ajuste) } : {};
  return { vista: de(melhor.ajuste), ajuste: melhor.ajuste, residuo: melhor.contorno, ...outra };
}
