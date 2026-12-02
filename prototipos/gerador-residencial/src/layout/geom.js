// Geometria ortogonal: retângulos {x0,y0,x1,y1}, decomposição de espaço livre, treemap, paredes.

export const TOL = 1e-6;
export const PRECISAO = 1000; // resolução de 1 mm
export const r3 = (v) => Math.round(v * PRECISAO) / PRECISAO;

const GRAUS_VOLTA = 360;
const GRAUS_QUADRANTE = 90;
const AZIMUTE = { N: 0, L: 90, S: 180, O: 270 };
const BUSSOLA = ['N', 'L', 'S', 'O'];

export const largura = (r) => r.x1 - r.x0;
export const altura = (r) => r.y1 - r.y0;
export const area = (r) => largura(r) * altura(r);
export const inter1d = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
export const sobrepoe = (a, b) => inter1d(a.x0, a.x1, b.x0, b.x1) > TOL && inter1d(a.y0, a.y1, b.y0, b.y1) > TOL;
export const areaInterseccao = (a, b) => {
  const w = inter1d(a.x0, a.x1, b.x0, b.x1);
  const h = inter1d(a.y0, a.y1, b.y0, b.y1);
  return w > 0 && h > 0 ? w * h : 0;
};
export function uniao(rs) {
  return {
    x0: Math.min(...rs.map((r) => r.x0)), y0: Math.min(...rs.map((r) => r.y0)),
    x1: Math.max(...rs.map((r) => r.x1)), y1: Math.max(...rs.map((r) => r.y1)),
  };
}
export function expandir(r, d) {
  return { x0: r.x0 - d, y0: r.y0 - d, x1: r.x1 + d, y1: r.y1 + d };
}

/** Face da bússola (N/L/S/O) de uma face do plano, dado o norte verdadeiro (graus, horário a partir de +y). */
export function faceBussola(facePlano, norteGraus) {
  const b = (((AZIMUTE[facePlano] - norteGraus) % GRAUS_VOLTA) + GRAUS_VOLTA) % GRAUS_VOLTA;
  return BUSSOLA[Math.round(b / GRAUS_QUADRANTE) % BUSSOLA.length];
}

// ---------------------------------------------------------------- espaço livre

function unicos(v) {
  return [...new Set(v.map(r3))].sort((a, b) => a - b);
}

function decomporLinhas(a, obst) {
  const xs = unicos([a.x0, a.x1, ...obst.flatMap((o) => [o.x0, o.x1])].filter((v) => v >= a.x0 - TOL && v <= a.x1 + TOL));
  const ys = unicos([a.y0, a.y1, ...obst.flatMap((o) => [o.y0, o.y1])].filter((v) => v >= a.y0 - TOL && v <= a.y1 + TOL));
  const livre = (i, j) => {
    const cx = (xs[i] + xs[i + 1]) / 2;
    const cy = (ys[j] + ys[j + 1]) / 2;
    return !obst.some((o) => cx > o.x0 && cx < o.x1 && cy > o.y0 && cy < o.y1);
  };
  const saida = [];
  let abertos = [];
  for (let j = 0; j < ys.length - 1; j++) {
    const novos = [];
    let i = 0;
    while (i < xs.length - 1) {
      if (!livre(i, j)) { i++; continue; }
      const i0 = i;
      while (i < xs.length - 1 && livre(i, j)) i++;
      const ex = abertos.find((o) => o.i0 === i0 && o.i1 === i);
      if (ex) { ex.j1 = j + 1; novos.push(ex); } else {
        const nv = { i0, i1: i, j0: j, j1: j + 1 };
        saida.push(nv); novos.push(nv);
      }
    }
    abertos = novos;
  }
  return saida.map((o) => ({ x0: xs[o.i0], x1: xs[o.i1], y0: ys[o.j0], y1: ys[o.j1] }));
}

const transp = (r) => ({ x0: r.y0, x1: r.y1, y0: r.x0, y1: r.x1 });

/** Retângulos que cobrem `a` menos os obstáculos; varredura por linhas ou por colunas. */
export function decompor(a, obstaculos, porLinhas) {
  if (porLinhas) return decomporLinhas(a, obstaculos);
  return decomporLinhas(transp(a), obstaculos.map(transp)).map(transp);
}

// ---------------------------------------------------------------- treemap

/**
 * Divisão recursiva (guilhotina) de `r` entre `itens` ({id, peso}) mantendo a ordem dada.
 * @returns {Array<{id,x0,y0,x1,y1}>}
 */
export function fatiar(rng, itens, r, { probCorteLongo, forcaBalanceamento }) {
  if (itens.length === 1) return [{ id: itens[0].id, ...r }];
  const total = itens.reduce((s, i) => s + i.peso, 0);
  const acum = [];
  let s = 0;
  for (const it of itens) { s += it.peso; acum.push(s); }
  // sorteio do ponto de corte, favorecendo equilíbrio de peso
  const pesos = [];
  for (let k = 1; k < itens.length; k++) pesos.push(Math.max(0, 1 - Math.abs(acum[k - 1] - total / 2) / total) ** forcaBalanceamento);
  const soma = pesos.reduce((a, b) => a + b, 0);
  let sorteio = rng() * soma;
  let corte = 1;
  for (let k = 0; k < pesos.length; k++) { sorteio -= pesos[k]; if (sorteio <= 0) { corte = k + 1; break; } corte = k + 1; }
  const frac = acum[corte - 1] / total;
  const w = largura(r);
  const h = altura(r);
  let vertical = w >= h;
  if (rng() > probCorteLongo) vertical = !vertical;
  let r1;
  let r2;
  if (vertical) {
    const xm = r3(r.x0 + w * frac);
    r1 = { ...r, x1: xm }; r2 = { ...r, x0: xm };
  } else {
    const ym = r3(r.y0 + h * frac);
    r1 = { ...r, y1: ym }; r2 = { ...r, y0: ym };
  }
  return [...fatiar(rng, itens.slice(0, corte), r1, { probCorteLongo, forcaBalanceamento }),
    ...fatiar(rng, itens.slice(corte), r2, { probCorteLongo, forcaBalanceamento })];
}

// ---------------------------------------------------------------- paredes

/**
 * Deriva paredes (eixo) a partir das células (retângulos de eixo a eixo) de um pavimento.
 * Segmento com célula dos dois lados = interna; de um lado só = externa.
 */
export function derivarParedes(celulas, { pav, te, ti, norte }) {
  const horiz = new Map();
  const vert = new Map();
  const add = (m, k, lado, a, b) => {
    const key = r3(k);
    if (!m.has(key)) m.set(key, { a: [], b: [] });
    m.get(key)[lado].push([a, b]);
  };
  for (const c of celulas) {
    add(horiz, c.y0, 'a', c.x0, c.x1); // célula acima da linha
    add(horiz, c.y1, 'b', c.x0, c.x1); // célula abaixo da linha
    add(vert, c.x0, 'a', c.y0, c.y1); // célula à direita da linha
    add(vert, c.x1, 'b', c.y0, c.y1); // célula à esquerda da linha
  }
  const paredes = [];
  let ne = 0;
  let ni = 0;
  const emitir = (m, horizontal) => {
    for (const [k, { a, b }] of [...m.entries()].sort((p, q) => p[0] - q[0])) {
      const pts = unicos([...a.flat(), ...b.flat()]);
      const cobre = (lista, p, q) => lista.some((iv) => iv[0] <= p + TOL && iv[1] >= q - TOL);
      let atual = null;
      const fecha = () => {
        if (!atual) return;
        const interna = atual.cls === 'i';
        const id = interna ? `p${pav}_i${++ni}` : `p${pav}_e${++ne}`;
        const A = horizontal ? [atual.p, k] : [k, atual.p];
        const B = horizontal ? [atual.q, k] : [k, atual.q];
        const w = { id, pavimento: pav, a: A, b: B, papel: interna ? 'interna' : 'externa', espessura: interna ? ti : te };
        if (!interna) w.orientacao = faceBussola(atual.cls, norte);
        paredes.push(w);
        atual = null;
      };
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i];
        const q = pts[i + 1];
        const ca = cobre(a, p, q);
        const cb = cobre(b, p, q);
        let cls = null;
        if (ca && cb) cls = 'i';
        else if (ca) cls = horizontal ? 'S' : 'O';
        else if (cb) cls = horizontal ? 'N' : 'L';
        if (!cls) { fecha(); continue; }
        if (atual && atual.cls === cls && Math.abs(atual.q - p) < TOL) atual.q = q;
        else { fecha(); atual = { cls, p, q }; }
      }
      fecha();
    }
  };
  emitir(horiz, true);
  emitir(vert, false);
  return paredes;
}
