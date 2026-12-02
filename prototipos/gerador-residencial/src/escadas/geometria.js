// Geometria da escada dentro do vazio reservado: retângulos, pegada por direção, vizinhança.
export const TOL = 1e-6;

export const retDoComodo = (c) => ({ x0: c.x, y0: c.y, x1: c.x + c.largura, y1: c.y + c.profundidade });
export const sobrepos = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

/** Eixo de subida: 'x' para L/O, 'y' para N/S. Sentido: +1 para N/L, -1 para S/O. */
export const eixoDe = (d) => (d === 'L' || d === 'O' ? 'x' : 'y');
export const sentidoDe = (d) => (d === 'N' || d === 'L' ? 1 : -1);

/**
 * Pegada (corrida) e patamar dentro do vazio `v`. A escada encosta na borda de PARTIDA do vazio;
 * o que sobra até a borda de chegada é o patamar. Na transversal, encosta na borda de menor coordenada.
 * @returns {{pegada, partida, patamarZona}} retângulos {x0,y0,x1,y1}
 */
export function posicionar(v, direcao, comprimento, largura) {
  const ax = eixoDe(direcao) === 'x';
  const s = sentidoDe(direcao);
  const [a0, a1, c0] = ax ? [v.x0, v.x1, v.y0] : [v.y0, v.y1, v.x0];
  const ini = s > 0 ? a0 : a1 - comprimento;
  const fim = ini + comprimento;
  const mk = (t0, t1, c1, c2) => (ax ? { x0: t0, x1: t1, y0: c1, y1: c2 } : { x0: c1, x1: c2, y0: t0, y1: t1 });
  const pegada = mk(ini, fim, c0, c0 + largura);
  const patamarZona = s > 0 ? mk(fim, a1, ax ? v.y0 : v.x0, ax ? v.y1 : v.x1) : mk(a0, ini, ax ? v.y0 : v.x0, ax ? v.y1 : v.x1);
  return { pegada, patamarZona };
}

/** Lados (N,S,L,O) de um retângulo como segmentos { lado, linha, a, b } (a..b ao longo do lado). */
export function lados(r) {
  return [
    { lado: 'N', linha: r.y1, a: r.x0, b: r.x1 },
    { lado: 'S', linha: r.y0, a: r.x0, b: r.x1 },
    { lado: 'L', linha: r.x1, a: r.y0, b: r.y1 },
    { lado: 'O', linha: r.x0, a: r.y0, b: r.y1 },
  ];
}

/** Retângulo `r` encosta no lado `seg` do retângulo base (folga <= gap) com trecho comum [a,b]? */
function toca(rc, seg, gap, a, b) {
  const horiz = seg.lado === 'N' || seg.lado === 'S';
  const [p0, p1, q0, q1] = horiz ? [rc.y0, rc.y1, rc.x0, rc.x1] : [rc.x0, rc.x1, rc.y0, rc.y1];
  const folga = seg.lado === 'N' || seg.lado === 'L' ? p0 - seg.linha : seg.linha - p1;
  if (folga < -TOL || folga > gap + TOL) return 0;
  return Math.max(0, sobrepos(q0, q1, a, b));
}

/** Cômodos (exceto vazios de escada) colados ao trecho [a,b] do lado `seg`: [{comodo, trecho}]. */
export function vizinhos(comodos, pavimento, seg, a, b, gap) {
  const r = [];
  for (const c of comodos) {
    if (c.pavimento !== pavimento || c.tipo === 'escada') continue;
    const t = toca(retDoComodo(c), seg, gap, a, b);
    if (t > TOL) r.push({ comodo: c, trecho: t });
  }
  return r;
}

/** Comprimento do trecho [a,b] do lado `seg` coberto por parede externa do pavimento. */
export function trechoExterno(paredes, pavimento, seg, a, b, gap) {
  const horiz = seg.lado === 'N' || seg.lado === 'S';
  let total = 0;
  for (const w of paredes) {
    if (w.pavimento !== pavimento || w.papel !== 'externa') continue;
    const wh = Math.abs(w.a[1] - w.b[1]) < TOL;
    if (wh !== horiz) continue;
    const linha = wh ? w.a[1] : w.a[0];
    if (Math.abs(linha - seg.linha) > gap / 2 + w.espessura / 2 + TOL) continue;
    const [q0, q1] = wh ? [Math.min(w.a[0], w.b[0]), Math.max(w.a[0], w.b[0])] : [Math.min(w.a[1], w.b[1]), Math.max(w.a[1], w.b[1])];
    total += Math.max(0, sobrepos(q0, q1, a, b));
  }
  return Math.min(total, b - a);
}
