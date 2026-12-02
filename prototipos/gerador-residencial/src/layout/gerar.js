// Motor de layout: gera candidatos de planta por divisão recursiva (treemap) com restrições
// duras (descartam) e suaves (pontuam). Determinístico: PRNG com semente.
import { criarPrng, derivar, escolher, embaralhar } from './prng.js';
import {
  PADROES, criarConsulta, TIPOS_UMIDOS, PREFERENCIA_PAVIMENTO, FLEXIVEIS_PAVIMENTO, ORDEM_SUBIR,
  ANCORAS_VOLUME, ESTILO_PADRAO, TIPOS_ANEXO,
} from './padroes.js';
import {
  TOL, r3, area, decompor, fatiar, uniao, derivarParedes, areaInterseccao,
} from './geom.js';
import { avaliar, ladoMin } from './avaliar.js';

const FACES = ['S', 'N', 'L', 'O'];

// ------------------------------------------------------------------ entrada e contexto

function validarEntrada(brief, n) {
  if (!brief || typeof brief !== 'object') throw new Error('gerarCandidatos: brief ausente.');
  if (!brief.lote) throw new Error('gerarCandidatos: lote nulo; informe lote.largura, lote.profundidade e lote.rua.');
  const { lote } = brief;
  if (!(lote.largura > 0) || !(lote.profundidade > 0)) throw new Error('gerarCandidatos: lote com largura/profundidade inválidas.');
  if (!FACES.includes(lote.rua)) throw new Error('gerarCandidatos: lote.rua deve ser S, N, L ou O.');
  if (!brief.pavimentos || !Number.isInteger(brief.pavimentos.quantidade)) throw new Error('gerarCandidatos: pavimentos.quantidade ausente.');
  const q = brief.pavimentos.quantidade;
  if (q < 1) throw new Error('gerarCandidatos: ao menos 1 pavimento.');
  if (q > 2) throw new Error(`gerarCandidatos: ${q} pavimentos está fora do escopo da v1 (máximo 2).`);
  if (!Array.isArray(brief.comodos) || !brief.comodos.length) throw new Error('gerarCandidatos: brief sem cômodos.');
  if (q === 2 && brief.comodos.length < 2) throw new Error('gerarCandidatos: com 2 pavimentos são necessários ao menos 2 cômodos.');
  if (!Number.isInteger(n) || n < 1) throw new Error('gerarCandidatos: n deve ser inteiro >= 1.');
  const ids = new Set();
  for (const c of brief.comodos) {
    if (ids.has(c.id)) throw new Error(`gerarCandidatos: id de cômodo duplicado: ${c.id}.`);
    ids.add(c.id);
    if (c.pavimento != null && c.pavimento >= q) throw new Error(`gerarCandidatos: cômodo ${c.id} no pavimento ${c.pavimento}, mas a casa tem ${q}.`);
  }
  for (const a of brief.adjacencias ?? []) {
    if (!ids.has(a.a) || !ids.has(a.b)) throw new Error(`gerarCandidatos: adjacência cita cômodo inexistente (${a.a}, ${a.b}).`);
  }
  for (const t of brief.preferencias?.travas ?? []) {
    if (!ids.has(t.comodo)) throw new Error(`gerarCandidatos: trava cita cômodo inexistente (${t.comodo}).`);
    if (t.pavimento != null && t.pavimento >= q) throw new Error(`gerarCandidatos: trava de ${t.comodo} em pavimento inexistente.`);
  }
}

function retanguloUtil(lote, v, regras) {
  const rec = lote.recuos ?? {};
  const rf = rec.frente ?? v('lote.recuo_frente');
  const rb = rec.fundos ?? v('lote.recuo_fundos');
  const rl = rec.laterais ?? v('lote.recuo_laterais');
  const { largura: L, profundidade: P } = lote;
  let r;
  if (lote.rua === 'S') r = { x0: rl, x1: L - rl, y0: rf, y1: P - rb };
  else if (lote.rua === 'N') r = { x0: rl, x1: L - rl, y0: rb, y1: P - rf };
  else if (lote.rua === 'L') r = { x0: rb, x1: L - rf, y0: rl, y1: P - rl };
  else r = { x0: rf, x1: L - rb, y0: rl, y1: P - rl };
  if (r.x1 - r.x0 <= 0 || r.y1 - r.y0 <= 0) throw new Error('gerarCandidatos: os recuos consomem todo o lote; não há retângulo útil.');
  return r;
}

function criarContexto(brief, regras) {
  const v = criarConsulta(regras);
  const te = v('estrutura.espessura_externa');
  const ti = v('estrutura.espessura_interna');
  const npav = brief.pavimentos.quantidade;
  const peDireito = brief.pavimentos.pe_direito ?? 2.8; // default do esquema do brief
  const laje = brief.pavimentos.espessura_laje ?? 0.15; // default do esquema do brief
  const rect = retanguloUtil(brief.lote, v, regras);
  const travas = new Map();
  for (const t of brief.preferencias?.travas ?? []) travas.set(t.comodo, t);

  const itens = brief.comodos.map((c) => {
    const alvo = c.area_alvo ?? v(`comodo.${c.tipo}.area_alvo`);
    const min = Math.max(c.area_min ?? 0, v(`comodo.${c.tipo}.area_min`));
    const t = travas.get(c.id);
    const completa = t && [t.x, t.y, t.largura, t.profundidade].every((q) => typeof q === 'number');
    return {
      id: c.id, tipo: c.tipo, alvo, min,
      peso: Math.max(alvo, min * v('layout.margem_area_min')),
      exigeJanela: c.exige_janela, orient: c.orientacao_preferida,
      pavExplicito: t?.pavimento ?? c.pavimento ?? null,
      trava: completa ? { x: t.x, y: t.y, largura: t.largura, profundidade: t.profundidade } : null,
    };
  });
  const itemPorId = new Map(itens.map((i) => [i.id, i]));

  // escada (reservada como cômodo em cada pavimento)
  let escada = null;
  if (npav > 1) {
    const H = peDireito + laje;
    const nEsp = Math.ceil(H / v('escada.espelho_max') - TOL);
    const e = H / nEsp;
    const BLONDEL_FATOR_ESPELHO = 2; // fórmula 2e + p
    const p = Math.max((v('escada.blondel_min') + v('escada.blondel_max')) / 2 - BLONDEL_FATOR_ESPELHO * e, v('escada.piso_min'));
    const larg = v('escada.largura_min');
    const comp = (nEsp - 1) * p + larg * v('escada.patamar_razao_largura');
    const meia = (te + ti) / 2;
    escada = { larg: r3(larg), comp: r3(comp), espelho: e, piso: p, degraus: nEsp, folga: meia };
  }
  const lados = [...new Set(itens.map((i) => ladoMin({ v, regras, padroes: PADROES }, i.tipo)))];
  const ctx = {
    brief, regras, v, padroes: PADROES, te, ti, npav, peDireito, laje, rect, itens, itemPorId, escada,
    norte: brief.lote.norte_graus ?? 0,
    faceRua: brief.lote.rua,
    // célula mínima de eixo a eixo capaz de abrigar um cômodo
    minCelula: Math.min(...lados) + ti,
    fatorParedes: v('layout.fator_paredes'),
    capOcupacao: brief.lote.taxa_ocupacao_max ? brief.lote.taxa_ocupacao_max * brief.lote.largura * brief.lote.profundidade : Infinity,
    fatiar: { probCorteLongo: v('layout.prob_corte_longo'), forcaBalanceamento: v('layout.forca_balanceamento') },
  };
  ctx.pavBase = pavimentosBase(ctx);
  return ctx;
}

// ------------------------------------------------------------------ distribuição por pavimento

function pavimentosBase(ctx) {
  const { itens, npav, brief } = ctx;
  const pav = new Map();
  if (npav === 1) { for (const i of itens) pav.set(i.id, 0); return pav; }
  const adj = (brief.adjacencias ?? []).filter((a) => a.forca === 'obrigatoria' && a.tipo !== 'separado');
  const parceiros = (id) => adj.filter((a) => a.a === id || a.b === id).map((a) => (a.a === id ? a.b : a.a));
  for (const i of itens) {
    if (i.pavExplicito != null) pav.set(i.id, i.pavExplicito);
    else if (PREFERENCIA_PAVIMENTO[i.tipo] === 'terreo') pav.set(i.id, 0);
    else if (PREFERENCIA_PAVIMENTO[i.tipo] === 'superior') pav.set(i.id, npav - 1);
  }
  const seguidores = itens.filter((i) => !pav.has(i.id));
  for (let passo = 0; passo < seguidores.length + 1; passo++) {
    for (const i of seguidores) {
      if (pav.has(i.id)) continue;
      const p = parceiros(i.id).find((q) => pav.has(q));
      if (p) pav.set(i.id, pav.get(p));
    }
  }
  for (const i of seguidores) {
    if (pav.has(i.id)) continue;
    if (i.tipo === 'banheiro') {
      const jaTem = itens.some((q) => q.id !== i.id && (q.tipo === 'banheiro' || q.tipo === 'lavabo') && pav.get(q.id) === 0);
      pav.set(i.id, jaTem ? npav - 1 : 0);
    } else pav.set(i.id, npav - 1);
  }
  // cômodos flexíveis acompanham parceiro obrigatório de outro pavimento
  for (const i of itens) {
    if (i.pavExplicito != null || !FLEXIVEIS_PAVIMENTO.includes(i.tipo)) continue;
    const p = parceiros(i.id).find((q) => pav.get(q) !== pav.get(i.id) && (TIPOS_ANEXO.includes(i.tipo)));
    if (p) pav.set(i.id, pav.get(p));
  }
  garantirNaoVazio(ctx, pav);
  return pav;
}

function garantirNaoVazio(ctx, pav) {
  const { itens, npav } = ctx;
  const livres = itens.filter((i) => i.pavExplicito == null);
  for (const alvo of [npav - 1, 0]) {
    if (itens.some((i) => pav.get(i.id) === alvo)) continue;
    const ordem = alvo === 0 ? [...ORDEM_SUBIR].reverse() : ORDEM_SUBIR;
    const escolhido = ordem.map((t) => livres.find((i) => i.tipo === t && pav.get(i.id) !== alvo)).find(Boolean) ?? livres.find((i) => pav.get(i.id) !== alvo);
    if (escolhido) pav.set(escolhido.id, alvo);
  }
}

function perturbar(ctx, rng) {
  const pav = new Map(ctx.pavBase);
  if (ctx.npav < 2 || rng() >= ctx.v('layout.prob_perturbar_pavimento')) return pav;
  const flex = ctx.itens.filter((i) => i.pavExplicito == null && FLEXIVEIS_PAVIMENTO.includes(i.tipo));
  if (!flex.length) return pav;
  const i = escolher(rng, flex);
  const antes = pav.get(i.id);
  const resto = ctx.itens.filter((q) => q.id !== i.id && pav.get(q.id) === antes).length;
  if (resto === 0) return pav;
  pav.set(i.id, antes === 0 ? ctx.npav - 1 : 0);
  return pav;
}

// ------------------------------------------------------------------ ordem por grafo de adjacência

function ordenarPorGrafo(ctx, rng, itens) {
  const ids = new Set(itens.map((i) => i.id));
  const viz = new Map(itens.map((i) => [i.id, new Set()]));
  const liga = (a, b) => { if (ids.has(a) && ids.has(b) && a !== b) { viz.get(a).add(b); viz.get(b).add(a); } };
  for (const a of ctx.brief.adjacencias ?? []) if (a.tipo !== 'separado') liga(a.a, a.b);
  if ((ctx.brief.preferencias?.areas_umidas_agrupadas ?? true) && ctx.v('conforto.areas_umidas_agrupadas')) {
    const w = itens.filter((i) => TIPOS_UMIDOS.includes(i.tipo));
    for (const a of w) for (const b of w) liga(a.id, b.id);
  }
  const vis = new Set();
  const ordem = [];
  const visita = (id) => {
    vis.add(id);
    ordem.push(id);
    for (const n of embaralhar(rng, [...viz.get(id)])) if (!vis.has(n)) visita(n);
  };
  for (const i of embaralhar(rng, itens)) if (!vis.has(i.id)) visita(i.id);
  const porId = new Map(itens.map((i) => [i.id, i]));
  const lista = ordem.map((id) => porId.get(id));
  return rng() < 0.5 ? lista.reverse() : lista;
}

// ------------------------------------------------------------------ montagem de uma tentativa

function celulaFixa(ctx, t) {
  const m = ctx.ti / 2;
  return { x0: r3(t.x - m), y0: r3(t.y - m), x1: r3(t.x + t.largura + m), y1: r3(t.y + t.profundidade + m) };
}

function distribuirEmRetangulos(itens, rects) {
  const grupos = rects.map(() => []);
  if (!rects.length || !itens.length) return grupos;
  const totalPeso = itens.reduce((s, i) => s + i.peso, 0);
  const totalArea = rects.reduce((s, r) => s + area(r), 0);
  const limites = [];
  let ac = 0;
  for (const r of rects) { ac += (area(r) / totalArea) * totalPeso; limites.push(ac); }
  let cum = 0;
  for (const it of itens) {
    const meio = cum + it.peso / 2;
    cum += it.peso;
    let k = limites.findIndex((l) => meio <= l);
    if (k < 0) k = rects.length - 1;
    grupos[k].push(it);
  }
  // garante ao menos um item por retângulo, quando há itens suficientes
  for (let i = 0; i < grupos.length && itens.length >= rects.length; i++) {
    if (grupos[i].length) continue;
    let j = -1;
    for (let d = 1; d < grupos.length && j < 0; d++) {
      if (i + d < grupos.length && grupos[i + d].length > 1) j = i + d;
      else if (i - d >= 0 && grupos[i - d].length > 1) j = i - d;
    }
    if (j < 0) break;
    if (j > i) { for (let k = j; k > i; k--) grupos[k - 1].push(grupos[k].shift()); }
    else { for (let k = j; k < i; k++) grupos[k + 1].unshift(grupos[k].pop()); }
  }
  return grupos;
}

function tentar(ctx, rng) {
  const { npav, te, ti, rect, v, escada } = ctx;
  const pav = perturbar(ctx, rng);
  const porPav = Array.from({ length: npav }, () => ({ livres: [], fixos: [] }));
  for (const i of ctx.itens) porPav[pav.get(i.id)][i.trava ? 'fixos' : 'livres'].push(i);
  const celulasFixas = porPav.map((p) => p.fixos.map((i) => ({ item: i, ...celulaFixa(ctx, i.trava) })));

  // dimensões da escada (célula de eixo)
  let orient = null;
  let dEsc = null;
  if (escada) {
    orient = rng() < 0.5 ? 'y' : 'x';
    const cw = escada.larg + escada.folga;
    const cl = escada.comp + escada.folga;
    dEsc = orient === 'y' ? { dx: r3(cw), dy: r3(cl) } : { dx: r3(cl), dy: r3(cw) };
  }
  const fator = 1 + ctx.fatorParedes;
  const nec = porPav.map((p, k) => p.livres.reduce((s, i) => s + i.peso, 0)
    + celulasFixas[k].reduce((s, c) => s + area(c), 0) + (escada ? escada.larg * escada.comp : 0));
  const rw = rect.x1 - rect.x0;
  const rd = rect.y1 - rect.y0;
  const A = Math.min(Math.max(...nec) * fator, rw * rd, ctx.capOcupacao);
  const asp = v('layout.aspecto_min') + rng() * (v('layout.aspecto_max') - v('layout.aspecto_min'));
  let W = Math.sqrt(A * asp);
  let D = A / W;
  if (dEsc) { W = Math.max(W, dEsc.dx + ctx.minCelula + te); D = Math.max(D, dEsc.dy + ctx.minCelula + te); }
  W = Math.min(W, rw);
  D = Math.min(D, rd);
  const X = rect.x0 + escolher(rng, ANCORAS_VOLUME) * (rw - W);
  const Y = rect.y0 + escolher(rng, ANCORAS_VOLUME) * (rd - D);
  let Fc = { x0: r3(X + te / 2), y0: r3(Y + te / 2), x1: r3(X + W - te / 2), y1: r3(Y + D - te / 2) };
  const todasFixas = celulasFixas.flat();
  if (todasFixas.length) Fc = uniao([Fc, ...todasFixas]);

  // célula da escada no canto escolhido
  let celEsc = null;
  const cantoX = rng() < 0.5 ? 'lo' : 'hi';
  const cantoY = rng() < 0.5 ? 'lo' : 'hi';
  if (dEsc) {
    const x0 = cantoX === 'lo' ? Fc.x0 : Fc.x1 - dEsc.dx;
    const y0 = cantoY === 'lo' ? Fc.y0 : Fc.y1 - dEsc.dy;
    celEsc = { x0: r3(x0), y0: r3(y0), x1: r3(x0 + dEsc.dx), y1: r3(y0 + dEsc.dy) };
  }

  const areaFc = area(Fc);
  const andares = [];
  const cells = [];
  let buracoTotal = 0;
  let areaVolume = 0;
  for (let k = 0; k < npav; k++) {
    let Fk = Fc;
    if (k > 0 && !celulasFixas[k].length && celEsc) {
      const razao = (nec[k] * fator) / (area(Fc) + te * (Fc.x1 - Fc.x0 + Fc.y1 - Fc.y0));
      if (razao < v('layout.limiar_reducao_superior')) {
        const eixo = rng() < 0.5 ? 'x' : 'y';
        if (eixo === 'x') {
          const len = Fc.x1 - Fc.x0;
          const novo = Math.min(len, Math.max(len * razao, dEsc.dx + ctx.minCelula));
          Fk = cantoX === 'lo' ? { ...Fc, x1: r3(Fc.x0 + novo) } : { ...Fc, x0: r3(Fc.x1 - novo) };
        } else {
          const len = Fc.y1 - Fc.y0;
          const novo = Math.min(len, Math.max(len * razao, dEsc.dy + ctx.minCelula));
          Fk = cantoY === 'lo' ? { ...Fc, y1: r3(Fc.y0 + novo) } : { ...Fc, y0: r3(Fc.y1 - novo) };
        }
      }
    }
    const obst = [...(celEsc ? [celEsc] : []), ...celulasFixas[k]];
    const livres = decompor(Fk, obst, rng() < 0.5);
    const usaveis = [];
    let buraco = 0;
    for (const r of livres) {
      if (r.x1 - r.x0 < ctx.minCelula - TOL || r.y1 - r.y0 < ctx.minCelula - TOL) buraco += area(r);
      else usaveis.push(r);
    }
    const ordenados = ordenarPorGrafo(ctx, rng, porPav[k].livres);
    const grupos = distribuirEmRetangulos(ordenados, usaveis);
    const lista = [];
    usaveis.forEach((r, i) => {
      if (!grupos[i].length) { buraco += area(r); return; }
      lista.push(...fatiar(rng, grupos[i].map((it) => ({ id: it.id, peso: it.peso })), r, ctx.fatiar));
    });
    const celK = lista.map((c) => ({ ...c, pav: k, tipo: ctx.itemPorId.get(c.id).tipo }));
    for (const f of celulasFixas[k]) celK.push({ id: f.item.id, tipo: f.item.tipo, pav: k, x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1, fixo: f.item.trava });
    if (celEsc) celK.push({ id: `escada_p${k}`, tipo: 'escada', pav: k, ...celEsc });
    cells.push(celK);
    andares.push({ Fk });
    buracoTotal += buraco;
    areaVolume += area(Fk);
  }
  return { cells, orient, buraco: buracoTotal, areaVolume, andares };
}

// ------------------------------------------------------------------ células -> cômodos

function montarComodos(ctx, cand) {
  const { te, ti } = ctx;
  const rooms = [];
  for (const celK of cand.cells) {
    for (const c of celK) {
      let inner;
      if (c.fixo) {
        inner = { x0: c.fixo.x, y0: c.fixo.y, x1: c.fixo.x + c.fixo.largura, y1: c.fixo.y + c.fixo.profundidade };
      } else {
        const cobre = (lado) => {
          let tot = 0;
          for (const o of celK) {
            if (o === c) continue;
            if (lado === 'x0' && Math.abs(o.x1 - c.x0) < TOL) tot += Math.max(0, Math.min(o.y1, c.y1) - Math.max(o.y0, c.y0));
            if (lado === 'x1' && Math.abs(o.x0 - c.x1) < TOL) tot += Math.max(0, Math.min(o.y1, c.y1) - Math.max(o.y0, c.y0));
            if (lado === 'y0' && Math.abs(o.y1 - c.y0) < TOL) tot += Math.max(0, Math.min(o.x1, c.x1) - Math.max(o.x0, c.x0));
            if (lado === 'y1' && Math.abs(o.y0 - c.y1) < TOL) tot += Math.max(0, Math.min(o.x1, c.x1) - Math.max(o.x0, c.x0));
          }
          const comp = lado[0] === 'x' ? c.y1 - c.y0 : c.x1 - c.x0;
          return tot >= comp - TOL ? ti / 2 : te / 2;
        };
        inner = { x0: r3(c.x0 + cobre('x0')), y0: r3(c.y0 + cobre('y0')), x1: r3(c.x1 - cobre('x1')), y1: r3(c.y1 - cobre('y1')) };
      }
      rooms.push({
        id: c.id, tipo: c.tipo, pavimento: c.pav, x: r3(inner.x0), y: r3(inner.y0),
        largura: r3(inner.x1 - inner.x0), profundidade: r3(inner.y1 - inner.y0),
        cell: { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 },
      });
    }
  }
  // o vazio da escada tem de ser idêntico em todos os pavimentos
  const e0 = rooms.find((r) => r.id === 'escada_p0');
  if (e0) for (const r of rooms) if (r.tipo === 'escada') { r.x = e0.x; r.y = e0.y; r.largura = e0.largura; r.profundidade = e0.profundidade; }
  return rooms;
}

// ------------------------------------------------------------------ saída

const assinaturaGeo = (rooms) => rooms.map((r) => `${r.id}:${r.pavimento}:${r.x},${r.y},${r.largura},${r.profundidade}`).sort().join('|');
const assinaturaTopo = (av) => av.contatos.map((c) => `${c.a}-${c.b}`).sort().join('|');

function montarLayout(ctx, reg, semente) {
  const { cand, rooms, av } = reg;
  const paredes = [];
  for (let k = 0; k < ctx.npav; k++) {
    paredes.push(...derivarParedes(cand.cells[k], { pav: k, te: ctx.te, ti: ctx.ti, norte: ctx.norte }));
  }
  const comodos = rooms.map(({ cell, ...r }) => r)
    .sort((a, b) => a.pavimento - b.pavimento || (a.tipo === 'escada') - (b.tipo === 'escada') || a.id.localeCompare(b.id));
  const meta = { semente, pontuacao: r3(av.pontuacao), avisos: av.avisos };
  if (av.violacoes.length) meta.violacoes = av.violacoes;
  return {
    schema: 'hestia-layout/1',
    pavimentos: Array.from({ length: ctx.npav }, (_, k) => ({ indice: k, cota: r3(k * (ctx.peDireito + ctx.laje)), pe_direito: ctx.peDireito })),
    comodos,
    paredes,
    aberturas: [],
    escadas: [],
    fachadas: { estilo: { ...ESTILO_PADRAO, ...(ctx.brief.estilo_fachada ?? {}) }, eixos: [], elementos: [] },
    meta,
  };
}

/**
 * @param {object} brief hestia-brief/1
 * @param {object} regras resultado de carregarRegras
 * @param {number} [n] quantidade desejada de candidatos
 * @returns {object[]} layouts hestia-layout/1 (sem aberturas/escadas), melhor primeiro
 */
export function gerarCandidatos(brief, regras, n = 3) {
  validarEntrada(brief, n);
  const ctx = criarContexto(brief, regras);
  const base = brief.semente ?? ctx.v('layout.semente_padrao');
  const tentativas = ctx.v('layout.tentativas_base') + n * ctx.v('layout.tentativas_por_candidato');
  const vistos = new Map();
  for (let i = 0; i < tentativas; i++) {
    const rng = criarPrng(derivar(base, i));
    const cand = tentar(ctx, rng);
    const rooms = montarComodos(ctx, cand);
    const av = avaliar(ctx, { ...cand, rooms });
    const sig = assinaturaGeo(rooms);
    if (vistos.has(sig)) continue;
    vistos.set(sig, { i, cand, rooms, av, topo: assinaturaTopo(av) });
  }
  const todos = [...vistos.values()];
  const validos = todos.filter((r) => !r.av.violacoes.length).sort((a, b) => a.av.pontuacao - b.av.pontuacao || a.i - b.i);
  let escolhidos;
  if (validos.length) {
    escolhidos = [];
    const topos = new Set();
    for (const r of validos) if (escolhidos.length < n && !topos.has(r.topo)) { topos.add(r.topo); escolhidos.push(r); }
    for (const r of validos) if (escolhidos.length < n && !escolhidos.includes(r)) escolhidos.push(r);
  } else {
    escolhidos = todos.sort((a, b) => a.av.gravidade + a.av.pontuacao - (b.av.gravidade + b.av.pontuacao) || a.i - b.i).slice(0, n);
  }
  escolhidos.sort((a, b) => a.av.pontuacao + a.av.gravidade - (b.av.pontuacao + b.av.gravidade) || a.i - b.i);
  return escolhidos.map((r) => montarLayout(ctx, r, base));
}
