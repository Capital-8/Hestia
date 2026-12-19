import type { PecaResolvida } from './pecas.ts';
import { paraMilimetros } from './listaPecasNumero.ts';

/*
 * Passa o contorno resolvido (metros, plano da chapa) para o quadro da lista (mm, comprimento ao longo de X, largura ao
 * longo de Y, origem no canto mínimo). A rotação é rígida (90° no sentido horário quando a peça é mais alta do que
 * larga), sem espelhar o desenho.
 */
export function contornoDaPecaNaLista(p: Pick<PecaResolvida, 'tamanho' | 'contorno'>): number[] | null {
  const c = p.contorno;
  if (c === null || c.length < 6 || c.length % 2 !== 0) return null;
  const [a, b] = p.tamanho;
  const maiorU = a >= b;
  const aMm = paraMilimetros(a);
  const bruto: number[] = [];
  for (let i = 0; i + 1 < c.length; i += 2) {
    const u = paraMilimetros(c[i]!);
    const v = paraMilimetros(c[i + 1]!);
    if (maiorU) bruto.push(u, v);
    else bruto.push(v, aMm - u);
  }
  let minX = Infinity;
  let minY = Infinity;
  for (let i = 0; i + 1 < bruto.length; i += 2) {
    if (bruto[i]! < minX) minX = bruto[i]!;
    if (bruto[i + 1]! < minY) minY = bruto[i + 1]!;
  }
  const saida: number[] = [];
  for (let i = 0; i + 1 < bruto.length; i += 2) {
    saida.push(redondo(bruto[i]! - minX), redondo(bruto[i + 1]! - minY));
  }
  return saida;
}

function redondo(v: number): number {
  return Math.round(v * 1000) / 1000;
}
