import { desvioEntre, tangenteDoCanto } from '../componentes/curvaturaFlexivel.ts';
import type { V3 } from './rotaPorTuboBase.ts';

/*
 * O flexível dobra num arco de raio mínimo: os dois cantos de um trecho consomem, cada um, uma tangente dele. Quando não cabem, a
 * rota é simplificada (tira um vértice ou funde os dois do trecho curto) enquanto continuar válida. Função pura.
 */

const menos = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Quanto (m) falta de comprimento aos trechos para os cantos de raio `raio` caberem; 0 = tudo cabe. */
export function faltaDeRaio(pts: readonly V3[], raio: number): { total: number; pior: number } {
  const tg = pts.map((q, i) => (i === 0 || i === pts.length - 1 ? 0 : tangenteDoCanto(raio, desvioEntre(menos(q, pts[i - 1]!), menos(pts[i + 1]!, q)))));
  let total = 0;
  let pior = -1;
  let maior = 1e-4;
  for (let i = 0; i + 1 < pts.length; i++) {
    const falta = tg[i]! + tg[i + 1]! - Math.hypot(...menos(pts[i + 1]!, pts[i]!));
    if (falta <= 1e-4) continue;
    total += falta;
    if (falta > maior) { maior = falta; pior = i; }
  }
  return { total, pior };
}

/** Simplifica `pts` até os cantos caberem (ou não haver mais troca que melhore). As duas pontas e a direção das portas ficam. */
export function ajustarAoRaio(pts: readonly V3[], raio: number, valida: (rota: readonly V3[]) => boolean): V3[] {
  let atual = [...pts];
  for (;;) {
    const antes = faltaDeRaio(atual, raio);
    if (antes.total <= 0) return atual;
    let melhor: { rota: V3[]; total: number } | null = null;
    // A saída de uma porta pode alongar (nunca encurtar nem mudar de direção).
    for (const [porta, saida] of [[0, 1], [atual.length - 1, atual.length - 2]] as const) {
      for (const f of [1.25, 1.6, 2]) {
        const rota = [...atual];
        rota[saida] = atual[porta]!.map((v, k) => v + (atual[saida]![k]! - v) * f) as V3;
        const total = faltaDeRaio(rota, raio).total;
        if (total < (melhor?.total ?? antes.total) - 1e-4 && valida(rota)) melhor = { rota, total };
      }
    }
    // Vértices internos, fora as saídas das duas portas (índices 1 e penúltimo).
    for (let i = 2; i <= atual.length - 3; i++) {
      const semEle = atual.filter((_, k) => k !== i);
      const opcoes = [semEle];
      if (i + 1 <= atual.length - 3) {
        const meio = atual[i]!.map((v, k) => (v + atual[i + 1]![k]!) / 2) as V3;
        opcoes.push([...atual.slice(0, i), meio, ...atual.slice(i + 2)]);
      }
      for (const rota of opcoes) {
        const total = faltaDeRaio(rota, raio).total;
        if (total < (melhor?.total ?? antes.total) - 1e-4 && valida(rota)) melhor = { rota, total };
      }
    }
    if (!melhor) return atual;
    atual = melhor.rota;
  }
}
