/*
 * Medidas sobre o desenho dos condutores do quadro, usadas pelos testes: o traçado é contínuo (diagonais e arcos),
 * então a conferência é por amostras, não por trechos horizontais e verticais. Não faz parte do app.
 */

export interface CondutorMedido {
  id: string;
  de: string;
  para: string;
  diametroMm: number;
  pontos: ReadonlyArray<readonly [number, number, number]>;
}

/** Maior mudança de direção (graus) entre trechos seguidos. */
export function maiorCantoGraus(pontos: ReadonlyArray<readonly number[]>): number {
  let maior = 0;
  for (let i = 1; i + 1 < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    const c = pontos[i + 1]!;
    const u = a.map((v, k) => b[k]! - v);
    const w = b.map((v, k) => c[k]! - v);
    const n = Math.hypot(...u) * Math.hypot(...w);
    if (n < 1e-6) continue;
    const cos = u.reduce((s, v, k) => s + v * w[k]!, 0) / n;
    maior = Math.max(maior, (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI);
  }
  return maior;
}

/**
 * Fração do comprimento 3D em que um condutor entra mais que `entrada` do vão mínimo em outro, fora dos 14 mm junto das
 * pontas e sem contar os que dividem um borne.
 */
export function parteSobreposta(condutores: readonly CondutorMedido[], entrada = 0.5): number {
  const lista = condutores.map((c) => {
    const amostras: Array<[number, number, number]> = [];
    for (let i = 0; i + 1 < c.pontos.length; i++) {
      const u = c.pontos[i]!;
      const v = c.pontos[i + 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(v[0] - u[0], v[1] - u[1], v[2] - u[2]) / 2));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        amostras.push([u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t]);
      }
    }
    return { c, amostras };
  });
  // Grade de frente: só se comparam amostras de células vizinhas.
  const celula = Math.max(1, ...condutores.map((c) => c.diametroMm));
  const chave = (x: number, z: number): string => `${Math.floor(x / celula)}|${Math.floor(z / celula)}`;
  const grade = new Map<string, Array<{ w: [number, number, number]; dono: CondutorMedido }>>();
  for (const { c, amostras } of lista) {
    for (const w of amostras) {
      const k = chave(w[0], w[2]);
      const casa = grade.get(k);
      if (casa) casa.push({ w, dono: c });
      else grade.set(k, [{ w, dono: c }]);
    }
  }
  let dentro = 0;
  let total = 0;
  for (const um of lista) {
    const pontas = [um.c.pontos[0]!, um.c.pontos[um.c.pontos.length - 1]!];
    for (const q of um.amostras) {
      total += 1;
      if (pontas.some((e) => Math.hypot(e[0] - q[0], e[2] - q[2]) < 14)) continue;
      let toca = false;
      for (let di = -1; di <= 1 && !toca; di++) {
        for (let dk = -1; dk <= 1 && !toca; dk++) {
          for (const { w, dono } of grade.get(chave(q[0] + di * celula, q[2] + dk * celula)) ?? []) {
            if (dono === um.c || um.c.de === dono.de || um.c.de === dono.para || um.c.para === dono.de || um.c.para === dono.para) continue;
            const lim = ((um.c.diametroMm + dono.diametroMm) / 2) * (1 - entrada);
            if (Math.hypot(w[0] - q[0], w[1] - q[1], w[2] - q[2]) < lim) { toca = true; break; }
          }
        }
      }
      if (toca) dentro += 1;
    }
  }
  return total > 0 ? dentro / total : 0;
}
