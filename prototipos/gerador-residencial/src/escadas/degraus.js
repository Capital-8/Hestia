// Cálculo de degraus: n inteiro, espelho = altura / n, piso pela fórmula de Blondel (2e + p).
//
// Convenção de comprimento: uma escada de n degraus tem n-1 pisos úteis em planta (o último
// "degrau" é o próprio piso do pavimento superior, o patamar de chegada). Logo
//   comprimento = (n - 1) * piso
// e o patamar de chegada é registrado à parte (campo `patamar`).

/** Quantos degraus acima do mínimo (altura / espelho_max) vale a pena testar. */
export const DEGRAUS_EXTRA = 6; // TODO regra: escada.degraus_busca_extra
/** Arredondamento do piso (m): 0,1 mm. */
const PASSO_PISO = 1e4;
const TOL_NUM = 1e-9;

const arredondaDentro = (v, lo, hi) => {
  const r = Math.round(v * PASSO_PISO) / PASSO_PISO;
  return r >= lo && r <= hi ? r : v;
};

/**
 * Candidatos viáveis, do melhor para o pior.
 * Critério: (1) 2e+p mais perto do centro da faixa de Blondel; (2) menor comprimento; (3) menor n.
 * Para cada n há a variante "ideal" (piso que centra Blondel) e a "compacta" (menor piso permitido),
 * usada só quando a ideal não cabe no vazio.
 * @param {number} altura desnível a vencer (m)
 * @param {{espelhoMax:number, pisoMin:number, blondelMin:number, blondelMax:number}} lim
 */
export function candidatosDegraus(altura, lim) {
  if (!(altura > 0)) throw new Error(`escadas: desnível inválido (${altura} m); a cota do pavimento superior deve ser maior que a do inferior`);
  const { espelhoMax, pisoMin, blondelMin, blondelMax } = lim;
  const centro = (blondelMin + blondelMax) / 2;
  const nMin = Math.ceil(altura / espelhoMax - TOL_NUM);
  const ideais = [];
  const compactos = [];
  for (let n = nMin; n <= nMin + DEGRAUS_EXTRA; n += 1) {
    const espelho = altura / n;
    const lo = Math.max(pisoMin, blondelMin - 2 * espelho);
    const hi = blondelMax - 2 * espelho;
    if (lo > hi + TOL_NUM) continue;
    const alvo = Math.min(Math.max(centro - 2 * espelho, lo), hi);
    // desvio medido com o piso sem arredondar (o arredondamento de 0,1 mm não deve decidir o n)
    const mk = (piso, exato = piso) => ({ degraus: n, espelho, piso, comprimento: (n - 1) * piso, desvio: Math.abs(2 * espelho + exato - centro) });
    ideais.push(mk(arredondaDentro(alvo, lo, hi), alvo));
    const pc = Math.ceil(lo * PASSO_PISO) / PASSO_PISO;
    compactos.push(mk(pc <= hi ? pc : lo, lo));
  }
  const ordem = (a, b) => (Math.abs(a.desvio - b.desvio) > TOL_NUM ? a.desvio - b.desvio : (Math.abs(a.comprimento - b.comprimento) > TOL_NUM ? a.comprimento - b.comprimento : a.degraus - b.degraus));
  ideais.sort(ordem);
  compactos.sort((a, b) => a.comprimento - b.comprimento || a.degraus - b.degraus);
  return { ideais, compactos };
}

/**
 * Melhor dimensionamento que cabe em `compMax` (m) de corrida. Se nada cabe, devolve o melhor
 * ideal com `cabe: false` (quem chama emite aviso).
 */
export function escolherDegraus(altura, lim, compMax = Infinity) {
  const { ideais, compactos } = candidatosDegraus(altura, lim);
  if (!ideais.length) throw new Error(`escadas: nenhum número de degraus atende espelho máximo, piso mínimo e Blondel para o desnível de ${altura} m`);
  const c = ideais.find((x) => x.comprimento <= compMax + TOL_NUM) ?? compactos.find((x) => x.comprimento <= compMax + TOL_NUM);
  return c ? { ...c, cabe: true } : { ...ideais[0], cabe: false };
}
