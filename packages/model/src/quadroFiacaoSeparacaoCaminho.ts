/*
 * Caminho de menor custo de UM condutor na profundidade (programação dinâmica ao longo do desenho): a cada amostra o
 * nível muda de -1, 0 ou +1. Recebe pronta a sobreposição de cada nível em cada amostra. Puro e determinístico.
 */

export interface PedidoDeCaminho {
  /** Sobreposição por (amostra, nível): `local[k * niveis + l]`. */
  local: Float64Array;
  /** Profundidade original de cada amostra (mm). */
  original: Float64Array;
  niveis: number;
  yMinimo: number;
  nivelMm: number;
  diametro: number;
  /** Cabo grosso de fase: não passa do fundo da caixa. */
  rigido: boolean;
  fundoDaCapa: number;
  /** Quanto a sobreposição pesa nesta passada. */
  firmeza: number;
}

/** Ramos de rampa: desce, segue, sobe. */
const R = 3;

/** Nível escolhido em cada amostra, ou `null` sem caminho possível. */
export function caminhoNaProfundidade(p: PedidoDeCaminho): Int32Array | null {
  const { local, original, niveis, firmeza } = p;
  const n = original.length;
  const y = new Float64Array(niveis);
  const fundo = new Float64Array(niveis);
  for (let l = 0; l < niveis; l++) {
    y[l] = p.yMinimo + l * p.nivelMm;
    fundo[l] = Math.max(0, y[l]! + p.diametro / 2 - p.fundoDaCapa);
  }
  const rigidez = (p.diametro / 3.4) ** 3;
  // Só a coluna anterior de custos é precisa; para voltar basta o ramo de onde cada estado veio.
  let antes = new Float64Array(niveis * R);
  let agora = new Float64Array(niveis * R);
  const veio = new Uint8Array(n * niveis * R);
  for (let k = 0; k < n; k++) {
    agora.fill(Infinity);
    const base = original[k]!;
    // As pontas não saem do terminal.
    const folga = k === 0 || k === n - 1 ? p.nivelMm / 2 : Infinity;
    const limite = p.rigido ? Math.max(base, p.fundoDaCapa + 0.4 - p.diametro / 2) : Infinity;
    for (let l = 0; l < niveis; l++) {
      const desvio = Math.abs(y[l]! - base);
      if (desvio > folga || y[l]! > limite) continue;
      // Cabo grosso é rígido: quem sai do lugar é o fino.
      const aqui = firmeza * local[k * niveis + l]! + 0.004 * desvio * rigidez + fundo[l]!;
      const e = l * R;
      if (k === 0) {
        agora[e] = aqui;
        agora[e + 1] = aqui;
        agora[e + 2] = aqui;
        continue;
      }
      const v = (k * niveis + l) * R;
      // Descendo: vem do nível de cima, que descia ou seguia.
      if (l + 1 < niveis) {
        const m = e + R;
        let melhor = antes[m]!;
        let q = 0;
        const t = antes[m + 1]! + 0.05;
        if (t < melhor) { melhor = t; q = 1; }
        if (melhor < Infinity) { agora[e] = melhor + aqui + 0.02; veio[v] = q; }
      }
      // Seguindo: vem do mesmo nível, de qualquer ramo.
      let melhor = antes[e]! + 0.05;
      let q = 0;
      const igual = antes[e + 1]!;
      if (igual < melhor) { melhor = igual; q = 1; }
      const subia = antes[e + 2]! + 0.05;
      if (subia < melhor) { melhor = subia; q = 2; }
      if (melhor < Infinity) { agora[e + 1] = melhor + aqui; veio[v + 1] = q; }
      // Subindo: vem do nível de baixo, que seguia ou subia.
      if (l > 0) {
        const m = e - R;
        let menor = antes[m + 1]! + 0.05;
        let de = 1;
        const t = antes[m + 2]!;
        if (t < menor) { menor = t; de = 2; }
        if (menor < Infinity) { agora[e + 2] = menor + aqui + 0.02; veio[v + 2] = de; }
      }
    }
    [antes, agora] = [agora, antes];
  }
  let estado = -1;
  let menor = Infinity;
  for (let q = 0; q < niveis * R; q++) if (antes[q]! < menor) { menor = antes[q]!; estado = q; }
  if (estado < 0) return null;
  const out = new Int32Array(n);
  let l = Math.floor(estado / R);
  let r = estado % R;
  for (let k = n - 1; k >= 0; k--) {
    out[k] = l;
    if (k === 0) break;
    const q = veio[(k * niveis + l) * R + r]!;
    l -= r - 1;
    r = q;
  }
  return out;
}
