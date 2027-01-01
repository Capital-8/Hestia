// monta os três objetos só com mouse e botões, como a pessoa faria
import { pagina } from './tela.mjs';
const erro = Number(process.env.ERRO || 0), rr = (() => { let s = 5; return () => (s = (s * 16807) % 2147483647) / 2147483647 * 2 - 1; })(), E = (p) => [p[0] + rr() * erro, p[1] + rr() * erro];
for (const ex of (process.argv[2] || 'sofa,split,carro').split(',')) {
  const t = pagina(process.env.FONE ? { w: 390, h: 460 } : {}), o = process.env.FONE ? { tipo: 'touch' } : {}; t.botao(t.W.document.querySelector(`[data-o=${ex}]`)); let n = 0, toques = 0;
  while (t.P.pass && n++ < 30) {
    const g = t.P.pass.g, passo = t.P.doc.passo, pr = (q) => E(t.P.proj(t.P.uv3(q)).slice(0, 2)); t.calma();
    if (g.ctrl) {
      if (g.forma === 'ret') t.arrastar(pr(g.ctrl[0]), pr(g.ctrl[2]), o); else if (g.forma === 'circ') t.arrastar(pr([g.ctrl[1][0], g.ctrl[0][1]]), pr(g.ctrl[0]), o); else for (const q of g.ctrl) { if (!t.P.sk || t.P.sk.fechado) throw new Error(ex + ' passo ' + (passo + 1) + ': fechou antes, no ponto ' + g.ctrl.indexOf(q)); t.clicar(...pr(q), o); toques++; }
      if (t.P.pass && t.P.pass.g.forma && t.P.doc.passo === passo && !(t.P.sk && t.P.sk.fechado)) throw new Error(ex + ' passo ' + (passo + 1) + ': desenho não fechou, ' + JSON.stringify(t.P.sk && t.P.sk.pts));
      if (t.P.sk && t.P.sk.fechado) { const a = t.P.alcas().find((z) => z.t === 'sk'), p0 = t.P.proj(a.q), k = t.P.sk.eixo, b = a.q.slice(); b[k] += g.ate - g.pos; const q1 = t.P.proj(b); t.arrastar(E(p0.slice(0, 2)), q1.slice(0, 2), o); }
    } else if (g.f === 'repetir') { if (!t.$('dividir')) throw new Error('painel sem repetir'); t.$('qn').value = g.rep.n; t.botao(g.rep.modo === 'dividir' ? 'dividir' : 'novao'); }
    else if (g.f === 'espelhar') { t.botao('espx'); if (t.P.doc.passo === passo) t.botao('espy'); }
    else if (g.f === 'rodas') { t.botao('caixas'); t.botao('espy'); }
    else if (g.f === 'estofar' || g.f === 'oco') { const q = t.P.doc.pecas.find((z) => z.nome === g.alvo), r = t.W.MOD.resolver(t.P.doc).caixas[q.id], c = t.P.proj([(r[0][0] + r[0][1]) / 2, r[1][0], (r[2][0] + r[2][1]) / 2]); g.f === 'oco' ? t.clicar(c[0], c[1], o) : t.arrastar([c[0], c[1]], [c[0], c[1] - 50], o); }
    else if (g.f === 'secao') { const a = t.P.alcas()[3], p = t.P.proj(a.p); t.arrastar(p.slice(0, 2), [p[0] + 14, p[1]], o); }
    else if (g.f === 'medida') t.campo('m0', g.cx[0]); else t.botao('pormim');
    if (t.P.doc.passo === passo) throw new Error(`${ex} passo ${passo + 1} (${g.f}) não completou: ${t.$('recado').textContent}`);
  }
  const d = t.P.doc, D = t.W.ROT[ex], ref = t.W.MOD.novo(ex, D.cx); D.passos.forEach((s) => t.W.ROT.fazer(ref, s)); const a = t.W.MOD.resolver(d), b = t.W.MOD.resolver(ref); let pior = 0; ref.pecas.forEach((p) => { const q = d.pecas.find((z) => z.nome === p.nome); if (!q) throw new Error('falta ' + p.nome); a.caixas[q.id].forEach((e, k) => e.forEach((v, i) => (pior = Math.max(pior, Math.abs(v - b.caixas[p.id][k][i]))))); });
  console.log(ex, 'pronto em', d.passo, 'passos;', d.pecas.length, 'peças; cliques em pontos', toques, '; maior diferença do guia', pior.toFixed(1), 'mm;', t.$('roteiro').querySelector('.menor').textContent, '; cx', d.cx.join('x'), 'erros', JSON.stringify(a.erros));
  void d;
  // desfazer tudo e refazer
  const h = t.P.hist, fim = JSON.stringify(t.P.doc); for (let i = 0; i < h; i++) t.botao('desfazer'); if (t.P.doc.pecas.length) throw new Error('desfazer não voltou ao vazio'); for (let i = 0; i < h; i++) t.botao('refazer'); if (JSON.stringify(t.P.doc) !== fim) throw new Error('refazer diferente');
  t.botao('recomecar'); t.botao('simrec'); if (t.P.doc.pecas.length || t.P.doc.passo) throw new Error('recomeçar falhou');
}
