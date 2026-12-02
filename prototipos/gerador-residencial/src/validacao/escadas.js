// Família escadas: Blondel, espelho, piso, largura, altura livre, encaixe nos vazios dos dois pavimentos.
import { TOL, f2, TOL_MEDIDA_ESCADA } from './util.js';
import { pegadaDaEscada, vazioDaEscada } from './grafo.js';
import { sobreposicaoIntervalo } from './geom.js';

export function checarEscadas(ctx, saida) {
  const { regras, layout } = ctx;
  const espelhoMax = regras.valor('escada.espelho_max');
  const pisoMin = regras.valor('escada.piso_min');
  const blMin = regras.valor('escada.blondel_min');
  const blMax = regras.valor('escada.blondel_max');
  const larguraMin = regras.valor('escada.largura_min');
  const alturaLivreMin = regras.valor('escada.altura_livre_min');

  // Cada par de pavimentos consecutivos precisa de uma escada.
  const indices = layout.pavimentos.map((p) => p.indice).sort((a, b) => a - b);
  for (let i = 0; i + 1 < indices.length; i += 1) {
    if (!layout.escadas.some((e) => e.de === indices[i] && e.para === indices[i + 1])) {
      saida.registrar('escada.ausente', `Não há escada ligando o pavimento ${indices[i]} ao pavimento ${indices[i + 1]}.`, { elementos: [] });
    }
  }

  for (const e of layout.escadas) {
    const pd = ctx.pavimentos.get(e.de);
    const pp = ctx.pavimentos.get(e.para);
    if (!pd || !pp) {
      saida.registrar('escada.ausente', `A escada ${e.id} liga pavimentos que não existem (${e.de} e ${e.para}).`, { elementos: [e.id] });
      continue;
    }
    const desnivel = pp.cota - pd.cota;

    // Conta de degraus: degraus x espelho fecha o desnível.
    if (Math.abs(e.degraus * e.espelho - desnivel) > TOL_MEDIDA_ESCADA) {
      saida.registrar('escada.desnivel', `A escada ${e.id} tem ${e.degraus} degraus de ${f2(e.espelho)} m (${f2(e.degraus * e.espelho)} m), mas o desnível entre os pavimentos é ${f2(desnivel)} m.`, { elementos: [e.id] });
    }
    if (e.espelho > espelhoMax + TOL) {
      saida.registrar('escada.espelho_max', `A escada ${e.id} tem espelho de ${f2(e.espelho)} m, acima do máximo de ${f2(espelhoMax)} m.`, { elementos: [e.id] });
    }
    if (e.piso < pisoMin - TOL) {
      saida.registrar('escada.piso_min', `A escada ${e.id} tem piso de ${f2(e.piso)} m, abaixo do mínimo de ${f2(pisoMin)} m.`, { elementos: [e.id] });
    }
    const blondel = 2 * e.espelho + e.piso;
    if (blondel < blMin - TOL) {
      saida.registrar('escada.blondel_min', `A escada ${e.id} tem 2·espelho + piso = ${f2(blondel)} m, abaixo da faixa de Blondel (${f2(blMin)} a ${f2(blMax)} m).`, { elementos: [e.id] });
    } else if (blondel > blMax + TOL) {
      saida.registrar('escada.blondel_max', `A escada ${e.id} tem 2·espelho + piso = ${f2(blondel)} m, acima da faixa de Blondel (${f2(blMin)} a ${f2(blMax)} m).`, { elementos: [e.id] });
    }
    if (e.largura < larguraMin - TOL) {
      saida.registrar('escada.largura_min', `A escada ${e.id} tem ${f2(e.largura)} m de largura, abaixo do mínimo de ${f2(larguraMin)} m.`, { elementos: [e.id] });
    }
    const corrida = (e.degraus - 1) * e.piso;
    if (corrida > e.comprimento + TOL_MEDIDA_ESCADA) {
      saida.registrar('escada.comprimento', `A escada ${e.id} precisa de ${f2(corrida)} m em planta para ${e.degraus} degraus, mas tem ${f2(e.comprimento)} m.`, { elementos: [e.id] });
    }

    // Encontro nos dois pavimentos: a projeção cabe no vazio reservado de cada um e os vazios coincidem em x,y.
    const vazioDe = vazioDaEscada(ctx, e, e.de);
    const vazioPara = vazioDaEscada(ctx, e, e.para);
    if (!vazioDe) {
      saida.registrar('escada.encontro_pavimentos', `A escada ${e.id} não cabe no vazio reservado (cômodo tipo escada) do pavimento ${e.de}.`, { elementos: [e.id] });
    }
    if (!vazioPara) {
      saida.registrar('escada.encontro_pavimentos', `A escada ${e.id} não cabe no vazio reservado (cômodo tipo escada) do pavimento ${e.para}.`, { elementos: [e.id] });
    }
    if (vazioDe && vazioPara && (Math.abs(vazioDe.x - vazioPara.x) > TOL || Math.abs(vazioDe.y - vazioPara.y) > TOL)) {
      saida.registrar('escada.encontro_pavimentos', `Os vazios da escada ${e.id} não coincidem em x,y entre os pavimentos ${e.de} (${vazioDe.id}) e ${e.para} (${vazioPara.id}).`, { elementos: [e.id, vazioDe.id, vazioPara.id] });
    }

    // Altura livre: degraus fora do vazio do pavimento de cima passam sob a laje.
    const pegada = pegadaDaEscada(e);
    const alongX = e.direcao === 'L' || e.direcao === 'O';
    const sentido = e.direcao === 'N' || e.direcao === 'L' ? 1 : -1;
    const ini = alongX ? (sentido > 0 ? pegada.x0 : pegada.x1) : (sentido > 0 ? pegada.y0 : pegada.y1);
    let pior = null;
    for (let k = 1; k < e.degraus; k += 1) {
      const t0 = ini + sentido * (k - 1) * e.piso;
      const t1 = ini + sentido * k * e.piso;
      const [a0, a1] = [Math.min(t0, t1), Math.max(t0, t1)];
      const vr = vazioPara?.ret;
      const dentro = vr
        ? sobreposicaoIntervalo(a0, a1, alongX ? vr.x0 : vr.y0, alongX ? vr.x1 : vr.y1) >= e.piso - TOL
          && sobreposicaoIntervalo(alongX ? pegada.y0 : pegada.x0, alongX ? pegada.y1 : pegada.x1, alongX ? vr.y0 : vr.x0, alongX ? vr.y1 : vr.x1) >= e.largura - TOL
        : false;
      if (dentro) continue;
      const livre = pd.pe_direito - k * e.espelho;
      if (livre < alturaLivreMin - TOL && (!pior || livre < pior.livre)) pior = { k, livre };
    }
    if (pior) {
      saida.registrar('escada.altura_livre_min', `A escada ${e.id} tem altura livre de ${f2(pior.livre)} m no degrau ${pior.k} sob a laje, abaixo do mínimo de ${f2(alturaLivreMin)} m.`, { elementos: [e.id] });
    }
  }
}
