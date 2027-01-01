/* Roteiros: cada passo diz o que fazer, mostra o guia e sabe se completar sozinho. */
(function (R, M, GEO) {
  const ret = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]];
  const circ = (x, z, r) => [[x + r, z, 1], [x, z + r, 1], [x - r, z, 1], [x, z - r, 1]];
  const C = GEO.CARRO, rodaY = GEO.lugarDasRodas(GEO.montarCarro({ detalhes: false }), {}).find((q) => q[3] < 0);
  const nl = (l, a, b) => l.map((q) => [q[0] / a, q[1] / b, q[2] || 0]);
  const nrec = (r) => ({ ...r, perfil: r.vista === 'lado' ? nl(r.perfil, 4000, 1480) : r.vista === 'cima' ? nl(r.perfil, 4000, 1740) : nl(r.perfil, 1740, 1480) });

  const sofa = { nome: 'Sofá', cx: [2100, 850, 840], chao: true, passos: [
    { t: 'Desenhe a base', x: 'Você está olhando de cima. Arraste de um canto ao outro do guia e depois puxe a seta laranja para cima. Nasce a caixa de madeira que segura o sofá.', a: { f: 'puxar', forma: 'ret', eixo: 2, pos: 120, ate: 260, ctrl: ret(20, 30, 2080, 830) }, p: { nome: 'Estrutura', mat: 'pinus' } },
    { t: 'Tire o miolo', x: 'Em cima da base, arraste o retângulo de dentro e empurre até o fim. Sobra só a moldura.', a: { f: 'cortar', alvo: 'Estrutura', forma: 'ret', eixo: 2, pos: 260, ate: 110, ctrl: ret(90, 100, 2010, 760) } },
    { t: 'Ponha uma percinta', x: 'É a cinta que segura a espuma. Desenhe uma faixa sobre a moldura, da frente ao fundo, e puxe só um pouco.', a: { f: 'puxar', forma: 'ret', eixo: 2, pos: 260, ate: 265, ctrl: ret(150, 30, 210, 830) }, p: { nome: 'Percinta', mat: 'percinta' } },
    { t: 'Repita a percinta', x: 'Escolha 12 e toque em Repetir no vão. Deixe marcado que a quantidade acompanha a medida.', a: { f: 'repetir', alvo: 'Percinta', rep: { modo: 'vao', ax: 0, n: 12, margem: 90, acompanha: true } } },
    { t: 'Levante o encosto', x: 'De cima, desenhe a faixa do fundo e puxe até a altura do guia. Ele já entra com espuma e tecido.', a: { f: 'puxar', forma: 'ret', eixo: 2, pos: 265, ate: 820, ctrl: ret(180, 650, 1920, 850) }, p: { nome: 'Encosto', mat: 'tecido', tipo: 'estofo', raio: 55, volume: 10 } },
    { t: 'Desenhe o braço', x: 'De frente, clique nos pontos da silhueta, um por um. Os pontos redondos viram curva sozinhos. Depois puxe até o fundo.', a: { f: 'puxar', forma: 'linha', eixo: 1, pos: 10, ate: 850, ctrl: [[28, 120], [186, 120], [188, 300], [190, 470, 1], [180, 556, 1], [142, 602, 1], [92, 616, 1], [36, 600, 1], [5, 545, 1], [2, 470, 1], [18, 375, 1], [28, 260, 1]] }, p: { nome: 'Braço', mat: 'tecido', tipo: 'estofo', raio: 22, volume: 5, vivo: 5 } },
    { t: 'Espelhe o braço', x: 'Toque em Espelhar esquerda e direita. Os dois passam a ser o mesmo desenho.', a: { f: 'espelhar', alvo: 'Braço', k: 0 } },
    { t: 'Ponha a espuma do assento', x: 'De frente, desenhe o retângulo entre os braços e puxe até o encosto. Ele gruda nos dois lados, e é isso que faz a medida acompanhar depois.', a: { f: 'puxar', forma: 'ret', eixo: 1, pos: 20, ate: 650, ctrl: ret(190, 265, 1910, 430) }, p: { nome: 'Assento', mat: 'espuma' } },
    { t: 'Estofe o assento', x: 'Clique na espuma e arraste para cima. Ela arredonda, estufa e ganha tecido e cordão.', a: { f: 'estofar', alvo: 'Assento', v: { raio: 45, volume: 20, vivo: 5 } } },
    { t: 'Divida em três lugares', x: 'Escolha 3 e toque em Dividir. Cada almofada continua sendo a mesma peça.', a: { f: 'repetir', alvo: 'Assento', rep: { modo: 'dividir', ax: 0, n: 3, folga: 4 } } },
    { t: 'Almofadas do encosto', x: 'Desenhe na frente do encosto e puxe na sua direção. Elas repetem o estofado e a divisão do assento.', a: { f: 'puxar', forma: 'ret', eixo: 1, pos: 650, ate: 480, ctrl: ret(190, 430, 1910, 765) }, p: { nome: 'Almofada do encosto', mat: 'tecido', tipo: 'estofo', raio: 60, volume: 28, vivo: 5, rep: { modo: 'dividir', ax: 0, n: 3, folga: 6 } } },
    { t: 'Torneie um pé', x: 'Desenhe só metade do pé, encostado no eixo laranja. Ao fechar, ele gira e vira uma peça redonda.', a: { f: 'girar', forma: 'linha', eixo: 2, centro: [110, 110, 0], plano: { eixo: 1, pos: 110 }, ctrl: [[110, 0], [125, 0], [136, 120], [110, 120]] }, p: { nome: 'Pé', mat: 'nogueira' } },
    { t: 'Espelhe o pé', x: 'Espelhe nos dois sentidos: esquerda e direita, frente e fundo. Viram quatro.', a: { f: 'espelhar', alvo: 'Pé', k: [0, 1] } },
    { t: 'Agora mude a medida', x: 'Este é o teste que importa. Passe a largura para 2400 e veja se tudo acompanha: braços, almofadas, percintas e pés.', a: { f: 'medida', cx: [2400, 850, 840] } },
  ] };

  const split = { nome: 'Ar-condicionado', cx: [840, 205, 295], parede: true, passos: [
    { t: 'Desenhe o perfil de lado', x: 'Você está olhando de lado, com a parede à esquerda. Clique nos pontos do guia e depois puxe até a outra ponta.', a: { f: 'puxar', forma: 'linha', eixo: 0, pos: 0, ate: 840, ctrl: [[205, 0], [205, 295], [72, 289.6, 1], [30, 276, 1], [8.6, 244, 1], [1.6, 190, 1], [0.6, 120, 1], [6, 82, 1], [26, 46, 1], [58, 18, 1], [102, 0]] }, p: { nome: 'Carcaça', mat: 'branco' } },
    { t: 'Esvazie a carcaça', x: 'Com a ferramenta Casca, clique na peça. Ela fica oca, com parede de 3 mm.', a: { f: 'oco', alvo: 'Carcaça', parede: 3 } },
    { t: 'Corte a saída de ar', x: 'De frente, desenhe a abertura de baixo e empurre para dentro. O corte segue a curva da frente.', a: { f: 'cortar', alvo: 'Carcaça', forma: 'ret', eixo: 1, pos: 0, ate: 115, ctrl: ret(34, 4, 806, 84) }, extra: [{ f: 'puxar', eixo: 0, pos: 30, ate: 810, ctrl: [[118, 6], [200, 6], [200, 284], [60, 281], [40, 262], [40, 100], [118, 90]], p: { nome: 'Miolo escuro', mat: 'escuro' } }] },
    { t: 'Ponha uma aleta', x: 'Desenhe uma lâmina fina dentro da abertura e puxe para dentro.', a: { f: 'puxar', forma: 'ret', eixo: 1, pos: 56, ate: 112, ctrl: ret(66, 34, 69, 80) }, p: { nome: 'Aleta', mat: 'cinza' } },
    { t: 'Repita as aletas', x: 'Escolha 16 e toque em Repetir no vão, com a quantidade acompanhando a medida.', a: { f: 'repetir', alvo: 'Aleta', rep: { modo: 'vao', ax: 0, n: 16, margem: 34, acompanha: true } } },
    { t: 'Aleta larga da frente', x: 'De lado de novo: desenhe a lâmina curva que direciona o ar e puxe até o outro lado da abertura.', a: { f: 'puxar', forma: 'linha', eixo: 0, pos: 38, ate: 802, ctrl: [[12, 56], [40, 24, 1], [94, 4], [96, 10], [46, 31, 1], [18, 60]] }, p: { nome: 'Aleta larga', mat: 'branco' } },
    { t: 'Abra a entrada de ar', x: 'De cima, desenhe a abertura e empurre um pouco para baixo.', a: { f: 'cortar', alvo: 'Carcaça', forma: 'ret', eixo: 2, pos: 295, ate: 280, ctrl: ret(40, 80, 800, 190) } },
    { t: 'Transforme em grelha', x: 'Divida a abertura em 9 rasgos. É o mesmo Dividir das almofadas do sofá.', a: { f: 'repetir', alvo: 'Carcaça', corte: 1, rep: { modo: 'dividir', ax: 1, n: 9, folga: 6 } } },
    { t: 'Ponha o visor', x: 'De frente, desenhe o visor e puxe só um pouquinho para fora.', a: { f: 'puxar', forma: 'ret', eixo: 1, pos: 3, ate: -2, ctrl: ret(640, 128, 704, 156) }, p: { nome: 'Visor', mat: 'escuro' } },
    { t: 'Agora mude a medida', x: 'Passe a largura para 1000. A abertura, a grelha e a aleta larga esticam, e entram mais aletas finas.', a: { f: 'medida', cx: [1000, 205, 295] } },
  ] };

  const vidro = C.recortes[0], parab = C.recortes[2];
  const carro = { nome: 'Carro', cx: [4000, 1740, 1480], chao: true, passos: [
    { t: 'Linha do teto', x: 'De lado, clique nos pontos da linha de cima, do fundo até o para-choque da frente. São 11 pontos.', a: { f: 'linha', qual: 'topo', forma: 'aberta', eixo: 1, pos: 870, ctrl: C.topo } },
    { t: 'Linha de baixo', x: 'Agora a linha de baixo, também de trás para a frente.', a: { f: 'linha', qual: 'base', forma: 'aberta', eixo: 1, pos: 870, ctrl: C.base } },
    { t: 'Largura, vista de cima', x: 'Desenhe metade da largura. A outra metade espelha, e as três linhas viram a carroceria.', a: { f: 'linha', qual: 'meia', forma: 'aberta', eixo: 2, pos: 600, ctrl: C.meia.map((q) => [q[0], 870 - q[1], 1]) } },
    { t: 'Ajuste o corte de frente', x: 'Arraste as alças para os lados. Elas dizem quanto a cabine fecha em direção ao teto. Mexa em uma e veja, ou siga.', a: { f: 'secao' } },
    { t: 'Abra a roda de trás', x: 'De lado, clique no centro do guia e arraste até a borda. O círculo corta os dois lados.', a: { f: 'caixa', forma: 'circ', eixo: 1, pos: 0, ctrl: circ(630, 310, 362), i: 0 } },
    { t: 'Abra a roda da frente', x: 'O mesmo círculo, na roda da frente.', a: { f: 'caixa', forma: 'circ', eixo: 1, pos: 0, ctrl: circ(3180, 310, 362), i: 1 } },
    { t: 'Vidro da porta da frente', x: 'Desenhe sobre a lataria. O vidro acompanha a curva e aparece dos dois lados.', a: { f: 'recorte', forma: 'linha', eixo: 1, pos: 0, vista: 'lado', tipo: 'vidro', nome: vidro.nome, ctrl: vidro.perfil } },
    { t: 'Para-brisa', x: 'De cima, desenhe o contorno do para-brisa. Ele também cola na curva.', a: { f: 'recorte', forma: 'linha', eixo: 2, pos: 1480, vista: 'cima', tipo: 'vidro', nome: parab.nome, ctrl: parab.perfil } },
    { t: 'Portas e outros vidros', x: 'É o mesmo gesto, mais quatro vezes. Toque em Fazer por mim para pular a repetição.', a: { f: 'resto' } },
    { t: 'Desenhe o pneu', x: 'De frente, desenhe meio perfil do pneu, acima do eixo laranja. Ele gira e vira roda.', a: { f: 'girar', forma: 'linha', eixo: 1, centro: [630, rodaY[1], 310], plano: { eixo: 0, pos: 630 }, ctrl: [[-84, 208], [84, 208], [95, 262, 1], [78, 304, 1], [0, 310, 1], [-78, 304, 1], [-95, 262, 1]].map((q) => [q[0] + rodaY[1], 310 + q[1], q[2] || 0]) }, p: { nome: 'Roda', mat: 'borracha', liga: 1 } },
    { t: 'Ponha as quatro rodas', x: 'Toque em Uma em cada caixa de roda e depois em Espelhar frente e fundo.', a: { f: 'rodas', alvo: 'Roda' } },
    { t: 'Faróis, lanternas e placa', x: 'Detalhes prontos, só para ver o carro inteiro. Toque em Fazer por mim.', a: { f: 'detalhes' } },
    { t: 'Agora mude a medida', x: 'Passe o comprimento para 4400. A lataria estica, e as rodas continuam redondas e no lugar.', a: { f: 'medida', cx: [4400, 1740, 1480] } },
  ] };
  const livre = { nome: 'Vazio', cx: [1200, 600, 750], chao: true, passos: [] };

  const por = (doc, nome) => doc.pecas.find((p) => p.nome === nome);
  const casca = (doc) => doc.pecas.find((p) => p.tipo === 'casca');
  function linha(doc, qual, ctrl) { // ctrl absoluto
    const [L, P, A] = doc.cx; let c = casca(doc);
    if (!c) { c = { id: 'p' + doc.seq++, nome: 'Carroceria', mat: 'pintura', tipo: 'casca', dados: { caixas: [], recortes: [] }, rel: [0, 1, 2].map(() => ({ t: 'estica', a: { p: 'cx', s: 0 }, b: { p: 'cx', s: 1 } })), cortes: [] }; doc.pecas.push(c); }
    const o = ctrl.slice().sort((a, b) => a[0] - b[0]);
    c.dados[qual] = qual === 'meia' ? o.map((q) => [q[0] / L, Math.abs(P / 2 - q[1]) / P]) : nl(o, L, A);
    return c;
  }
  const aberturas = (doc, x, z, r, i) => { const c = casca(doc); if (!c) return; const n = { x: x / doc.cx[0], z, r }; if (i != null && c.dados.caixas[i]) c.dados.caixas[i] = n; else c.dados.caixas.push(n); };
  const recorte = (doc, r) => { const c = casca(doc), [L, P, A] = doc.cx; if (c) c.dados.recortes.push({ ...r, perfil: r.vista === 'lado' ? nl(r.perfil, L, A) : r.vista === 'cima' ? nl(r.perfil, L, P) : nl(r.perfil, P, A) }); };

  /* faz o passo sozinho, na medida de referência */
  function fazer(doc, st) {
    const a = st.a, al = a.alvo && por(doc, a.alvo);
    if (a.f === 'puxar') M.criar(doc, { ctrl: a.ctrl, eixo: a.eixo, de: a.pos, ate: a.ate, ...M.copia(st.p || a.p || {}) });
    else if (a.f === 'cortar' && al) M.cortar(doc, al.id, { ctrl: a.ctrl, eixo: a.eixo, de: a.pos + (a.ate < a.pos ? 6 : -6), ate: a.ate });
    else if (a.f === 'girar') M.criarGiro(doc, { perfil: perfilGiro(a), eixo: a.eixo, centro: a.centro, ...M.copia(st.p || {}) });
    else if (a.f === 'espelhar' && al) { al.esp = al.esp || [0, 0]; for (const k of [].concat(a.k)) al.esp[k] = 1; }
    else if (a.f === 'repetir' && al) { if (a.corte != null) { if (al.cortes[a.corte]) al.cortes[a.corte].rep = { ...a.rep }; } else M.repetir(doc, al.id, a.rep); }
    else if (a.f === 'estofar' && al) Object.assign(al, { tipo: 'estofo', mat: 'tecido' }, a.v);
    else if (a.f === 'oco' && al) al.parede = a.parede;
    else if (a.f === 'linha') linha(doc, a.qual, a.ctrl);
    else if (a.f === 'caixa') aberturas(doc, a.ctrl[1][0], a.ctrl[0][1], a.ctrl[0][0] - a.ctrl[1][0], a.i);
    else if (a.f === 'recorte') recorte(doc, { nome: a.nome, vista: a.vista, tipo: a.tipo, perfil: a.ctrl });
    else if (a.f === 'resto') C.recortes.forEach((r) => { const c = casca(doc); if (c && !c.dados.recortes.some((q) => q.nome === r.nome)) c.dados.recortes.push(nrec(r)); });
    else if (a.f === 'detalhes') C.detalhes.forEach((r) => casca(doc) && casca(doc).dados.recortes.push(nrec(r)));
    else if (a.f === 'rodas' && al) { M.repetir(doc, al.id, { modo: 'caixas' }); al.esp = [0, 1]; }
    else if (a.f === 'medida') doc.cx = a.cx.slice();
    for (const e of st.extra || []) if (!por(doc, e.p.nome)) fazer(doc, { a: e, p: e.p });
  }
  function perfilGiro(a) { // do plano do desenho para [raio, ao longo do eixo]
    const [u, v] = M.PLANO[a.plano.eixo], iu = u === a.eixo; // iu: o eixo corre em u
    return a.ctrl.map((q) => iu ? [Math.max(0, Math.abs(q[1] - a.centro[v])), q[0] - a.centro[u], q[2] || 0] : [Math.max(0, Math.abs(q[0] - a.centro[u])), q[1] - a.centro[v], q[2] || 0]);
  }
  /* guia do passo i na medida atual: refaz o objeto de referência e estica */
  function guia(ex, i, cx) {
    const D = R[ex], st = D.passos[i]; if (!st || !st.a.ctrl) return st ? { ...st.a } : null;
    const a = st.a, f = (k, v) => v * cx[k] / D.cx[k];
    const [u, v] = M.PLANO[(a.plano || a).eixo], igual = cx.every((t, k) => t === D.cx[k]);
    if (igual) return { ...a };
    if (['linha', 'recorte'].includes(a.f)) return { ...a, pos: f(a.eixo, a.pos), ctrl: a.ctrl.map((q) => [f(u, q[0]), f(v, q[1]), q[2] || 0]) };
    if (a.f === 'caixa') { const d = f(0, a.ctrl[1][0]) - a.ctrl[1][0]; return { ...a, ctrl: a.ctrl.map((q) => [q[0] + d, q[1], 1]) }; }
    const ref = M.novo(ex, D.cx); for (let j = 0; j <= i; j++) if (D.passos[j].a.f !== 'medida') fazer(ref, D.passos[j]);
    ref.cx = cx.slice(); const r = M.resolver(ref), nomes = D.passos.slice(0, i + 1);
    if (a.f === 'cortar') { const al = por(ref, a.alvo), n = al.cortes.length - 1, c = r.cortes[al.id][n]; const dir = a.ate < a.pos; return { ...a, pos: dir ? c[a.eixo][1] - 6 : c[a.eixo][0] + 6, ate: dir ? c[a.eixo][0] : c[a.eixo][1], ctrl: M.abrir(al.cortes[n].ctrl, c[u], c[v]) }; }
    const p = por(ref, st.p.nome), c = r.caixas[p.id];
    if (a.f === 'girar') { const o = D.cx.map((t, k) => t / 2), ce = a.centro.map((z, k) => (k === a.eixo ? z : (c[k][0] + c[k][1]) / 2)); return { ...a, centro: ce, plano: { eixo: a.plano.eixo, pos: ce[a.plano.eixo] }, ctrl: a.ctrl.map((q) => [q[0] + ce[u] - a.centro[u], q[1] + ce[v] - a.centro[v], q[2] || 0]) }; }
    const sobe = a.ate > a.pos; return { ...a, pos: c[a.eixo][sobe ? 0 : 1], ate: c[a.eixo][sobe ? 1 : 0], ctrl: M.abrir(p.ctrl, c[u], c[v]) };
  }
  Object.assign(R, { sofa, split, carro, livre, fazer, guia, perfilGiro, linha, aberturas, recorte, por, casca, ret, circ });
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.ROT = globalThis.ROT || {}), typeof module !== 'undefined' && module.exports ? require('./modelo.js') : globalThis.MOD, typeof module !== 'undefined' && module.exports ? Object.assign({}, require('./solido.js'), require('./casca.js')) : globalThis.GEO);
