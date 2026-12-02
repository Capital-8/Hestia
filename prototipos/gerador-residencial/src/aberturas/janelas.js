// Janelas: planejamento (qual parede/eixo de cada cômodo), tamanho final depois das portas.
// Todas as janelas ficam centradas nos eixos de fachadas.eixos; janelas de pavimentos diferentes
// no mesmo eixo têm o mesmo centro e, sempre que possível, mesma largura, altura e peitoril.
import { TIPOS_BANHEIRO } from '../validacao/util.js';
import {
  valorOu, GRADE_JANELA, PASSO_ALARGAR, PASSO_BUSCA as PASSO_BUSCA_JANELA, TOL_GEOM, arredonda, FRACAO_JANELA_PRINCIPAL,
  ID_JANELA_LARGURA_MIN, PADRAO_JANELA_LARGURA_MIN, ID_JANELA_LARGURA_MAX, PADRAO_JANELA_LARGURA_MAX,
  ID_JANELA_ALTURA_PADRAO, PADRAO_JANELA_ALTURA_PADRAO, ID_JANELA_VERGA_MIN, PADRAO_JANELA_VERGA_MIN,
  ID_JANELA_ALTURA_BANHEIRO, PADRAO_JANELA_ALTURA_BANHEIRO, ID_JANELA_LARGURA_BANHEIRO, PADRAO_JANELA_LARGURA_BANHEIRO,
  TIPO_ESCADA,
} from './constantes.js';
import { relacaoComodoParede, aoLongoDe, intervaloT } from './geom.js';

const FACES_ORDEM = ['S', 'L', 'N', 'O'];
const NUM_TOL = 1e-6;

/** Parâmetros de janela vindos das regras (com padrões nomeados quando faltam). */
export function parametrosJanela(regras) {
  return {
    folga: regras.valor('porta.folga_canto'),
    distPorta: regras.valor('porta.janela_distancia_min'),
    razaoMin: regras.valor('janela.area_min_razao'),
    larguraMin: valorOu(regras, ID_JANELA_LARGURA_MIN, PADRAO_JANELA_LARGURA_MIN),
    larguraMax: valorOu(regras, ID_JANELA_LARGURA_MAX, PADRAO_JANELA_LARGURA_MAX),
    alturaPadrao: valorOu(regras, ID_JANELA_ALTURA_PADRAO, PADRAO_JANELA_ALTURA_PADRAO),
    verga: valorOu(regras, ID_JANELA_VERGA_MIN, PADRAO_JANELA_VERGA_MIN),
    alturaBanheiro: valorOu(regras, ID_JANELA_ALTURA_BANHEIRO, PADRAO_JANELA_ALTURA_BANHEIRO),
    larguraBanheiro: valorOu(regras, ID_JANELA_LARGURA_BANHEIRO, PADRAO_JANELA_LARGURA_BANHEIRO),
    peitorilPadrao: regras.valor('janela.peitoril_padrao'),
    peitorilBanheiro: regras.valor('janela.peitoril_banheiro'),
    vidroMaxOeste: regras.valor('fachada.vidro_max_oeste'),
    areaMaxRazao: regras.valor('fachada.janela_area_max_razao'),
  };
}

const teto = (x) => Math.ceil(x / GRADE_JANELA - 1e-9) * GRADE_JANELA;
const piso = (x) => Math.floor(x / GRADE_JANELA + 1e-9) * GRADE_JANELA;

function precisaJanela(base, c) {
  const bc = base.briefComodo.get(c.id);
  if (typeof bc?.exige_janela === 'boolean') return bc.exige_janela;
  const idTipo = `comodo.${c.tipo}.janela_exigida`;
  if (base.regras.tem(idTipo)) return base.regras.valor(idTipo) === true;
  return base.regras.valor('comodo.janela_exigida') === true;
}

const classeDe = (c) => (TIPOS_BANHEIRO.includes(c.tipo) ? 'banheiro' : 'normal');
const peitorilDe = (P, cls) => (cls === 'banheiro' ? P.peitorilBanheiro : P.peitorilPadrao);
const alturaPadraoDe = (P, cls) => (cls === 'banheiro' ? P.alturaBanheiro : P.alturaPadrao);
const alturaMaxDe = (base, P, j) => base.pavimentos.get(j.pav).pe_direito - peitorilDe(P, j.cls) - P.verga;

/** Abertura (objeto do layout) de uma janela do plano com largura/altura dadas. */
export function janelaComoAbertura(base, j, largura, altura) {
  const P = base.P;
  const ab = {
    id: j.id,
    parede: j.parede.id,
    tipo: 'janela',
    ao_longo: arredonda(aoLongoDe(j.parede, j.centro)),
    largura: arredonda(largura),
    altura: arredonda(altura),
    peitoril: peitorilDe(P, j.cls),
  };
  if (j.eixoId) ab.eixo_vertical = j.eixoId;
  return ab;
}

/** Candidatos de janela de um cômodo: (parede externa, eixo) viáveis, ou trecho livre sem eixo. */
function candidatosDoComodo(base, c, P) {
  const eixos = base.eixos;
  const out = [];
  const livres = [];
  for (const w of base.paredesPor.get(c.pavimento) ?? []) {
    if (w.papel !== 'externa') continue;
    const rel = relacaoComodoParede(w, c);
    if (!rel) continue;
    const lo = rel.de + P.folga;
    const hi = rel.ate - P.folga;
    if (hi - lo < P.larguraMin - NUM_TOL) continue;
    livres.push({ parede: w, rel, lo, hi });
    for (const e of eixos) {
      if (e.face !== w.orientacao) continue;
      if (e.posicao < lo - NUM_TOL || e.posicao > hi + NUM_TOL) continue;
      const maxW = Math.min(2 * Math.min(e.posicao - lo, hi - e.posicao), P.larguraMax);
      if (maxW < P.larguraMin - NUM_TOL) continue;
      out.push({ parede: w, rel, face: w.orientacao, eixoId: e.id, centro: e.posicao, maxW });
    }
  }
  return { eixo: out, livres };
}

/**
 * Plano de janelas. Devolve { janelas, avisos }; cada janela:
 * { id, comodo, tipo, pav, parede, face, eixoId, centro, cls, opcional, parte, maxW, alternativas }.
 */
export function planejarJanelas(base) {
  const { layout, regras, brief } = base;
  const P = base.P;
  const janelas = [];
  const avisos = [];
  const ventilar = (regras.tem('conforto.ventilacao_cruzada') ? regras.valor('conforto.ventilacao_cruzada') : true)
    && brief?.preferencias?.ventilacao_cruzada !== false;
  const comodos = [...layout.comodos].sort((a, b) => a.pavimento - b.pavimento || a.id.localeCompare(b.id));
  for (const c of comodos) {
    if (c.tipo === TIPO_ESCADA) continue;
    const cls = classeDe(c);
    const bc = base.briefComodo.get(c.id);
    const precisa = precisaJanela(base, c);
    const opcional = !precisa && cls === 'banheiro' && bc?.exige_janela !== false;
    if (!precisa && !opcional) continue;
    const area = c.largura * c.profundidade;
    const A = precisa ? P.razaoMin * area : 0;
    const { eixo: cands, livres } = candidatosDoComodo(base, c, P);
    const pref = bc?.orientacao_preferida ?? [];
    const hMax = base.pavimentos.get(c.pavimento).pe_direito - peitorilDe(P, cls) - P.verga;
    const resolve = (cd) => cd.maxW * hMax >= A - NUM_TOL;
    const chave = (cd) => [resolve(cd) ? 0 : 1, pref.includes(cd.face) ? 0 : 1, cd.face === 'O' ? 1 : 0, -cd.maxW, FACES_ORDEM.indexOf(cd.face), cd.eixoId];
    const cmp = (x, y) => {
      const a = chave(x); const b = chave(y);
      for (let i = 0; i < a.length; i += 1) {
        if (a[i] < b[i]) return -1;
        if (a[i] > b[i]) return 1;
      }
      return 0;
    };
    let ordenados = [...cands].sort(cmp);
    if (opcional) ordenados = ordenados.filter((cd) => cd.face !== 'O'); // ventilação não vale vidro a oeste
    const registro = (cd, sufixo, parte, extra = {}) => ({
      id: `j_${c.id}${sufixo}`, comodo: c.id, tipo: c.tipo, pav: c.pavimento, parede: cd.parede, face: cd.face,
      eixoId: cd.eixoId ?? null, centro: cd.centro, cls, opcional, parte, maxW: cd.maxW, ...extra,
    });
    if (ordenados.length === 0) {
      if (opcional) continue;
      // sem eixo viável: trecho livre mais largo, sem eixo_vertical (registrado como aviso)
      const livre = [...livres].sort((x, y) => (y.hi - y.lo) - (x.hi - x.lo))[0];
      if (!livre) {
        avisos.push({ regra: 'comodo.janela_exigida', mensagem: `O cômodo ${c.id} (${c.tipo}) não tem trecho de parede externa que comporte uma janela.` });
        continue;
      }
      const cd = { parede: livre.parede, face: livre.parede.orientacao, eixoId: null, centro: (livre.lo + livre.hi) / 2, maxW: Math.min(livre.hi - livre.lo, P.larguraMax) };
      avisos.push({ regra: 'fachada.janela_alinhamento_tol', mensagem: `A janela de ${c.id} não encontrou eixo de fachada viável no trecho da parede e ficou sem eixo_vertical.` });
      janelas.push(registro(cd, '', A, { alternativas: [] }));
      continue;
    }
    const principal = ordenados[0];
    const outraFace = ordenados.find((cd) => cd.face !== principal.face && cd.face !== 'O');
    const dupla = precisa && ventilar && principal.face !== 'O' && outraFace;
    const usados = new Set([principal, ...(dupla ? [outraFace] : [])]);
    const alternativas = ordenados.filter((cd) => !usados.has(cd));
    janelas.push(registro(principal, '', dupla ? A * FRACAO_JANELA_PRINCIPAL : A, { alternativas }));
    if (dupla) janelas.push(registro(outraFace, '_2', A * (1 - FRACAO_JANELA_PRINCIPAL), { secundaria: true, alternativas: [] }));
  }
  return { janelas, avisos };
}

/** Largura provisória: a necessária para a parte da área (modo 'necessaria') ou a mínima (modo 'minima'). */
function larguraProvisoria(base, j, modo) {
  const P = base.P;
  if (j.cls === 'banheiro') return Math.min(P.larguraBanheiro, j.maxW);
  if (modo === 'minima') return teto(P.larguraMin);
  return Math.max(P.larguraMin, Math.min(teto(j.parte / P.alturaPadrao), piso(j.maxW)));
}

/** Janelas provisórias de um pavimento, como aberturas (servem de obstáculo ao colocar portas). */
export function janelasProvisorias(base, plano, pav, modo = 'necessaria') {
  return plano.filter((j) => j.pav === pav).map((j) => janelaComoAbertura(base, j, larguraProvisoria(base, j, modo), alturaPadraoDe(base.P, j.cls)));
}

/** Maior largura (na grade) que cabe sem conflito com as portas; null se nem a mínima cabe. */
function larguraLivre(base, j, portasPav) {
  const P = base.P;
  const h = alturaPadraoDe(P, j.cls);
  const t = aoLongoDe(j.parede, j.centro);
  const doParedeAlvo = portasPav.filter((d) => d.parede === j.parede.id).map((d) => intervaloT(d));
  const cabe = (W) => {
    for (const [lo, hi] of doParedeAlvo) {
      const gap = Math.max(lo - (t + W / 2), (t - W / 2) - hi);
      if (gap < P.distPorta - NUM_TOL) return false;
    }
    const ab = janelaComoAbertura(base, j, W, h);
    return base.oraculo.conflitos(j.pav, [...portasPav, ab], [ab.id]).length === 0;
  };
  const mn = teto(P.larguraMin);
  const mx = Math.max(mn, piso(j.maxW));
  if (!cabe(mn)) return null;
  if (cabe(mx)) return mx;
  let lo = Math.round(mn / GRADE_JANELA);
  let hi = Math.round(mx / GRADE_JANELA);
  while (hi - lo > 1) {
    const m = Math.floor((lo + hi) / 2);
    if (cabe(m * GRADE_JANELA)) lo = m; else hi = m;
  }
  return lo * GRADE_JANELA;
}

/** Janela sem eixo: menor janela que cobre `falta` m² em algum trecho livre das paredes externas do cômodo. */
function janelaLivre(base, c, portasPav, existentes, falta, hPad, hMax, soParede = null) {
  const P = base.P;
  const livres = candidatosDoComodo(base, c, P).livres.filter((lv) => soParede === null || lv.parede.id === soParede);
  const ordem = [...livres].sort((x, y) => (x.parede.orientacao === 'O' ? 1 : 0) - (y.parede.orientacao === 'O' ? 1 : 0)
    || (y.hi - y.lo) - (x.hi - x.lo) || x.parede.id.localeCompare(y.parede.id));
  const wPad = Math.max(teto(P.larguraMin), teto(falta / hPad));
  const wAlt = Math.max(teto(P.larguraMin), teto(falta / hMax));
  for (const lv of ordem) {
    const cap = Math.min(piso(lv.hi - lv.lo), P.larguraMax);
    const tentativas = [];
    for (let W = wPad; W <= cap + NUM_TOL; W += PASSO_ALARGAR) tentativas.push([W, 'pad']);
    for (let W = wAlt; W < wPad - NUM_TOL && W <= cap + NUM_TOL; W += PASSO_ALARGAR) tentativas.push([W, 'max']);
    const meio = (lv.lo + lv.hi) / 2;
    for (const [W, modo] of tentativas) {
      const h = modo === 'pad' ? hPad : Math.min(hMax, Math.max(hPad, teto(falta / W)));
      const centros = [];
      const n = Math.floor(((lv.hi - lv.lo) - W) / 2 / PASSO_BUSCA_JANELA + 1e-9);
      for (let k = 0; k <= n; k += 1) { centros.push(meio + k * PASSO_BUSCA_JANELA); if (k) centros.push(meio - k * PASSO_BUSCA_JANELA); }
      for (const centro of centros) {
        const ab = { id: `j_${c.id}_livre`, parede: lv.parede.id, tipo: 'janela', ao_longo: arredonda(aoLongoDe(lv.parede, centro)), largura: arredonda(W), altura: arredonda(h), peitoril: P.peitorilPadrao };
        const [lo, hi] = intervaloT(ab);
        const perto = portasPav.some((d) => {
          if (d.parede !== ab.parede) return false;
          const [a, b] = intervaloT(d);
          return Math.max(a - hi, lo - b) < P.distPorta - NUM_TOL;
        });
        if (perto) continue;
        if (base.oraculo.conflitos(c.pavimento, [...portasPav, ...existentes, ab], [ab.id]).length === 0) {
          return { parede: lv.parede, centro, w: arredonda(W), h: arredonda(h) };
        }
      }
    }
  }
  return null;
}

/** Dimensiona as janelas depois das portas. Devolve { janelas: aberturas, avisos }. */
export function finalizarJanelas(base, plano, portas, avisosPlano = []) {
  const P = base.P;
  const avisos = [...avisosPlano];
  const portasDe = (pav) => portas.filter((d) => base.paredePorId.get(d.parede).pavimento === pav);

  // 1) largura livre de cada janela; cômodo sem janela viável tenta as alternativas de eixo
  for (const j of plano) {
    j.livre = larguraLivre(base, j, portasDe(j.pav));
    j.infeasivel = j.livre === null;
  }
  const doComodo = new Map();
  for (const j of plano) {
    if (j.opcional) continue;
    if (!doComodo.has(j.comodo)) doComodo.set(j.comodo, []);
    doComodo.get(j.comodo).push(j);
  }
  for (const [id, js] of [...doComodo].sort((x, y) => x[0].localeCompare(y[0]))) {
    if (js.some((j) => !j.infeasivel)) continue;
    let achou = false;
    for (const j of js) {
      for (const alt of j.alternativas ?? []) {
        const cand = { ...j, parede: alt.parede, face: alt.face, eixoId: alt.eixoId, centro: alt.centro, maxW: alt.maxW };
        const l2 = larguraLivre(base, cand, portasDe(j.pav));
        if (l2 !== null) {
          Object.assign(j, cand, { livre: l2, infeasivel: false, alternativas: [] });
          achou = true;
          break;
        }
      }
      if (achou) break;
    }
  }
  const ativos = plano.filter((j) => !j.infeasivel);

  // 2) tamanho mínimo por cômodo (largura necessária; se faltar espaço, sobe a altura)
  for (const j of ativos) {
    const hPad = alturaPadraoDe(P, j.cls);
    const hMax = alturaMaxDe(base, P, j);
    j.hMax = hMax;
    if (j.cls === 'banheiro') {
      j.w = Math.min(teto(P.larguraBanheiro), j.livre);
      j.h = hPad;
      j.wNec = j.w; j.hNec = j.h;
      continue;
    }
    const wNec = teto(j.parte / hPad);
    if (wNec <= j.livre + NUM_TOL) { j.w = Math.max(wNec, teto(P.larguraMin)); j.h = hPad; }
    else { j.w = j.livre; j.h = Math.min(hMax, Math.max(hPad, teto(j.parte / j.w))); }
    j.wNec = j.w; j.hNec = j.h;
  }

  // 3) uniformidade por eixo: mesma largura e altura entre pavimentos quando todos comportam
  const grupos = new Map();
  for (const j of ativos) {
    if (!j.eixoId || j.opcional) continue;
    const k = `${j.eixoId}|${j.cls}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(j);
  }
  for (const [, g] of [...grupos].sort((x, y) => x[0].localeCompare(y[0]))) {
    if (g.length < 2) continue;
    const Wc = Math.max(...g.map((j) => j.w));
    const Hc = Math.max(...g.map((j) => j.h));
    for (const j of g) {
      if (Wc <= j.livre + NUM_TOL) j.w = Wc;
      if (Hc <= j.hMax + NUM_TOL) j.h = Hc;
    }
  }

  // 4) área mínima por cômodo: expande ao máximo livre; se faltar, janelas extras em outros eixos;
  //    por último, janela livre (sem eixo_vertical) no trecho que sobrar da parede.
  const comodoPorId = base.comodoPorId;
  for (const [id, planejadas] of [...doComodo].sort((x, y) => x[0].localeCompare(y[0]))) {
    const c = comodoPorId.get(id);
    const A = P.razaoMin * c.largura * c.profundidade;
    const js = ativos.filter((j) => j.comodo === id && !j.opcional);
    const soma = () => js.reduce((s, j) => s + j.w * j.h, 0);
    if (js.length && soma() >= A - NUM_TOL) continue;
    for (const j of [...js].sort((x, y) => y.livre - x.livre)) {
      if (soma() >= A - NUM_TOL) break;
      j.w = j.livre;
      j.h = j.hMax;
    }
    if (soma() >= A - NUM_TOL) continue;
    const vistos = new Set(js.map((j) => `${j.parede.id}|${j.eixoId}`));
    const extras = [];
    for (const alt of planejadas.flatMap((j) => j.alternativas ?? [])) {
      const k = `${alt.parede.id}|${alt.eixoId}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      extras.push(alt);
    }
    for (const alt of extras) {
      const falta = A - soma();
      if (falta <= NUM_TOL) break;
      const novo = {
        id: `j_${id}_${planejadas.length + js.length + 1}`, comodo: id, tipo: c.tipo, pav: c.pavimento, parede: alt.parede, face: alt.face,
        eixoId: alt.eixoId, centro: alt.centro, cls: 'normal', opcional: false, parte: falta, maxW: alt.maxW, secundaria: true, alternativas: [],
      };
      const livre = larguraLivre(base, novo, portasDe(c.pavimento));
      if (livre === null) continue;
      const hPad = alturaPadraoDe(P, 'normal');
      novo.livre = livre;
      novo.hMax = alturaMaxDe(base, P, novo);
      novo.w = Math.min(livre, Math.max(teto(falta / hPad), teto(P.larguraMin)));
      novo.h = novo.w * hPad >= falta - NUM_TOL ? hPad : Math.min(novo.hMax, Math.max(hPad, teto(falta / novo.w)));
      novo.wNec = novo.w; novo.hNec = novo.h;
      ativos.push(novo);
      js.push(novo);
    }
    if (soma() < A - NUM_TOL) {
      const falta = A - soma();
      const hPad = alturaPadraoDe(P, 'normal');
      const hMax = base.pavimentos.get(c.pavimento).pe_direito - peitorilDe(P, 'normal') - P.verga;
      const existentes = js.map((j) => janelaComoAbertura(base, j, j.w, j.h));
      let livre = janelaLivre(base, c, portasDe(c.pavimento), existentes, falta, hPad, hMax);
      let remover = [];
      if (!livre) {
        // a janela presa ao eixo pode ser estreita demais: troca as janelas de uma parede por uma livre que cubra o que falta
        const paredes = [...new Set(js.map((x) => x.parede.id))].sort();
        for (const pid of paredes) {
          const outras = js.filter((x) => x.parede.id !== pid);
          const falta2 = A - outras.reduce((s, x) => s + x.w * x.h, 0);
          const ex2 = outras.map((x) => janelaComoAbertura(base, x, x.w, x.h));
          livre = janelaLivre(base, c, portasDe(c.pavimento), ex2, falta2, hPad, hMax, pid);
          if (livre) { remover = js.filter((x) => x.parede.id === pid); break; }
        }
      }
      if (livre) {
        for (const r of remover) {
          ativos.splice(ativos.indexOf(r), 1);
          js.splice(js.indexOf(r), 1);
        }
        const j = {
          id: `j_${id}_livre`, comodo: id, tipo: c.tipo, pav: c.pavimento, parede: livre.parede, face: livre.parede.orientacao, eixoId: null,
          centro: livre.centro, cls: 'normal', opcional: false, parte: falta, maxW: livre.w, secundaria: true, alternativas: [],
          livre: livre.w, hMax, w: livre.w, h: livre.h, wNec: livre.w, hNec: livre.h,
        };
        ativos.push(j);
        js.push(j);
        avisos.push({ regra: 'fachada.janela_alinhamento_tol', mensagem: `A janela ${j.id} não está presa a eixo de fachada: nenhum eixo comportava a área mínima de iluminação de ${id} junto com portas e cantos.` });
      }
    }
    if (soma() < A - NUM_TOL) {
      avisos.push({
        regra: js.length ? 'janela.area_min_razao' : 'comodo.janela_exigida',
        mensagem: `${id}: as janelas somam ${soma().toFixed(2)} m² para ${A.toFixed(2)} m² exigidos (razão mínima ${P.razaoMin}); o trecho de parede externa livre de portas, arcos de giro e cantos não comporta mais vidro.`,
      });
    }
  }

  // 5) vidro alvo por face (alarga em passos, em bloco por eixo) e limite oeste
  const pe = (pav) => base.pavimentos.get(pav).pe_direito;
  const areaParede = {};
  for (const w of base.paredes) {
    if (w.papel !== 'externa') continue;
    areaParede[w.orientacao] = (areaParede[w.orientacao] ?? 0) + w.comprimento * pe(w.pavimento);
  }
  const vidro = (face) => ativos.filter((j) => j.face === face).reduce((s, j) => s + j.w * j.h, 0);
  const alvos = new Map(base.layout.fachadas?.elementos?.filter((e) => e.tipo === 'vidro_alvo').map((e) => [e.face, e.razao]) ?? []);
  for (const face of FACES_ORDEM) {
    if (!areaParede[face] || !alvos.has(face)) continue;
    let meta = Math.min(alvos.get(face), P.areaMaxRazao);
    if (face === 'O') meta = Math.min(meta, P.vidroMaxOeste);
    const alvoArea = meta * areaParede[face];
    const unidades = new Map();
    for (const j of ativos) {
      if (j.face !== face || j.cls !== 'normal' || j.opcional) continue;
      const k = j.eixoId ? `e${j.eixoId}` : `s${j.id}`;
      if (!unidades.has(k)) unidades.set(k, []);
      unidades.get(k).push(j);
    }
    const lista = [...unidades].sort((x, y) => x[0].localeCompare(y[0])).map(([, g]) => g);
    for (let guarda = 0; guarda < 400 && vidro(face) < alvoArea - NUM_TOL; guarda += 1) {
      let progrediu = false;
      for (const g of lista) {
        if (vidro(face) >= alvoArea - NUM_TOL) break;
        const novo = g.map((j) => j.w + PASSO_ALARGAR);
        if (g.every((j, i) => novo[i] <= piso(j.livre) + NUM_TOL)) {
          g.forEach((j, i) => { j.w = novo[i]; });
          progrediu = true;
        }
      }
      if (!progrediu) break;
    }
  }
  if (areaParede.O) {
    const limite = P.vidroMaxOeste * areaParede.O;
    if (vidro('O') > limite + NUM_TOL) {
      // volta ao mínimo necessário as janelas oeste que foram alargadas além da necessidade
      for (const j of ativos.filter((x) => x.face === 'O').sort((x, y) => (y.w * y.h - y.wNec * y.hNec) - (x.w * x.h - x.wNec * x.hNec))) {
        if (vidro('O') <= limite + NUM_TOL) break;
        j.w = j.wNec; j.h = j.hNec;
      }
      if (vidro('O') > limite + NUM_TOL) {
        const ids = ativos.filter((x) => x.face === 'O').map((x) => x.id).join(', ');
        avisos.push({
          regra: 'fachada.vidro_max_oeste',
          mensagem: `Conflito: a iluminação mínima dos cômodos voltados a oeste (${ids}) exige ${vidro('O').toFixed(2)} m² de vidro, acima do limite de ${limite.toFixed(2)} m² (${P.vidroMaxOeste} da face). Priorizada a razão mínima de iluminação.`,
        });
      }
    }
  }

  const janelas = ativos
    .sort((x, y) => x.pav - y.pav || x.id.localeCompare(y.id))
    .map((j) => janelaComoAbertura(base, j, j.w, j.h));
  return { janelas, avisos };
}
