// node testes/solido.test.mjs
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../solido.js');
let ok = 0, mal = 0; const ver = (nome, c, det = '') => { if (c) ok++; else mal++; console.log((c ? 'ok    ' : 'FALHA ') + nome + (det !== '' ? '  ' + det : '')); };
const perto = (nome, a, b, tol = 1e-3) => ver(nome, Math.abs(a - b) <= Math.abs(b) * tol + 1e-3, `${(a / 1e6).toFixed(4)} x ${(b / 1e6).toFixed(4)} dm3`);
const R = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]], circ = (x, y, r, n = 40) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(i * 2 * Math.PI / n), y + r * Math.sin(i * 2 * Math.PI / n)]);
const ar2 = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
/** arestas sem par (pontos soldados a 0,01 mm), normais, NaN. */
function exame(m) {
  const ids = new Map(), id = (i) => { const k = [0, 1, 2].map((e) => Math.round(m.pos[i + e] * 100 + .137)).join(); let v = ids.get(k); if (v === undefined) ids.set(k, v = ids.size); return v; }, ar = new Map(); let nan = 0, torta = 0, unit = 0;
  for (const k of ['pos', 'nor', 'arestas']) for (const x of m[k]) if (!Number.isFinite(x)) nan++;
  for (let t = 0; t < m.pos.length; t += 9) {
    const a = id(t), b = id(t + 3), c = id(t + 6), p = m.pos; for (const [u, v] of [[a, b], [b, c], [c, a]]) if (u !== v) { const k = u < v ? u + '_' + v : v + '_' + u; ar.set(k, (ar.get(k) || 0) + (u < v ? 1 : -1)); }
    const e = [p[t + 3] - p[t], p[t + 4] - p[t + 1], p[t + 5] - p[t + 2]], f = [p[t + 6] - p[t], p[t + 7] - p[t + 1], p[t + 8] - p[t + 2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n);
    for (let v = 0; v < 9; v += 3) { const q = [m.nor[t + v], m.nor[t + v + 1], m.nor[t + v + 2]]; if (Math.abs(Math.hypot(...q) - 1) > 1e-4) unit++; if (l > .5 && n[0] * q[0] + n[1] * q[1] + n[2] * q[2] < .3 * l) torta++; }
  }
  let soltas = 0; for (const n of ar.values()) if (n) soltas++; return { soltas, nan, torta, unit, tri: m.pos.length / 9 };
}
const boa = (nome, m) => { const e = exame(m); ver(nome + ': fechada, sem NaN, normais certas', e.tri > 0 && !e.soltas && !e.nan && !e.torta && !e.unit, JSON.stringify(e)); };
const some = (nome, m) => ver(nome, m.pos.length === 0);

// prisma
for (const e of 'xyz') { const m = S.prisma({ perfil: R(0, 0, 100, 50), eixo: e, de: 10, ate: 0 }); perto('caixa ' + e, S.volume(m), 50000); boa('caixa ' + e, m); ver('caixa ' + e + ': 12 quinas', m.arestas.length === 72); }
const eleL = [[0, 0], [300, 0], [300, 100], [100, 100], [100, 250], [0, 250]], estrela = Array.from({ length: 14 }, (_, i) => { const a = i * Math.PI / 7, r = i % 2 ? 60 : 140; return [r * Math.cos(a), r * Math.sin(a)]; });
for (const [n, p] of [['L', eleL], ['estrela', estrela], ['horario', eleL.slice().reverse()]]) { const m = S.prisma({ perfil: p, eixo: 'y', de: 0, ate: 80 }); perto(n, S.volume(m), ar2(p) * 80); boa(n, m); }
{ const m = S.prisma({ perfil: R(0, 0, 400, 300), eixo: 'z', de: 0, ate: 200, parede: 5 }); perto('oco', S.volume(m), 400 * 300 * 200 - 390 * 290 * 190); boa('oco', m); }
{ const m = S.prisma({ perfil: eleL, eixo: 'x', de: 0, ate: 200, parede: 10 }); perto('oco em L', S.volume(m), 45000 * 200 - (280 * 80 + 80 * 150) * 180); boa('oco em L', m); }
{ const c = circ(0, 0, 100, 64), m = S.prisma({ perfil: c, eixo: 'z', de: 0, ate: 100, parede: 4 }), k = Math.cos(Math.PI / 64), a = ar2(c); perto('tubo fechado', S.volume(m), a * 100 - a * ((100 * k - 4) / (100 * k)) ** 2 * 92); boa('tubo fechado', m); }
{ const f = circ(50, 50, 20), m = S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 40, cortes: [{ perfil: f, eixo: 'z', de: -5, ate: 50 }] }); perto('furo redondo', S.volume(m), (10000 - ar2(f)) * 40); boa('furo redondo', m); }
{ const m = S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 100, cortes: [{ perfil: R(30, 30, 70, 70), eixo: 'x', de: -9, ate: 109 }, { perfil: R(30, 30, 70, 70), eixo: 'y', de: -9, ate: 109 }, { perfil: R(30, 30, 70, 70), eixo: 'z', de: -9, ate: 109 }] }); perto('3 furos cruzados', S.volume(m), 1e6 - 3 * 1600 * 100 + 2 * 64000); boa('3 furos cruzados', m); }
{ const m = S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 50, parede: 5, cortes: [{ perfil: R(20, 20, 80, 80), eixo: 'z', de: 30, ate: 60 }, { perfil: R(40, 10, 60, 30), eixo: 'y', de: -1, ate: 20 }] }); perto('oco com 2 aberturas', S.volume(m), 1e4 * 50 - 90 * 90 * 40 - 3600 * 5 - 20 * 20 * 5); boa('oco com 2 aberturas', m); }
{ const m = S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 50, cortes: [{ perfil: R(0, 0, 50, 100), eixo: 'z', de: 25, ate: 50 }] }); perto('corte rasante', S.volume(m), 375000); boa('corte rasante', m); }
{ const m = S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 50, cortes: [{ perfil: R(100, 0, 150, 100), eixo: 'z', de: 0, ate: 50 }, { perfil: R(0, 0, 100, 100), eixo: 'z', de: 50, ate: 80 }] }); perto('corte encostado por fora nao tira nada', S.volume(m), 5e5); boa('corte encostado por fora', m); }
{ const m = S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 50, cortes: [{ perfil: R(10, 10, 50, 90), eixo: 'z', de: 20, ate: 60 }, { perfil: R(50, 10, 90, 90), eixo: 'z', de: 20, ate: 60 }, { perfil: R(10, 10, 50, 90), eixo: 'z', de: 20, ate: 60 }] }); perto('cortes vizinhos e repetido', S.volume(m), 5e5 - 80 * 80 * 30); boa('cortes vizinhos e repetido', m); }
{ const m = S.prisma({ perfil: eleL, eixo: 'z', de: 0, ate: 100, cortes: [{ perfil: R(50, 20, 150, 60), eixo: 'z', de: 50, ate: 100 }, { perfil: R(100, 50, 200, 100), eixo: 'z', de: -1, ate: 30 }] }); perto('corte sobre perfil em L', S.volume(m), 45000 * 100 - 4000 * 50 - 5000 * 30); boa('corte sobre perfil em L', m); }
some('corte que cobre tudo', S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 50, cortes: [{ perfil: R(-1, -1, 101, 101), eixo: 'z', de: -1, ate: 60 }] }));
some('corte igual ao solido', S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 50, cortes: [{ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 50 }] }));
{ const g = [[0, 0], [100, 100], [100, 0], [0, 100]], m = S.prisma({ perfil: g, eixo: 'z', de: 0, ate: 10 }); perto('autocruzado (laco de gravata)', S.volume(m), 50000); const e = exame(m); ver('autocruzado sem NaN nem normal errada', !e.nan && !e.torta && !e.soltas, JSON.stringify(e)); const k = S.prisma({ perfil: g, eixo: 'z', de: 0, ate: 30, parede: 3, cortes: [{ perfil: g, eixo: 'x', de: -5, ate: 50 }] }); ver('autocruzado oco e cortado por autocruzado', S.volume(k) > 0 && !exame(k).nan && !exame(k).soltas, JSON.stringify(exame(k))); }
{ const m = S.prisma({ perfil: R(0, 0, 100, 100), eixo: 'z', de: 0, ate: 50, parede: 60 }); perto('parede maior que a peca vira macico', S.volume(m), 5e5); }
const tortas = [undefined, null, [], [[0, 0]], [[0, 0], [10, 0]], [[0, 0], [5, 0], [10, 0]], [[0, 0], [0, 0], [0, 0]], [[0, 0], [NaN, 5], [10, 10]], [[0, 0], [Infinity, 5], [10, 1], [1]], 'abc', 7];
for (const p of tortas) for (const f of [() => S.prisma({ perfil: p, eixo: 'x', de: 0, ate: 10 }), () => S.estofo({ perfil: p, eixo: 'x', de: 0, ate: 10 }).corpo, () => S.giro({ perfil: p, eixo: 'x', centro: [0, 0, 0] }), () => S.prisma({ perfil: R(0, 0, 9, 9), eixo: 'x', de: 0, ate: 10, cortes: [{ perfil: p, eixo: 'y', de: 0, ate: 5 }] })]) { let r; try { r = f(); } catch (e) { r = null; } if (!r || exame(r).nan) ver('entrada torta ' + JSON.stringify(p), false); else ok++; }
for (const f of [() => S.prisma(), () => S.prisma({ perfil: R(0, 0, 9, 9), eixo: 'q', de: 0, ate: 1 }), () => S.prisma({ perfil: R(0, 0, 9, 9), eixo: 'x', de: NaN, ate: 1 }), () => S.prisma({ perfil: R(0, 0, 9, 9), eixo: 'x', de: 1, ate: 1 }), () => S.giro(), () => S.estofo().corpo]) { let v; try { v = f().pos.length; } catch (e) { v = -1; } ver('parametro torto -> vazia', v === 0); }

// sorteio: volume por amostragem de pontos contra o volume da malha
{ let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, dentroDe = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
  const pf = (k, c, r) => k === 0 ? R(c[0] - r, c[1] - r * .7, c[0] + r, c[1] + r * .7) : Array.from({ length: 5 + Math.floor(rnd() * 20) }, (_, i, a) => i).map((i, _, a) => { const t = i * 2 * Math.PI / a.length, q = r * (.5 + .5 * rnd()); return [Math.round(c[0] + q * Math.cos(t)), Math.round(c[1] + q * Math.sin(t))]; });
  const UV = { x: [1, 2, 0], y: [0, 2, 1], z: [0, 1, 2] }; let pior = 0, abertas = 0, nan = 0, torta = 0, tmax = 0; const N = 250;
  for (let k = 0; k < N; k++) { const e = 'xyz'[k % 3], o = { perfil: pf(k % 4 ? 1 : 0, [100, 100], 90), eixo: e, de: 0, ate: 200, cortes: [] }; for (let c = 0; c < 1 + k % 4; c++) { const a = Math.round(rnd() * 150); o.cortes.push({ perfil: pf(rnd() < .5 ? 0 : 1, [60 + rnd() * 80, 60 + rnd() * 80].map(Math.round), 20 + rnd() * 50), eixo: 'xyz'[Math.floor(rnd() * 3)], de: a - 20, ate: a + 60 }); }
    const t = performance.now(), m = S.prisma(o); tmax = Math.max(tmax, performance.now() - t); const x = exame(m); if (x.soltas) abertas++; nan += x.nan; torta += x.torta; let d = 0; const Q = 20000;
    for (let i = 1; i <= Q; i++) { const p = [.8191725134, .6710436067, .5497004779].map((g) => (i * g % 1) * 200), [u, v] = UV[e]; if (dentroDe(o.perfil, p[u], p[v]) && !o.cortes.some((c) => { const [a, b, w] = UV[c.eixo]; return p[w] > c.de && p[w] < c.ate && dentroDe(c.perfil, p[a], p[b]); })) d++; }
    pior = Math.max(pior, Math.abs(d * 8e6 / Q - S.volume(m)) / 8e6); }
  ver(`${N} solidos sorteados com 1 a 4 cortes: volume bate com amostragem`, pior < .012, 'pior ' + (pior * 100).toFixed(2) + '% da caixa'); ver('sorteados: fechados, sem NaN, normais certas', !abertas && !nan && !torta, JSON.stringify({ abertas, nan, torta, tmaxMs: +tmax.toFixed(1) })); }

// suavizar
{ const k = 100, c = S.suavizar([[k, 0, 1], [0, k, 1], [-k, 0, 1], [0, -k, 1]], true, 8), e = Math.max(...c.map((p) => Math.abs(Math.hypot(...p) - k))); ver('4 pontos curvos viram circulo', c.length === 32 && e < .1, 'erro ' + e.toFixed(3) + ' mm'); }
{ const q = S.suavizar(R(0, 0, 10, 5), true); ver('4 quinas ficam iguais', JSON.stringify(q) === JSON.stringify(R(0, 0, 10, 5))); const a = S.suavizar([[0, 0], [100, 0, 1], [110, 10, 1], [110, 200]], false, 10); ver('aberta passa pelos pontos', [[0, 0], [100, 0], [110, 10], [110, 200]].every((p) => a.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9))); const bar = Math.max(...a.map((p) => p[0])) - 110, bz = -Math.min(...a.map((p) => p[1])); ver('sem barriga exagerada ao lado de trecho curto', bar < 8 && bz < 8, `${bar.toFixed(1)} e ${bz.toFixed(1)} mm`); }

// estofo
const braco = S.suavizar([[0, 0], [190, 0], [190, 120], [190, 260, 1], [188, 330, 1], [165, 375, 1], [120, 390, 1], [70, 380, 1], [30, 345, 1], [18, 290, 1], [14, 200, 1], [4, 90, 1]], true, 6);
for (const [n, o] of [['almofada', { perfil: R(0, 0, 620, 640), eixo: 'z', de: 0, ate: 150, raio: 40, volume: 25, vivo: 5 }], ['braco', { perfil: braco, eixo: 'y', de: 0, ate: 850, raio: 30, volume: 12, vivo: 5 }], ['puff', { perfil: circ(0, 0, 250, 48), eixo: 'z', de: 0, ate: 400, raio: 60, volume: 40 }], ['em L', { perfil: eleL.map((p) => [p[0] * 6, p[1] * 6]), eixo: 'z', de: 0, ate: 160 }], ['estrela', { perfil: estrela, eixo: 'x', de: 0, ate: 80, raio: 30, vivo: 3 }], ['fina', { perfil: R(0, 0, 500, 12), eixo: 'x', de: 0, ate: 20 }], ['folha 3 mm', { perfil: R(0, 0, 500, 400), eixo: 'z', de: 0, ate: 3, vivo: 5 }]]) {
  const r = S.estofo(o), m = r.corpo, c = S.caixa(m), w = { x: 0, y: 1, z: 2 }[o.eixo], v = n === 'fina' ? 6 : o.volume ?? 20, us = o.perfil.map((p) => p[0]), iu = w === 0 ? 1 : 0; boa('estofo ' + n, m); if (o.vivo) boa('vivo ' + n, r.vivo); const V = S.volume(m);
  ver(`estofo ${n}: barriga chega em ${v} e lados dentro da caixa`, Math.abs(c.max[w] - o.ate - v) < .01 && Math.abs(c.min[w] - o.de + v) < .01 && c.min[iu] > Math.min(...us) - 1e-2 && c.max[iu] < Math.max(...us) + 1e-2 && (!r.vivo || (S.caixa(r.vivo).min[iu] > Math.min(...us) - .01 && S.caixa(r.vivo).max[iu] < Math.max(...us) + .01)), `volume ${(V / 1e6).toFixed(2)} dm3, caixa ${(ar2(o.perfil) * (o.ate - o.de) / 1e6).toFixed(2)}`); }

// giro
{ const m = S.giro({ perfil: [[0, 0], [20, 0], [15, 100], [0, 100]], eixo: 'z', centro: [5, 6, 7] }), k = 56 / 2 * Math.sin(2 * Math.PI / 56); perto('pe conico', S.volume(m), k * 100 / 3 * (400 + 300 + 225)); boa('pe conico', m); ver('pe conico: 2 aneis de quina', m.arestas.length === 2 * 56 * 6); }
{ for (const e of 'xyz') { const m = S.giro({ perfil: circ(200, 0, 40, 24), eixo: e, centro: [0, 0, 300] }), k = 28 * Math.sin(Math.PI / 28); perto('pneu (rosca) ' + e, S.volume(m), ar2(circ(0, 0, 40, 24)) * 200 * 2 * k); boa('pneu ' + e, m); ver('pneu sem quina', m.arestas.length === 0); } }
boa('giro de 6 lados', S.giro({ perfil: [[0, 0], [20, 0], [20, 50], [0, 50]], eixo: 'y', centro: [0, 0, 0], seg: 6 }));

// malhas
{ const m = S.prisma({ perfil: eleL, eixo: 'y', de: 0, ate: 80, cortes: [{ perfil: circ(50, 50, 20), eixo: 'y', de: -1, ate: 90 }] }), e = S.espelhar(m, 'x', 400), c = S.caixa(e); boa('espelhado', e); perto('espelhado volume', S.volume(e), S.volume(m)); ver('espelhado no lugar', c.min[0] === 500 && c.max[0] === 800); const g = S.mover(m, 10, 20, 30); ver('mover', S.caixa(g).min.join() === '10,20,30'); const j = S.juntar([m, e, null]); perto('juntar', S.volume(j), 2 * S.volume(m)); ver('juntar: tamanho', j.arestas.length === m.arestas.length * 2); ver('vazia nao quebra', S.volume(S.prisma({})) === 0 && S.juntar([]).pos.length === 0); }

// tempo (media de 20, motor ja quente)
const split = S.suavizar([[205, 0], [205, 295], [70, 295], [38, 288, 1], [14, 262, 1], [3, 215, 1], [0, 150, 1], [3, 95, 1], [20, 45, 1], [55, 12, 1], [100, 0]], true, 10);
const grelha = Array.from({ length: 10 }, (_, i) => ({ perfil: R(40, 70 + i * 12, 800, 76 + i * 12), eixo: 'z', de: 285, ate: 300 }));
for (const [n, f] of [['split oco com saida', () => S.prisma({ perfil: split, eixo: 'x', de: 0, ate: 840, parede: 3, cortes: [{ perfil: R(40, 15, 800, 75), eixo: 'y', de: -10, ate: 120 }] })], ['split oco com saida e 10 rasgos', () => S.prisma({ perfil: split, eixo: 'x', de: 0, ate: 840, parede: 3, cortes: [{ perfil: R(40, 15, 800, 75), eixo: 'y', de: -10, ate: 120 }, ...grelha] })], ['almofada com vivo', () => S.estofo({ perfil: R(0, 0, 620, 640), eixo: 'z', de: 0, ate: 150, vivo: 5 })], ['braco com vivo', () => S.estofo({ perfil: braco, eixo: 'y', de: 0, ate: 850, vivo: 5 })], ['roda', () => S.giro({ perfil: circ(260, 0, 50, 40), eixo: 'y', centro: [0, 0, 0] })]]) { let m; const t0 = performance.now(); m = f(); const t1 = performance.now(); for (let i = 0; i < 20; i++) m = f(); const ms = (performance.now() - t1) / 20; m = m.corpo || m; ver('tempo ' + n + ' < 30 ms', ms < 30, `${ms.toFixed(1)} ms (1a vez ${(t1 - t0).toFixed(0)}), ${m.pos.length / 9} triangulos`); boa(n, m); }
console.log(`\n${ok} certos, ${mal} falhas`); process.exit(mal ? 1 : 0);
