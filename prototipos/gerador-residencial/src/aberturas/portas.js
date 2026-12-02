// Portas: entrada, grafo de circulação (todos os cômodos alcançáveis) e posição/dobradiça de cada porta.
// A aceitação de cada candidato usa o validador de aberturas (oráculo): sem colisão de arcos,
// sem cruzar parede, folga de canto e janelas (provisórias) livres.
import { TIPOS_BANHEIRO } from '../validacao/util.js';
import { faceRealDaRua } from '../fachada/estilo.js';
import { ENTRADA_PREFERENCIA } from '../fachada/constantes.js';
import {
  PASSO_BUSCA, TOL_GEOM, arredonda, PRIVACIDADE, TIPOS_FOLHA, TIPOS_PRIVADOS, VIZINHOS_COZINHA, VIZINHOS_SERVICO,
  VIZINHOS_GARAGEM, TIPO_VARANDA, TIPO_ESCADA, PEN_TRANSITO_FOLHA, PEN_TRANSITO_PRIVADO, PEN_TRANSITO_SERVICO,
  PEN_ENTRAR_POR_FOLHA, PEN_BANHEIRO_COZINHA, PEN_SEPARADO, PEN_PRIVADO_VIA_COZINHA, PEN_BANHEIRO_VIA_SALA,
  PEN_LAVABO_VIA_PRIVADO, PEN_ABRE_NAO_PREFERIDO, PESO_CANTO_ENTRADA,
} from './constantes.js';
import { relacaoComodoParede, contatosEntre, aoLongoDe, intervaloT } from './geom.js';

const MARGEM_ARREDONDAMENTO = 1e-4; // ao_longo é gravado com 4 casas; a folga leva essa margem
const NUM_TOL = 1e-6;
const FACES = ['S', 'L', 'N', 'O'];

const ehBanheiro = (c) => TIPOS_BANHEIRO.includes(c.tipo);

/** Parâmetros de porta vindos das regras. */
function parametrosPorta(regras) {
  return {
    folga: regras.valor('porta.folga_canto'),
    largura: regras.valor('porta.largura_min'),
    larguraBanheiro: regras.valor('porta.largura_min_banheiro'),
    larguraEntrada: regras.valor('porta.largura_min_entrada'),
    altura: regras.valor('porta.altura_padrao'),
    distJanela: regras.valor('porta.janela_distancia_min'),
  };
}

/** Ordem de preferência do cômodo para onde a folha abre: mais privado primeiro; empate: menor área. */
function ordemAbertura(x, y) {
  const rx = PRIVACIDADE[x.tipo] ?? 0;
  const ry = PRIVACIDADE[y.tipo] ?? 0;
  if (rx !== ry) return rx > ry ? [x, y] : [y, x];
  const ax = x.largura * x.profundidade;
  const ay = y.largura * y.profundidade;
  if (Math.abs(ax - ay) > TOL_GEOM) return ax < ay ? [x, y] : [y, x];
  return x.id.localeCompare(y.id) <= 0 ? [x, y] : [y, x];
}

/**
 * Posições candidatas (centro e ponta da dobradiça), em coordenada mundo, ordenadas por custo.
 * custo = distância da dobradiça ao canto do cômodo que recebe a folha (ou, na entrada, ao alvo).
 */
function posicoesCandidatas({ s0, s1, largura, folga, ext, alvo }) {
  const xmin = s0 + folga + MARGEM_ARREDONDAMENTO;
  const xmax = s1 - folga - largura - MARGEM_ARREDONDAMENTO;
  if (xmax < xmin - NUM_TOL) return [];
  const xs = [];
  const n = Math.floor((xmax - xmin) / PASSO_BUSCA + 1e-9);
  for (let k = 0; k <= n; k += 1) xs.push(xmin + k * PASSO_BUSCA);
  if (xmax - xs[xs.length - 1] > NUM_TOL) xs.push(xmax);
  const out = [];
  for (const x of xs) {
    for (const ponta of ['lo', 'hi']) {
      const canto = ponta === 'lo' ? x - ext[0] : ext[1] - (x + largura);
      const custo = alvo == null ? canto : Math.abs(x + largura / 2 - alvo) + PESO_CANTO_ENTRADA * canto;
      out.push({ x, ponta, custo });
    }
  }
  return out;
}

/** Cria o objeto de abertura de uma porta candidata. */
function montarPorta(spec, cand, abreId) {
  const w = spec.parede;
  const centro = cand.x + spec.largura / 2;
  // ponta 'lo' = extremidade de menor coordenada; 'a' é essa ponta quando a parede corre no sentido crescente
  const dobradica = (cand.ponta === 'lo') === (w.sinal === 1) ? 'a' : 'b';
  return {
    id: spec.id,
    parede: w.id,
    tipo: spec.tipo,
    ao_longo: arredonda(aoLongoDe(w, centro)),
    largura: spec.largura,
    altura: spec.altura,
    peitoril: 0,
    abre_para: abreId,
    dobradica,
    liga: spec.liga,
  };
}

/**
 * Procura a melhor porta para `spec` = { id, tipo, parede, de, ate, largura, altura, liga, opcoes: [{ comodo, ext, penal }], alvo? }.
 * Tenta em níveis: (0) desvia das janelas da parede com distância mínima; (1) desvia só do vão e do giro das
 * janelas; (2) ignora as janelas (elas encolhem depois). Devolve { ab, conflitos } (conflitos vazio = limpa).
 */
function procurarPorta(base, st, spec) {
  const folga = base.PP.folga;
  // Níveis de exigência quanto às janelas planejadas: tamanho necessário, depois mínimo, depois ignoradas.
  const niveis = [];
  for (const modo of ['necessaria', 'minima']) {
    const lista = st.prov[modo];
    if (!lista.length) continue;
    const naParede = lista.filter((j) => j.parede === spec.parede.id);
    if (naParede.length) niveis.push({ obst: lista, naParede, distancia: true });
    niveis.push({ obst: lista, naParede, distancia: false });
  }
  niveis.push({ obst: [], naParede: [], distancia: false });

  const lista = [];
  for (const op of spec.opcoes) {
    for (const p of posicoesCandidatas({ s0: spec.de, s1: spec.ate, largura: spec.largura, folga, ext: op.ext, alvo: spec.alvo })) {
      lista.push({ ...p, abre: op.comodo, custo: p.custo + (op.penal ?? 0) });
    }
  }
  lista.sort((a, b) => a.custo - b.custo || (a.ponta === b.ponta ? 0 : a.ponta === 'lo' ? -1 : 1) || a.x - b.x || a.abre.localeCompare(b.abre));
  if (!lista.length) return null;

  let melhor = null;
  for (const nivel of niveis) {
    for (const cand of lista) {
      const ab = montarPorta(spec, cand, cand.abre);
      if (nivel.distancia) {
        const [lo, hi] = intervaloT(ab);
        const perto = nivel.naParede.some((j) => {
          const [a, b] = intervaloT(j);
          return Math.max(a - hi, lo - b) < base.PP.distJanela - NUM_TOL;
        });
        if (perto) continue;
      }
      const conflitos = base.oraculo.conflitos(st.pav, [...st.portas, ...nivel.obst, ab], [ab.id]);
      if (conflitos.length === 0) return { ab, conflitos };
      if (!melhor || conflitos.length < melhor.conflitos.length) melhor = { ab, conflitos };
    }
  }
  return melhor;
}

function larguraDaLigacao(base, a, b) {
  return ehBanheiro(a) || ehBanheiro(b) ? base.PP.larguraBanheiro : base.PP.largura;
}

// ------------------------------------------------------------------ entrada

/** Opções de entrada em ordem: elemento `entrada` da fachada, outros cômodos na face da rua, qualquer parede externa. */
function opcoesDeEntrada(base, pav) {
  const comodos = base.comodosPor.get(pav).filter((c) => c.tipo !== TIPO_ESCADA);
  const ext = (base.paredesPor.get(pav) ?? []).filter((w) => w.papel === 'externa');
  const faceRua = faceRealDaRua(base.brief);
  const elemento = base.layout.fachadas?.elementos?.find((e) => e.tipo === 'entrada' && (e.pavimento ?? pav) === pav);
  const opcoes = [];
  const jaVistos = new Set();
  const adicionar = (c, w, alvo, origem) => {
    const k = `${c.id}|${w.id}`;
    if (jaVistos.has(k)) return;
    const rel = relacaoComodoParede(w, c);
    if (!rel) return;
    jaVistos.add(k);
    opcoes.push({ comodo: c, parede: w, rel, alvo, origem });
  };
  if (elemento) {
    const c = base.comodoPorId.get(elemento.comodo);
    if (c && c.pavimento === pav) {
      const ws = ext.filter((w) => w.orientacao === elemento.face).sort((x, y) => {
        const rx = relacaoComodoParede(x, c);
        const ry = relacaoComodoParede(y, c);
        const dx = rx ? (rx.de <= elemento.posicao && elemento.posicao <= rx.ate ? 0 : 1) : 2;
        const dy = ry ? (ry.de <= elemento.posicao && elemento.posicao <= ry.ate ? 0 : 1) : 2;
        return dx - dy || x.id.localeCompare(y.id);
      });
      for (const w of ws) adicionar(c, w, elemento.posicao, 'fachada');
    }
  }
  const rank = (c) => { const i = ENTRADA_PREFERENCIA.indexOf(c.tipo); return i < 0 ? ENTRADA_PREFERENCIA.length : i; };
  const faceDist = (f) => (f === faceRua ? 0 : FACES.indexOf(f) < 0 ? 9 : 1);
  const resto = [];
  for (const c of comodos) for (const w of ext) {
    const rel = relacaoComodoParede(w, c);
    if (rel) resto.push({ c, w, rel });
  }
  resto.sort((x, y) => faceDist(x.w.orientacao) - faceDist(y.w.orientacao) || rank(x.c) - rank(y.c)
    || (y.rel.ate - y.rel.de) - (x.rel.ate - x.rel.de) || x.c.id.localeCompare(y.c.id) || x.w.id.localeCompare(y.w.id));
  for (const r of resto) adicionar(r.c, r.w, null, r.w.orientacao === faceRua ? 'rua' : 'outra_face');
  return opcoes;
}

function colocarEntrada(base, st, avisos) {
  const tentativas = opcoesDeEntrada(base, st.pav);
  for (const op of tentativas) {
    const alvo = op.alvo ?? (op.rel.de + op.rel.ate) / 2;
    const spec = {
      id: 'p_entrada', tipo: 'porta_entrada', parede: op.parede, de: op.rel.de, ate: op.rel.ate,
      largura: base.PP.larguraEntrada, altura: base.PP.altura, liga: ['externo', op.comodo.id], alvo,
      opcoes: [{ comodo: op.comodo.id, ext: op.rel.ext, penal: 0 }],
    };
    const r = procurarPorta(base, st, spec);
    if (!r) continue;
    st.portas.push(r.ab);
    if (r.conflitos.length) avisos.push({ regra: r.conflitos[0].regra, mensagem: `Porta de entrada com conflito não resolvido: ${r.conflitos[0].mensagem}` });
    if (op.origem === 'outra_face') avisos.push({ regra: 'fachada.entrada', mensagem: `Nenhum cômodo cabe uma porta de entrada na face da rua; entrada colocada em ${op.comodo.id}, face ${op.parede.orientacao}.` });
    return op.comodo.id;
  }
  avisos.push({ regra: 'circulacao.alcancavel', mensagem: 'Não foi possível colocar a porta de entrada em nenhuma parede externa do térreo.' });
  return null;
}

// ------------------------------------------------------------------ circulação

function chaveParCom(a, b) { return a < b ? `${a}|${b}` : `${b}|${a}`; }

/** Custo de ligar `v` (ainda isolado) a `u` (já alcançado). */
function custoLigacao(base, st, u, v, tamComp) {
  let pen = 0;
  if (TIPOS_FOLHA.includes(u.tipo)) pen += PEN_TRANSITO_FOLHA;
  else if (TIPOS_PRIVADOS.includes(u.tipo) && !TIPOS_FOLHA.includes(v.tipo)) pen += PEN_TRANSITO_PRIVADO;
  else if (u.tipo === 'cozinha' && !VIZINHOS_COZINHA.includes(v.tipo)) pen += PEN_TRANSITO_SERVICO;
  else if (u.tipo === 'area_servico' && !VIZINHOS_SERVICO.includes(v.tipo)) pen += PEN_TRANSITO_SERVICO;
  else if (u.tipo === 'garagem' && !VIZINHOS_GARAGEM.includes(v.tipo)) pen += PEN_TRANSITO_SERVICO;
  if (TIPOS_FOLHA.includes(v.tipo) && tamComp > 1) pen += PEN_ENTRAR_POR_FOLHA;
  if ((ehBanheiro(u) && v.tipo === 'cozinha') || (ehBanheiro(v) && u.tipo === 'cozinha')) pen += PEN_BANHEIRO_COZINHA;
  if (TIPOS_PRIVADOS.includes(v.tipo) && u.tipo === 'cozinha') pen += PEN_PRIVADO_VIA_COZINHA;
  if (v.tipo === 'banheiro' && u.tipo === 'sala') pen += PEN_BANHEIRO_VIA_SALA;
  if (v.tipo === 'lavabo' && TIPOS_PRIVADOS.includes(u.tipo)) pen += PEN_LAVABO_VIA_PRIVADO;
  if (st.separados.has(chaveParCom(u.id, v.id))) pen += PEN_SEPARADO;
  const d = Math.hypot((u.x + u.largura / 2) - (v.x + v.largura / 2), (u.y + u.profundidade / 2) - (v.y + v.profundidade / 2));
  return d + pen;
}

function alcancados(st, raizes) {
  const adj = new Map();
  for (const [a, b] of st.ligacoes) {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b);
    adj.get(b).push(a);
  }
  const visto = new Set(raizes);
  const fila = [...raizes];
  while (fila.length) {
    const n = fila.shift();
    for (const m of adj.get(n) ?? []) if (!visto.has(m)) { visto.add(m); fila.push(m); }
  }
  return { visto, adj };
}

function tamanhoComponente(adj, id, alcance) {
  const visto = new Set([id]);
  const fila = [id];
  while (fila.length) {
    const n = fila.shift();
    for (const m of adj.get(n) ?? []) if (!visto.has(m) && !alcance.has(m)) { visto.add(m); fila.push(m); }
  }
  return visto.size;
}

/** Tenta colocar uma porta numa aresta do grafo (par de cômodos, vários contatos possíveis). */
function colocarNaAresta(base, st, aresta, avisos) {
  const A = base.comodoPorId.get(aresta.a);
  const B = base.comodoPorId.get(aresta.b);
  const largura = larguraDaLigacao(base, A, B);
  const [prim, seg] = ordemAbertura(A, B);
  const contatos = [...aresta.contatos].sort((x, y) => (y.ate - y.de) - (x.ate - x.de) || x.parede.id.localeCompare(y.parede.id));
  for (const ct of contatos) {
    if (ct.ate - ct.de < largura + 2 * base.PP.folga - NUM_TOL) continue;
    const varanda = A.tipo === TIPO_VARANDA || B.tipo === TIPO_VARANDA;
    const spec = {
      id: unico(st, `p_${aresta.a}_${aresta.b}`), tipo: varanda ? 'porta_balcao' : 'porta', parede: ct.parede, de: ct.de, ate: ct.ate,
      largura, altura: base.PP.altura, liga: [aresta.a, aresta.b],
      opcoes: [
        { comodo: prim.id, ext: ct.ext[prim.id], penal: 0 },
        { comodo: seg.id, ext: ct.ext[seg.id], penal: PEN_ABRE_NAO_PREFERIDO },
      ],
    };
    const r = procurarPorta(base, st, spec);
    if (!r) continue;
    st.ids.add(spec.id);
    st.portas.push(r.ab);
    st.ligacoes.push([aresta.a, aresta.b]);
    if (r.conflitos.length) avisos.push({ regra: r.conflitos[0].regra, mensagem: `Porta ${spec.id} com conflito não resolvido: ${r.conflitos[0].mensagem}` });
    if (r.ab.abre_para !== prim.id) {
      avisos.push({ regra: 'porta.sentido_abertura', mensagem: `A porta ${spec.id} abre para dentro de ${seg.id} (${seg.tipo}) em vez de ${prim.id} (${prim.tipo}): o arco de giro não coube no cômodo preferido.` });
    }
    return true;
  }
  return false;
}

function unico(st, id) {
  let k = id;
  let n = 2;
  while (st.ids.has(k)) { k = `${id}_${n}`; n += 1; }
  return k;
}

/** Liga todos os cômodos do pavimento a partir das raízes. */
function ligarComodos(base, st, raizes, avisos) {
  const comodos = base.comodosPor.get(st.pav);
  const contatos = contatosEntre((base.paredesPor.get(st.pav) ?? []), comodos);
  const arestas = new Map();
  for (const ct of contatos) {
    const k = chaveParCom(ct.a, ct.b);
    if (!arestas.has(k)) arestas.set(k, { a: ct.a < ct.b ? ct.a : ct.b, b: ct.a < ct.b ? ct.b : ct.a, contatos: [] });
    arestas.get(k).contatos.push(ct);
  }
  const feitas = new Set();
  const mortas = new Set();

  // 1) ligações pedidas no brief (acesso), obrigatórias primeiro
  const pedidas = (base.brief?.adjacencias ?? []).filter((adj) => adj.tipo === 'acesso')
    .sort((x, y) => (x.forca === 'obrigatoria' ? 0 : 1) - (y.forca === 'obrigatoria' ? 0 : 1));
  for (const adj of pedidas) {
    const A = base.comodoPorId.get(adj.a);
    const B = base.comodoPorId.get(adj.b);
    if (!A || !B || A.pavimento !== st.pav || B.pavimento !== st.pav) continue;
    const k = chaveParCom(adj.a, adj.b);
    const ar = arestas.get(k);
    if (!ar) {
      avisos.push({ regra: adj.forca === 'obrigatoria' ? 'adjacencia.obrigatoria' : 'adjacencia.desejavel', mensagem: `O brief pede porta direta entre ${adj.a} e ${adj.b}, mas os dois cômodos não têm parede comum com largura para porta.` });
      continue;
    }
    if (feitas.has(k)) continue;
    const bancoCozinha = (ehBanheiro(A) && B.tipo === 'cozinha') || (ehBanheiro(B) && A.tipo === 'cozinha');
    if (bancoCozinha) {
      avisos.push({ regra: 'circulacao.banheiro_cozinha', mensagem: `O brief pede acesso direto entre ${adj.a} e ${adj.b} (banheiro e cozinha)${adj.forca === 'obrigatoria' ? ', obrigatório: porta colocada, mas ela viola a regra' : ': porta omitida'}.` });
      if (adj.forca !== 'obrigatoria') continue;
    }
    if (colocarNaAresta(base, st, ar, avisos)) feitas.add(k);
    else {
      mortas.add(k);
      const maior = Math.max(...ar.contatos.map((ct) => ct.ate - ct.de));
      avisos.push({ regra: adj.forca === 'obrigatoria' ? 'adjacencia.obrigatoria' : 'adjacencia.desejavel', mensagem: `O brief pede porta direta entre ${adj.a} e ${adj.b}, mas a parede comum (${maior.toFixed(2)} m) ou os arcos de giro não comportam uma porta com folga de canto.` });
    }
  }

  // 2) crescimento a partir das raízes: sempre a ligação mais barata entre alcançado e não alcançado
  for (let guarda = 0; guarda < comodos.length * comodos.length + 5; guarda += 1) {
    const { visto, adj } = alcancados(st, raizes);
    const faltam = comodos.filter((c) => !visto.has(c.id));
    if (!faltam.length) return;
    let melhor = null;
    for (const [k, ar] of arestas) {
      if (feitas.has(k) || mortas.has(k)) continue;
      const aIn = visto.has(ar.a);
      const bIn = visto.has(ar.b);
      if (aIn === bIn) continue;
      const u = base.comodoPorId.get(aIn ? ar.a : ar.b);
      const v = base.comodoPorId.get(aIn ? ar.b : ar.a);
      const custo = custoLigacao(base, st, u, v, tamanhoComponente(adj, v.id, visto));
      if (!melhor || custo < melhor.custo - NUM_TOL || (Math.abs(custo - melhor.custo) <= NUM_TOL && k < melhor.k)) melhor = { k, ar, custo, u, v };
    }
    if (!melhor) {
      avisos.push({ regra: 'circulacao.alcancavel', mensagem: `Sem parede comum com largura para porta: não alcançáveis no pavimento ${st.pav}: ${faltam.map((c) => c.id).join(', ')}.` });
      return;
    }
    if (colocarNaAresta(base, st, melhor.ar, avisos)) {
      feitas.add(melhor.k);
      if ((ehBanheiro(melhor.u) && melhor.v.tipo === 'cozinha') || (ehBanheiro(melhor.v) && melhor.u.tipo === 'cozinha')) {
        avisos.push({ regra: 'circulacao.banheiro_cozinha', mensagem: `A única ligação possível de ${melhor.v.id} passa por ${melhor.u.id} (banheiro e cozinha): porta colocada, mas viola a regra.` });
      }
    } else mortas.add(melhor.k);
  }
}

/** Raízes do pavimento: térreo parte da entrada; os demais, do vazio da escada (ou do cômodo mais conectado). */
function raizesDoPavimento(base, st, entradaId, avisos) {
  if (st.pav === base.terreo) return entradaId ? [entradaId] : [];
  const escada = base.comodosPor.get(st.pav).filter((c) => c.tipo === TIPO_ESCADA).map((c) => c.id);
  if (escada.length) return [escada[0]];
  const contatos = contatosEntre(base.paredesPor.get(st.pav) ?? [], base.comodosPor.get(st.pav));
  const grau = new Map();
  for (const ct of contatos) for (const id of [ct.a, ct.b]) grau.set(id, (grau.get(id) ?? 0) + 1);
  const hub = [...base.comodosPor.get(st.pav)].sort((x, y) => (grau.get(y.id) ?? 0) - (grau.get(x.id) ?? 0) || x.id.localeCompare(y.id))[0];
  if (hub) avisos.push({ regra: 'circulacao.alcancavel', mensagem: `O pavimento ${st.pav} não tem vazio de escada; ${hub.id} foi tomado como ponto de chegada.` });
  return hub ? [hub.id] : [];
}

/** Coloca todas as portas. `provisorias(pav)` devolve as janelas provisórias do pavimento. */
export function colocarPortas(base, provisorias) {
  const portas = [];
  const avisos = [];
  const separados = new Set((base.brief?.adjacencias ?? []).filter((a) => a.tipo === 'separado').map((a) => chaveParCom(a.a, a.b)));
  for (const pav of [...base.pavimentos.keys()].sort((x, y) => x - y)) {
    const st = { pav, portas: [], ligacoes: [], ids: new Set(), prov: provisorias(pav), separados };
    let entradaId = null;
    if (pav === base.terreo) {
      entradaId = colocarEntrada(base, st, avisos);
      st.ids.add('p_entrada');
    }
    const raizes = raizesDoPavimento(base, st, entradaId, avisos);
    if (raizes.length) ligarComodos(base, st, raizes, avisos);
    portas.push(...st.portas);
  }
  return { portas, avisos };
}

export { parametrosPorta };
