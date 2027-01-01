// Contas de geometria do modo Avancado: puxar, cortar, ocar, estofar, girar.
// Medidas em mm. Codigo proprio, sem dependencias. Ver CONTRATO.md.
(function (G) {
  'use strict';
  const COS_VIVA = Math.cos(35 * Math.PI / 180); // acima disso a quina fica viva
  const EPS = 1e-4;                              // distancia que conta como "em cima do plano"
  const num = Number.isFinite;
  const lim = (x, a, b) => x < a ? a : x > b ? b : x;
  const vazia = () => ({ pos: new Float32Array(0), nor: new Float32Array(0), arestas: new Float32Array(0) });
  // eixo -> [u, v, w, mao]: onde cada coordenada do plano cai em xyz
  const EIXOS = { x: [1, 2, 0, 1], y: [0, 2, 1, -1], z: [0, 1, 2, 1] };

  // ---------------------------------------------------------------- 2D
  const cruz = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function area(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s / 2; }

  /** tira ponto invalido, repetido ou no meio de uma reta. */
  function limpar(p) {
    let q = [];
    for (const a of Array.isArray(p) ? p : []) if (a && num(+a[0]) && num(+a[1])) { const b = [+a[0], +a[1]]; if (!q.length || dist2(q[q.length - 1], b) > 1e-3) q.push(b); }
    while (q.length > 1 && dist2(q[0], q[q.length - 1]) <= 1e-3) q.pop();
    for (let volta = 0, mudou = true; mudou && volta < 4; volta++) {
      mudou = false; const r = [];
      for (let i = 0; i < q.length; i++) {
        const a = r.length ? r[r.length - 1] : q[q.length - 1], b = q[i], c = q[(i + 1) % q.length];
        if (Math.abs(cruz(a, b, c)) <= 1e-5 * (dist2(a, b) + dist2(b, c))) mudou = true; else r.push(b);
      }
      q = r;
    }
    return q.length < 3 ? [] : q;
  }

  function simples(p) {
    const n = p.length;
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n], x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const c = p[j], d = p[(j + 1) % n];
        if (Math.max(c[0], d[0]) < x0 || Math.min(c[0], d[0]) > x1 || Math.max(c[1], d[1]) < y0 || Math.min(c[1], d[1]) > y1) continue;
        if (cruz(a, b, c) * cruz(a, b, d) <= 0 && cruz(c, d, a) * cruz(c, d, b) <= 0) return false;
      }
    }
    return true;
  }

  function giros(x, y, lacos) { // numero de voltas em torno do ponto
    let w = 0;
    for (const p of lacos) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[j], b = p[i];
      if ((a[1] <= y) !== (b[1] <= y)) { const l = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]); if (a[1] <= y) { if (l > 0) w++; } else if (l < 0) w--; }
    }
    return w;
  }

  /** resolve cruzamentos: devolve lacos simples com o material a esquerda. */
  function resolver(lacos, dentro) {
    const seg = []; for (const p of lacos) for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; if (a[0] !== b[0] || a[1] !== b[1]) seg.push({ a, b, t: [], x0: Math.min(a[0], b[0]) - 1e-6, x1: Math.max(a[0], b[0]) + 1e-6, y0: Math.min(a[1], b[1]) - 1e-6, y1: Math.max(a[1], b[1]) + 1e-6, l: dist2(a, b) }); }
    const toca = (s, p) => { const t = ((p[0] - s.a[0]) * (s.b[0] - s.a[0]) + (p[1] - s.a[1]) * (s.b[1] - s.a[1])) / (s.l * s.l); if (t > 0 && t < 1 && Math.abs(cruz(s.a, s.b, p)) < 1e-5 * s.l) s.t.push([t, p]); };
    for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length; j++) {
      const s = seg[i], r = seg[j]; if (s.x1 < r.x0 || r.x1 < s.x0 || s.y1 < r.y0 || r.y1 < s.y0) continue;
      toca(s, r.a); toca(s, r.b); toca(r, s.a); toca(r, s.b);
      const c1 = cruz(s.a, s.b, r.a), c2 = cruz(s.a, s.b, r.b), c3 = cruz(r.a, r.b, s.a), c4 = cruz(r.a, r.b, s.b);
      if (c1 * c2 < 0 && c3 * c4 < 0) { const t = c3 / (c3 - c4), p = [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t]; s.t.push([t, p]); r.t.push([c1 / (c1 - c2), p]); }
    }
    const ids = new Map(), pts = [], id = (p) => { const k = Math.round(p[0] * 9973.1 + .317) + '_' + Math.round(p[1] * 9973.1 + .317); let i = ids.get(k); if (i === undefined) { i = pts.length; pts.push(p); ids.set(k, i); } return i; };
    const ar = new Map();
    for (const s of seg) { s.t.sort((a, b) => a[0] - b[0]); let u = id(s.a); for (const q of [...s.t.map((e) => e[1]), s.b]) { const v = id(q); if (v !== u) { const k = u < v ? u + '_' + v : v + '_' + u, e = ar.get(k) || { a: Math.min(u, v), b: Math.max(u, v), n: 0 }; e.n += u < v ? 1 : -1; ar.set(k, e); } u = v; } }
    const sai = new Map();
    for (const e of ar.values()) {
      if (!e.n) continue; const a = pts[e.a], b = pts[e.b], l = dist2(a, b), h = Math.min(1e-4, l * 1e-2), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const dir = giros(mx + (b[1] - a[1]) / l * h, my - (b[0] - a[0]) / l * h, lacos), esq = dir + e.n;
      if (dentro(esq) === dentro(dir)) continue;
      const [u, v] = dentro(esq) ? [e.a, e.b] : [e.b, e.a]; if (!sai.has(u)) sai.set(u, []); sai.get(u).push(v);
    }
    const out = [];
    for (const [ini, l0] of sai) while (l0.length) {
      const c = [ini]; let u = ini, v = l0.pop();
      for (let g = 0; g < 20000 && v !== ini; g++) {
        c.push(v); const l = sai.get(v); if (!l || !l.length) { c.length = 0; break; }
        let k = 0; if (l.length > 1) { let m = -9; const a = pts[u], b = pts[v], d0 = Math.atan2(b[1] - a[1], b[0] - a[0]); l.forEach((w, i) => { let g2 = Math.atan2(pts[w][1] - b[1], pts[w][0] - b[0]) - d0; while (g2 <= -Math.PI) g2 += 2 * Math.PI; while (g2 > Math.PI) g2 -= 2 * Math.PI; if (g2 > m) { m = g2; k = i; } }); }
        u = v; v = l.splice(k, 1)[0];
      }
      const p = limpar(c.map((i) => pts[i])); if (p.length && Math.abs(area(p)) > 1e-2) out.push(p);
    }
    return out;
  }

  /** perfil qualquer -> lacos limpos, material a esquerda (fora anti-horario, furo horario). */
  function regiao(perfil) {
    const p = limpar(perfil); if (!p.length) return [];
    if (simples(p)) { const a = area(p); return Math.abs(a) < 1e-2 ? [] : [a > 0 ? p : p.reverse()]; }
    return resolver([p], (w) => w !== 0);
  }

  /** encolhe a regiao d mm para dentro. */
  function encolher(lacos, d) {
    const cru = lacos.map((p) => {
      const n = p.length, q = [];
      for (let i = 0; i < n; i++) {
        const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], l1 = dist2(a, b), l2 = dist2(b, c);
        const n1 = [-(b[1] - a[1]) / l1, (b[0] - a[0]) / l1], n2 = [-(c[1] - b[1]) / l2, (c[0] - b[0]) / l2];
        const cs = n1[0] * n2[0] + n1[1] * n2[1], conv = cruz(a, b, c) > 0, k = d / Math.max(1 + cs, 1e-9), tg = d * Math.sqrt(Math.max(0, (1 - cs) / (1 + cs + 1e-12)));
        if (conv ? tg < .45 * Math.min(l1, l2) : cs > -.6) q.push([b[0] + (n1[0] + n2[0]) * k, b[1] + (n1[1] + n2[1]) * k]);
        else if (conv) q.push([b[0] + n1[0] * d, b[1] + n1[1] * d], [b[0], b[1]], [b[0] + n2[0] * d, b[1] + n2[1] * d]);
        else q.push([b[0] + n1[0] * d, b[1] + n1[1] * d], [b[0] + n2[0] * d, b[1] + n2[1] * d]);
      }
      return q;
    });
    if (cru.length === 1 && simples(cru[0]) && area(cru[0]) > 0) { const q = limpar(cru[0]); return q.length ? [q] : []; }
    return resolver(cru, (w) => w > 0);
  }

  /** triangula um laco (com pontes ja feitas); devolve indices. */
  function orelhas(p) {
    const n = p.length, v = []; for (let i = 0; i < n; i++) v.push(i); const out = [];
    let volta = 0, i = 0;
    while (v.length > 3 && volta < v.length * 2) {
      const m = v.length, ia = v[(i + m - 1) % m], ib = v[i % m], ic = v[(i + 1) % m], a = p[ia], b = p[ib], c = p[ic], s = cruz(a, b, c);
      let ok = s > 1e-12;
      if (ok) for (let k = 0; k < m && ok; k++) { const q = p[v[k]]; if (q === a || q === b || q === c || (q[0] === a[0] && q[1] === a[1]) || (q[0] === b[0] && q[1] === b[1]) || (q[0] === c[0] && q[1] === c[1])) continue; if (cruz(a, b, q) >= 0 && cruz(b, c, q) >= 0 && cruz(c, a, q) >= 0) ok = false; }
      if (!ok && volta >= m && s >= -1e-9) { ok = true; } // ultimo recurso: orelha achatada
      if (ok) { if (s > 1e-12) out.push([ia, ib, ic]); v.splice(i % m, 1); volta = 0; i = (i + 1) % v.length; } else { i = (i + 1) % m; volta++; }
    }
    if (v.length === 3 && cruz(p[v[0]], p[v[1]], p[v[2]]) > 1e-12) out.push(v);
    return out;
  }

  /** junta cada furo ao contorno de fora por uma ponte. */
  function comPontes(fora, furos) {
    let p = fora.slice();
    for (const f of furos.slice().sort((a, b) => Math.max(...b.map((q) => q[0])) - Math.max(...a.map((q) => q[0])))) {
      let melhor = null;
      for (let i = 0; i < f.length; i++) for (let j = 0; j < p.length; j++) {
        const d = dist2(f[i], p[j]); if (melhor && d >= melhor[0]) continue;
        let ok = true; for (const l of [p, ...furos]) for (let k = 0; k < l.length && ok; k++) { const c = l[k], e = l[(k + 1) % l.length]; if (c === f[i] || e === f[i] || c === p[j] || e === p[j]) continue; if (cruz(f[i], p[j], c) * cruz(f[i], p[j], e) < 0 && cruz(c, e, f[i]) * cruz(c, e, p[j]) < 0) ok = false; }
        if (ok) melhor = [d, i, j];
      }
      if (!melhor) continue; const [, i, j] = melhor;
      p = [...p.slice(0, j + 1), ...f.slice(i), ...f.slice(0, i + 1), ...p.slice(j)];
    }
    return p;
  }

  /** parte a regiao em poligonos convexos (triangula e junta o que der). */
  function convexos(lacos) {
    const fora = lacos.filter((p) => area(p) > 0), furos = lacos.filter((p) => area(p) < 0), out = [];
    for (const f of fora) {
      const meus = furos.filter((h) => giros(h[0][0], h[0][1], [f]) !== 0);
      const p = meus.length ? comPontes(f, meus) : f; let conv = !meus.length;
      for (let i = 0; conv && i < p.length; i++) if (cruz(p[i], p[(i + 1) % p.length], p[(i + 2) % p.length]) < 0) conv = false;
      if (conv) { out.push(p); continue; }
      const pc = orelhas(p), dono = new Map(); pc.forEach((t, k) => t.forEach((a, i) => dono.set(a * 65536 + t[(i + 1) % 3], k)));
      for (let k = 0; k < pc.length; k++) { // funde pela diagonal enquanto continuar convexo
        for (let i = 0; pc[k] && i < pc[k].length; i++) {
          const A = pc[k], a = A[i], b = A[(i + 1) % A.length], o = dono.get(b * 65536 + a); if (o === undefined || o === k || !pc[o]) continue;
          const B = pc[o], j = B.indexOf(b); if (j < 0 || B[(j + 1) % B.length] !== a) continue;
          const jun = []; for (let e = 1; e <= A.length; e++) jun.push(A[(i + e) % A.length]); for (let e = 2; e < B.length; e++) jun.push(B[(j + e) % B.length]);
          // jun: b ... a, depois os de B entre a e b
          const m = jun.length, ang = (x) => { const q = p[jun[(x + m - 1) % m]], r = p[jun[x]], s = p[jun[(x + 1) % m]]; return cruz(q, r, s) >= 0; };
          if (!ang(0) || !ang(A.length - 1)) continue;
          B.forEach((x, e) => dono.set(x * 65536 + B[(e + 1) % B.length], k)); dono.delete(a * 65536 + b); dono.delete(b * 65536 + a); pc[o] = null; pc[k] = jun; i = -1;
        }
      }
      for (const c of pc) if (c) out.push(c.map((i) => p[i]));
    }
    return out;
  }

  // ---------------------------------------------------------------- desenho suave
  /** curva pelos pontos [[u,v,s]]: s=1 passa macio, s=0 e quina. */
  function suavizar(pontos, fechado, passos = 8) {
    const p = []; for (const a of Array.isArray(pontos) ? pontos : []) if (a && num(+a[0]) && num(+a[1])) { const b = [+a[0], +a[1], a[2] ? 1 : 0], u = p[p.length - 1]; if (!u || dist2(u, b) > 1e-6) p.push(b); }
    if (fechado) while (p.length > 1 && dist2(p[0], p[p.length - 1]) <= 1e-6) p.pop();
    const n = p.length, ns = Math.round(lim(num(passos) ? passos : 8, 1, 64)); if (n < 3) return p.map((a) => [a[0], a[1]]);
    const voltas = fechado ? n : n - 1, quina = (i) => !p[i][2] || (!fechado && (i === 0 || i === n - 1));
    const L = [], A = []; for (let i = 0; i < voltas; i++) { const a = p[i], b = p[(i + 1) % n]; L.push(dist2(a, b)); A.push(Math.atan2(b[1] - a[1], b[0] - a[0])); }
    const dif = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a <= -Math.PI) a += 2 * Math.PI; return a; };
    const out = [];
    for (let i = 0; i < voltas; i++) {
      const j = (i + 1) % n, a = p[i], b = p[j], qa = quina(i), qb = quina(j); out.push([a[0], a[1]]); if (qa && qb) continue;
      // tangente em cada ponta: divide a virada entre os dois trechos (o muito mais comprido vira menos);
      // na quina espelha a outra ponta, que da um arco
      const la = qa ? L[i] : L[(i + voltas - 1) % voltas], lb = qb ? L[i] : L[j % voltas], teto = Math.PI / 3, parte = (m, o) => { const x = Math.sqrt(Math.min(1, 3 * o / m)), y = Math.sqrt(Math.min(1, 3 * m / o)); return x / (x + y); };
      let ta = qa ? 0 : -dif(A[i] - A[(i + voltas - 1) % voltas]) * parte(L[i], la), tb = qb ? 0 : dif(A[j % voltas] - A[i]) * parte(L[i], lb);
      if (qa) ta = lim(-tb * Math.min(1, lb / L[i]), -teto, teto); if (qb) tb = lim(-ta * Math.min(1, la / L[i]), -teto, teto); ta = lim(ta, -1.45, 1.45); tb = lim(tb, -1.45, 1.45);
      // alca que reproduz arco de circulo; encurta ao lado de trecho curto para nao fazer barriga
      const alca = (lv) => { const m = (Math.abs(ta) + Math.abs(tb)) / 2; return L[i] * 2 / (3 * (1 + Math.cos(m))) * Math.min(1, 2 * Math.sqrt(lv) / (Math.sqrt(lv) + Math.sqrt(L[i]))); };
      const ha = alca(la), hb = alca(lb), c1 = [a[0] + Math.cos(A[i] + ta) * ha, a[1] + Math.sin(A[i] + ta) * ha], c2 = [b[0] - Math.cos(A[i] + tb) * hb, b[1] - Math.sin(A[i] + tb) * hb];
      for (let k = 1; k < ns; k++) { const t = k / ns, s = 1 - t, w0 = s * s * s, w1 = 3 * s * s * t, w2 = 3 * s * t * t, w3 = t * t * t; out.push([w0 * a[0] + w1 * c1[0] + w2 * c2[0] + w3 * b[0], w0 * a[1] + w1 * c1[1] + w2 * c2[1] + w3 * b[1]]); }
    }
    if (!fechado) out.push([p[n - 1][0], p[n - 1][1]]);
    return out;
  }

  // ---------------------------------------------------------------- malha a partir de poligonos convexos
  /** ids dos pontos; remenda encontros em T para a malha fechar de verdade. lista: [[id...]] */
  function costurar(pts, lista) {
    const M = pts.length + 1, dir = new Set(); for (const q of lista) for (let i = 0; i < q.length; i++) dir.add(q[i] * M + q[(i + 1) % q.length]);
    const soltas = new Set(), cand = new Set(); for (const k of dir) { const a = Math.floor(k / M), b = k % M; if (!dir.has(b * M + a)) { soltas.add(k); cand.add(a); cand.add(b); } }
    if (!soltas.size) return lista;
    const dim = pts[0].length, ord = []; for (let e = 0; e < dim; e++) ord.push([...cand].sort((a, b) => pts[a][e] - pts[b][e]));
    const ach = (l, e, x) => { let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (pts[l[m]][e] < x) a = m + 1; else b = m; } return a; };
    const meio = new Map();
    for (const k of soltas) {
      const a = Math.floor(k / M), b = k % M, rev = meio.get(b * M + a); if (rev) { meio.set(k, rev.slice().reverse()); continue; }
      const A = pts[a], B = pts[b]; let me = 0, mi = 0, mf = Infinity;
      for (let e = 0; e < dim; e++) { const i0 = ach(ord[e], e, Math.min(A[e], B[e]) - 2e-3), i1 = ach(ord[e], e, Math.max(A[e], B[e]) + 2e-3); if (i1 - i0 < mf - mi) { me = e; mi = i0; mf = i1; } }
      let ll = 0; for (let e = 0; e < dim; e++) ll += (B[e] - A[e]) ** 2; const no = [];
      for (let i = mi; i < mf; i++) { const c = ord[me][i]; if (c === a || c === b) continue; const C = pts[c]; let t = 0; for (let e = 0; e < dim; e++) t += (C[e] - A[e]) * (B[e] - A[e]); t /= ll; if (t <= 0 || t >= 1) continue; let d = 0; for (let e = 0; e < dim; e++) d += (A[e] + (B[e] - A[e]) * t - C[e]) ** 2; if (d < 4e-6) no.push([t, c]); }
      if (no.length) meio.set(k, no.sort((x, y) => x[0] - y[0]).map((x) => x[1]));
    }
    if (!meio.size) return lista;
    return lista.map((q) => { let r = null; for (let i = 0; i < q.length; i++) { const m = meio.get(q[i] * M + q[(i + 1) % q.length]); if (m && !r) r = q.slice(0, i); if (r) { r.push(q[i]); if (m) r.push(...m); } } return r || q; });
  }

  /** triangula poligono convexo que pode ter pontos no meio dos lados. P(id) -> [u,v]; sentido anti-horario */
  function trianguloConvexo(q, P, emite) {
    const v = q.slice(), ar = (a, b, c) => cruz(P(a), P(b), P(c)); let tot = 0; for (let i = 1; i + 1 < v.length; i++) tot += ar(v[0], v[i], v[i + 1]);
    const mini = Math.abs(tot) * 1e-9 + 1e-10;
    const nota = (i) => { const m = v.length, a = v[(i + m - 1) % m], b = v[i], c = v[(i + 1) % m], s = ar(a, b, c); if (s <= mini || (m > 3 && tot - s <= mini)) return -1; const A = P(a), B = P(b), C = P(c); return s / (dist2(A, B) ** 2 + dist2(B, C) ** 2 + dist2(C, A) ** 2); };
    let nt = v.map((_, i) => nota(i));
    while (v.length >= 3) {
      let k = -1, mx = 0; for (let i = 0; i < v.length; i++) if (nt[i] > mx) { mx = nt[i]; k = i; }
      if (k < 0) return; const m = v.length, a = v[(k + m - 1) % m], c = v[(k + 1) % m]; emite(a, v[k], c); tot -= ar(a, v[k], c);
      if (m === 3) return; v.splice(k, 1); nt.splice(k, 1); const n = v.length; nt[k % n] = nota(k % n); nt[(k + n - 1) % n] = nota((k + n - 1) % n);
      if (nt.every((x) => x <= 0)) nt = v.map((_, i) => nota(i));
    }
  }

  /** faces {p:[[x,y,z]], n:[x,y,z], s} -> Malha, com normais suaves, sem frestas e com quinas marcadas. */
  function montar(faces) {
    const mapa = new Map(), pts = [], lista = [], dona = [];
    const q3 = (x) => Math.round(x * 1009.7 + .317);
    const id = (p) => { const k = q3(p[0]) + '_' + q3(p[1]) + '_' + q3(p[2]); let i = mapa.get(k); if (i === undefined) { i = pts.length; pts.push(p); mapa.set(k, i); } return i; };
    for (const f of faces) { const q = []; for (const p of f.p) { const i = id(p); if (q[q.length - 1] !== i) q.push(i); } while (q.length > 1 && q[0] === q[q.length - 1]) q.pop(); if (q.length > 2) { lista.push(q); dona.push(f); } }
    if (!lista.length) return vazia();
    const cost = costurar(pts, lista), pos = [], nor = [], ars = [], viu = new Map(), M = pts.length + 1;
    cost.forEach((q, k) => {
      const f = dona[k], n = f.n, e = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : (Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2);
      const U = (e + 1) % 3, V = (e + 2) % 3, sg = n[e] > 0 ? 1 : -1, c2 = q.map((i) => [pts[i][U] * sg, pts[i][V]]), loc = q.map((_, i) => i);
      let ns = null;
      if (f.s) { const { a, b, na, nb, u, v, sn } = f.s, du = b[0] - a[0], dv = b[1] - a[1], ll = du * du + dv * dv; ns = q.map((i) => { const t = lim(((pts[i][u] - a[0]) * du + (pts[i][v] - a[1]) * dv) / ll, 0, 1), x = na[0] + (nb[0] - na[0]) * t, y = na[1] + (nb[1] - na[1]) * t, l = Math.hypot(x, y) || 1, r = [0, 0, 0]; r[u] = sn * x / l; r[v] = sn * y / l; return r; }); }
      trianguloConvexo(loc, (i) => c2[i], (a, b, c) => { for (const i of [a, b, c]) { const p = pts[q[i]], m = ns ? ns[i] : n; pos.push(p[0], p[1], p[2]); nor.push(m[0], m[1], m[2]); } });
      for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], ch = a < b ? a * M + b : b * M + a, o = viu.get(ch); if (!o) { viu.set(ch, n); continue; } if (o[0] * n[0] + o[1] * n[1] + o[2] * n[2] < COS_VIVA) { const A = pts[a], B = pts[b]; ars.push(A[0], A[1], A[2], B[0], B[1], B[2]); } }
    });
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), arestas: new Float32Array(ars) };
  }

  // ---------------------------------------------------------------- prisma, parede e cortes
  const caixaDe = (ps) => { const c = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (const p of ps) for (let e = 0; e < 3; e++) { if (p[e] < c[e]) c[e] = p[e]; if (p[e] > c[e + 3]) c[e + 3] = p[e]; } return c; };

  /** corpo puxado: faces de fora (com normal suave guardada) e pecas convexas em planos. */
  function corpoPuxado(lacos, eixo, de, ate) {
    const [u, v, w, mao] = EIXOS[eixo], faces = [], pecas = [], P = (q, k) => { const r = [0, 0, 0]; r[u] = q[0]; r[v] = q[1]; r[w] = k; return r; };
    const face = (ps, n, s) => { faces.push({ p: mao > 0 ? ps : ps.reverse(), n, s }); };
    for (const p of lacos) {
      const m = p.length, en = [], el = []; for (let i = 0; i < m; i++) { const a = p[i], b = p[(i + 1) % m], l = dist2(a, b); el.push(l); en.push([(b[1] - a[1]) / l, -(b[0] - a[0]) / l]); }
      // normal no ponto: media pesada pelo comprimento (chapa reta continua reta)
      const med = (i, k) => { const A = en[i], B = en[k]; if (A[0] * B[0] + A[1] * B[1] < COS_VIVA) return null; const x = A[0] * el[i] + B[0] * el[k], y = A[1] * el[i] + B[1] * el[k], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
      for (let i = 0; i < m; i++) {
        const a = p[i], b = p[(i + 1) % m], n = [0, 0, 0]; n[u] = en[i][0]; n[v] = en[i][1]; const na = med((i + m - 1) % m, i), nb = med(i, (i + 1) % m);
        face([P(a, de), P(b, de), P(b, ate), P(a, ate)], n, na || nb ? { a, b, na: na || en[i], nb: nb || en[i], u, v, sn: 1 } : null);
      }
    }
    for (const c of convexos(lacos)) {
      const n0 = [0, 0, 0], n1 = [0, 0, 0]; n0[w] = -1; n1[w] = 1; face(c.map((q) => P(q, de)).reverse(), n0, null); face(c.map((q) => P(q, ate)), n1, null);
      const pl = [[n0, -de], [n1, ate]]; for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length], l = dist2(a, b); if (l < 1e-9) continue; const n = [0, 0, 0]; n[u] = (b[1] - a[1]) / l; n[v] = -(b[0] - a[0]) / l; pl.push([n, n[u] * a[0] + n[v] * a[1]]); }
      pecas.push({ pl, cx: caixaDe([...c.map((q) => P(q, de)), ...c.map((q) => P(q, ate))]) });
    }
    return { faces, pecas };
  }

  /** divide o poligono pelo plano: [parte de dentro, parte de fora]; no plano decide pelo lado `d`. */
  function dividir(p, n, k, d, marca) {
    const m = p.length, s = new Array(m); let tem = 0, fora = 0;
    for (let i = 0; i < m; i++) { const q = p[i], x = n[0] * q[0] + n[1] * q[1] + n[2] * q[2] - k; s[i] = x; if (x > EPS) fora++; else if (x < -EPS) tem++; }
    if (!fora && !tem) { if (marca) marca.v = true; return n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0 ? [p, null] : [null, p]; }
    if (!fora) return [p, null]; if (!tem) return [null, p];
    const a = [], b = [];
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, A = p[i], B = p[j], x = s[i], y = s[j];
      if (x <= EPS) a.push(A); if (x >= -EPS) b.push(A);
      if ((x > EPS && y < -EPS) || (x < -EPS && y > EPS)) { const t = x / (x - y), c = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]; a.push(c); b.push(c); }
    }
    return [a.length > 2 ? a : null, b.length > 2 ? b : null];
  }
  const longe = (a, b) => a[0] > b[3] + EPS || b[0] > a[3] + EPS || a[1] > b[4] + EPS || b[1] > a[4] + EPS || a[2] > b[5] + EPS || b[2] > a[5] + EPS;

  /** pedacos dos poligonos que sobram fora das pecas; d = lado em que o material esta. */
  function tirar(ps, pecas, d) {
    for (const k of pecas) {
      const r = []; for (const p of ps) {
        if (longe(caixaDe(p), k.cx)) { r.push(p); continue; } let den = p; const sobra = [];
        for (const [n, c] of k.pl) { const [i, o] = dividir(den, n, c, d); if (o) sobra.push(o); den = i; if (!den) break; }
        if (den) r.push(...sobra); else r.push(p);
      }
      ps = r; if (!ps.length) break;
    }
    return ps;
  }
  /** pedacos dentro da uniao das pecas; em cima da borda nao conta. */
  function manter(ps, pecas, d) {
    const r = [];
    for (const k of pecas) for (const p of ps) { if (longe(caixaDe(p), k.cx)) continue; let den = p; const mc = { v: false }; for (const [n, c] of k.pl) { den = dividir(den, n, c, d, mc)[0]; if (!den) break; } if (den) { if (mc.v) { const o = [-d[0], -d[1], -d[2]]; for (const j of pecas) { let e = den; for (const [n, c] of j.pl) { e = dividir(e, n, c, o)[0]; if (!e) break; } if (e) r.push(e); } } else r.push(den); } }
    return r;
  }

  /** solido puxado de `de` a `ate`, opcionalmente oco, com cortes em qualquer eixo. */
  function prisma(o) {
    try {
      o = o || {}; const faixa = (a, b) => num(+a) && num(+b) && Math.abs(b - a) > 1e-3 ? [Math.min(a, b), Math.max(a, b)] : null;
      const f = faixa(o.de, o.ate), lacos = f && EIXOS[o.eixo] ? regiao(o.perfil) : []; if (!lacos.length) return vazia();
      const S = corpoPuxado(lacos, o.eixo, f[0], f[1]), fer = [], e = +o.parede;
      if (e > 0 && f[1] - f[0] > 2 * e + .01) { const d = encolher(lacos, e); if (d.length) fer.push(corpoPuxado(d, o.eixo, f[0] + e, f[1] - e)); }
      for (const c of Array.isArray(o.cortes) ? o.cortes : []) { const g = c && EIXOS[c.eixo] && faixa(c.de, c.ate), l = g ? regiao(c.perfil) : []; if (l.length) fer.push(corpoPuxado(l, c.eixo, g[0], g[1])); }
      const neg = (n) => [-n[0], -n[1], -n[2]], out = [];
      for (const a of S.faces) { let ps = [a.p]; for (const k of fer) { ps = tirar(ps, k.pecas, neg(a.n)); if (!ps.length) break; } for (const p of ps) out.push({ p, n: a.n, s: a.s }); }
      fer.forEach((k, i) => { for (const a of k.faces) {
        let ps = manter([a.p], S.pecas, a.n); const inv = neg(a.n);
        for (let j = 0; j < fer.length && ps.length; j++) if (j !== i) { ps = tirar(ps, fer[j].pecas, a.n); if (j < i) ps = tirar(ps, fer[j].pecas, inv); }
        for (const p of ps) out.push({ p: p.slice().reverse(), n: inv, s: a.s ? { ...a.s, sn: -1 } : null });
      } });
      return montar(out);
    } catch (err) { return vazia(); }
  }

  // ---------------------------------------------------------------- estofado
  /** arredonda os cantos do contorno (andando pela curva vizinha se preciso) e divide trecho comprido. Anti-horario. */
  function contornoMacio(p, raio, passo) {
    const n = p.length, vira = [], canto = []; let q = [];
    for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n]; vira.push(Math.atan2(cruz(a, b, c), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))); if (Math.abs(vira[i]) > .2) canto.push(i); }
    if (!canto.length) q = p; else {
      // trechos entre cantos, cada um aparado nas duas pontas
      const m = canto.length, tre = canto.map((i, k) => { const f = canto[(k + 1) % m], l = [p[i]]; let j = i; do { j = (j + 1) % n; l.push(p[j]); } while (j !== f); let c = 0; for (let e = 1; e < l.length; e++) c += dist2(l[e - 1], l[e]); return { l, c }; });
      const corte = canto.map((i, k) => Math.min(raio * Math.tan(Math.min(Math.abs(vira[i]), 2.6) / 2), .48 * tre[k].c, .48 * tre[(k + m - 1) % m].c));
      const apara = (l, d) => { let r = d; for (let e = 1; e < l.length; e++) { const s = dist2(l[e - 1], l[e]); if (r < s - 1e-9) return [[l[e - 1][0] + (l[e][0] - l[e - 1][0]) * r / s, l[e - 1][1] + (l[e][1] - l[e - 1][1]) * r / s], ...l.slice(e)]; r -= s; } return l.slice(-2); };
      const partes = tre.map((t, k) => apara(apara(t.l, corte[k]).reverse(), corte[(k + 1) % m]).reverse());
      for (let k = 0; k < m; k++) {
        const a = partes[k], b = partes[(k + 1) % m], A = a[a.length - 1], B = b[0], a0 = a[a.length - 2], b1 = b[1], dA = Math.atan2(A[1] - a0[1], A[0] - a0[0]), dB = Math.atan2(b1[1] - B[1], b1[0] - B[0]);
        q.push(...a); const l = dist2(A, B); if (l < 1e-6) { q.pop(); continue; }
        let g = dB - dA; while (g > Math.PI) g -= 2 * Math.PI; while (g < -Math.PI) g += 2 * Math.PI;
        const h = l * 2 / (3 * (1 + Math.cos(Math.min(Math.abs(g) / 2, 1.3)))), c1 = [A[0] + Math.cos(dA) * h, A[1] + Math.sin(dA) * h], c2 = [B[0] - Math.cos(dB) * h, B[1] - Math.sin(dB) * h], K = Math.max(2, Math.ceil(Math.abs(g) / .2));
        for (let j = 1; j < K; j++) { const t = j / K, s = 1 - t, w0 = s * s * s, w1 = 3 * s * s * t, w2 = 3 * s * t * t, w3 = t * t * t; q.push([w0 * A[0] + w1 * c1[0] + w2 * c2[0] + w3 * B[0], w0 * A[1] + w1 * c1[1] + w2 * c2[1] + w3 * B[1]]); }
      }
    }
    q = q.filter((a, i) => dist2(a, q[(i + 1) % q.length]) > 1e-3);
    const out = []; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], k = Math.max(1, Math.round(dist2(a, b) / passo)); for (let j = 0; j < k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
    return out;
  }

  /** campo de enchimento: 0 na borda, cresce macio para o meio (1/soma da vista da borda). Devolve [valor, du, dv]. */
  function campoDe(c) {
    const n = c.length, X = new Float64Array(n), Y = new Float64Array(n), T = new Float64Array(n), S = new Float64Array(n), L = new Float64Array(n);
    for (let i = 0; i < n; i++) { const a = c[i], b = c[(i + 1) % n], l = dist2(a, b); X[i] = a[0]; Y[i] = a[1]; T[i] = (b[0] - a[0]) / l; S[i] = (b[1] - a[1]) / l; L[i] = l; }
    return (x, y, r) => {
      let f = 0, gx = 0, gy = 0;
      for (let i = 0; i < n; i++) {
        const dx = x - X[i], dy = y - Y[i], h = -dx * S[i] + dy * T[i], s1 = -(dx * T[i] + dy * S[i]), s2 = s1 + L[i]; // h: altura sobre o trecho
        const h2 = h * h, q1 = s1 * s1 + h2, q2 = s2 * s2 + h2; if (q1 < 1e-8 || q2 < 1e-8) { r[0] = 0; r[1] = r[2] = 0; return r; }
        if (h2 < 1e-10 * q1 && s1 * s2 > 0) continue;
        const r1 = Math.sqrt(q1), r2 = Math.sqrt(q2), hh = Math.abs(h) < 1e-6 ? 1e-6 : h, v = (s2 / r2 - s1 / r1) / hh, c1 = 1 / (q1 * r1), c2 = 1 / (q2 * r2);
        const dh = -v / hh - s2 * c2 + s1 * c1, ds = h * (c2 - c1); f += v; gx += -S[i] * dh - T[i] * ds; gy += T[i] * dh - S[i] * ds;
      }
      if (!(f > 1e-12)) { r[0] = 0; r[1] = r[2] = 0; return r; }
      const k = -2 / (f * f); r[0] = 2 / f; r[1] = gx * k; r[2] = gy * k; return r;
    };
  }

  /** maior recuo que cabe em cada ponto sem o contorno se atropelar. */
  function recuos(c, nn, quer) {
    const n = c.length, out = new Float64Array(n), fol = .86;
    for (let i = 0; i < n; i++) { let m = quer / fol; const p = c[i]; for (let j = 0; j < n; j++) { const dx = c[j][0] - p[0], dy = c[j][1] - p[1], h = -(dx * nn[i][0] + dy * nn[i][1]); if (h > 1e-3) { const r = (dx * dx + dy * dy) / (2 * h); if (r < m) m = r; } } out[i] = m * fol; }
    for (let v = 0; v < 2; v++) { for (let i = 0; i < n * 2; i++) { const a = i % n, b = (i + 1) % n; out[b] = Math.min(out[b], out[a] + .35 * dist2(c[a], c[b])); } for (let i = n * 2; i > 0; i--) { const a = i % n, b = (i + n - 1) % n; out[b] = Math.min(out[b], out[a] + .35 * dist2(c[a], c[b])); } }
    return out;
  }

  /** espuma coberta de tecido: bordas redondas, faces estufadas, cordao (vivo) opcional nas duas bordas. */
  function estofo(o) {
    const nada = { corpo: vazia(), vivo: null };
    try {
      o = o || {}; if (!EIXOS[o.eixo] || !num(+o.de) || !num(+o.ate) || Math.abs(o.ate - o.de) < .5) return nada;
      const de = Math.min(o.de, o.ate), ate = Math.max(o.de, o.ate), H = (ate - de) / 2, meio = (de + ate) / 2; let lacos = regiao(o.perfil).filter((p) => area(p) > 1); if (!lacos.length) return nada;
      const def = (x, d) => x === undefined || x === null || !num(+x) ? d : Math.max(0, +x), volPedido = def(o.volume, 20), vivo = def(o.vivo, 0), pedido = Math.max(def(o.raio, 40), .5);
      const corpos = [], vivos = [];
      for (const laco of lacos) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of laco) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
        const lg = Math.max(x1 - x0, y1 - y0), vol = Math.min(volPedido, Math.min(x1 - x0, y1 - y0) / 2), passo = lim(Math.min(lg / 22, Math.max(Math.min(x1 - x0, y1 - y0) / 5, lg / 60)), 4, 70);
        let r = Math.min(pedido, H * .98, Math.min(x1 - x0, y1 - y0) * .45); const folga = Math.min(vol * .18, r * .22, 6);
        const c = contornoMacio(laco, (r + folga) * 1.3, passo), n = c.length, nn = [], tt = [];
        for (let i = 0; i < n; i++) { const a = c[(i + n - 1) % n], d = c[(i + 1) % n], x = d[0] - a[0], y = d[1] - a[1], l = Math.hypot(x, y) || 1; tt.push([x / l, y / l]); nn.push([y / l, -x / l]); }
        const rec = recuos(c, nn, r + folga), campo = campoDe(c), g = [0, 0, 0];
        // corte da borda em funcao de t: 0 no meio da faixa, 1 no comeco do arco, 2 no topo
        const vv = Math.min(vivo, r * .5), sec = (t) => {
          let D, W; if (t <= 1) { D = 0; W = (H - r) * t; } else { const a = (t - 1) * Math.PI / 2, cs = Math.cos(a), sn = Math.sin(a); D = r * (1 - cs); W = H - r + r * sn; if (vv) { const s = (a - Math.PI / 4) * r / (1.25 * vv), f = .55 * vv * Math.exp(-s * s) * Math.sin(2 * a) ** 2; D += f * cs; W -= f * sn; } }
          return [D + folga * (W / H) * (W / H), W];
        };
        const ts = []; const nf = H - r > 1 ? (folga > .5 ? 4 : 1) : H - r > 1e-6 ? 1 : 0; for (let i = 0; i < nf; i++) ts.push(i / nf);
        if (vv) { const f = Math.min(.42, 2.6 * vv / (r * Math.PI / 2)), m = 5; for (const a of [0, .5]) for (let i = 0; i < 3; i++) { const q = (1 - f) / 2 * i / 3; if (!a) ts.push(1 + q); } for (let i = 0; i < 2 * m; i++) ts.push(1 + .5 - f / 2 + f * i / (2 * m)); for (let i = 0; i <= 3; i++) ts.push(1 + .5 + f / 2 + (1 - f) / 2 * i / 3); }
        else { const m = Math.round(lim(r / 4, 6, 10)); for (let i = 0; i <= m; i++) ts.push(1 + i / m); }
        const K = ts.length, total = r + folga, aneis = [];
        for (let k = 0; k < K; k++) { const t = ts[k], e = 1e-4, [D, W] = sec(t), a = sec(Math.max(0, t - e)), b = sec(Math.min(2, t + e)); let dD = b[0] - a[0], dW = b[1] - a[1]; const l = Math.hypot(dD, dW) || 1; aneis.push({ D, W, dD: k === K - 1 ? 1 : dD / l, dW: k === K - 1 ? 0 : dW / l }); }
        // miolo: a tampa dentro do ultimo anel, fatiada em quadricula
        const pt = (i, D) => { const d = D * rec[i] / total; return [c[i][0] - nn[i][0] * d, c[i][1] - nn[i][1] * d]; };
        const borda = c.map((_, i) => pt(i, total)), dentro = simples(borda) && area(borda) > 1 ? [borda] : resolver([borda], (w) => w > 0);
        const mapa = new Map(), P2 = [], id = (p) => { const k = Math.round(p[0] * 1009.7 + .317) + '_' + Math.round(p[1] * 1009.7 + .317); let i = mapa.get(k); if (i === undefined) { i = P2.length; P2.push(p); mapa.set(k, i); } return i; };
        const pol = [], poe = (p) => { const q = []; for (const a of p) { const i = id(a); if (q[q.length - 1] !== i) q.push(i); } while (q.length > 1 && q[0] === q[q.length - 1]) q.pop(); if (q.length > 2) pol.push(q); };
        const meia = (p, e, k, s) => { const r2 = []; for (let i = 0; i < p.length; i++) { const A = p[i], B = p[(i + 1) % p.length], x = (A[e] - k) * s, y = (B[e] - k) * s; if (x >= 0) r2.push(A); if ((x > 0 && y < 0) || (x < 0 && y > 0)) { const t = x / (x - y), q = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; q[e] = k; r2.push(q); } } return r2.length > 2 ? r2 : null; };
        const fatiar = (p, e, cen) => { const r2 = []; let a = Infinity, b = -Infinity; for (const q of p) { a = Math.min(a, q[e]); b = Math.max(b, q[e]); } let i = Math.floor((a - cen) / passo + 1e-6); for (let res = p; res; i++) { const k = cen + (i + 1) * passo; if (k >= b - 1e-6) { r2.push(res); break; } const f = meia(res, e, k, -1); if (f) r2.push(f); res = meia(res, e, k, 1); } return r2; };
        // pedacos concavos das curvas: fatia cada peca convexa
        for (const pc of convexos(dentro)) for (const col of fatiar(pc, 0, (x0 + x1) / 2)) for (const q of fatiar(col, 1, (y0 + y1) / 2)) poe(q);
        const pen = c.map((_, i) => pt(i, aneis[K - 2].D)), ba = pen.map(id), bb = borda.map(id);
        for (let i = 0; i < n; i++) { const j = (i + 1) % n, q = [ba[i], ba[j], bb[j], bb[i]].filter((x, e, l) => x !== l[(e + 1) % l.length]); if (q.length > 2) pol.push(q); }
        const cost = costurar(P2, pol), ePen = new Map(); ba.forEach((x, i) => ePen.set(x, i));
        // campo em todos os pontos do miolo, para saber o maximo
        const cam = P2.map((p) => { campo(p[0], p[1], g); return [g[0], g[1], g[2]]; }); let mx = 0; for (let i = 0; i < cam.length; i++) if (cam[i][0] > mx) mx = cam[i][0];
        mx = mx || 1; const PP = 1.5, sobe = (f) => vol * (1 - Math.pow(1 - lim(f / mx, 0, 1), PP)), inc = (f) => vol * PP * Math.pow(1 - lim(f / mx, 0, 1), PP - 1) / mx;
        // aneis: posicao e normal de cada ponto
        const [U, V, Wx, mao] = EIXOS[o.eixo], grade = [];
        const normal = (i, k, F, tx, ty) => { const a = aneis[k], e = rec[i] / total, dD = a.dD * e, ux = nn[i][0], uy = nn[i][1], A = a.dW - dD * (F[0] * ux + F[1] * uy), t1u = -dD * ux, t1v = -dD * uy, c2 = F[0] * tx + F[1] * ty; let nu = A * ty - t1v * c2, nv = t1u * c2 - A * tx, nw = t1v * tx - t1u * ty; const l = Math.hypot(nu, nv, nw) || 1; return [nu / l, nv / l, nw / l]; };
        for (let k = 0; k < K - 1; k++) { const an = c.map((_, i) => pt(i, aneis[k].D)), li = []; for (let i = 0; i < n; i++) { const p = an[i], a = an[(i + n - 1) % n], b = an[(i + 1) % n]; campo(p[0], p[1], g); const s = inc(g[0]); let tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty); if (l < 1e-6 || tx * tt[i][0] + ty * tt[i][1] <= 0) { tx = tt[i][0]; ty = tt[i][1]; } else { tx /= l; ty /= l; } li.push([p[0], p[1], aneis[k].W + sobe(g[0]), ...normal(i, k, [g[1] * s, g[2] * s], tx, ty)]); } grade.push(li); }
        const pos = [], nor = [], vert = (q) => { pos.push(q[0], q[1], q[2]); nor.push(q[3], q[4], q[5]); }, tri = (a, b, d) => { vert(a); vert(b); vert(d); };
        for (let k = 0; k + 1 < K - 1; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = grade[k][i], b = grade[k][j], d = grade[k + 1][j], e = grade[k + 1][i]; tri(a, b, d); tri(a, d, e); }
        const topo = P2.map((p, i) => { const e = ePen.get(i); if (e !== undefined) return grade[K - 2][e]; const f = cam[i], s = inc(f[0]), a = -f[1] * s, b = -f[2] * s, l = Math.hypot(a, b, 1); return [p[0], p[1], H + sobe(f[0]), a / l, b / l, 1 / l]; });
        for (const q of cost) trianguloConvexo(q, (i) => P2[i], (a, b, d) => tri(topo[a], topo[b], topo[d]));
        // vivo: cordao deitado na costura, no meio do arco
        const vp = [], vn = [];
        if (vv) {
          const s = sec(1.5), q5 = Math.SQRT1_2, fora = .8 * vv, lados = 8, tubo = [];
          for (let i = 0; i < n; i++) { const b = pt(i, s[0]), Dc = s[0] * rec[i] / total - fora * q5, d = Math.max(Dc, vv); campo(b[0], b[1], g); const w = s[1] + sobe(g[0]) + fora * q5, l = []; for (let k = 0; k < lados; k++) { const a = k / lados * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a); l.push([c[i][0] - nn[i][0] * (d - vv * ca), c[i][1] - nn[i][1] * (d - vv * ca), w + vv * sa, nn[i][0] * ca, nn[i][1] * ca, sa]); } tubo.push(l); }
          for (let i = 0; i < n; i++) for (let k = 0; k < lados; k++) { const j = (i + 1) % n, m = (k + 1) % lados; for (const q of [tubo[i][k], tubo[j][k], tubo[j][m], tubo[i][k], tubo[j][m], tubo[i][m]]) { vp.push(q[0], q[1], q[2]); vn.push(q[3], q[4], q[5]); } }
        }
        // metade de cima pronta: poe no eixo certo e espelha para a outra metade
        const virar = (ps, ns) => { const m = ps.length, A = new Float32Array(m * 2), B = new Float32Array(m * 2); for (let t = 0; t < m; t += 9) for (let k = 0; k < 3; k++) { const s = t + k * 3, d1 = t + (mao > 0 ? k : 2 - k) * 3, d2 = m + t + (mao > 0 ? 2 - k : k) * 3; A[d1 + U] = A[d2 + U] = ps[s]; A[d1 + V] = A[d2 + V] = ps[s + 1]; A[d1 + Wx] = meio + ps[s + 2]; A[d2 + Wx] = meio - ps[s + 2]; B[d1 + U] = B[d2 + U] = ns[s]; B[d1 + V] = B[d2 + V] = ns[s + 1]; B[d1 + Wx] = ns[s + 2]; B[d2 + Wx] = -ns[s + 2]; } return { pos: A, nor: B, arestas: new Float32Array(0) }; };
        corpos.push(virar(pos, nor)); if (vp.length) vivos.push(virar(vp, vn));
      }
      return { corpo: juntar(corpos), vivo: vivos.length ? juntar(vivos) : null };
    } catch (err) { return nada; }
  }

  // ---------------------------------------------------------------- girar perfil
  /** meio perfil fechado [[r,w]] girado 360 graus em volta do eixo que passa em `centro`. */
  function giro(o) {
    try {
      o = o || {}; const ce = o.centro || [0, 0, 0]; if (!EIXOS[o.eixo] || ![0, 1, 2].every((i) => num(+ce[i]))) return vazia();
      const w = EIXOS[o.eixo][2], e1 = (w + 1) % 3, e2 = (w + 2) % 3, N = Math.round(lim(num(+o.seg) ? +o.seg : 56, 3, 360)), viva = 2 * Math.PI / N > 35 * Math.PI / 180;
      const pos = [], nor = [], ars = [], cs = [], sn = []; for (let i = 0; i <= N; i++) { const a = (i % N) * 2 * Math.PI / N; cs.push(Math.cos(a)); sn.push(Math.sin(a)); }
      const P = (r, h, i) => { const q = [0, 0, 0]; q[w] = +ce[w] + h; q[e1] = +ce[e1] + r * cs[i]; q[e2] = +ce[e2] + r * sn[i]; return q; }, D = (r, h, c, s) => { const q = [0, 0, 0]; q[w] = h; q[e1] = r * c; q[e2] = r * s; return q; };
      for (const p of regiao((Array.isArray(o.perfil) ? o.perfil : []).map((a) => a && [Math.max(0, +a[0]), +a[1]]))) {
        const m = p.length, en = [], el = []; for (let i = 0; i < m; i++) { const a = p[i], b = p[(i + 1) % m], l = dist2(a, b); el.push(l); en.push([(b[1] - a[1]) / l, -(b[0] - a[0]) / l]); }
        const eixoR = (i) => p[i][0] < 1e-6 && p[(i + 1) % m][0] < 1e-6, med = (i, k) => { const A = en[i], B = en[k]; if (eixoR(i) || eixoR(k) || A[0] * B[0] + A[1] * B[1] < COS_VIVA) return null; const x = A[0] * el[i] + B[0] * el[k], y = A[1] * el[i] + B[1] * el[k], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
        for (let i = 0; i < m; i++) {
          const i0 = (i + m - 1) % m, a = p[i], b = p[(i + 1) % m];
          if (a[0] > 1e-6 && !eixoR(i) && !eixoR(i0) && en[i][0] * en[i0][0] + en[i][1] * en[i0][1] < COS_VIVA) for (let k = 0; k < N; k++) ars.push(...P(a[0], a[1], k), ...P(a[0], a[1], k + 1));
          if (eixoR(i)) continue; const na = med(i0, i) || en[i], nb = med(i, (i + 1) % m) || en[i];
          for (let k = 0; k < N; k++) {
            const am = (k + .5) * 2 * Math.PI / N, n = (q, j) => viva ? D(q[0], q[1], Math.cos(am), Math.sin(am)) : D(q[0], q[1], cs[j], sn[j]), A = P(a[0], a[1], k), B = P(b[0], b[1], k), C = P(b[0], b[1], k + 1), E = P(a[0], a[1], k + 1);
            // (r,w) anti-horario e e1 x e2 = eixo: A, E, C, B visto de fora
            if (b[0] > 1e-6) { pos.push(...A, ...C, ...B); nor.push(...n(na, k), ...n(nb, k + 1), ...n(nb, k)); } if (a[0] > 1e-6) { pos.push(...A, ...E, ...C); nor.push(...n(na, k), ...n(na, k + 1), ...n(nb, k + 1)); }
            if (viva) ars.push(...A, ...B);
          }
        }
      }
      return { pos: new Float32Array(pos), nor: new Float32Array(nor), arestas: new Float32Array(ars) };
    } catch (err) { return vazia(); }
  }

  // ---------------------------------------------------------------- malhas prontas
  /** copia espelhada no plano eixo = em. */
  function espelhar(m, eixo, em) {
    const e = EIXOS[eixo] ? EIXOS[eixo][2] : 0, k = 2 * (num(+em) ? +em : 0), n = m.pos.length, pos = new Float32Array(n), nor = new Float32Array(n), ars = new Float32Array(m.arestas || 0);
    for (let t = 0; t < n; t += 9) for (let v = 0; v < 3; v++) for (let c = 0; c < 3; c++) { const a = t + v * 3 + c, b = t + (2 - v) * 3 + c; pos[b] = c === e ? k - m.pos[a] : m.pos[a]; nor[b] = c === e ? -m.nor[a] : m.nor[a]; }
    for (let i = e; i < ars.length; i += 3) ars[i] = k - ars[i];
    return { pos, nor, arestas: ars };
  }
  function mover(m, dx = 0, dy = 0, dz = 0) {
    const d = [dx, dy, dz].map((x) => num(+x) ? +x : 0), anda = (a) => { const r = new Float32Array(a || 0); for (let i = 0; i < r.length; i++) r[i] += d[i % 3]; return r; };
    return { pos: anda(m.pos), nor: new Float32Array(m.nor), arestas: anda(m.arestas) };
  }
  function juntar(ms) {
    const l = (ms || []).filter((m) => m && m.pos), r = {}; for (const k of ['pos', 'nor', 'arestas']) { let n = 0; for (const m of l) n += m[k] ? m[k].length : 0; const a = new Float32Array(n); n = 0; for (const m of l) if (m[k]) { a.set(m[k], n); n += m[k].length; } r[k] = a; } return r;
  }
  function caixa(m) { const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], p = m.pos; if (!p.length) return { min: [0, 0, 0], max: [0, 0, 0] }; for (let i = 0; i < p.length; i++) { const e = i % 3; if (p[i] < min[e]) min[e] = p[i]; if (p[i] > max[e]) max[e] = p[i]; } return { min, max }; }
  /** volume em mm3; conta a partir do meio da caixa para perder menos casa decimal. */
  function volume(m) {
    const p = m.pos, c = caixa(m), x = (c.min[0] + c.max[0]) / 2, y = (c.min[1] + c.max[1]) / 2, z = (c.min[2] + c.max[2]) / 2; let s = 0;
    for (let i = 0; i < p.length; i += 9) { const a = p[i] - x, b = p[i + 1] - y, d = p[i + 2] - z, e = p[i + 3] - x, f = p[i + 4] - y, g = p[i + 5] - z, h = p[i + 6] - x, j = p[i + 7] - y, k = p[i + 8] - z; s += a * (f * k - g * j) + b * (g * h - e * k) + d * (e * j - f * h); }
    return s / 6;
  }

  Object.assign(G, { suavizar, prisma, estofo, giro, espelhar, mover, juntar, caixa, volume });
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.GEO = globalThis.GEO || {}));
