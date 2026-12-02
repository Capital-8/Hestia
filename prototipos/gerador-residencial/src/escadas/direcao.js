// Escolha da direção de subida (N/S/L/O) dentro do vazio reservado.
//
// CRITÉRIO (determinístico; empate resolvido pela ordem N, L, S, O):
//  1. Elegível: a corrida (n-1)*piso cabe no comprimento do vazio no eixo da direção e a largura
//     cabe na transversal. Se nenhuma direção é elegível, usa-se a de maior eixo e emite-se aviso.
//  2. Altura livre: direção que deixa degrau baixo fora do vazio do pavimento superior perde pontos.
//  3. CHEGADA (pavimento superior): zona de chegada = patamar (sobra do vazio após a corrida) ou,
//     sem sobra, o último degrau. Olhamos os lados dessa zona que estão na borda do vazio. Cada lado
//     com cômodo vizinho (trecho comum >= largura de porta) rende a qualidade do tipo do cômodo
//     (circulação > demais > banheiro); a melhor vale. Porta já existente ligando o vazio ao vizinho
//     soma bônus. Se o lado da FRENTE (a direção de subida) encosta em parede externa sem cômodo
//     vizinho, há penalidade (chegada de frente para parede externa / janela baixa).
//  4. PARTIDA (pavimento inferior): zona de partida = primeiro trecho da corrida; contam os lados
//     da borda do vazio (atrás e laterais) com cômodo vizinho, mesma qualidade.
//  Pontuação = PESO_CHEGADA*chegada + PESO_PARTIDA*partida - PENALIDADE_FRENTE_EXTERNA - PENALIDADE_ALTURA_LIVRE.
import { TOL, eixoDe, sentidoDe, posicionar, lados, vizinhos, trechoExterno } from './geometria.js';
import { escolherDegraus } from './degraus.js';
import { verificarAlturaLivre } from './verificacao.js';

export const DIRECOES = ['N', 'L', 'S', 'O'];

export const PESO_CHEGADA = 2; // TODO regra: escada.peso_chegada
export const PESO_PARTIDA = 1; // TODO regra: escada.peso_partida
export const PENALIDADE_FRENTE_EXTERNA = 3; // TODO regra: escada.penalidade_frente_externa
export const PENALIDADE_ALTURA_LIVRE = 10; // TODO regra: escada.penalidade_altura_livre
export const BONUS_PORTA_EXISTENTE = 1; // TODO regra: escada.bonus_porta_existente
export const QUALIDADE_PADRAO = 2; // TODO regra: escada.qualidade_comodo_padrao
/** Qualidade de acesso por tipo de cômodo vizinho à zona de chegada/partida. */
export const QUALIDADE_TIPO = { // TODO regra: escada.qualidade_tipo
  circulacao: 3, hall: 3, sala: 2.5, banheiro: 0.5, lavabo: 0.5, suite: 1.5, quarto: 1.5,
};

function qualidadeAcesso(ctx, zona, zonaPav, vazioId, { soFrente = null } = {}) {
  const { layout, gap, portaMin, vazio } = ctx;
  let melhor = 0;
  let frenteExterna = false;
  for (const seg of lados(zona)) {
    const naBorda = [['N', 'y1'], ['S', 'y0'], ['L', 'x1'], ['O', 'x0']].some(([l, k]) => l === seg.lado && Math.abs(vazio[k] - seg.linha) <= TOL);
    if (!naBorda) continue;
    const vs = vizinhos(layout.comodos, zonaPav, seg, seg.a, seg.b, gap).filter((v) => v.trecho >= portaMin - TOL);
    for (const { comodo } of vs) {
      let q = QUALIDADE_TIPO[comodo.tipo] ?? QUALIDADE_PADRAO;
      const comPorta = (layout.aberturas ?? []).some((a) => Array.isArray(a.liga) && a.liga.includes(vazioId) && a.liga.includes(comodo.id));
      if (comPorta) q += BONUS_PORTA_EXISTENTE;
      melhor = Math.max(melhor, q);
    }
    if (soFrente === seg.lado && !vs.length && trechoExterno(layout.paredes, zonaPav, seg, seg.a, seg.b, gap) > TOL) frenteExterna = true;
  }
  return { qualidade: melhor, frenteExterna };
}

/**
 * @param {object} p
 * @param {{x0,y0,x1,y1}} p.vazio vazio do pavimento inferior
 * @param {{x0,y0,x1,y1}|null} p.vazioSup vazio do pavimento superior
 * @param {object} p.layout, p.de, p.para (índices), p.idVazioDe, p.idVazioPara
 * @param {object} p.lim limites de degraus; p.altura; p.largura; p.peDireito; p.alturaLivreMin; p.portaMin; p.gap
 * @returns {{direcao, dim, pos, cabe:boolean, acessoChegada:number, acessoPartida:number, frenteExterna:boolean, alturaLivre:object}}
 */
export function escolherDirecao(p) {
  const { vazio, vazioSup, layout, de, para, idVazioDe, idVazioPara, lim, altura, largura, peDireito, alturaLivreMin, portaMin, gap } = p;
  const comps = DIRECOES.map((d) => {
    const ax = eixoDe(d) === 'x';
    const eixoLen = ax ? vazio.x1 - vazio.x0 : vazio.y1 - vazio.y0;
    const cruzLen = ax ? vazio.y1 - vazio.y0 : vazio.x1 - vazio.x0;
    const dim = escolherDegraus(altura, lim, eixoLen);
    const cabe = dim.cabe && cruzLen >= largura - TOL;
    const pos = posicionar(vazio, d, dim.comprimento, largura);
    const alturaLivre = verificarAlturaLivre({ pegada: pos.pegada, direcao: d, degraus: dim.degraus, piso: dim.piso, espelho: dim.espelho, largura, peDireito, alturaLivreMin, vazioSup });

    // zona de chegada e de partida
    const s = sentidoDe(d);
    const ctxV = { layout, gap, portaMin, vazio };
    const pat = pos.patamarZona;
    const patLen = ax ? pat.x1 - pat.x0 : pat.y1 - pat.y0;
    const g = pos.pegada;
    const tail = Math.min(largura, dim.comprimento);
    const faixa = (fimChegada) => {
      // faixa de comprimento `tail` na ponta de chegada (fimChegada=true) ou de partida da pegada
      const t = fimChegada === (s > 0);
      return ax ? { x0: t ? g.x1 - tail : g.x0, x1: t ? g.x1 : g.x0 + tail, y0: g.y0, y1: g.y1 } : { y0: t ? g.y1 - tail : g.y0, y1: t ? g.y1 : g.y0 + tail, x0: g.x0, x1: g.x1 };
    };
    const zChegada = patLen > TOL ? pat : faixa(true);
    const zPartida = faixa(false);
    const cheg = qualidadeAcesso(ctxV, zChegada, para, idVazioPara, { soFrente: d });
    const part = qualidadeAcesso(ctxV, zPartida, de, idVazioDe);
    const pontos = PESO_CHEGADA * cheg.qualidade + PESO_PARTIDA * part.qualidade
      - (cheg.frenteExterna ? PENALIDADE_FRENTE_EXTERNA : 0) - (alturaLivre.ok ? 0 : PENALIDADE_ALTURA_LIVRE);
    return { direcao: d, dim, pos, cabe, eixoLen, acessoChegada: cheg.qualidade, acessoPartida: part.qualidade, frenteExterna: cheg.frenteExterna, alturaLivre, pontos };
  });
  const elegiveis = comps.filter((c) => c.cabe);
  const base = elegiveis.length ? elegiveis : [...comps].sort((a, b) => b.eixoLen - a.eixoLen);
  // maior pontuação; empate -> primeira na ordem N, L, S, O (sort estável)
  return base.reduce((m, c) => (c.pontos > m.pontos + TOL ? c : m), base[0]);
}
