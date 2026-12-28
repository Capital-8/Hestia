/**
 * Formas que a IA escreve em números (mm) traduzidas para as `FormaCorpo` que o criador já tem: caixa, cilindro,
 * contorno extrudado, torneado, barra (reta ou curva), casca por grade de pontos e malha de polígonos.
 */

import { ActionError, type JsonValue } from '@hestia/action-api';
import type { FormaCorpo, Laco, Perfil, Ponto3 } from '@hestia/model';
import { numero, numeroOpcional, objeto, type JsonObject } from '../content/common.ts';

export type Vec = [number, number, number];

export interface FormaMontada {
  forma: FormaCorpo;
  /** Rotação em graus do quadro do corpo, pedida pelo eixo da forma. */
  rotacao?: Vec;
  /** Origem (mm) quando a chamada não dá `posicao`: os pontos da forma já estão nas coordenadas do móvel. */
  origem?: Vec;
  /** Verdadeiro quando a forma não tem lugar próprio e exige `posicao` ou `encaixe`. */
  exigePosicao?: boolean;
}

const t = (n: number): string => String(Math.round(n * 1000) / 1000);
const erro = (mensagem: string): never => {
  throw new ActionError('invalid_params', mensagem);
};

function listaDePontos(valor: JsonValue | undefined, campo: string, dim: number, minimo: number): number[][] {
  if (!Array.isArray(valor) || valor.length < minimo) return erro(`"${campo}" precisa de ao menos ${minimo} pontos`);
  return valor.map((p, i) => {
    if (!Array.isArray(p) || p.length < dim || !p.slice(0, dim).every((n) => typeof n === 'number' && Number.isFinite(n))) {
      return erro(`"${campo}[${i}]" precisa ter ${dim} números em mm`);
    }
    return p as number[];
  });
}

/** Curva suave (spline) pelos pontos; um ponto com o número extra 1 no fim fica como canto vivo. */
export function suavizar(pontos: number[][], fechado: boolean, passos: number, dim: number): number[][] {
  const n = pontos.length;
  const vivo = (i: number): boolean => (pontos[i]!.length > dim && pontos[i]![dim] === 1) || (!fechado && (i <= 0 || i >= n - 1));
  const em = (i: number): number[] => pontos[fechado ? (i + n) % n : Math.min(n - 1, Math.max(0, i))]!;
  const saida: number[][] = [];
  const ultimo = fechado ? n : n - 1;
  for (let i = 0; i < ultimo; i++) {
    const [p0, p1, p2, p3] = [em(i - 1), em(i), em(i + 1), em(i + 2)];
    const j = (i + 1) % n;
    for (let k = 0; k < passos; k++) {
      const s = k / passos;
      saida.push(Array.from({ length: dim }, (_, d) => {
        const m1 = vivo(i) ? p2[d]! - p1[d]! : (p2[d]! - p0[d]!) / 2;
        const m2 = vivo(j) ? p2[d]! - p1[d]! : (p3[d]! - p1[d]!) / 2;
        const s2 = s * s;
        const s3 = s2 * s;
        return (2 * s3 - 3 * s2 + 1) * p1[d]! + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * p2[d]! + (s3 - s2) * m2;
      }));
      // Trecho reto entre dois cantos vivos: um ponto basta.
      if (vivo(i) && vivo(j)) break;
    }
  }
  if (!fechado) saida.push(pontos[n - 1]!.slice(0, dim));
  return saida;
}

const EIXO_ROTACAO: Record<string, Vec> = { z: [0, 0, 0], x: [90, 0, 90], y: [90, 0, 0] };

function eixoDe(valor: JsonValue | undefined, padrao: 'x' | 'y' | 'z'): 'x' | 'y' | 'z' {
  if (valor === undefined) return padrao;
  return valor === 'x' || valor === 'y' || valor === 'z' ? valor : erro('"eixo" deve ser "x", "y" ou "z"');
}

function poligono(pontos: number[][], raio?: number): Perfil {
  return { tipo: 'poligono', pontos: pontos.map((p) => [t(p[0]!), t(p[1]!)]), ...(raio ? { raioCanto: t(raio) } : {}) };
}

function circulo(diametro: number, segmentos: number): Perfil {
  return { tipo: 'circulo', diametro: t(diametro), segmentos: t(segmentos) };
}

const boleado = (b: number | undefined): { arredondarArestas?: string } => (b ? { arredondarArestas: t(b) } : {});

function secaoDe(valor: JsonValue | undefined, campo: string): Perfil {
  if (typeof valor === 'number') return circulo(valor, 32);
  if (valor !== null && typeof valor === 'object' && !Array.isArray(valor)) return comoTexto(valor) as unknown as Perfil;
  const [l, a] = listaDePontos([valor ?? null], campo, 2, 1)[0]! as [number, number];
  const raio = (valor as number[])[2];
  return { tipo: 'retangulo', largura: t(l), altura: t(a), ...(raio ? { raioCanto: t(Math.min(raio, l / 2 - 0.1, a / 2 - 0.1)) } : {}) };
}

function caixa(o: JsonObject): FormaMontada {
  const [x, y, z] = listaDePontos([o.tamanho ?? null], 'forma.tamanho', 3, 1)[0]! as Vec;
  const raio = numeroOpcional(o.raio, 'forma.raio');
  return {
    forma: {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: t(x), altura: t(y), ...(raio ? { raioCanto: t(raio) } : {}) },
      comprimento: t(z),
      ...boleado(numeroOpcional(o.boleado, 'forma.boleado')),
    },
    exigePosicao: true,
  };
}

function cilindro(o: JsonObject): FormaMontada {
  const eixo = eixoDe(o.eixo, 'z');
  return {
    forma: {
      tipo: 'extrusao',
      perfil: circulo(numero(o.diametro, 'forma.diametro'), numeroOpcional(o.segmentos, 'forma.segmentos') ?? 48),
      comprimento: t(numero(o.altura, 'forma.altura')),
      ...boleado(numeroOpcional(o.boleado, 'forma.boleado')),
    },
    rotacao: EIXO_ROTACAO[eixo]!,
    exigePosicao: true,
  };
}

function contorno(o: JsonObject): FormaMontada {
  const eixo = eixoDe(o.eixo, 'z');
  let pontos = listaDePontos(o.pontos, 'forma.pontos', 2, 3);
  const comFuros = o.furos !== undefined;
  if (comFuros && !Array.isArray(o.furos)) erro('"forma.furos" deve ser uma lista de contornos {tipo:"circulo"|"retangulo"|"pontos"}');
  if (comFuros && o.raioCanto !== undefined) erro('com "furos", "raioCanto" não vale: use "suave": true (com 1 nos pontos que ficam em quina) ou "raio" nos furos retangulares');
  // Com furos o perfil é o contorno livre do criador, que faz a própria curva; sem furos, o polígono de sempre.
  const vivos = pontos.flatMap((p, i) => (p[2] === 1 ? [i] : []));
  if (!comFuros && o.suave === true) pontos = suavizar(pontos, true, numeroOpcional(o.passos, 'forma.passos') ?? 8, 2);
  if (pontos.length > 256) erro(`o contorno ficou com ${pontos.length} pontos (máximo 256): use menos pontos ou "passos" menor`);
  const comprimento = numero(o.comprimento, 'forma.comprimento');
  const inicio = numeroOpcional(o.inicio, 'forma.inicio') ?? 0;
  const origem: Vec = eixo === 'x' ? [inicio, 0, 0] : eixo === 'y' ? [0, inicio + comprimento, 0] : [0, 0, inicio];
  return {
    forma: {
      tipo: 'extrusao',
      perfil: comFuros
        ? {
            tipo: 'contorno',
            externo: { tipo: 'pontos', pontos: pontos.map((p): [string, string] => [t(p[0]!), t(p[1]!)]), curva: o.suave === true, cantos: vivos },
            furos: comoTexto(o.furos!) as unknown as Laco[],
          }
        : poligono(pontos, numeroOpcional(o.raioCanto, 'forma.raioCanto')),
      comprimento: t(comprimento),
      ...boleado(numeroOpcional(o.boleado, 'forma.boleado')),
    },
    rotacao: EIXO_ROTACAO[eixo]!,
    origem,
  };
}

function torneado(o: JsonObject): FormaMontada {
  let pontos = listaDePontos(o.pontos, 'forma.pontos', 2, 2);
  if (o.suave === true) pontos = suavizar(pontos, false, numeroOpcional(o.passos, 'forma.passos') ?? 6, 2);
  pontos = pontos.map((p) => [Math.max(0, p[0]!), p[1]!]);
  // Anel (perfil que volta ao primeiro ponto, ou "fechado"): gira como está. Aberto: fecha no eixo nas pontas que não encostam nele.
  const primeiro = pontos[0]!;
  const ultimo = pontos[pontos.length - 1]!;
  const repetido = pontos.length > 3 && Math.hypot(ultimo[0]! - primeiro[0]!, ultimo[1]! - primeiro[1]!) < 0.5;
  const fechado = repetido || o.fechado === true
    ? pontos.slice(0, repetido ? -1 : undefined)
    : [...(primeiro[0]! > 0 ? [[0, primeiro[1]!]] : []), ...pontos, ...(ultimo[0]! > 0 ? [[0, ultimo[1]!]] : [])];
  if (fechado.length > 256) erro('o perfil torneado passou de 256 pontos: use menos pontos ou "passos" menor');
  return {
    forma: { tipo: 'revolucao', perfil: poligono(fechado), angulo: '360', segmentos: t(numeroOpcional(o.segmentos, 'forma.segmentos') ?? 48) },
    rotacao: EIXO_ROTACAO[eixoDe(o.eixo, 'z')]!,
    exigePosicao: true,
  };
}

function barra(o: JsonObject): FormaMontada {
  const fechado = o.fechado === true;
  let pontos = listaDePontos(o.pontos, 'forma.pontos', 3, fechado ? 3 : 2);
  // Percurso fechado (friso em volta): a curva suave é a do próprio criador, que emenda as pontas.
  if (o.suave === true && !fechado) pontos = suavizar(pontos, false, numeroOpcional(o.passos, 'forma.passos') ?? 8, 3);
  if (pontos.length > 64) erro(`a barra ficou com ${pontos.length} pontos (máximo 64): use menos pontos ou "passos" menor`);
  const raios = Array.isArray(o.raios) ? o.raios.map((r, i) => t(numero(r, `forma.raios[${i}]`))) : undefined;
  const caminho = {
    pontos: pontos.map((p): Ponto3 => [t(p[0]!), t(p[1]!), t(p[2]!)]),
    ...(raios ? { raios } : {}),
    ...(fechado ? { fechado, ...(o.suave === true ? { suave: true } : {}) } : {}),
  };
  const secao = o.diametro ?? o.secao;
  if (secao === undefined) erro('a barra precisa de "diametro" (redonda) ou "secao": [largura, altura, raio] ou um perfil {tipo,...}');
  const perfil = secaoDe(secao, 'forma.secao');
  const fim = o.diametroFim ?? o.secaoFim;
  return {
    forma: fim === undefined ? { tipo: 'varredura', perfil, caminho } : { tipo: 'varreduraMesclada', perfilA: perfil, perfilB: secaoDe(fim, 'forma.secaoFim'), caminho },
    origem: [0, 0, 0],
  };
}

/** Malha editável a partir de vértices em mm (coordenadas do móvel): normaliza pela caixa e guarda as medidas. */
export function poligonos(vertices: number[][], faces: number[][], vincos: Record<string, number> | undefined, subdivisao: number | undefined): FormaMontada {
  const min = [0, 1, 2].map((d) => Math.min(...vertices.map((v) => v[d]!))) as Vec;
  const max = [0, 1, 2].map((d) => Math.max(...vertices.map((v) => v[d]!))) as Vec;
  const dim = [0, 1, 2].map((d) => Math.max(1, max[d]! - min[d]!)) as Vec;
  return {
    forma: {
      tipo: 'malhaEditavel',
      largura: t(dim[0]),
      profundidade: t(dim[1]),
      altura: t(dim[2]),
      vertices: vertices.flatMap((v) => [0, 1, 2].map((d) => Math.round(((v[d]! - min[d]!) / dim[d]!) * 1e6) / 1e6)),
      faces,
      ...(vincos ? { vincos } : {}),
      ...(subdivisao ? { subdivisao } : {}),
    },
    origem: min,
  };
}

/** Casca com espessura a partir de uma grade de pontos (linhas × colunas): encostos, conchas, tampos moldados. */
function casca(o: JsonObject): FormaMontada {
  if (!Array.isArray(o.grade) || o.grade.length < 2) erro('"forma.grade" precisa de ao menos 2 linhas de pontos');
  const linhas = (o.grade as JsonValue[]).map((l, i) => listaDePontos(l, `forma.grade[${i}]`, 3, 2));
  const C = linhas[0]!.length;
  if (linhas.some((l) => l.length !== C)) erro('todas as linhas da grade precisam do mesmo número de pontos');
  const L = linhas.length;
  const e = numero(o.espessura, 'forma.espessura');
  const sinal = o.inverter === true ? -1 : 1;
  const p = (i: number, j: number): number[] => linhas[Math.min(L - 1, Math.max(0, i))]![Math.min(C - 1, Math.max(0, j))]!;
  const frente: number[][] = [];
  const verso: number[][] = [];
  for (let i = 0; i < L; i++) {
    for (let j = 0; j < C; j++) {
      const du = [0, 1, 2].map((d) => p(i, j + 1)[d]! - p(i, j - 1)[d]!);
      const dv = [0, 1, 2].map((d) => p(i + 1, j)[d]! - p(i - 1, j)[d]!);
      const n = [du[1]! * dv[2]! - du[2]! * dv[1]!, du[2]! * dv[0]! - du[0]! * dv[2]!, du[0]! * dv[1]! - du[1]! * dv[0]!];
      const m = Math.hypot(...n) || 1;
      frente.push(p(i, j).slice(0, 3));
      verso.push([0, 1, 2].map((d) => p(i, j)[d]! - (sinal * e * n[d]!) / m));
    }
  }
  const base = frente.length;
  const faces: number[][] = [];
  const id = (i: number, j: number): number => i * C + j;
  const virar = (f: number[]): number[] => (sinal < 0 ? [...f].reverse() : f);
  for (let i = 0; i + 1 < L; i++) {
    for (let j = 0; j + 1 < C; j++) {
      const q = [id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i + 1, j)];
      faces.push(virar(q), virar(q.map((v) => v + base).reverse()));
    }
  }
  const borda: number[] = [];
  for (let j = 0; j < C; j++) borda.push(id(0, j));
  for (let i = 1; i < L; i++) borda.push(id(i, C - 1));
  for (let j = C - 2; j >= 0; j--) borda.push(id(L - 1, j));
  for (let i = L - 2; i >= 1; i--) borda.push(id(i, 0));
  borda.forEach((a, k) => {
    const b = borda[(k + 1) % borda.length]!;
    faces.push(virar([b, a, a + base, b + base]));
  });
  // Grade 2x2 não tem curvatura a alisar: subdividir arredondava as quatro bordas e a placa virava uma bolha.
  return poligonos([...frente, ...verso], faces, undefined, numeroOpcional(o.subdivisao, 'forma.subdivisao') ?? (L === 2 && C === 2 ? 0 : 2));
}

function malha(o: JsonObject): FormaMontada {
  const vertices = listaDePontos(o.vertices, 'forma.vertices', 3, 4);
  if (!Array.isArray(o.faces) || !o.faces.every((f) => Array.isArray(f) && f.every((i) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < vertices.length))) {
    erro('"forma.faces" deve listar índices de vértice válidos, anti-horário visto de fora');
  }
  return poligonos(vertices, o.faces as number[][], o.vincos as Record<string, number> | undefined, numeroOpcional(o.subdivisao, 'forma.subdivisao'));
}

/**
 * Caixa macia: gaiola com um anel de apoio a `raio` mm de cada aresta, alisada por subdivisão. Sai com cantos redondos
 * de sombra contínua e, com `abaulamento`, o topo levemente cheio (braços, almofadas, carcaças moldadas).
 */
function macia(o: JsonObject): FormaMontada {
  const [l, p, a] = listaDePontos([o.tamanho ?? null], 'forma.tamanho', 3, 1)[0]! as Vec;
  const raio = numeroOpcional(o.raio, 'forma.raio') ?? Math.min(l, p, a) * 0.2;
  const bojo = numeroOpcional(o.abaulamento, 'forma.abaulamento') ?? 0;
  const eixo = (m: number): number[] => {
    const r = Math.min(raio, m * 0.3);
    return [0, r, m / 2, m - r, m];
  };
  const [xs, ys, zs] = [eixo(l), eixo(p), eixo(a)];
  const vertices: number[][] = [];
  const ids = new Map<string, number>();
  const v = (i: number, j: number, k: number): number => {
    const chave = `${i},${j},${k}`;
    let n = ids.get(chave);
    if (n === undefined) {
      ids.set(chave, (n = vertices.length));
      const cheio = k === 4 && i > 0 && i < 4 && j > 0 && j < 4 ? (i === 2 ? bojo : bojo * 0.5) : 0;
      vertices.push([xs[i]!, ys[j]!, zs[k]! + cheio]);
    }
    return n;
  };
  const faces: number[][] = [];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      faces.push([v(i, j, 0), v(i, j + 1, 0), v(i + 1, j + 1, 0), v(i + 1, j, 0)]);
      faces.push([v(i, j, 4), v(i + 1, j, 4), v(i + 1, j + 1, 4), v(i, j + 1, 4)]);
      faces.push([v(i, 0, j), v(i + 1, 0, j), v(i + 1, 0, j + 1), v(i, 0, j + 1)]);
      faces.push([v(i, 4, j), v(i, 4, j + 1), v(i + 1, 4, j + 1), v(i + 1, 4, j)]);
      faces.push([v(0, i, j), v(0, i, j + 1), v(0, i + 1, j + 1), v(0, i + 1, j)]);
      faces.push([v(4, i, j), v(4, i + 1, j), v(4, i + 1, j + 1), v(4, i, j + 1)]);
    }
  }
  return { ...poligonos(vertices, faces, undefined, numeroOpcional(o.subdivisao, 'forma.subdivisao') ?? 3), exigePosicao: true, origem: [0, 0, 0] };
}

/** Seções ligadas ao longo de um eixo (ou de um caminho, em coordenadas do móvel). */
function secoes(o: JsonObject): FormaMontada {
  const { eixo, ...resto } = o;
  if (!Array.isArray(o.secoes) || o.secoes.length < 2) erro('"forma.secoes" precisa de 2 a 24 itens {perfil:{tipo,...}, posicao: mm}');
  (o.secoes as JsonValue[]).forEach((s, i) => {
    const item = objeto(s, `forma.secoes[${i}]`);
    if (item.perfil === undefined || item.posicao === undefined) erro(`"forma.secoes[${i}]" precisa de "perfil" {tipo,...} e "posicao" (mm)`);
  });
  const forma = comoTexto(resto) as unknown as FormaCorpo;
  if (o.caminho !== undefined) return { forma, origem: [0, 0, 0] };
  return { forma, rotacao: EIXO_ROTACAO[eixoDe(eixo, 'z')]!, exigePosicao: true };
}

/** Placa com aberturas repetidas; `eixo` é a direção da espessura. */
function grelha(o: JsonObject): FormaMontada {
  const { eixo, ...resto } = o;
  const faltam = ['contorno', 'espessura', 'margem', 'padrao', 'passo', 'abertura'].filter((k) => o[k] === undefined);
  if (faltam.length > 0) erro(`a grelha precisa de: ${faltam.join(', ')} (padrao: rasgos, aletas, furos ou furosAlongados)`);
  return { forma: comoTexto(resto) as unknown as FormaCorpo, rotacao: EIXO_ROTACAO[eixoDe(eixo, 'z')]!, exigePosicao: true };
}

const MONTADORES: Record<string, (o: JsonObject) => FormaMontada> = { macia, caixa, cilindro, contorno, torneado, barra, casca, secoes, grelha, poligonos: malha };

/** Traduz `forma`; um tipo que já é do criador passa direto (números viram texto). */
export function montarForma(valor: JsonValue | undefined): FormaMontada {
  const o = objeto(valor, 'forma');
  const montar = MONTADORES[String(o.tipo)];
  if (montar) return montar(o);
  const nativas = ['extrusao', 'revolucao', 'varredura', 'varreduraMesclada', 'transicao', 'malhaEditavel', 'malha'];
  if (!nativas.includes(String(o.tipo))) erro(`forma desconhecida: "${String(o.tipo)}". Use ${[...Object.keys(MONTADORES), ...nativas].join(', ')}.`);
  return { forma: comoTexto(o) as unknown as FormaCorpo, origem: [0, 0, 0] };
}

// `posicoes` é lista de vértices na malha importada; `posicao` (das seções) é medida e vira texto.
const NUMERICOS = new Set(['vertices', 'faces', 'vincos', 'subdivisao', 'posicoes', 'normais', 'indices', 'dimensaoBase', 'ancoras', 'divisoes', 'cantos']);

/** Medidas do contrato da família são texto (fórmulas): converte os números de um objeto, menos os dados de malha. */
export function comoTexto(v: JsonValue, chave = ''): JsonValue {
  if (NUMERICOS.has(chave) && chave !== 'divisoes') return v;
  if (typeof v === 'number') return t(v);
  if (Array.isArray(v)) return v.map((x) => comoTexto(x));
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, comoTexto(x as JsonValue, k)]));
  return v;
}
