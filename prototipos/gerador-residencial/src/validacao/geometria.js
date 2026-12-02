// Família geometria: sobreposição, lote e recuos, lado mínimo, proporção.
import { TOL, f2, valorOu, TIPOS_BANHEIRO, TIPOS_CIRCULACAO, TIPO_ESCADA, LADO_MIN_BANHEIRO } from './util.js';

/** Faixa edificável por lado e a que lado (frente/fundos/laterais) cada borda do lote pertence. */
function faixas(lote) {
  const { largura: W, profundidade: D, rua, recuos } = lote;
  const f = recuos.frente;
  const fu = recuos.fundos;
  const l = recuos.laterais;
  // [lado do retângulo, coordenada do limite do lote, coordenada do limite edificável, tipo de recuo]
  const bordas = {
    S: { y0: [0, f, 'frente'], y1: [D, D - fu, 'fundos'], x0: [0, l, 'laterais'], x1: [W, W - l, 'laterais'] },
    N: { y0: [0, fu, 'fundos'], y1: [D, D - f, 'frente'], x0: [0, l, 'laterais'], x1: [W, W - l, 'laterais'] },
    L: { x0: [0, fu, 'fundos'], x1: [W, W - f, 'frente'], y0: [0, l, 'laterais'], y1: [D, D - l, 'laterais'] },
    O: { x0: [0, f, 'frente'], x1: [W, W - fu, 'fundos'], y0: [0, l, 'laterais'], y1: [D, D - l, 'laterais'] },
  };
  return bordas[rua];
}

const NOME_RECUO = { frente: 'frontal', fundos: 'de fundos', laterais: 'lateral' };

export function checarGeometria(ctx, saida) {
  const { regras, comodos, lote } = ctx;

  // Sobreposição de cômodos no mesmo pavimento.
  for (let i = 0; i < comodos.length; i += 1) {
    for (let j = i + 1; j < comodos.length; j += 1) {
      const a = comodos[i];
      const b = comodos[j];
      if (a.pavimento !== b.pavimento) continue;
      const dx = Math.min(a.ret.x1, b.ret.x1) - Math.max(a.ret.x0, b.ret.x0);
      const dy = Math.min(a.ret.y1, b.ret.y1) - Math.max(a.ret.y0, b.ret.y0);
      if (dx > TOL && dy > TOL) {
        saida.registrar('geometria.sobreposicao', `Os cômodos ${a.id} e ${b.id} se sobrepõem em ${f2(dx * dy)} m² no pavimento ${a.pavimento}.`, { elementos: [a.id, b.id] });
      }
    }
  }

  // Lote e recuos (se o brief informou o lote).
  if (Number.isFinite(lote.largura) && Number.isFinite(lote.profundidade)) {
    const fx = faixas(lote);
    for (const c of comodos) {
      const r = c.ret;
      const lados = [
        ['x0', r.x0, (lim, v) => lim - v],
        ['x1', r.x1, (lim, v) => v - lim],
        ['y0', r.y0, (lim, v) => lim - v],
        ['y1', r.y1, (lim, v) => v - lim],
      ];
      for (const [chave, v, excesso] of lados) {
        const [limLote, limEdif, tipo] = fx[chave];
        if (excesso(limLote, v) > TOL) {
          saida.registrar('geometria.dentro_lote', `O cômodo ${c.id} ultrapassa o limite do lote em ${f2(excesso(limLote, v))} m.`, { elementos: [c.id] });
        } else if (excesso(limEdif, v) > TOL) {
          saida.registrar(`lote.recuo_${tipo}`, `O cômodo ${c.id} invade o recuo ${NOME_RECUO[tipo]} em ${f2(excesso(limEdif, v))} m.`, { elementos: [c.id] });
        }
      }
    }
  }

  // Lado mínimo e proporção.
  const ladoMin = regras.valor('comodo.lado_min');
  const ladoMinBanheiro = valorOu(regras, 'comodo.lado_min_banheiro', LADO_MIN_BANHEIRO);
  const propMax = regras.valor('comodo.proporcao_max');
  for (const c of comodos) {
    if (c.tipo === TIPO_ESCADA) continue; // o vazio da escada é validado em escadas.js
    const menor = Math.min(c.largura, c.profundidade);
    const maior = Math.max(c.largura, c.profundidade);
    const circ = TIPOS_CIRCULACAO.includes(c.tipo);
    const [idRegra, minimo] = circ
      ? ['circulacao.largura_min', regras.valor('circulacao.largura_min')]
      : TIPOS_BANHEIRO.includes(c.tipo)
        ? ['comodo.lado_min', ladoMinBanheiro]
        : ['comodo.lado_min', ladoMin];
    if (menor < minimo - TOL) {
      saida.registrar(idRegra, `O cômodo ${c.id} (${c.tipo}) tem lado de ${f2(menor)} m, abaixo do mínimo de ${f2(minimo)} m.`, { elementos: [c.id], desvio: (minimo - menor) / minimo });
    }
    if (!circ && menor > TOL) {
      const razao = maior / menor;
      if (razao > propMax + TOL) {
        saida.registrar('comodo.proporcao_max', `O cômodo ${c.id} (${c.tipo}) tem proporção ${f2(razao)}:1, acima do máximo de ${f2(propMax)}:1.`, { elementos: [c.id], desvio: (razao - propMax) / propMax });
      }
    }
  }
}
