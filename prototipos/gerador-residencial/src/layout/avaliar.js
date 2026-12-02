// Avaliação de um candidato: violações duras e penalidades suaves (menor pontuação é melhor).
import { TOL, r3, inter1d, areaInterseccao, sobrepoe, faceBussola, expandir } from './geom.js';
import { TIPOS_UMIDOS, TIPOS_ENTRADA, TIPOS_ANEXO, TIPOS_JANELA_DESEJAVEL, TIPOS_SEM_PROPORCAO } from './padroes.js';

const rr = (s) => ({ x0: s.x, y0: s.y, x1: s.x + s.largura, y1: s.y + s.profundidade });
const LADOS_PLANO = ['S', 'N', 'L', 'O'];

export function ladoMin(ctx, tipo) {
  const { v, regras } = ctx;
  if (regras.tem?.(`comodo.${tipo}.lado_min`) || `comodo.${tipo}.lado_min` in ctx.padroes) return v(`comodo.${tipo}.lado_min`);
  if (tipo === 'circulacao') return v('circulacao.largura_min');
  return v('comodo.lado_min');
}

export function portaMin(ctx, tipoA, tipoB) {
  const banho = (t) => t === 'banheiro' || t === 'lavabo';
  const larg = banho(tipoA) || banho(tipoB) ? ctx.v('porta.largura_min_banheiro') : ctx.v('porta.largura_min');
  return larg + 2 * ctx.v('porta.folga_canto');
}

/** Contatos (parede comum) entre cômodos do mesmo pavimento, com comprimento útil. */
export function contatos(ctx, rooms) {
  const lista = [];
  const exp = new Map(rooms.map((r) => [r.id, { S: 0, N: 0, L: 0, O: 0 }]));
  const gapMax = ctx.te + TOL;
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const A = rooms[i];
      const B = rooms[j];
      if (A.pavimento !== B.pavimento) continue;
      const a = rr(A);
      const b = rr(B);
      const oy = inter1d(a.y0, a.y1, b.y0, b.y1);
      const ox = inter1d(a.x0, a.x1, b.x0, b.x1);
      let comp = 0;
      let la;
      let lb;
      const g1 = b.x0 - a.x1; const g2 = a.x0 - b.x1; const g3 = b.y0 - a.y1; const g4 = a.y0 - b.y1;
      if (oy > TOL && g1 >= -TOL && g1 <= gapMax) { comp = oy; la = 'L'; lb = 'O'; }
      else if (oy > TOL && g2 >= -TOL && g2 <= gapMax) { comp = oy; la = 'O'; lb = 'L'; }
      else if (ox > TOL && g3 >= -TOL && g3 <= gapMax) { comp = ox; la = 'N'; lb = 'S'; }
      else if (ox > TOL && g4 >= -TOL && g4 <= gapMax) { comp = ox; la = 'S'; lb = 'N'; }
      if (comp > TOL) {
        lista.push({ a: A.id, b: B.id, comp, pav: A.pavimento });
        exp.get(A.id)[la] += comp;
        exp.get(B.id)[lb] += comp;
      }
    }
  }
  // exposição externa por lado = comprimento do lado - contatos
  const externo = new Map();
  for (const r of rooms) {
    const c = exp.get(r.id);
    externo.set(r.id, {
      S: Math.max(0, r.largura - c.S), N: Math.max(0, r.largura - c.N),
      L: Math.max(0, r.profundidade - c.L), O: Math.max(0, r.profundidade - c.O),
    });
  }
  return { lista, externo };
}

function exigeJanela(ctx, item) {
  if (!item) return false;
  if (typeof item.exigeJanela === 'boolean') return item.exigeJanela;
  const id = `comodo.${item.tipo}.exige_janela`;
  return ctx.v('comodo.janela_exigida') && (ctx.regras.tem?.(id) || id in ctx.padroes) && ctx.v(id);
}

function janelaNecessaria(ctx, r) {
  const folga = 2 * ctx.v('porta.folga_canto');
  const minimo = ctx.v('janela.largura_min') + folga;
  const total = (r.largura * r.profundidade * ctx.v('janela.area_min_razao')) / ctx.v('janela.altura_padrao') + folga;
  return { minimo, total };
}

export function avaliar(ctx, cand) {
  const { v, brief, rooms } = { v: ctx.v, brief: ctx.brief, rooms: cand.rooms };
  const viol = [];
  const avisos = [];
  let pontos = 0;
  let gravidade = 0;
  const falha = (regra, mensagem, elementos, mag = 1) => {
    viol.push({ regra, mensagem, elementos });
    gravidade += v('layout.gravidade_violacao') * mag;
  };
  const penal = (regra, mensagem, elementos, p) => {
    if (p <= 0) return;
    avisos.push({ regra, mensagem, elementos, penalidade: r3(p) });
    pontos += p;
  };
  const porId = new Map(rooms.map((r) => [r.id, r]));
  const reais = rooms.filter((r) => r.tipo !== 'escada');
  const { lista, externo } = contatos(ctx, rooms);
  const contatoEntre = (a, b) => lista.find((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a));

  // --- cômodo que não coube em nenhum retângulo livre
  for (const it of ctx.itens) {
    if (!porId.has(it.id)) falha('layout.sem_espaco', `${it.id}: não sobrou espaço livre utilizável para o cômodo.`, [it.id]);
  }

  // --- sobreposição (células de eixo)
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      if (rooms[i].pavimento === rooms[j].pavimento && sobrepoe(rooms[i].cell, rooms[j].cell)) {
        falha('layout.sobreposicao', `Cômodos ${rooms[i].id} e ${rooms[j].id} se sobrepõem.`, [rooms[i].id, rooms[j].id]);
      }
    }
  }

  // --- caber no lote
  const lim = ctx.rect;
  const meia = ctx.te / 2;
  for (const r of rooms) {
    const c = expandir(r.cell, meia);
    if (c.x0 < lim.x0 - TOL || c.y0 < lim.y0 - TOL || c.x1 > lim.x1 + TOL || c.y1 > lim.y1 + TOL) {
      falha('lote.recuo_frente', `Cômodo ${r.id} ultrapassa o retângulo útil do lote (lote menos recuos).`, [r.id]);
    }
  }
  const areaCelulas = (pav) => rooms.filter((r) => r.pavimento === pav).reduce((s, r) => s + (r.cell.x1 - r.cell.x0) * (r.cell.y1 - r.cell.y0), 0);
  const lote = brief.lote;
  const areaLote = lote.largura * lote.profundidade;
  if (lote.taxa_ocupacao_max && areaCelulas(0) > lote.taxa_ocupacao_max * areaLote + TOL) {
    falha('brief.lote.taxa_ocupacao_max', `Ocupação do térreo (${areaCelulas(0).toFixed(1)} m²) excede a taxa máxima do lote.`, []);
  }
  if (lote.coef_aproveitamento_max) {
    let tot = 0;
    for (let p = 0; p < ctx.npav; p++) tot += areaCelulas(p);
    if (tot > lote.coef_aproveitamento_max * areaLote + TOL) {
      falha('brief.lote.coef_aproveitamento_max', `Área construída (${tot.toFixed(1)} m²) excede o coeficiente de aproveitamento do lote.`, []);
    }
  }

  // --- área mínima, lado mínimo, janela
  for (const r of reais) {
    const item = ctx.itemPorId.get(r.id);
    const a = r.largura * r.profundidade;
    if (a < item.min - TOL) {
      falha(`comodo.${r.tipo}.area_min`, `${r.id}: área ${a.toFixed(2)} m² abaixo do mínimo de ${item.min} m².`, [r.id]);
    }
    const lm = ladoMin(ctx, r.tipo);
    if (Math.min(r.largura, r.profundidade) < lm - TOL) {
      falha('comodo.lado_min', `${r.id}: lado ${Math.min(r.largura, r.profundidade).toFixed(2)} m abaixo do mínimo de ${lm} m.`, [r.id]);
    }
    if (exigeJanela(ctx, item)) {
      const ex = externo.get(r.id);
      const nec = janelaNecessaria(ctx, r);
      const maior = Math.max(ex.S, ex.N, ex.L, ex.O);
      const soma = ex.S + ex.N + ex.L + ex.O;
      if (maior < nec.minimo - TOL || soma < nec.total - TOL) {
        falha('comodo.janela_exigida', `${r.id}: sem parede externa com comprimento útil para janela (maior trecho ${maior.toFixed(2)} m, total ${soma.toFixed(2)} m, preciso de ${nec.minimo.toFixed(2)} e ${nec.total.toFixed(2)}).`, [r.id]);
      }
    }
  }

  // --- trava respeitada
  for (const r of reais) {
    const t = ctx.itemPorId.get(r.id).trava;
    if (t && (Math.abs(r.x - t.x) > TOL || Math.abs(r.y - t.y) > TOL || Math.abs(r.largura - t.largura) > TOL || Math.abs(r.profundidade - t.profundidade) > TOL)) {
      falha('layout.trava', `${r.id}: posição ou dimensão travada não foi mantida.`, [r.id]);
    }
  }

  // --- projeção do térreo e escada
  if (ctx.npav > 1) {
    const terreo = rooms.filter((r) => r.pavimento === 0);
    for (const r of rooms.filter((q) => q.pavimento > 0)) {
      const cob = terreo.reduce((s, t) => s + areaInterseccao(rr(r), t.cell), 0);
      if (cob < r.largura * r.profundidade - 1e-4) {
        falha('layout.projecao_terreo', `${r.id}: parte do cômodo fica fora da projeção do térreo.`, [r.id]);
      }
    }
    for (let p = 0; p < ctx.npav; p++) {
      const e = porId.get(`escada_p${p}`);
      const ok = lista.some((c) => c.pav === p && (c.a === e.id || c.b === e.id) && c.comp >= v('porta.largura_min') + 2 * v('porta.folga_canto') - TOL);
      if (!ok) falha('layout.escada_acesso', `Escada do pavimento ${p} sem parede comum com comprimento para porta de acesso.`, [e.id]);
    }
  }

  // --- adjacências do brief
  const nec = (a, b) => portaMin(ctx, a.tipo, b.tipo);
  const anexo = (t) => TIPOS_ANEXO.includes(t);
  const satisfaz = (adj) => {
    const A = porId.get(adj.a);
    const B = porId.get(adj.b);
    if (adj.tipo === 'separado') return !contatoEntre(adj.a, adj.b);
    if (A.pavimento !== B.pavimento) return adj.tipo === 'acesso' && !anexo(A.tipo) && !anexo(B.tipo);
    const c = contatoEntre(adj.a, adj.b);
    return !!c && c.comp >= nec(A, B) - TOL;
  };
  for (const adj of brief.adjacencias ?? []) {
    if (!porId.has(adj.a) || !porId.has(adj.b)) continue;
    const ok = satisfaz(adj);
    const obrig = adj.forca === 'obrigatoria';
    if (ok) continue;
    const txt = adj.tipo === 'separado' ? 'devem ficar sem parede comum' : adj.tipo === 'acesso' ? 'precisam de parede comum com folga para porta' : 'precisam de parede em contato';
    if (obrig) falha('layout.adjacencia_obrigatoria', `${adj.a} e ${adj.b} ${txt} (${adj.tipo}, obrigatória).`, [adj.a, adj.b]);
    else penal('layout.adjacencia_desejavel', `${adj.a} e ${adj.b} ${txt} (${adj.tipo}, desejável).`, [adj.a, adj.b], v('layout.peso_adjacencia_desejavel'));
  }

  // --- proporção
  const pmax = v('comodo.proporcao_max');
  const pPeso = ctx.regras.peso?.('comodo.proporcao_max') ?? 1;
  for (const r of reais) {
    if (TIPOS_SEM_PROPORCAO.includes(r.tipo)) continue;
    const razao = Math.max(r.largura, r.profundidade) / Math.min(r.largura, r.profundidade);
    if (razao > pmax + TOL) penal('comodo.proporcao_max', `${r.id} tem proporção ${razao.toFixed(2)}:1, acima do limite ${pmax}:1.`, [r.id], pPeso * (razao - pmax));
  }

  // --- área alvo
  for (const r of reais) {
    const item = ctx.itemPorId.get(r.id);
    if (item.trava) continue;
    const dev = Math.abs(r.largura * r.profundidade - item.alvo) / item.alvo;
    const tol = v('layout.tol_area_alvo');
    if (dev > tol) penal('layout.area_alvo', `${r.id} tem ${(r.largura * r.profundidade).toFixed(1)} m², ${(dev * 100).toFixed(0)}% longe do alvo de ${item.alvo} m².`, [r.id], v('layout.peso_area_alvo') * (dev - tol));
  }

  // --- buracos no volume
  if (cand.buraco > TOL) {
    penal('layout.buraco', `Há ${cand.buraco.toFixed(1)} m² de vazio não ocupado dentro do volume.`, [], v('layout.peso_buraco') * (cand.buraco / (cand.areaVolume || 1)));
  }

  // --- áreas úmidas
  const umidasOn = (brief.preferencias?.areas_umidas_agrupadas ?? true) && v('conforto.areas_umidas_agrupadas');
  if (umidasOn) {
    const peso = ctx.regras.peso?.('conforto.areas_umidas_agrupadas') ?? 1;
    for (let p = 0; p < ctx.npav; p++) {
      const w = reais.filter((r) => r.pavimento === p && TIPOS_UMIDOS.includes(r.tipo));
      if (w.length < 2) continue;
      const pai = new Map(w.map((r) => [r.id, r.id]));
      const raiz = (x) => (pai.get(x) === x ? x : raiz(pai.get(x)));
      for (const c of lista) if (pai.has(c.a) && pai.has(c.b)) pai.set(raiz(c.a), raiz(c.b));
      const comps = new Set(w.map((r) => raiz(r.id))).size;
      if (comps > 1) penal('conforto.areas_umidas_agrupadas', `Áreas úmidas do pavimento ${p} formam ${comps} grupos separados (${w.map((r) => r.id).join(', ')}).`, w.map((r) => r.id), peso * (comps - 1));
    }
    if (ctx.npav > 1) {
      const baixo = reais.filter((r) => r.pavimento === 0 && TIPOS_UMIDOS.includes(r.tipo));
      for (const r of reais.filter((q) => q.pavimento > 0 && TIPOS_UMIDOS.includes(q.tipo))) {
        const sobre = baixo.some((b) => areaInterseccao(rr(r), rr(b)) > TOL);
        if (!sobre) penal('conforto.areas_umidas_agrupadas', `${r.id} não fica sobre nenhuma área úmida do térreo.`, [r.id], peso * v('layout.fracao_umidas_empilhadas'));
      }
    }
  }

  // --- orientação preferida
  for (const r of reais) {
    const item = ctx.itemPorId.get(r.id);
    if (!item.orient?.length) continue;
    const ex = externo.get(r.id);
    const minimo = janelaNecessaria(ctx, r).minimo;
    const faces = LADOS_PLANO.filter((l) => ex[l] >= minimo - TOL).map((l) => faceBussola(l, ctx.norte));
    if (!faces.some((f) => item.orient.includes(f))) {
      penal('layout.orientacao_preferida', `${r.id} prefere fachada ${item.orient.join('/')} e só tem ${faces.length ? faces.join('/') : 'nenhuma fachada útil'}.`, [r.id], v('layout.peso_orientacao'));
    }
  }

  // --- janela desejável em áreas de serviço
  for (const r of reais) {
    if (!TIPOS_JANELA_DESEJAVEL.includes(r.tipo)) continue;
    const ex = externo.get(r.id);
    if (Math.max(ex.S, ex.N, ex.L, ex.O) < janelaNecessaria(ctx, r).minimo - TOL) {
      penal('layout.janela_servico', `${r.id} não tem parede externa para janela (ventilação só por duto).`, [r.id], v('layout.peso_janela_servico'));
    }
  }

  // --- entrada pela rua e circulação
  const faceRua = ctx.faceRua;
  const portaE = v('porta.largura_min') + 2 * v('porta.folga_canto');
  const terreoRooms = rooms.filter((r) => r.pavimento === 0 && r.tipo !== 'escada');
  const candEntrada = terreoRooms.filter((r) => externo.get(r.id)[faceRua] >= portaE - TOL);
  const pref = candEntrada.filter((r) => TIPOS_ENTRADA.includes(r.tipo));
  const adjac = new Map(rooms.map((r) => [r.id, []]));
  for (const c of lista) {
    if (c.comp >= nec(porId.get(c.a), porId.get(c.b)) - TOL) { adjac.get(c.a).push(c.b); adjac.get(c.b).push(c.a); }
  }
  for (let p = 1; p < ctx.npav; p++) { adjac.get(`escada_p${p - 1}`).push(`escada_p${p}`); adjac.get(`escada_p${p}`).push(`escada_p${p - 1}`); }
  const bfs = (ini) => {
    const d = new Map([[ini, 0]]);
    const fila = [ini];
    while (fila.length) {
      const x = fila.shift();
      for (const y of adjac.get(x)) if (!d.has(y)) { d.set(y, d.get(x) + 1); fila.push(y); }
    }
    return d;
  };
  const pesoEntrada = v('layout.peso_entrada');
  if (!pref.length) {
    penal('layout.entrada_pela_rua', `Nenhuma sala/hall/varanda tem parede voltada para a rua (${faceRua}) com folga para a porta de entrada.`, [], pesoEntrada);
  }
  if ((brief.preferencias?.circulacao_minima ?? true) && reais.length) {
    const origens = (pref.length ? pref : candEntrada.length ? candEntrada : terreoRooms).map((r) => r.id);
    let melhor = null;
    for (const o of origens) {
      const d = bfs(o);
      let soma = 0;
      let inalc = 0;
      for (const r of reais) {
        if (r.id === o) continue;
        if (!d.has(r.id)) { inalc++; soma += v('layout.saltos_inalcancavel'); } else soma += Math.max(0, d.get(r.id) - 1);
      }
      if (!melhor || soma < melhor.soma) melhor = { o, soma, inalc };
    }
    if (melhor && melhor.soma > 0) {
      const media = melhor.soma / Math.max(1, reais.length - 1);
      penal('layout.circulacao_curta', `Percurso médio da entrada (${melhor.o}) tem ${media.toFixed(2)} cômodos intermediários${melhor.inalc ? `; ${melhor.inalc} cômodo(s) sem ligação por porta` : ''}.`, [melhor.o], v('layout.peso_circulacao') * media);
    }
  }

  return { violacoes: viol, avisos, pontuacao: pontos, gravidade, contatos: lista };
}
