// Grafo de circulação: cômodos (e 'externo') como nós; portas e escadas como arestas.
import { TIPOS_PORTA, TIPO_ESCADA, TOL } from './util.js';
import { comodosDaPorta } from './contexto.js';
import { retContem } from './geom.js';

export const EXTERNO = 'externo';

/** Retângulo da projeção em planta de uma escada (x,y = canto sudoeste). */
export function pegadaDaEscada(e) {
  const alongX = e.direcao === 'L' || e.direcao === 'O';
  const dx = alongX ? e.comprimento : e.largura;
  const dy = alongX ? e.largura : e.comprimento;
  return { x0: e.x, y0: e.y, x1: e.x + dx, y1: e.y + dy };
}

/** Cômodo `escada` do pavimento que contém a projeção da escada (ou null). */
export function vazioDaEscada(ctx, e, pavimento) {
  const pegada = pegadaDaEscada(e);
  return ctx.comodos.find((c) => c.pavimento === pavimento && c.tipo === TIPO_ESCADA && retContem(c.ret, pegada, TOL)) ?? null;
}

const dist = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy);

/** Constrói o grafo. `invalidas` lista portas cuja `liga` cita cômodo inexistente. */
export function construirGrafo(ctx) {
  const nos = [EXTERNO, ...ctx.comodos.map((c) => c.id)];
  const adj = new Map(nos.map((n) => [n, []]));
  const invalidas = [];
  const entradas = [];
  const ligar = (a, b, peso, via) => {
    adj.get(a).push({ para: b, peso, via });
    adj.get(b).push({ para: a, peso, via });
  };
  for (const ab of ctx.aberturas) {
    if (!TIPOS_PORTA.includes(ab.tipo)) continue;
    const [a, b] = comodosDaPorta(ctx, ab);
    if (!adj.has(a) || !adj.has(b)) {
      invalidas.push(ab);
      continue;
    }
    if (ab.tipo === 'porta_entrada') {
      for (const id of [a, b]) if (id !== EXTERNO) entradas.push(id);
    }
    if (a === EXTERNO && b === EXTERNO) continue;
    const ca = ctx.comodoPorId.get(a);
    const cb = ctx.comodoPorId.get(b);
    // Passagem para o exterior só serve de caminho interno quando for a porta de entrada.
    if (a === EXTERNO || b === EXTERNO) {
      if (ab.tipo === 'porta_entrada') ligar(a, b, 0, ab.id);
      continue;
    }
    ligar(a, b, dist(ca, cb), ab.id);
  }
  for (const e of ctx.layout.escadas) {
    const de = vazioDaEscada(ctx, e, e.de);
    const para = vazioDaEscada(ctx, e, e.para);
    if (de && para) ligar(de.id, para.id, dist(de, para) + e.comprimento, e.id);
  }
  return { nos, adj, invalidas, entradas: [...new Set(entradas)] };
}

/** Nós alcançáveis a partir de `inicios`. */
export function alcancaveis(grafo, inicios) {
  const visto = new Set(inicios);
  const fila = [...inicios];
  while (fila.length) {
    const n = fila.shift();
    for (const { para } of grafo.adj.get(n) ?? []) {
      if (!visto.has(para)) {
        visto.add(para);
        fila.push(para);
      }
    }
  }
  return visto;
}

/** Caminho mais curto (Dijkstra, distância entre centros dos cômodos). { caminho, distancia } ou null. */
export function caminhoMaisCurto(grafo, origem, destino) {
  if (!grafo.adj.has(origem) || !grafo.adj.has(destino)) return null;
  const d = new Map(grafo.nos.map((n) => [n, Infinity]));
  const anterior = new Map();
  const feito = new Set();
  d.set(origem, 0);
  for (;;) {
    let atual = null;
    for (const n of grafo.nos) {
      if (!feito.has(n) && d.get(n) < Infinity && (atual === null || d.get(n) < d.get(atual) - TOL)) atual = n;
    }
    if (atual === null || atual === destino) break;
    feito.add(atual);
    for (const { para, peso } of grafo.adj.get(atual)) {
      const nd = d.get(atual) + peso;
      if (nd < d.get(para) - TOL) {
        d.set(para, nd);
        anterior.set(para, atual);
      }
    }
  }
  if (d.get(destino) === Infinity) return null;
  const caminho = [destino];
  while (caminho[0] !== origem) caminho.unshift(anterior.get(caminho[0]));
  return { caminho, distancia: d.get(destino) };
}

/** Existe porta ligando diretamente a e b? Devolve a abertura ou null. */
export function portaEntre(ctx, a, b) {
  for (const ab of ctx.aberturas) {
    if (!ab.ehPorta) continue;
    const [x, y] = comodosDaPorta(ctx, ab);
    if ((x === a && y === b) || (x === b && y === a)) return ab;
  }
  return null;
}
