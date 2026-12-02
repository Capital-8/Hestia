// Família aberturas: posição na parede, larguras mínimas, giro das portas, conflitos entre aberturas.
import { TOL, f2, TIPOS_BANHEIRO, valorOu } from './util.js';
import { poligonosSobrepoem, poligonoRet } from './geom.js';
import { arcoDaPorta, comodosDaPorta, retDoVao, retTrecho, aberturasDaParede } from './contexto.js';

const nomeAb = (a) => `${a.tipo === 'janela' ? 'janela' : 'porta'} ${a.id}`;

/** Trechos maciços da parede (complemento dos vãos), como retângulos. */
function pecasSolidas(w, vaos) {
  const ordenados = vaos.map((v) => [Math.max(0, v.lo), Math.min(w.comprimento, v.hi)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const pecas = [];
  let cursor = 0;
  for (const [a, b] of ordenados) {
    if (a > cursor + TOL) pecas.push(retTrecho(w, cursor, a));
    cursor = Math.max(cursor, b);
  }
  if (w.comprimento > cursor + TOL) pecas.push(retTrecho(w, cursor, w.comprimento));
  return pecas;
}

/** Junções: posições (ao longo da parede) onde outra parede perpendicular encosta nela, com sua espessura. */
function juncoes(ctx, w) {
  const res = [];
  for (const o of ctx.paredes) {
    if (o.id === w.id || o.pavimento !== w.pavimento || o.horizontal === w.horizontal) continue;
    for (const [px, py] of [o.a, o.b]) {
      const coordLinha = w.horizontal ? py : px;
      const coordAlong = w.horizontal ? px : py;
      if (Math.abs(coordLinha - w.linha) > TOL) continue;
      if (coordAlong < w.ini - TOL || coordAlong > w.fim + TOL) continue;
      const t = Math.abs(coordAlong - (w.horizontal ? w.a[0] : w.a[1]));
      res.push({ t, espessura: o.espessura, parede: o.id });
    }
  }
  return res;
}

export function checarAberturas(ctx, saida) {
  const { regras, aberturas } = ctx;
  const folga = regras.valor('porta.folga_canto');
  const larguraMin = regras.valor('porta.largura_min');
  const larguraMinBanheiro = regras.valor('porta.largura_min_banheiro');

  for (const a of ctx.aberturasSemParede) {
    saida.registrar('abertura.parede_inexistente', `A abertura ${a.id} aponta para a parede ${a.parede}, que não existe.`, { elementos: [a.id] });
  }

  for (const a of aberturas) {
    const w = a.parede;
    const pav = ctx.pavimentos.get(w.pavimento);

    // Dentro do trecho da parede.
    if (a.ehPorta) {
      if (a.lo < folga - TOL || a.hi > w.comprimento - folga + TOL) {
        saida.registrar('porta.folga_canto', `A ${nomeAb(a)} na parede ${w.id} fica a menos de ${f2(folga)} m do canto (ocupa de ${f2(a.lo)} a ${f2(a.hi)} m numa parede de ${f2(w.comprimento)} m).`, { elementos: [a.id, w.id] });
      }
    } else if (a.lo < -TOL || a.hi > w.comprimento + TOL) {
      saida.registrar('janela.fora_da_parede', `A janela ${a.id} (de ${f2(a.lo)} a ${f2(a.hi)} m) sai do trecho da parede ${w.id}, que tem ${f2(w.comprimento)} m.`, { elementos: [a.id, w.id] });
    }

    // Não atravessa a junção com parede perpendicular.
    for (const j of juncoes(ctx, w)) {
      const j0 = j.t - j.espessura / 2;
      const j1 = j.t + j.espessura / 2;
      if (Math.min(a.hi, j1) - Math.max(a.lo, j0) > TOL && a.lo > -TOL && a.hi < w.comprimento + TOL) {
        saida.registrar('abertura.cruza_parede', `A ${nomeAb(a)} atravessa o encontro da parede ${w.id} com a parede ${j.parede}.`, { elementos: [a.id, w.id, j.parede] });
        break;
      }
    }

    // Janela só em parede externa.
    if (a.tipo === 'janela' && w.papel !== 'externa') {
      saida.registrar('janela.parede_externa', `A janela ${a.id} está na parede interna ${w.id}; janelas só vão em paredes externas.`, { elementos: [a.id, w.id] });
    }

    // Altura cabe no pé-direito.
    if (pav && a.peitoril + a.altura > pav.pe_direito + TOL) {
      saida.registrar('abertura.altura_pe_direito', `A ${nomeAb(a)} termina a ${f2(a.peitoril + a.altura)} m, acima do pé-direito de ${f2(pav.pe_direito)} m.`, { elementos: [a.id] });
    }

    // Largura mínima da porta por tipo de cômodo.
    if (a.ehPorta) {
      const ligados = comodosDaPorta(ctx, a);
      const banheiro = ligados.some((id) => TIPOS_BANHEIRO.includes(ctx.comodoPorId.get(id)?.tipo));
      const [idRegra, minimo] = banheiro ? ['porta.largura_min_banheiro', larguraMinBanheiro] : ['porta.largura_min', larguraMin];
      if (a.largura < minimo - TOL) {
        saida.registrar(idRegra, `A porta ${a.id} tem ${f2(a.largura)} m de largura, abaixo do mínimo de ${f2(minimo)} m${banheiro ? ' para banheiro' : ''}.`, { elementos: [a.id] });
      }
    }
  }

  // Sobreposição de vãos na mesma parede.
  const porParede = new Map();
  for (const a of aberturas) {
    if (!porParede.has(a.parede.id)) porParede.set(a.parede.id, []);
    porParede.get(a.parede.id).push(a);
  }
  for (const [wid, lista] of porParede) {
    for (let i = 0; i < lista.length; i += 1) {
      for (let j = i + 1; j < lista.length; j += 1) {
        const x = lista[i];
        const y = lista[j];
        if (Math.min(x.hi, y.hi) - Math.max(x.lo, y.lo) > TOL) {
          saida.registrar('abertura.sobreposicao', `A ${nomeAb(x)} e a ${nomeAb(y)} se sobrepõem na parede ${wid}.`, { elementos: [x.id, y.id, wid] });
        }
      }
    }
  }

  checarGiroDasPortas(ctx, saida);
}

/**
 * Zona de uso da janela: o vão mais uma faixa de `porta.folga_janela` para dentro do cômodo
 * em que a porta abre. Folha ou arco dentro dela bloqueia a janela.
 */
function zonaDaJanela(ctx, janela, porta) {
  const w = janela.parede;
  const sala = ctx.comodoPorId.get(porta.abre_para);
  const lado = Math.sign((w.horizontal ? sala.cy : sala.cx) - w.linha) || 1;
  const folga = valorOu(ctx.regras, 'porta.folga_janela', ctx.regras.valor('porta.folga_canto')); // TODO regra porta.folga_janela
  const v = retDoVao(janela);
  const h = w.espessura / 2;
  const [c0, c1] = lado > 0 ? [w.linha - h, w.linha + h + folga] : [w.linha - h - folga, w.linha + h];
  return w.horizontal ? { x0: v.x0, x1: v.x1, y0: c0, y1: c1 } : { x0: c0, x1: c1, y0: v.y0, y1: v.y1 };
}

/** Arco de giro: porta x porta, porta x parede, porta x janela. Cada par/parede é relatado uma vez. */
function checarGiroDasPortas(ctx, saida) {
  const portas = ctx.aberturas.filter((a) => a.ehPorta);
  const relatados = new Set();
  const chave = (...ids) => ids.slice().sort().join('|');

  // Arco contra arco.
  for (let i = 0; i < portas.length; i += 1) {
    for (let j = i + 1; j < portas.length; j += 1) {
      const p = portas[i];
      const q = portas[j];
      if (p.pavimento !== q.pavimento) continue;
      const ap = arcoDaPorta(ctx, p);
      const aq = arcoDaPorta(ctx, q);
      if (ap && aq && poligonosSobrepoem(ap, aq)) {
        relatados.add(chave(p.id, q.id));
        saida.registrar('porta.arco_porta', `As portas ${p.id} e ${q.id} batem uma na outra: seus arcos de giro se cruzam.`, { elementos: [p.id, q.id] });
      }
    }
  }

  // Arco contra paredes, vãos de outras portas e janelas.
  for (const p of portas) {
    const arco = arcoDaPorta(ctx, p);
    if (!arco) continue;
    for (const w of ctx.paredes) {
      if (w.pavimento !== p.pavimento) continue;
      const vaos = aberturasDaParede(ctx, w.id).filter((v) => v.id !== p.id);
      let bateuParede = false;
      for (const v of vaos) {
        if (v.ehPorta ? !poligonosSobrepoem(arco, poligonoRet(retDoVao(v))) : !poligonosSobrepoem(arco, poligonoRet(zonaDaJanela(ctx, v, p)))) continue;
        if (v.ehPorta) {
          const k = chave(p.id, v.id);
          if (!relatados.has(k)) {
            relatados.add(k);
            saida.registrar('porta.arco_porta', `O arco de giro da porta ${p.id} bate na porta ${v.id} (parede ${w.id}).`, { elementos: [p.id, v.id] });
          }
        } else {
          saida.registrar('porta.bloqueia_janela', `O arco de giro da porta ${p.id} bloqueia a janela ${v.id} (parede ${w.id}).`, { elementos: [p.id, v.id] });
        }
      }
      for (const peca of pecasSolidas(w, vaos.concat(w.id === p.parede.id ? [p] : []))) {
        if (poligonosSobrepoem(arco, poligonoRet(peca))) bateuParede = true;
      }
      if (bateuParede) {
        saida.registrar('porta.arco_parede', `O arco de giro da porta ${p.id} bate na parede ${w.id}.`, { elementos: [p.id, w.id] });
      }
    }
  }
}
