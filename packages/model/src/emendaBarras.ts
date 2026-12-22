// Barra mais longa que o comprimento comercial: divide em pedaços iguais, emendados por transpasse. Puro e sem estado.
type P3 = [number, number, number];

/** Comprimento de barra comprada, quando a regra não diz outro (`comprimentoMaximoMm`). */
export const COMPRIMENTO_BARRA_PADRAO_MM = 12000;
/** Transpasse da emenda em diâmetros da barra, quando a regra não diz outro (`emendaDiametros`). */
export const EMENDA_PADRAO_DIAMETROS = 40;

const dist = (a: P3, b: P3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Trecho da polilinha entre os comprimentos de arco `de` e `ate`. */
function recorte(pts: readonly P3[], de: number, ate: number): P3[] {
  const out: P3[] = [];
  let s = 0;
  const em = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const l = dist(a, b);
    if (l <= 0) continue;
    const s1 = s + l;
    if (s1 > de + 1e-9 && s < ate - 1e-9) {
      if (out.length === 0) out.push(em(a, b, Math.max(0, (de - s) / l)));
      out.push(em(a, b, Math.min(1, (ate - s) / l)));
    }
    s = s1;
  }
  return out;
}

/** Onde o meio da emenda pode cair, em comprimento de arco da barra. Cada nível da lista só vale se o anterior não serve. */
export type ZonasDeEmenda = readonly (readonly (readonly [number, number])[])[];

/** Folga (m) entre o fim de uma emenda e o da seguinte: peça menor que isto não é cortada. */
const PECA_MINIMA_M = 0.5;

/** Meios das emendas dentro das zonas pedidas, ou `null` quando as zonas não bastam para cortar a barra inteira. */
function meiosNasZonas(total: number, maximoM: number, transpasseM: number, zonas: ZonasDeEmenda): number[] | null {
  const n = Math.ceil((total - transpasseM) / (maximoM - transpasseM) - 1e-9);
  const meios: number[] = [];
  let ini = 0;
  while (total - ini > maximoM + 1e-6) {
    const minimo = ini + transpasseM / 2 + PECA_MINIMA_M;
    const teto = ini + maximoM - transpasseM / 2;
    // menor meio que ainda fecha a barra com o menor número de peças
    const faltam = Math.max(1, n - 1 - meios.length);
    const semPecaAMais = total + transpasseM / 2 - faltam * maximoM + (faltam - 1) * transpasseM;
    let meio: number | null = null;
    for (const piso of [Math.max(minimo, semPecaAMais), minimo]) {
      for (const nivel of zonas) {
        let desvio = Infinity;
        for (const [de, ate] of nivel) {
          const a = Math.max(de, piso);
          const b = Math.min(ate, teto);
          if (a > b + 1e-9) continue;
          const c = Math.min(b, Math.max(a, (de + ate) / 2));
          const d = Math.abs(c - (de + ate) / 2);
          if (d < desvio - 1e-9 || (d < desvio + 1e-9 && meio !== null && c > meio)) {
            desvio = d;
            meio = c;
          }
        }
        if (meio !== null) break;
      }
      if (meio !== null) break;
    }
    if (meio === null) return null;
    meios.push(meio);
    ini = meio - transpasseM / 2;
  }
  return meios;
}

/**
 * Divide o caminho em pedaços de no máximo `maximoM`, cada um sobrepondo o anterior em `transpasseM`. Sem `zonas`, os
 * pedaços têm o mesmo comprimento (menos tipos de peça); com elas, o meio de cada emenda cai na zona pedida. Os pedaços
 * ímpares saem deslocados `afastamentoM` na horizontal, para o lado de `centro`, porque barras emendadas ficam lado a
 * lado. `null` quando a barra cabe inteira ou o caminho é fechado.
 */
export function partirNoComprimentoMaximo(pts: readonly P3[], maximoM: number, transpasseM: number, afastamentoM: number, centro?: { x: number; y: number }, zonas?: ZonasDeEmenda): P3[][] | null {
  if (!(maximoM > 0) || pts.length < 2 || dist(pts[0]!, pts[pts.length - 1]!) < 1e-6) return null;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  if (total <= maximoM + 1e-6 || maximoM - transpasseM < 1) return null;
  const meios = zonas ? meiosNasZonas(total, maximoM, transpasseM, zonas) : null;
  const n = meios ? meios.length + 1 : Math.ceil((total - transpasseM) / (maximoM - transpasseM) - 1e-9);
  const L = (total + (n - 1) * transpasseM) / n;
  return Array.from({ length: n }, (_, k) => {
    const de = meios ? (k === 0 ? 0 : meios[k - 1]! - transpasseM / 2) : k * (L - transpasseM);
    const ate = k === n - 1 ? total : meios ? meios[k]! + transpasseM / 2 : de + L;
    const peca = recorte(pts, de, ate);
    if (k % 2 === 0) return peca;
    const a = peca[0]!;
    const b = peca[peca.length - 1]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = d > 1e-6 ? -(b[1] - a[1]) / d : 1;
    let ny = d > 1e-6 ? (b[0] - a[0]) / d : 0;
    if (centro && (centro.x - (a[0] + b[0]) / 2) * nx + (centro.y - (a[1] + b[1]) / 2) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    return peca.map((q): P3 => [q[0] + nx * afastamentoM, q[1] + ny * afastamentoM, q[2]]);
  });
}
