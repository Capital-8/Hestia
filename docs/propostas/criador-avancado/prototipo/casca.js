// Casca: carroceria lisa a partir de teto, base, largura e corte de frente.
// Ideia: o contorno visto de lado (teto + base) fecha uma regiao no plano x,z. Dentro dela a lateral
// e um campo y = yc ± h(x,z):   h = largura(x) * secao(z) * U(distancia ate o contorno).
// U vai de 0 no contorno a 1 no lado e faz o abaulado do teto e o canto macio.
(function (G) {
  'use strict';
  const num = (v, p) => (Number.isFinite(v) ? v : p);
  const lim = (v, a, b) => (v < a ? a : v > b ? b : v);
  const passo = (a, b, x) => { const t = lim((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const vazia = () => ({ pos: new Float32Array(0), nor: new Float32Array(0), arestas: new Float32Array(0) });
  const limpa = (pts) => {
    const r = [];
    for (const p of Array.isArray(pts) ? pts : []) {
      if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const u = r[r.length - 1];
      if (!u || Math.hypot(p[0] - u[0], p[1] - u[1]) > 1e-3) r.push([p[0], p[1]]);
    }
    return r;
  };

  // ---------- curvas ----------
  // Catmull-Rom centripeta; s=1 curva, s=0 quina; entre duas quinas e reta.
  function suavizar(pontos, fechado, passos) {
    const P = (pontos || []).filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    const n = P.length, k = Math.max(1, passos || 8), r = [];
    if (n < 3) return P.map((p) => [p[0], p[1]]);
    const em = (i) => (fechado ? P[(i + n) % n] : P[lim(i, 0, n - 1)]), m = fechado ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const b = em(i), c = em(i + 1), sb = b[2] || 0, sc = c[2] || 0; r.push([b[0], b[1]]);
      if (!sb && !sc) continue;
      const fim = (p, q) => [2 * p[0] - q[0], 2 * p[1] - q[1]];
      const a = sb && (fechado || i > 0) ? em(i - 1) : fim(b, c), d = sc && (fechado || i + 2 < n) ? em(i + 2) : fim(c, b);
      const t = (p, q) => Math.max(1e-6, Math.sqrt(Math.hypot(p[0] - q[0], p[1] - q[1])));
      const t1 = t(a, b), t2 = t1 + t(b, c), t3 = t2 + t(c, d);
      for (let j = 1; j < k; j++) {
        const x = t1 + ((t2 - t1) * j) / k, o = [0, 0];
        for (let e = 0; e < 2; e++) {
          const A = (a[e] * (t1 - x) + b[e] * x) / t1, B = (b[e] * (t2 - x) + c[e] * (x - t1)) / (t2 - t1), C = (c[e] * (t3 - x) + d[e] * (x - t2)) / (t3 - t2);
          const D = (A * (t2 - x) + B * x) / t2, E = (B * (t3 - x) + C * (x - t1)) / (t3 - t1);
          o[e] = (D * (t2 - x) + E * (x - t1)) / (t2 - t1);
        }
        r.push(o);
      }
    }
    if (!fechado) r.push([P[n - 1][0], P[n - 1][1]]);
    return r;
  }

  // Troca cada quina do perfil por um arco (raio limitado ao que cabe).
  function arredondar(perfil, raio) {
    const P = limpa(perfil), n = P.length, r = [];
    if (n < 3 || !(raio > 0)) return P;
    for (let i = 0; i < n; i++) {
      const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
      const la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const ua = [(a[0] - b[0]) / la, (a[1] - b[1]) / la], uc = [(c[0] - b[0]) / lc, (c[1] - b[1]) / lc];
      const giro = Math.acos(lim(-(ua[0] * uc[0] + ua[1] * uc[1]), -1, 1));
      if (!(giro > 0.35)) { r.push(b); continue; }
      const e = Math.min(raio * Math.tan(giro / 2), la * 0.48, lc * 0.48), k = Math.max(3, Math.ceil(giro / 0.2));
      for (let j = 0; j <= k; j++) { // Bezier quadratica: macia e sem passar do canto
        const t = j / k, A = (1 - t) * (1 - t), B = 2 * t * (1 - t), C = t * t;
        r.push([A * (b[0] + ua[0] * e) + B * b[0] + C * (b[0] + uc[0] * e), A * (b[1] + ua[1] * e) + B * b[1] + C * (b[1] + uc[1] * e)]);
      }
    }
    return r;
  }

  const nucleo = (sigma) => { // gaussiana discreta, sigma em passos
    const m = Math.max(1, Math.ceil(sigma * 3)), k = []; let s = 0;
    for (let i = -m; i <= m; i++) { const w = Math.exp((-i * i) / (2 * sigma * sigma)); k.push(w); s += w; }
    return k.map((w) => w / s);
  };

  // Funcao lisa v(u) por poucos pontos: cubica sem ultrapassar + alisamento. Devolve (u)=>v.
  function funcaoLisa(pts, padrao, frac) {
    const P = limpa(pts).sort((a, b) => a[0] - b[0]).filter((p, i, v) => !i || p[0] - v[i - 1][0] > 1e-6);
    if (!P.length) return () => padrao;
    if (P.length === 1) return () => P[0][1];
    const n = P.length, dl = [], m = [];
    for (let i = 0; i < n - 1; i++) dl.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
    for (let i = 0; i < n; i++) {
      if (!i || i === n - 1) { m.push(dl[i ? n - 2 : 0]); continue; }
      const a = dl[i - 1], b = dl[i], ha = P[i][0] - P[i - 1][0], hb = P[i + 1][0] - P[i][0];
      m.push(a * b <= 0 ? 0 : (3 * (ha + hb)) / ((2 * hb + ha) / a + (hb + 2 * ha) / b));
    }
    const N = 320, a0 = P[0][0], a1 = P[n - 1][0], T = new Float64Array(N + 1);
    for (let k = 0, i = 0; k <= N; k++) {
      const x = a0 + ((a1 - a0) * k) / N; while (i < n - 2 && x > P[i + 1][0]) i++;
      const h = P[i + 1][0] - P[i][0], t = (x - P[i][0]) / h, t2 = t * t, t3 = t2 * t;
      T[k] = (2 * t3 - 3 * t2 + 1) * P[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * P[i + 1][1] + (t3 - t2) * h * m[i + 1];
    }
    const K = nucleo(Math.max(0.5, N * frac)), q = (K.length - 1) / 2, S = new Float64Array(N + 1);
    for (let k = 0; k <= N; k++) { // nas pontas continua por reflexao impar (mantem o valor da ponta)
      let s = 0;
      for (let j = -q; j <= q; j++) { const i = k + j; s += K[j + q] * (i < 0 ? 2 * T[0] - T[Math.min(N, -i)] : i > N ? 2 * T[N] - T[Math.max(0, 2 * N - i)] : T[i]); }
      S[k] = s;
    }
    return (x) => { const f = lim(((x - a0) / (a1 - a0)) * N, 0, N), i = Math.min(N - 1, f | 0), t = f - i; return S[i] * (1 - t) + S[i + 1] * t; };
  }

  // ---------- preparo: contorno fechado, liso, anti-horario em (x,z) ----------
  const area = (P) => { let s = 0; for (let i = 0, n = P.length; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };
  const extremos = (P) => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (const p of P) { if (p[0] < a) a = p[0]; if (p[0] > b) b = p[0]; if (p[1] < c) c = p[1]; if (p[1] > d) d = p[1]; } return [a, b, c, d]; };

  function contornoLiso(topo, base, sigma) {
    let C = limpa([...base, ...topo.slice().reverse()]);
    if (C.length > 2 && Math.hypot(C[0][0] - C[C.length - 1][0], C[0][1] - C[C.length - 1][1]) < 1e-3) C.pop();
    if (C.length < 3 || Math.abs(area(C)) < 2500) return null;
    if (area(C) < 0) C.reverse();
    const n = C.length, ac = [0]; for (let i = 0; i < n; i++) ac.push(ac[i] + Math.hypot(C[(i + 1) % n][0] - C[i][0], C[(i + 1) % n][1] - C[i][1]));
    const per = ac[n], N = lim(Math.round(per / 14), 120, 900), R = [];
    for (let k = 0, i = 0; k < N; k++) { const s = (per * k) / N; while (ac[i + 1] < s) i++; const t = (s - ac[i]) / (ac[i + 1] - ac[i] || 1), a = C[i], b = C[(i + 1) % n]; R.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    const E = extremos(C), cabe = Math.min(E[1] - E[0], E[3] - E[2]), K = nucleo(Math.max(0.6, Math.min(sigma, cabe * 0.08) / (per / N))), q = (K.length - 1) / 2;
    const S = R.map((_, i) => { let x = 0, z = 0; for (let j = -q; j <= q; j++) { const p = R[(i + j + 8 * N) % N], w = K[j + q]; x += p[0] * w; z += p[1] * w; } return [x, z]; });
    const F = extremos(S), fx = (E[1] - E[0]) / (F[1] - F[0]), fz = (E[3] - E[2]) / (F[3] - F[2]); // devolve as medidas exatas
    return enxuga(S.map((p) => [E[0] + (p[0] - F[0]) * fx, E[2] + (p[1] - F[2]) * fz]), 0.12, 110);
  }
  // tira pontos onde a linha e quase reta (erro < tol, trecho < maxi): a conta da distancia fica leve
  function enxuga(P, tol, maxi) {
    const n = P.length, r = [0]; let i = 0;
    while (i < n) {
      let j = i + 1;
      for (; j < n; j++) {
        const a = P[i], b = P[(j + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; if (l > maxi) break;
        let ok = true; for (let k = i + 1; k <= j; k++) if (Math.abs((P[k][0] - a[0]) * dz - (P[k][1] - a[1]) * dx) / l > tol) { ok = false; break; }
        if (!ok) break;
      }
      i = j; if (i < n) r.push(i);
    }
    return r.map((k) => P[k]);
  }

  // Perfil do canto: d/D em funcao de u=y/largura. Parte abaulada (c) + canto redondo.
  const ABA = 0.29, CANTO = 0.24, EXP = 2.2;
  const dDeU = (u) => { const v = Math.max(0, (u - (1 - CANTO)) / CANTO); return ABA * u * u + (1 - ABA) * (1 - Math.pow(Math.max(0, 1 - Math.pow(v, EXP)), 1 / EXP)); };
  const NT = 1024, TU = new Float64Array(NT + 2); // tabela de u em funcao de raiz(d)
  for (let k = 0; k <= NT; k++) { const alvo = (k / NT) * (k / NT); let a = 0, b = 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (dDeU(m) < alvo) a = m; else b = m; } TU[k] = k === NT ? 1 : (a + b) / 2; } TU[NT + 1] = 1;
  const uDeD = (d) => { if (d >= 1) return 1; if (!(d > 0)) return 0; const f = Math.sqrt(d) * NT, i = f | 0; return TU[i] + (TU[i + 1] - TU[i]) * (f - i); };

  // Guarda os ultimos volumes: ao mexer so num vidro ou numa caixa de roda, a lataria nao e refeita.
  const guarda = new Map(), nums = (v) => (Array.isArray(v) ? v.map((p) => (p ? p[0] + ',' + p[1] : '-')).join(';') : '-');
  function preparar(par) {
    const o = par || {}, ch = [nums(o.topo), nums(o.base), nums(o.largura), nums(o.secao), o.maciez, o.canto].join('|');
    if (guarda.has(ch)) return guarda.get(ch);
    const m = calcular(o); if (guarda.size > 5) guarda.delete(guarda.keys().next().value); guarda.set(ch, m); return m;
  }
  function calcular(o) {
    const topo = limpa(o.topo), base = limpa(o.base);
    const C = topo.length + base.length >= 3 ? contornoLiso(topo, base, num(o.maciez, 45)) : null;
    let m = null;
    if (C) {
      const [x0, x1, z0, z1] = extremos(C), L = x1 - x0, H = z1 - z0, n = C.length;
      const W = funcaoLisa(o.largura, L * 0.2, 0.03), S = funcaoLisa(o.secao, 1, 0.035);
      // segmentos em vetores para a conta da distancia
      const Q = C, q = n;
      const px = new Float64Array(q + 1), pz = new Float64Array(q + 1), tx = new Float64Array(q), tz = new Float64Array(q);
      for (let i = 0; i <= q; i++) { px[i] = Q[i % q][0]; pz[i] = Q[i % q][1]; }
      for (let i = 0; i < q; i++) { const l = Math.hypot(px[i + 1] - px[i], pz[i + 1] - pz[i]) || 1; tx[i] = (px[i + 1] - px[i]) / l; tz[i] = (pz[i + 1] - pz[i]) / l; }
      // distancia lisa ate o contorno: media de 1/raio^3 em todas as direcoes (sem vinco nos cantos)
      const dist = (x, z) => {
        let s = 0, ax = px[0] - x, az = pz[0] - z, ra = Math.sqrt(ax * ax + az * az);
        for (let i = 0; i < q; i++) {
          const bx = px[i + 1] - x, bz = pz[i + 1] - z, rb = Math.sqrt(bx * bx + bz * bz), dl = tz[i] * ax - tx[i] * az;
          if (dl > 0.02 || dl < -0.02) { const a = (ax * tx[i] + az * tz[i]) / ra, b = (bx * tx[i] + bz * tz[i]) / rb; s += (b - a - (b * b * b - a * a * a) / 3) / (dl * dl * dl); }
          ax = bx; az = bz; ra = rb;
        }
        return s > 0 ? Math.cbrt(4 / 3 / s) : 0;
      };
      const dentro = (x, z) => { let c = false; for (let i = 0; i < q; i++) if (pz[i] > z !== pz[i + 1] > z && x < ((px[i + 1] - px[i]) * (z - pz[i])) / (pz[i + 1] - pz[i]) + px[i]) c = !c; return c; };
      const esc = Math.min(H / 1290, L / 4000), dTeto = num(o.canto, 165) * lim(esc, 0.02, 3);
      const D = (x, z) => { const t = (z - z0) / H; return dTeto * (0.4 + 0.35 * passo(0.05, 0.42, t) + 0.25 * passo(0.6, 0.95, t)); }; // canto menor embaixo
      const larg = (x, z) => Math.max(1, W(x)) * Math.max(0, S((z - z0) / H));
      m = { C, x0, x1, z0, z1, L, H, dist, dentro, D, larg, h: (x, z) => larg(x, z) * uDeD(dist(x, z) / D(x, z)) };
    }
    return m;
  }

  let ult = null, ultM = null; // mesma entrada em seguida: nao confere de novo
  function alturaLateral(par, x, z) { if (!par || !ult || par.topo !== ult[0] || par.base !== ult[1] || par.largura !== ult[2] || par.secao !== ult[3]) { ult = par && [par.topo, par.base, par.largura, par.secao]; ultM = preparar(par); } const m = ultM; return m && Number.isFinite(x) && Number.isFinite(z) && m.dentro(x, z) ? m.h(x, z) : 0; }

  // ---------- malha de metade (lado y+), em aneis do contorno ate a espinha ----------
  const UN = [0, 0.12, 0.25, 0.38, 0.5, 0.6, 0.69, 0.76, 0.82, 0.87, 0.915, 0.95, 0.975, 0.992];
  function metade(m, M, NC, NI) {
    const { C, x0, x1, L, H } = m, n = C.length;
    const acha = (x, cima) => { // cruzamento mais alto (ou mais baixo) do contorno em x -> posicao [i+t]
      let r = -1, mz = cima ? -Infinity : Infinity;
      for (let i = 0; i < n; i++) { const a = C[i], b = C[(i + 1) % n]; if ((a[0] - x) * (b[0] - x) > 0 || a[0] === b[0]) continue; const t = (x - a[0]) / (b[0] - a[0]), z = a[1] + (b[1] - a[1]) * t; if (cima ? z > mz : z < mz) { mz = z; r = i + t; } }
      return r;
    };
    const no = (s) => { s = ((s % n) + n) % n; const i = Math.min(n - 1, s | 0), t = s - i, a = C[i], b = C[(i + 1) % n]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    const ponta = Math.min(0.075 * L, 0.3 * H), recuo = Math.min(0.12 * L, 0.42 * H), xa = x0 + ponta, xb = x1 - ponta;
    const Bx = [], Tx = [], K = [];
    for (let i = 0; i <= M; i++) {
      const x = xa + ((xb - xa) * i) / M, kx = x0 + recuo + ((L - 2 * recuo) * i) / M;
      Bx.push(acha(x, false)); Tx.push(acha(x, true));
      const a = no(acha(kx, false)), b = no(acha(kx, true)); K.push([kx, a[1] + (b[1] - a[1]) * 0.55]);
    }
    // volta anti-horaria: base (x sobe), ponta direita, teto (x desce), ponta esquerda
    const per = [], alvo = [];
    for (let i = 0; i <= M; i++) { per.push(no(Bx[i])); alvo.push(i); }
    const ponteia = (s0, s1, k) => { if (s1 < s0) s1 += n; for (let j = 1; j < NC; j++) { per.push(no(s0 + ((s1 - s0) * j) / NC)); alvo.push(k); } };
    ponteia(Bx[M], Tx[M], M);
    for (let i = M; i >= 0; i--) { per.push(no(Tx[i])); alvo.push(i); }
    ponteia(Tx[0], Bx[0], 0);
    const np = per.length, nr = UN.length + NI, V = new Float64Array((np * nr + M + 1) * 3), N = new Float64Array(V.length);
    for (let i = 0; i < np; i++) {
      const p = per[i], a = per[(i + np - 1) % np], b = per[(i + 1) % np], k = K[alvo[i]], l = Math.hypot(k[0] - p[0], k[1] - p[1]) || 1;
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, cs = Math.max(0.4, (-(b[1] - a[1]) * (k[0] - p[0]) + (b[0] - a[0]) * (k[1] - p[1])) / (tl * l));
      const DD = m.D(p[0], p[1]); let e0 = Math.min(0.62, DD / cs / l);
      for (let r = 0; r < nr; r++) {
        const f = r < UN.length ? dDeU(UN[r]) * e0 : e0 * 0.9 + (1 - e0 * 0.9) * ((r - UN.length + 1) / (NI + 1)), o = (r * np + i) * 3;
        const x = p[0] + (k[0] - p[0]) * f, z = p[1] + (k[1] - p[1]) * f;
        V[o] = x; V[o + 1] = r ? m.h(x, z) : 0; V[o + 2] = z;
      }
    }
    const e = np * nr; for (let i = 0; i <= M; i++) { const o = (e + i) * 3; V[o] = K[i][0]; V[o + 1] = m.h(K[i][0], K[i][1]); V[o + 2] = K[i][1]; }
    const T = [];
    const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) T.push(a, b, c); };
    for (let r = 0; r < nr; r++) for (let i = 0; i < np; i++) {
      const j = (i + 1) % np, a = r * np + i, b = r * np + j, d = r + 1 < nr ? a + np : e + alvo[i], c = r + 1 < nr ? b + np : e + alvo[j];
      const d1 = Math.hypot(V[a * 3] - V[c * 3], V[a * 3 + 1] - V[c * 3 + 1], V[a * 3 + 2] - V[c * 3 + 2]), d2 = Math.hypot(V[b * 3] - V[d * 3], V[b * 3 + 1] - V[d * 3 + 1], V[b * 3 + 2] - V[d * 3 + 2]);
      if (d1 < d2) { tri(a, c, b); tri(a, d, c); } else { tri(a, d, b); tri(b, d, c); }
    }
    // normais: soma pelo angulo; no plano do meio a outra metade anula o y
    for (let t = 0; t < T.length; t += 3) {
      const I = [T[t] * 3, T[t + 1] * 3, T[t + 2] * 3], [a, b, c] = I;
      const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz); if (!(l > 1e-9)) continue; nx /= l; ny /= l; nz /= l;
      for (let k = 0; k < 3; k++) {
        const p = I[k], q = I[(k + 1) % 3], s = I[(k + 2) % 3];
        const ax = V[q] - V[p], ay = V[q + 1] - V[p + 1], az = V[q + 2] - V[p + 2], bx = V[s] - V[p], by = V[s + 1] - V[p + 1], bz = V[s + 2] - V[p + 2];
        const w = Math.acos(lim((ax * bx + ay * by + az * bz) / (Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz) || 1), -1, 1)); N[p] += nx * w; N[p + 1] += ny * w; N[p + 2] += nz * w;
      }
    }
    for (let i = 0; i < N.length; i += 3) { if (i < np * 3) N[i + 1] = 0; const l = Math.hypot(N[i], N[i + 1], N[i + 2]); if (l > 1e-9) { N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } else N[i + 1] = 1; }
    return { V, N, T };
  }

  // ---------- recorte de triangulos por um perfil (projecao nos eixos a,b) ----------
  // Vertice = [x,y,z,nx,ny,nz]; pedaco = {v:[...], f:[...]} com f[i] = borda do perfil em que esta a aresta i, ou -1.
  const feitos = new Map(); // perfis ja divididos: ao arrastar um ponto, os outros perfis nao mudam
  function convexos(perfil) {
    let P = limpa(perfil); if (P.length > 400) P = P.filter((_, i) => i % Math.ceil(P.length / 400) === 0);
    const ch = P.map((p) => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' ');
    let r = feitos.get(ch); if (!r) { r = divideConvexo(P); if (feitos.size > 60) feitos.clear(); feitos.set(ch, r); }
    return r;
  }
  function divideConvexo(P) { // orelhas + juncao: lista de {p, f} anti-horarios
    if (P.length > 2 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-3) P.pop();
    if (P.length < 3 || Math.abs(area(P)) < 1) return { P: [], partes: [] };
    if (P.length > 8) P = enxuga(P, 0.15, Infinity); if (P.length < 3) return { P: [], partes: [] };
    if (area(P) < 0) P.reverse();
    P = P.map((p) => [p[0] + 0.0137, p[1] + 0.0071]); // foge de coincidir com pontos da malha
    const cz = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), n = P.length;
    let todo = true, volta = 0; for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], c = P[(i + 2) % n]; if (cz(a, b, c) < 0) todo = false; volta += Math.atan2(cz(a, b, c), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])); }
    if (todo && volta < 6.4) return { P, partes: [{ p: P, f: P.map((_, i) => i), E: extremos(P) }] };
    let I = P.map((_, i) => i); const partes = []; let guarda = 0;
    while (I.length > 3 && guarda++ < 4000) {
      let ok = -1, melhor = -Infinity;
      for (let k = 0; k < I.length; k++) {
        const a = P[I[(k + I.length - 1) % I.length]], b = P[I[k]], c = P[I[(k + 1) % I.length]], ar = cz(a, b, c); if (ar < -1e-9) continue;
        let livre = true;
        for (const j of I) { const q = P[j]; if (q === a || q === b || q === c) continue; if (cz(a, b, q) >= 0 && cz(b, c, q) >= 0 && cz(c, a, q) >= 0) { livre = false; break; } }
        if (!livre) continue;
        const l = Math.hypot(c[0] - a[0], c[1] - a[1]), v = ar / (l * l + 1e-9) ; if (v > melhor) { melhor = v; ok = k; }
      }
      if (ok < 0) break; // perfil que se cruza: fica com o que deu
      partes.push([I[(ok + I.length - 1) % I.length], I[ok], I[(ok + 1) % I.length]]); I.splice(ok, 1);
    }
    if (I.length >= 3) { let conv = true; for (let k = 0; k < I.length; k++) if (cz(P[I[k]], P[I[(k + 1) % I.length]], P[I[(k + 2) % I.length]]) < -1e-9) conv = false; if (conv) partes.push(I); }
    const convexo = (Q) => { for (let k = 0; k < Q.length; k++) if (cz(P[Q[k]], P[Q[(k + 1) % Q.length]], P[Q[(k + 2) % Q.length]]) < -1e-7) return false; return true; };
    for (let mudou = true; mudou;) { mudou = false;
      fora: for (let i = 0; i < partes.length; i++) for (let j = i + 1; j < partes.length; j++) {
        const A = partes[i], B = partes[j];
        for (let a = 0; a < A.length; a++) for (let b = 0; b < B.length; b++) if (A[a] === B[(b + 1) % B.length] && A[(a + 1) % A.length] === B[b]) {
          const Q = []; for (let k = 1; k <= A.length; k++) Q.push(A[(a + k) % A.length]); for (let k = 2; k < B.length; k++) Q.push(B[(b + k) % B.length]);
          if (convexo(Q)) { partes[i] = Q; partes.splice(j, 1); mudou = true; break fora; }
        }
      } }
    return { P, partes: partes.filter((Q) => Q.length > 2).map((Q) => ({ p: Q.map((i) => P[i]), f: Q.map((i, k) => (Q[(k + 1) % Q.length] === (i + 1) % n ? i : -1)), E: extremos(Q.map((i) => P[i])) })) };
  }
  const meio = (a, b, t) => { const r = new Array(6); for (let i = 0; i < 6; i++) r[i] = a[i] + (b[i] - a[i]) * t; const l = Math.hypot(r[3], r[4], r[5]) || 1; r[3] /= l; r[4] /= l; r[5] /= l; return r; };
  // divide um pedaco convexo pelo sinal de g(v); marca a aresta nova com `marca`
  function divide(pd, g, marca) {
    const v = pd.v, n = v.length, s = new Array(n); let mais = false, menos = false;
    for (let i = 0; i < n; i++) { s[i] = g(v[i]); if (Math.abs(s[i]) < 1e-7) s[i] = 0; if (s[i] > 0) mais = true; if (s[i] < 0) menos = true; }
    if (!menos) return [pd, null]; if (!mais) return [null, pd];
    const A = { v: [], f: [] }, B = { v: [], f: [] };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = s[i], b = s[j], f = pd.f[i];
      if (a >= 0) { A.v.push(v[i]); A.f.push(a === 0 && b < 0 ? marca : f); }
      if (a <= 0) { B.v.push(v[i]); B.f.push(a === 0 && b > 0 ? marca : f); }
      if ((a > 0 && b < 0) || (a < 0 && b > 0)) { // sempre calcula no mesmo sentido: vizinhos geram o mesmo ponto
        const p = a > 0 ? meio(v[i], v[j], a / (a - b)) : meio(v[j], v[i], b / (b - a));
        A.v.push(p); A.f.push(a > 0 ? marca : f); B.v.push(p); B.f.push(a > 0 ? f : marca);
      }
    }
    return [A.v.length > 2 ? A : null, B.v.length > 2 ? B : null];
  }
  // retas do perfil: A*a + B*b + C, positivo para dentro
  const retas = (q) => { const n = q.p.length, R = new Float64Array(3 * n); for (let k = 0; k < n; k++) { const A = q.p[k], B = q.p[(k + 1) % n], l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; R[3 * k] = -(B[1] - A[1]) / l; R[3 * k + 1] = (B[0] - A[0]) / l; R[3 * k + 2] = -(R[3 * k] * A[0] + R[3 * k + 1] * A[1]); } return R; };
  // corta um pedaco pelo perfil; responde se encostou
  function recortaUm(pc, cv, ea, eb, dentro, fora) {
    let resto = null, tocou = false;
    for (const q of cv.partes) {
      const R = q.R || (q.R = retas(q)), prox = []; let mexeu = false;
      for (const r of resto || [pc]) {
        // 1a passada barata: fora de alguma reta? dentro de todas?
        const v0 = r.v, nv = v0.length, corta = []; let some = false;
        for (let k = 0; k < R.length; k += 3) {
          let menos = false, mais = false; for (let i = 0; i < nv; i++) { const x = R[k] * v0[i][ea] + R[k + 1] * v0[i][eb] + R[k + 2]; if (x < -1e-7) menos = true; else if (x > 1e-7) mais = true; }
          if (menos) { if (!mais) { some = true; break; } corta.push(k); }
        }
        if (some) { prox.push(r); continue; }
        let cur = r; const sobra = [];
        for (const k of corta) { const [d, f] = divide(cur, (v) => R[k] * v[ea] + R[k + 1] * v[eb] + R[k + 2], q.f[k / 3]); if (f) sobra.push(f); cur = d; if (!cur) break; }
        if (cur) { mexeu = tocou = true; dentro.push(cur); for (const x of sobra) prox.push(x); } else prox.push(r); // nao tocou: fica inteiro
      }
      if (mexeu) { resto = prox; if (!resto.length) break; }
    }
    if (tocou && fora && resto) for (const r of resto) fora.push(r);
    return tocou;
  }

  // ---------- montagem ----------
  // escritor de malha com memoria que cresce sozinha
  const novo = (t) => ({ p: new Float32Array(9 * (t || 512)), n: new Float32Array(9 * (t || 512)), k: 0, a: [] });
  const poe = (m, a, b, c) => {
    if (m.k + 9 > m.p.length) { const p = new Float32Array(m.p.length * 2), n = new Float32Array(p.length); p.set(m.p); n.set(m.n); m.p = p; m.n = n; }
    const P = m.p, N = m.n, k = m.k; m.k += 9;
    P[k] = a[0]; P[k + 1] = a[1]; P[k + 2] = a[2]; P[k + 3] = b[0]; P[k + 4] = b[1]; P[k + 5] = b[2]; P[k + 6] = c[0]; P[k + 7] = c[1]; P[k + 8] = c[2];
    N[k] = a[3]; N[k + 1] = a[4]; N[k + 2] = a[5]; N[k + 3] = b[3]; N[k + 4] = b[4]; N[k + 5] = b[5]; N[k + 6] = c[3]; N[k + 7] = c[4]; N[k + 8] = c[5];
  };
  const leque = (m, v) => { for (let i = 1; i + 1 < v.length; i++) poe(m, v[0], v[i], v[i + 1]); };
  // y da malha e medido do centro; aqui vai para o lugar e, se pedido, junta o outro lado espelhado
  const fecha = (m, yc, dois) => {
    const k = m.k, pos = new Float32Array(dois ? 2 * k : k), nor = new Float32Array(pos.length), na = m.a.length, arestas = new Float32Array(dois ? 2 * na : na);
    for (let i = 0; i < k; i += 3) {
      const x = m.p[i], y = m.p[i + 1], z = m.p[i + 2]; pos[i] = x; pos[i + 1] = yc + y; pos[i + 2] = z; nor[i] = m.n[i]; nor[i + 1] = m.n[i + 1]; nor[i + 2] = m.n[i + 2];
      if (dois) { const r = i % 9, j = k + i + (r === 3 ? 3 : r === 6 ? -3 : 0); pos[j] = x; pos[j + 1] = yc - y; pos[j + 2] = z; nor[j] = m.n[i]; nor[j + 1] = -m.n[i + 1]; nor[j + 2] = m.n[i + 2]; }
    }
    for (let i = 0; i < na; i += 3) { arestas[i] = m.a[i]; arestas[i + 1] = yc + m.a[i + 1]; arestas[i + 2] = m.a[i + 2]; if (dois) { arestas[na + i] = m.a[i]; arestas[na + i + 1] = yc - m.a[i + 1]; arestas[na + i + 2] = m.a[i + 2]; } }
    return { pos, nor, arestas };
  };
  // tira fina sobre a superficie ao longo dos segmentos de borda
  function friso(m, segs, larg) {
    for (const [a, b] of segs) {
      const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(t[0], t[1], t[2]); if (l < 1e-4) continue;
      const lado = (v, s) => { const x = t[1] * v[5] - t[2] * v[4], y = t[2] * v[3] - t[0] * v[5], z = t[0] * v[4] - t[1] * v[3], k = (s * larg) / 2 / (Math.hypot(x, y, z) || 1); return [v[0] + x * k + v[3] * 0.6, v[1] + y * k + v[4] * 0.6, v[2] + z * k + v[5] * 0.6, v[3], v[4], v[5]]; };
      const e = (larg * 0.25) / l, a2 = a.slice(), b2 = b.slice(); for (let i = 0; i < 3; i++) { a2[i] -= t[i] * e; b2[i] += t[i] * e; } // leve sobreposicao nas emendas
      const A = lado(a2, 1), B = lado(b2, 1), C = lado(b2, -1), D = lado(a2, -1); poe(m, A, D, C); poe(m, A, C, B);
    }
  }

  function casca(par) {
    ult = null; const o = par || {}, m = preparar(o); if (!m) return { corpo: vazia(), internas: vazia(), recortes: [] };
    const yc = num(o.yc, 0), dens = lim(num(o.detalhe, 1), 0.3, 2);
    const { V, N, T } = (m.malhas || (m.malhas = {}))[dens] || (m.malhas[dens] = metade(m, Math.round(66 * dens), Math.round(22 * dens), Math.round(11 * dens))), nt = T.length / 3;
    const feito = new Array(V.length / 3), vt = (i) => feito[i] || (feito[i] = [V[3 * i], V[3 * i + 1], V[3 * i + 2], N[3 * i], N[3 * i + 1], N[3 * i + 2]]);
    const sem = [-1, -1, -1], neg = (v) => [v[0], -v[1], v[2], v[3], -v[4], v[5]];
    const pedaco = (t, outro) => { const a = vt(T[3 * t]), b = vt(T[3 * t + 1]), c = vt(T[3 * t + 2]); return { v: outro ? [neg(a), neg(c), neg(b)] : [a, b, c], f: sem }; };
    // chama usa(t) para cada triangulo cuja caixa encosta em E; sg=-1 olha a metade espelhada
    const perto = (E, ea, eb, sg, usa) => {
      for (let t = 0; t < nt; t++) {
        const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2], sa = ea === 1 ? sg : 1, sb = eb === 1 ? sg : 1;
        const p = sa * V[a + ea], q = sa * V[b + ea], r = sa * V[c + ea]; if ((p < E[0] && q < E[0] && r < E[0]) || (p > E[1] && q > E[1] && r > E[1])) continue;
        const u = sb * V[a + eb], v = sb * V[b + eb], w = sb * V[c + eb]; if ((u < E[2] && v < E[2] && w < E[2]) || (u > E[3] && v > E[3] && w > E[3])) continue;
        usa(t);
      }
    };
    const corpo = novo(nt + 2048), internas = novo(1024), usados = [], tirado = new Uint8Array(nt); let pecas = [];

    // cortes: trabalha na metade y+ (y medido a partir do centro)
    for (const c of Array.isArray(o.cortes) ? o.cortes : []) {
      const cv = convexos(c && c.perfil); if (!cv.partes.length) continue;
      const dentro = [], fora = []; for (const p of pecas) if (!recortaUm(p, cv, 0, 2, dentro, fora)) fora.push(p);
      perto(extremos(cv.P), 0, 2, 1, (t) => { if (!tirado[t] && recortaUm(pedaco(t), cv, 0, 2, dentro, fora)) tirado[t] = 1; });
      if (!dentro.length) continue; pecas = fora; for (const p of fora) p.f = p.v.map(() => -1); // as marcas so valem para este corte
      let hm = 0; for (const d of dentro) for (const v of d.v) hm = Math.max(hm, v[1]);
      const yf = Math.max(0.5, hm - Math.max(1, num(c.fundo, 200))), lab = Math.max(0, num(c.labio, 14)); usados.push({ P: cv.P, yf });
      const P = cv.P, n = P.length, ne = P.map((a, i) => { const b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; }); // para dentro do furo
      const nv = P.map((_, i) => { const a = ne[(i + n - 1) % n], b = ne[i]; return a[0] * b[0] + a[1] * b[1] > 0.8 ? [a[0] + b[0], a[1] + b[1]] : null; });
      for (const d of dentro) {
        const [alto, baixo] = divide(d, (v) => v[1] - yf, -1); if (baixo) pecas.push({ v: baixo.v, f: baixo.v.map(() => -1) }); if (!alto) continue;
        leque(internas, alto.v.map((v) => [v[0], yf, v[2], 0, 1, 0])); // fundo = o que saiu, achatado em yf
        for (let i = 0; i < alto.v.length; i++) {
          const e = alto.f[i]; if (e < 0) continue; const a = alto.v[i], b = alto.v[(i + 1) % alto.v.length];
          const A = P[e], B = P[(e + 1) % n], l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
          const nn = (v) => { const t = lim(((v[0] - A[0]) * (B[0] - A[0]) + (v[2] - A[1]) * (B[1] - A[1])) / (l * l), 0, 1), p = nv[e] || ne[e], q = nv[(e + 1) % n] || ne[e], x = p[0] * (1 - t) + q[0] * t, z = p[1] * (1 - t) + q[1] * t, k = Math.hypot(x, z) || 1; return [x / k, 0, z / k]; };
          const na = nn(a), nb = nn(b), pt = (v, y, q) => [v[0], y, v[2], q[0], q[1], q[2]], ya = Math.max(yf, a[1] - lab), yb = Math.max(yf, b[1] - lab);
          const quad = (mm, y1, y2, y3, y4) => { if (y2 > y4) poe(mm, pt(a, y1, na), pt(b, y2, nb), pt(b, y4, nb)); if (y1 > y3) poe(mm, pt(a, y1, na), pt(b, y4, nb), pt(a, y3, na)); };
          quad(corpo, a[1], b[1], ya, yb); quad(internas, ya, yb, yf, yf);
          corpo.a.push(a[0], a[1], a[2], b[0], b[1], b[2]);
        }
      }
    }
    for (let t = 0; t < nt; t++) if (!tirado[t]) poe(corpo, vt(T[3 * t]), vt(T[3 * t + 1]), vt(T[3 * t + 2]));
    for (const p of pecas) leque(corpo, p.v);

    // recortes sobre a superficie inteira (sem os cortes)
    const noCorte = (x, y, z) => usados.some((u) => { if (y < u.yf) return false; let c = false; const P = u.P; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > z !== P[j][1] > z && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; });
    const saida = [];
    for (const r0 of Array.isArray(o.recortes) ? o.recortes : []) {
      const r = r0 || {}, vista = r.vista || 'lado', porta = r.tipo === 'porta', fora = num(r.folga, 1.6), pf = arredondar(r.perfil, num(r.raio, porta ? 45 : 35)), lado = vista === 'lado';
      const item = { tipo: r.tipo || 'vidro', vista, malha: vazia(), friso: vazia(), contorno: new Float32Array(0) }; if (r.nome) item.nome = r.nome; saida.push(item);
      const cv = convexos(vista === 'cima' ? pf.map((p) => [p[0], p[1] - yc]) : lado ? pf : pf.map((p) => [p[0] - yc, p[1]])); if (!cv.partes.length) continue;
      const ea = lado || vista === 'cima' ? 0 : 1, eb = vista === 'cima' ? 1 : 2, E = extremos(cv.P), dentro = [], en = vista === 'cima' ? 2 : 0, sn = vista === 'tras' ? -1 : 1;
      for (const sg of lado ? [1] : [1, -1]) perto(E, ea, eb, sg, (t) => { if (lado || sn * (N[3 * T[3 * t] + en] + N[3 * T[3 * t + 1] + en] + N[3 * T[3 * t + 2] + en]) > 0.15) recortaUm(pedaco(t, sg < 0), cv, ea, eb, dentro, null); });
      // de lado, o recorte para antes de dobrar para o teto, a frente ou o fundo
      if (lado) { const u = (v) => v[1] - 0.66 * m.larg(v[0], v[2]); for (let i = dentro.length - 1; i >= 0; i--) { const a = divide(dentro[i], u, porta ? -1 : 9999)[0]; if (a) dentro[i] = a; else dentro.splice(i, 1); } }
      const vid = novo(), fr = novo(), segs = [], sobe = (v) => [v[0] + v[3] * fora, v[1] + v[4] * fora, v[2] + v[5] * fora, v[3], v[4], v[5]];
      for (const d of dentro) {
        const q = d.v.map(sobe); if (!porta) leque(vid, q);
        for (let i = 0; i < q.length; i++) if (d.f[i] >= 0) { const a = q[i], b = q[(i + 1) % q.length]; if (!noCorte((a[0] + b[0]) / 2, Math.abs(a[1] + b[1]) / 2, (a[2] + b[2]) / 2)) segs.push([a, b]); }
      }
      friso(fr, segs, num(r.friso, porta ? 5 : 9)); for (const [a, b] of segs) fr.a.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      const F = fecha(fr, yc, lado); item.contorno = F.arestas; item.friso = { pos: F.pos, nor: F.nor, arestas: new Float32Array(0) };
      item.malha = porta ? item.friso : fecha(vid, yc, lado);
    }
    return { corpo: fecha(corpo, yc, true), internas: fecha(internas, yc, true), recortes: saida };
  }

  const circulo = (x, z, r, n) => { const v = []; for (let i = 0; i < (n || 64); i++) { const a = (2 * Math.PI * i) / (n || 64); v.push([x + r * Math.cos(a), z + r * Math.sin(a)]); } return v; };

  // ---------- dados do hatch (frente em x = comprimento; 3o numero: 1 curva, 0 quina) ----------
  const CARRO = {
    comprimento: 4000, largura: 1740, altura: 1480, entreEixos: 2550, yc: 870,
    topo: [[0, 600, 1], [45, 890, 1], [265, 1330, 1], [740, 1450, 1], [1450, 1480, 1], [2130, 1420, 1], [2870, 1015, 1], [3400, 940, 1], [3790, 825, 1], [3960, 680, 1], [4000, 500, 1]],
    base: [[15, 420, 1], [150, 255, 1], [1200, 195, 1], [2900, 190, 1], [3850, 205, 1], [3990, 330, 1]],
    meia: [[0, 690], [250, 815], [1000, 866], [2000, 870], [3000, 866], [3700, 815], [4000, 640]],
    secao: [[0, 0.95], [0.3, 1], [0.53, 0.975], [0.67, 0.87], [1, 0.69]],
    caixas: [{ x: 630, z: 310, r: 362, fundo: 300 }, { x: 3180, z: 310, r: 362, fundo: 300 }],
    recortes: [
      { nome: 'Vidro da frente, lateral', vista: 'lado', tipo: 'vidro', perfil: [[1735, 950], [2690, 945], [2400, 1160, 1], [2090, 1325, 1], [1735, 1362]] },
      { nome: 'Vidro de trás, lateral', vista: 'lado', tipo: 'vidro', perfil: [[1665, 952], [1665, 1365], [1150, 1362, 1], [740, 1290], [560, 1010]] },
      { nome: 'Para-brisa', vista: 'cima', tipo: 'vidro', perfil: [[2190, 395], [2710, 235], [2810, 870, 1], [2710, 1505], [2190, 1345], [2225, 870, 1]] },
      { nome: 'Vidro traseiro', vista: 'tras', tipo: 'vidro', perfil: [[325, 1015], [870, 990, 1], [1415, 1015], [1325, 1315], [870, 1340, 1], [415, 1315]] },
      { nome: 'Porta da frente', vista: 'lado', tipo: 'porta', perfil: [[1700, 265], [2690, 265], [2770, 600], [2755, 950], [2130, 1375, 1], [1700, 1405]] },
      { nome: 'Porta de trás', vista: 'lado', tipo: 'porta', perfil: [[1700, 265], [1700, 1405], [1100, 1405, 1], [690, 1330], [505, 960], [860, 700, 1], [1060, 265]] },
    ],
    // opcionais: acabamento que a pessoa pode ligar depois (tipo diz o material)
    detalhes: [
      { nome: 'Farol', vista: 'lado', tipo: 'farol', raio: 25, perfil: [[3560, 800], [3830, 745], [3945, 665], [3930, 610], [3780, 650], [3620, 720]] },
      { nome: 'Lanterna', vista: 'lado', tipo: 'lanterna', raio: 25, perfil: [[66, 925], [235, 945], [345, 880], [215, 765], [52, 760]] },
      { nome: 'Grade', vista: 'frente', tipo: 'grade', raio: 40, perfil: [[430, 330], [1310, 330], [1230, 455], [510, 455]] },
      { nome: 'Placa da frente', vista: 'frente', tipo: 'placa', raio: 6, folga: 6, perfil: [[670, 480], [1070, 480], [1070, 610], [670, 610]] },
      { nome: 'Placa de trás', vista: 'tras', tipo: 'placa', raio: 6, folga: 6, perfil: [[670, 590], [1070, 590], [1070, 720], [670, 720]] },
      { nome: 'Para-choque de trás', vista: 'tras', tipo: 'grade', raio: 40, perfil: [[400, 285], [1340, 285], [1270, 390], [470, 390]] },
      { nome: 'Capô', vista: 'cima', tipo: 'porta', raio: 60, perfil: [[2850, 210], [3600, 290], [3845, 480, 1], [3880, 870, 1], [3845, 1260, 1], [3600, 1450], [2850, 1530], [2930, 870, 1]] },
    ],
    // roda: perfis [raio, ao longo do eixo, s]; eixo + aponta para fora do carro. Gire pneu e aro; repita o raio 5 vezes.
    roda: {
      raio: 310, larguraPneu: 190, recuo: 22, centros: [[630, 0], [3180, 0], [630, 1], [3180, 1]],
      pneu: [[208, -84], [208, 84], [252, 95, 1], [294, 87, 1], [306, 62, 1], [310, 0, 1], [306, -62, 1], [294, -87, 1], [252, -95, 1]],
      aro: [[0, 60], [30, 60], [44, 48], [52, -50], [180, -50], [190, 62], [200, 84], [214, 84], [210, 60], [202, 40], [202, -80], [0, -80]],
      raios: { n: 5, de: 34, ate: 58, perfil: [[-27, 30], [27, 30], [19, 110], [36, 194], [-36, 194], [-19, 110]] },
    },
  };

  // Dados do carro -> parametros prontos para casca(). Estica os pontos; as rodas so mudam de lugar.
  function montarCarro(op) {
    const o = op || {}, C = o.dados || CARRO, s = o.suavizar || suavizar, fx = num(o.comprimento, C.comprimento) / C.comprimento, fz = num(o.altura, C.altura) / C.altura;
    const lado = (p) => [p[0] * fx, p[1] * fz, p[2] || 0], cima = (p) => [p[0] * fx, p[1], p[2] || 0], frente = (p) => [p[0], p[1] * fz, p[2] || 0];
    const rec = o.detalhes === false ? C.recortes : C.recortes.concat(C.detalhes || []);
    const topo = s(C.topo.map(lado), false).map((p) => [p[0], p[1]]), zm = topo.reduce((a, p) => Math.max(a, p[1]), 1), ka = o.altura > 0 ? o.altura / zm : 1;
    if (o.altura > 0) for (const p of topo) p[1] *= ka; // a curva passa um pouco dos pontos: acerta a altura pedida
    return {
      topo, base: s(C.base.map(lado), false), largura: C.meia.map(cima), secao: C.secao, yc: C.yc,
      cortes: C.caixas.map((c) => ({ perfil: circulo(c.x * fx, c.z, c.r), fundo: c.fundo })),
      recortes: rec.map((r) => ({ ...r, perfil: s(r.perfil.map(r.vista === 'cima' ? cima : r.vista === 'lado' ? lado : frente), true) })),
    };
  }
  // Centro de cada roda [x, y, z, lado] ja encostado na lateral (lado -1 em y menor, +1 em y maior).
  function lugarDasRodas(par, op) {
    const C = (op && op.dados) || CARRO, R = C.roda, fx = num(op && op.comprimento, C.comprimento) / C.comprimento;
    return R.centros.map(([x, l]) => { const c = C.caixas.find((k) => k.x === x) || C.caixas[0], y = alturaLateral(par, x * fx, c.z + c.r + 30) - R.recuo - R.larguraPneu / 2, d = l ? 1 : -1; return [x * fx, C.yc + d * y, R.raio, d]; });
  }

  Object.assign(G, { casca, montarCarro, lugarDasRodas, alturaLateral, CARRO, cascaUtil: { suavizar, arredondar, circulo } });
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.GEO = globalThis.GEO || {}));
