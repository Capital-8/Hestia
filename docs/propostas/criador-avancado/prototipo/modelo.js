/* Modelo do protótipo: peças, relações e medidas. Sem tela. Contas descartáveis em JS; no Hestia nasceriam em Rust. */
(function (M, GEO) {
  const EIXOS = ['x', 'y', 'z'], NOME_EIXO = ['Largura', 'Profundidade', 'Altura'], LADO = [['esquerda', 'direita'], ['frente', 'fundo'], ['baixo', 'cima']];
  const PLANO = [[1, 2], [0, 2], [0, 1]]; // eixo de puxar -> (u, v)
  const TOL = 0.6, MIN = 1;
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const arr = (x) => Math.round(x * 100) / 100;

  function novo(exemplo, cx) { return { exemplo, cx: cx.slice(), pecas: [], seq: 1, passo: 0, tecido: 'tecido_areia' }; }
  const achar = (doc, id) => doc.pecas.find((p) => p.id === id);

  /* ---------- resolver: cada peça vira uma caixa, em ordem de dependência ---------- */
  function resolver(doc) {
    const caixas = {}, erros = {}, indo = new Set();
    const caixaObj = doc.cx.map((t) => [0, t]);
    function face(ref, k, hosp) {
      let c;
      if (ref.p === 'cx') c = caixaObj; else if (ref.p === 'h') c = hosp; else { const q = achar(doc, ref.p); c = q ? daPeca(q) : null; }
      if (!c) c = caixaObj;
      let v = c[k][ref.s]; if (ref.e) v = doc.cx[k] - v;
      return v + (ref.d || 0);
    }
    function eixo(r, k, hosp) {
      if (r.t === 'caixa') { const q = doc.pecas.find((z) => z.tipo === 'casca'), c = q && (q.dados.caixas || [])[r.i], x = c ? c.x * doc.cx[0] : r.m / 2; return [x - r.m / 2, x + r.m / 2]; }
      if (r.t === 'estica') return [face(r.a, k, hosp), face(r.b, k, hosp)];
      if (r.t === 'centro') { const m = (face(r.a, k, hosp) + face(r.b, k, hosp)) / 2 + (r.d || 0); return [m - r.m / 2, m + r.m / 2]; }
      const f = face(r.a, k, hosp); return r.lado ? [f - r.m, f] : [f, f + r.m];
    }
    function daPeca(p) {
      if (caixas[p.id]) return caixas[p.id];
      if (indo.has(p.id)) return null;
      indo.add(p.id);
      const c = p.rel.map((r, k) => eixo(r, k));
      c.forEach((e, k) => { if (!(e[1] - e[0] >= MIN)) { (erros[p.id] = erros[p.id] || []).push(k); const m = (e[0] + e[1]) / 2 || 0; e[0] = m - MIN / 2; e[1] = m + MIN / 2; } });
      indo.delete(p.id);
      return (caixas[p.id] = c);
    }
    doc.pecas.forEach(daPeca);
    const cortes = {};
    for (const p of doc.pecas) cortes[p.id] = (p.cortes || []).map((ct) => ct.rel.map((r, k) => eixo(r, k, caixas[p.id])));
    return { caixas, cortes, erros, face: (ref, k) => face(ref, k) };
  }
  const depende = (doc, id) => { // quem depende desta peça
    const s = new Set([id]); let n = -1;
    while (n !== s.size) { n = s.size; for (const p of doc.pecas) for (const r of p.rel) for (const f of [r.a, r.b]) if (f && s.has(f.p)) s.add(p.id); }
    return s;
  };

  /* ---------- planos onde dá para encostar ---------- */
  function planos(doc, res, k, fora) {
    const l = [{ v: 0, ref: { p: 'cx', s: 0 } }, { v: doc.cx[k], ref: { p: 'cx', s: 1 } }];
    for (const p of doc.pecas) {
      if (fora && fora.has(p.id)) continue; if (p.tipo === 'casca') continue;
      const c = res.caixas[p.id][k];
      for (const s of [0, 1]) { l.push({ v: c[s], ref: { p: p.id, s } }); if (p.esp && p.esp[k]) l.push({ v: doc.cx[k] - c[s], ref: { p: p.id, s, e: 1 } }); }
    }
    return l;
  }
  const limpa = (r, d) => { const o = { p: r.p, s: r.s }; if (r.e) o.e = 1; if (d && Math.abs(d) > 0.01) o.d = arr(d); return o; };

  /* ---------- descobrir a relação pelo jeito que a peça foi posta ---------- */
  function inferirEixo(doc, res, cx3, k, fora, so) {
    const [lo, hi] = cx3[k], T = doc.cx[k], tam = hi - lo;
    const cand = so || planos(doc, res, k, fora), pega = (v, s) => {
      let m = null, mp = -1;
      for (const c of cand) {
        if (Math.abs(c.v - v) > TOL) continue;
        let pt = c.ref.p === 'cx' ? 3 : 1; const contato = (c.ref.s ^ (c.ref.e ? 1 : 0)) !== s;
        if (c.ref.p !== 'cx' && contato) { // encosta de verdade: faces opostas que se cruzam nos outros eixos
          const o = res.caixas[c.ref.p]; let cruza = true;
          for (let j = 0; j < 3; j++) if (j !== k && !(c.ref.e) && (Math.min(o[j][1], cx3[j][1]) - Math.max(o[j][0], cx3[j][0]) < -TOL)) cruza = false;
          pt = cruza ? 4 : 2;
        }
        if (pt > mp) { mp = pt; m = c; }
      }
      return m;
    };
    const a = pega(lo, 0), b = pega(hi, 1), A = { p: 'cx', s: 0 }, B = { p: 'cx', s: 1 };
    if (a && b && !(a.ref.p === b.ref.p && a.ref.s === b.ref.s && !a.ref.e === !b.ref.e)) return { t: 'estica', a: limpa(a.ref), b: limpa(b.ref) };
    const grande = tam >= 0.6 * T;
    if (a) return grande ? { t: 'estica', a: limpa(a.ref), b: limpa(B, hi - T) } : { t: 'fixa', lado: 0, a: limpa(a.ref), m: arr(tam) };
    if (b) return grande ? { t: 'estica', a: limpa(A, lo), b: limpa(b.ref) } : { t: 'fixa', lado: 1, a: limpa(b.ref), m: arr(tam) };
    if (grande) return { t: 'estica', a: limpa(A, lo), b: limpa(B, hi - T) };
    if (Math.abs((lo + hi) / 2 - T / 2) <= 1) return { t: 'centro', a: A, b: B, m: arr(tam) };
    return lo <= T - hi ? { t: 'fixa', lado: 0, a: limpa(A, lo), m: arr(tam) } : { t: 'fixa', lado: 1, a: limpa(B, hi - T), m: arr(tam) };
  }
  const inferir = (doc, res, cx3, fora) => [0, 1, 2].map((k) => inferirEixo(doc, res, cx3, k, fora));
  function inferirCorte(hosp, cx3) { // relação do corte com a peça furada
    return [0, 1, 2].map((k) => {
      const [h0, h1] = hosp[k], [lo, hi] = cx3[k], T = h1 - h0, A = { p: 'h', s: 0 }, B = { p: 'h', s: 1 }, tam = hi - lo;
      if (tam >= 0.6 * T) return { t: 'estica', a: limpa(A, lo - h0), b: limpa(B, hi - h1) };
      if (Math.abs((lo + hi) / 2 - (h0 + h1) / 2) <= 1) return { t: 'centro', a: A, b: B, m: arr(tam) };
      return lo - h0 <= h1 - hi ? { t: 'fixa', lado: 0, a: limpa(A, lo - h0), m: arr(tam) } : { t: 'fixa', lado: 1, a: limpa(B, hi - h1), m: arr(tam) };
    });
  }
  function trocarRelacao(doc, id, k) { // cadeado: estica <-> medida fixa
    const p = achar(doc, id), res = resolver(doc), c = res.caixas[id][k], r = p.rel[k], T = doc.cx[k];
    if (r.t === 'estica') p.rel[k] = { t: 'fixa', lado: 0, a: r.a, m: arr(c[1] - c[0]) };
    else if (r.t === 'caixa') return; else if (r.t === 'fixa' && !r.lado) p.rel[k] = { t: 'estica', a: r.a, b: limpa({ p: 'cx', s: 1 }, c[1] - T) };
    else if (r.t === 'fixa') p.rel[k] = { t: 'estica', a: limpa({ p: 'cx', s: 0 }, c[0]), b: r.a };
    else p.rel[k] = { t: 'estica', a: limpa({ p: 'cx', s: 0 }, c[0]), b: limpa({ p: 'cx', s: 1 }, c[1] - T) };
  }
  function dizRelacao(doc, p, k) {
    if (p.rel[k].t === 'caixa') return { curto: 'na roda', longo: 'Fica no centro da caixa de roda, mesmo quando o carro muda de comprimento.' };
    const r = p.rel[k], nome = (f, s) => { if (f.p === 'cx') return (f.d ? Math.abs(Math.round(f.d)) + ' mm ' + (f.d > 0 === !f.s ? 'para dentro' : 'para fora') + ' da ' : 'na ') + 'borda'; const q = achar(doc, f.p); return (f.d ? Math.abs(Math.round(f.d)) + ' mm de ' : 'encostada em ') + (q ? q.nome : 'peça apagada') + (f.e ? ' (espelho)' : ''); };
    if (r.t === 'estica') return { curto: 'estica', longo: LADO[k][0] + ': ' + nome(r.a) + '. ' + LADO[k][1] + ': ' + nome(r.b) + '.' };
    if (r.t === 'centro') return { curto: 'no meio', longo: 'Fica no meio, com ' + Math.round(r.m) + ' mm.' };
    return { curto: 'fixa', longo: LADO[k][r.lado ? 1 : 0] + ': ' + nome(r.a) + '. Medida fixa de ' + Math.round(r.m) + ' mm.' };
  }

  /* ---------- desenho: pontos guardados de 0 a 1 dentro da caixa ---------- */
  function limites(pts) { const u = pts.map((p) => p[0]), v = pts.map((p) => p[1]); return [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)]; }
  function normalizar(ctrl, fechado = true) {
    const b = limites(GEO.suavizar(ctrl, fechado, 8)), du = b[1] - b[0] || 1, dv = b[3] - b[2] || 1;
    return { lim: b, n: ctrl.map((p) => [(p[0] - b[0]) / du, (p[1] - b[2]) / dv, p[2] ? 1 : 0]) };
  }
  const abrir = (n, cu, cv) => n.map((p) => [cu[0] + p[0] * (cu[1] - cu[0]), cv[0] + p[1] * (cv[1] - cv[0]), p[2] || 0]);
  const caixaDe = (ei, lim, de, ate) => { const c = [0, 0, 0], [u, v] = PLANO[ei]; c[ei] = [Math.min(de, ate), Math.max(de, ate)]; c[u] = [lim[0], lim[1]]; c[v] = [lim[2], lim[3]]; return c; };

  function criar(doc, { ctrl, eixo, de, ate, nome, mat, ...resto }) {
    const { lim, n } = normalizar(ctrl), c = caixaDe(eixo, lim, de, ate), res = resolver(doc);
    const p = { id: 'p' + doc.seq++, nome: nome || 'Peça ' + (doc.pecas.length + 1), mat: mat || 'pinus', tipo: 'prisma', eixo, ctrl: n, rel: inferir(doc, res, c), cortes: [], ...resto };
    doc.pecas.push(p); return p;
  }
  function criarGiro(doc, { perfil, eixo, centro, nome, mat, ...resto }) { // perfil [[r,w,s]] absoluto
    const s = GEO.suavizar(perfil, true, 8), R = Math.max(...s.map((p) => p[0])), w0 = Math.min(...s.map((p) => p[1])), w1 = Math.max(...s.map((p) => p[1]));
    const c = [0, 1, 2].map((k) => (k === eixo ? [centro[k] + w0, centro[k] + w1] : [centro[k] - R, centro[k] + R])), res = resolver(doc);
    const rel = inferir(doc, res, c), q = doc.pecas.find((z) => z.tipo === 'casca');
    if (eixo === 1 && q) (q.dados.caixas || []).forEach((k, i) => { if (Math.abs(k.x * doc.cx[0] - centro[0]) < k.r * .5) rel[0] = { t: 'caixa', i, m: arr(2 * R) }; });
    const p = { id: 'p' + doc.seq++, nome: nome || 'Torneado', mat: mat || 'nogueira', tipo: 'giro', eixo, ctrl: perfil.map((q) => [q[0] / R, (q[1] - w0) / (w1 - w0 || 1), q[2] ? 1 : 0]), rel, cortes: [], ...resto };
    doc.pecas.push(p); return p;
  }
  function cortar(doc, id, { ctrl, eixo, de, ate, nome, rep }) {
    const p = achar(doc, id), { lim, n } = normalizar(ctrl), res = resolver(doc), c = caixaDe(eixo, lim, de, ate);
    const ct = { nome: nome || 'Corte', eixo, ctrl: n, rel: inferirCorte(res.caixas[id], c) }; if (rep) ct.rep = rep;
    (p.cortes = p.cortes || []).push(ct); return ct;
  }
  function mudarCaixa(doc, id, cx3, eixos) { // depois de mover ou puxar uma face
    const p = achar(doc, id), fora = depende(doc, id), res = resolver(doc);
    for (const k of eixos || [0, 1, 2]) p.rel[k] = inferirEixo(doc, res, cx3, k, fora);
  }
  function apagar(doc, id) { // quem encostava nela fica onde está
    const res = resolver(doc); doc.pecas = doc.pecas.filter((p) => p.id !== id);
    for (const p of doc.pecas) p.rel.forEach((r, k) => { if ((r.a && r.a.p === id) || (r.b && r.b.p === id)) p.rel[k] = inferirEixo(doc, resolver(doc), res.caixas[p.id], k, depende(doc, p.id)); });
  }

  /* ---------- repetir ---------- */
  function partesRep(rep, e, T) { // e = [lo,hi] da peça no eixo; devolve lista de [lo,hi]
    if (!rep) return [e];
    const [lo, hi] = e, tam = hi - lo;
    if (rep.modo === 'dividir') { const n = Math.max(1, rep.n | 0), f = Math.min(rep.folga || 0, tam / n * .9), s = (tam - f * (n - 1)) / n; return Array.from({ length: n }, (_, i) => [lo + i * (s + f), lo + i * (s + f) + s]); }
    const m = rep.margem || 0, a = m, b = T - m, vao = Math.max(0, b - a); let n = Math.max(1, rep.n | 0);
    if (rep.acompanha && rep.vao0) n = Math.max(1, Math.round(vao / (rep.vao0 / (rep.n + 1))) - 1);
    n = Math.min(n, 200, Math.max(1, Math.floor(vao / Math.max(tam, .1)))); const f = (vao - n * tam) / (n + 1);
    return Array.from({ length: n }, (_, i) => [a + f + i * (tam + f), a + f + i * (tam + f) + tam]);
  }
  function repetir(doc, id, rep) { const p = achar(doc, id); p.rep = rep && rep.modo === 'caixas' ? { modo: 'caixas', ax: 0, n: 2 } : rep ? { ...rep, vao0: doc.cx[rep.ax] - 2 * (rep.margem || 0) } : null; }

  /* ---------- formas ---------- */
  const cache = new Map();
  const guarda = (k, f) => { if (cache.has(k)) { const v = cache.get(k); cache.delete(k); cache.set(k, v); return v; } const v = f(); cache.set(k, v); if (cache.size > 160) cache.delete(cache.keys().next().value); return v; };
  const f2 = (x) => Math.round(x * 50) / 50;
  function perfilDe(p, c) { const [u, v] = PLANO[p.eixo]; return GEO.suavizar(abrir(p.ctrl, c[u], c[v]), true, 8); }
  function malhaDe(p, c, cortes) { // c = caixa de uma cópia, já no lugar
    const o = [c[0][0], c[1][0], c[2][0]], cl = c.map((e, k) => [0, f2(e[1] - e[0])]), lc = (cortes || []).map((x) => ({ eixo: EIXOS[x.eixo], cx: x.cx.map((e, k) => [f2(e[0] - o[k]), f2(e[1] - o[k])]), ctrl: x.ctrl }));
    const ch = JSON.stringify([p.tipo, p.eixo, p.ctrl, cl, p.parede, p.raio, p.volume, p.vivo, lc]);
    const m = guarda(ch, () => {
      const per = perfilDe(p, cl), e = EIXOS[p.eixo], de = 0, ate = cl[p.eixo][1];
      if (p.tipo === 'estofo') { const r = GEO.estofo({ perfil: per, eixo: e, de, ate, raio: p.raio == null ? 40 : p.raio, volume: p.volume || 0, vivo: p.vivo || 0 }); return { corpo: r.corpo, vivo: r.vivo }; }
      if (p.tipo === 'giro') { const ot = [0, 1, 2].filter((k) => k !== p.eixo), R = Math.min(cl[ot[0]][1], cl[ot[1]][1]) / 2, H = cl[p.eixo][1], ce = [0, 0, 0]; ce[ot[0]] = cl[ot[0]][1] / 2; ce[ot[1]] = cl[ot[1]][1] / 2; return { corpo: GEO.giro({ perfil: GEO.suavizar(p.ctrl.map((q) => [q[0] * R, q[1] * H, q[2]]), true, 8), eixo: e, centro: ce, seg: R > 120 ? 64 : 40 }) }; }
      return { corpo: GEO.prisma({ perfil: per, eixo: e, de, ate, parede: p.parede || 0, cortes: lc.map((x) => { const i = EIXOS.indexOf(x.eixo), [u, v] = PLANO[i]; return { perfil: GEO.suavizar(abrir(x.ctrl, x.cx[u], x.cx[v]), true, 8), eixo: x.eixo, de: x.cx[i][0], ate: x.cx[i][1] }; }) }) };
    });
    return { m, o, ch };
  }
  function girarY(m, a) { const c = Math.cos(a), s = Math.sin(a), g = (v) => { const o = new Float32Array(v.length); for (let i = 0; i < v.length; i += 3) { o[i] = v[i] * c + v[i + 2] * s; o[i + 1] = v[i + 1]; o[i + 2] = v[i + 2] * c - v[i] * s; } return o; }; return { pos: g(m.pos), nor: g(m.nor), arestas: g(m.arestas) }; }
  function liga() { // roda de liga pronta, dentro do pneu: o lado de fora fica em y menor
    return guarda('liga', () => {
      const R = GEO.CARRO.roda, r = R.raio, cy = R.larguraPneu / 2, aro = GEO.giro({ perfil: R.aro.map((q) => [q[0], -q[1]]), eixo: 'y', centro: [0, 0, 0], seg: 56 });
      const raio = GEO.prisma({ perfil: R.raios.perfil, eixo: 'y', de: -R.raios.ate, ate: -R.raios.de }), ms = [aro];
      for (let i = 0; i < R.raios.n; i++) ms.push(girarY(raio, i * 2 * Math.PI / R.raios.n));
      return GEO.mover(GEO.juntar(ms), r, cy, r);
    });
  }
  /* Lista para desenhar: [{id, mat, malha, o:[x,y,z], ch}] */
  function formas(doc, res) {
    res = res || resolver(doc); const out = [], [L, P] = doc.cx;
    for (const p of doc.pecas) {
      if (p.tipo === 'casca') { out.push(...formasCasca(doc, p)); continue; }
      const c = res.caixas[p.id], ct = [];
      (p.cortes || []).forEach((x, i) => { const b = res.cortes[p.id][i]; for (const e of partesRep(x.rep, b[x.rep ? x.rep.ax : 0], 0)) { const q = b.map((z) => z.slice()); if (x.rep) q[x.rep.ax] = e; ct.push({ ...x, cx: q }); } });
      const cs = p.rep && p.rep.modo === 'caixas' && doc.pecas.find((z) => z.tipo === 'casca'), tam0 = c[0][1] - c[0][0];
      const lst = cs ? (cs.dados.caixas || []).map((z) => [[z.x * L - tam0 / 2, z.x * L + tam0 / 2], c[1], c[2]]) : p.rep && p.rep.modo !== 'caixas' ? partesRep(p.rep, c[p.rep.ax], doc.cx[p.rep.ax]).map((e) => c.map((z, k) => (k === p.rep.ax ? e : z))) : [c];
      for (const cc of lst) {
        const { m, o, ch } = malhaDe(p, cc, ct), ex = p.esp && p.esp[0], ey = p.esp && p.esp[1];
        const poe = (sx, sy) => { // espelho pelo meio do objeto
          for (const [q, mat, sf] of [[m.corpo, p.mat, ''], [m.vivo, p.mat + '_vivo', '|v'], [p.liga ? liga() : null, 'aco', '|liga']]) {
            if (!q || !q.pos.length) continue; let malha = q, w = o.slice(); const k2 = ch + sf + (sx ? '|x' : '') + (sy ? '|y' : '');
            if (sx || sy) malha = guarda(k2, () => { let z = q; if (sx) z = GEO.espelhar(z, 'x', 0); if (sy) z = GEO.espelhar(z, 'y', 0); return z; });
            if (sx) w[0] = L - w[0]; if (sy) w[1] = P - w[1];
            out.push({ id: p.id, mat, malha, o: w, ch: k2 });
          }
        };
        poe(0, 0); if (ex) poe(1, 0); if (ey) poe(0, 1); if (ex && ey) poe(1, 1);
      }
    }
    return out;
  }

  /* ---------- casca: três linhas viram corpo ---------- */
  function dadosCasca(doc, p) { // pontos guardados de 0 a 1 do objeto (x,z na lateral; x,y em cima; y,z na frente)
    const [L, P, A] = doc.cx, C = GEO.CARRO, d = p.dados, es = (l, a, b) => l.map((q) => [q[0] * a, q[1] * b, q[2] || 0]);
    const rec = (d.recortes || []).map((r) => ({ ...r, perfil: r.vista === 'lado' ? es(r.perfil, L, A) : r.vista === 'cima' ? es(r.perfil, L, P) : es(r.perfil, P, A) }));
    return { ...C, comprimento: L, largura: P, altura: A, yc: P / 2, topo: es(d.topo, L, A), base: es(d.base, L, A), meia: d.meia.map((q) => [q[0] * L, q[1] * P]), secao: d.secao || C.secao, caixas: (d.caixas || []).map((c) => ({ x: c.x * L, z: c.z, r: c.r, fundo: 300 })), recortes: rec, detalhes: [] };
  }
  function paramsCasca(doc, p) { const D = dadosCasca(doc, p); return GEO.montarCarro({ comprimento: D.comprimento, altura: p.solta ? undefined : D.altura, dados: D, suavizar: GEO.suavizar }); }
  function formasCasca(doc, p) {
    const d = p.dados; if (!d.topo || !d.base || !d.meia) return [];
    const ch = 'casca' + JSON.stringify([doc.cx, d, p.solta]);
    const r = guarda(ch, () => GEO.casca(paramsCasca(doc, p))), out = [{ id: p.id, mat: p.mat, malha: r.corpo, o: [0, 0, 0], ch }];
    if (r.internas && r.internas.pos.length) out.push({ id: p.id, mat: 'escuro', malha: r.internas, o: [0, 0, 0], ch: ch + 'i' });
    r.recortes.forEach((x, i) => { const mt = { vidro: 'vidro', farol: 'farol', lanterna: 'lanterna', grade: 'escuro', placa: 'branco' }[x.tipo]; if (x.tipo === 'porta') out.push({ id: p.id, mat: 'friso', malha: x.malha, o: [0, 0, 0], ch: ch + 'r' + i }); else { out.push({ id: p.id, mat: mt || 'vidro', malha: x.malha, o: [0, 0, 0], ch: ch + 'r' + i }); if (x.friso && x.friso.pos && x.friso.pos.length) out.push({ id: p.id, mat: 'friso', malha: x.friso, o: [0, 0, 0], ch: ch + 'f' + i }); } });
    return out;
  }

  /* ---------- lista final ---------- */
  function lista(doc) {
    const res = resolver(doc), l = [];
    for (const p of doc.pecas) {
      if (p.tipo === 'casca') { l.push({ nome: p.nome, q: 1, med: doc.cx.map(Math.round).join(' × ') }); continue; }
      const c = res.caixas[p.id].map((e) => e.slice()); let q = 1;
      if (p.rep && p.rep.modo === 'caixas') q = 2; else if (p.rep) { const s = partesRep(p.rep, c[p.rep.ax], doc.cx[p.rep.ax]); q = s.length; c[p.rep.ax] = s[0]; }
      if (p.esp) q *= (p.esp[0] ? 2 : 1) * (p.esp[1] ? 2 : 1);
      l.push({ id: p.id, nome: p.nome, q, med: c.map((e) => Math.round(e[1] - e[0])).join(' × '), erro: res.erros[p.id] });
    }
    return l;
  }
  Object.assign(M, { novo, achar, resolver, depende, planos, inferir, inferirEixo, trocarRelacao, dizRelacao, limites, normalizar, abrir, caixaDe, criar, criarGiro, cortar, mudarCaixa, apagar, repetir, partesRep, formas, paramsCasca, lista, copia, EIXOS, NOME_EIXO, PLANO });
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.MOD = globalThis.MOD || {}), typeof module !== 'undefined' && module.exports ? Object.assign({}, require('./solido.js'), require('./casca.js')) : globalThis.GEO);
