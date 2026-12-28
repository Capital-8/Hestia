/**
 * A forma da peça no desenho, que a coincidência de área não vê: borda serrilhada, peça por cima das vizinhas ou fora do
 * objeto, e peça afundada (encoberta pelo resto). Valem as diferenças entre antes e depois, na mesma câmera.
 */

import { contar } from './mapa.ts';

export interface Forma {
  /** Quanto a borda foge da mesma borda alisada, em px. */
  serrilhado: number;
  /** Perímetro da silhueta (frestas fechadas) sobre o do círculo de mesma área: entalhes e pontas aumentam. */
  irregular: number;
  /** % do que se vê da peça que cai sobre outra parte da foto ou fora do objeto. */
  invade: number;
  /** % da peça que o resto do móvel esconde. */
  encoberta: number;
}

const RAIO = 3;

/** A máscara alisada pela maioria numa janela quadrada. */
function alisada(m: Uint8Array, largura: number): Uint8Array {
  const altura = m.length / largura;
  const soma = new Int32Array((largura + 1) * (altura + 1));
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) soma[(y + 1) * (largura + 1) + x + 1] = m[y * largura + x]! + soma[y * (largura + 1) + x + 1]! + soma[(y + 1) * (largura + 1) + x]! - soma[y * (largura + 1) + x]!;
  }
  const r = new Uint8Array(m.length);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const [x0, x1, y0, y1] = [Math.max(0, x - RAIO), Math.min(largura, x + RAIO + 1), Math.max(0, y - RAIO), Math.min(altura, y + RAIO + 1)];
      const n = soma[y1 * (largura + 1) + x1]! - soma[y0 * (largura + 1) + x1]! - soma[y1 * (largura + 1) + x0]! + soma[y0 * (largura + 1) + x0]!;
      r[y * largura + x] = n * 2 > (x1 - x0) * (y1 - y0) ? 1 : 0;
    }
  }
  return r;
}

export function serrilhado(m: Uint8Array, largura: number): number {
  const lisa = alisada(m, largura);
  let [fora, borda] = [0, 0];
  for (let k = 0; k < m.length; k++) {
    fora += m[k]! ^ lisa[k]!;
    if (lisa[k] && !(lisa[k - 1] && lisa[k + 1] && lisa[k - largura] && lisa[k + largura])) borda++;
  }
  return fora / (borda || 1);
}

/** Fecha as frestas estreitas (aletas) e os furos: sobra a silhueta. */
function silhueta(m: Uint8Array, largura: number): Uint8Array {
  const altura = m.length / largura;
  const crescer = (a: Uint8Array, v: 0 | 1): Uint8Array => {
    let r = a;
    for (let n = 0; n < RAIO; n++) {
      const s = r.slice();
      for (let k = 0; k < a.length; k++) if (r[k] !== v && (r[k - 1] === v || r[k + 1] === v || r[k - largura] === v || r[k + largura] === v)) s[k] = v;
      r = s;
    }
    return r;
  };
  const fechada = crescer(crescer(m, 1), 0);
  // De fora para dentro a partir da moldura da imagem: o que não se alcança é furo.
  const fora = new Uint8Array(m.length);
  const fila: number[] = [];
  const entrar = (k: number): void => {
    if (k >= 0 && k < m.length && !fechada[k] && !fora[k]) {
      fora[k] = 1;
      fila.push(k);
    }
  };
  for (let x = 0; x < largura; x++) [x, (altura - 1) * largura + x].forEach(entrar);
  for (let y = 0; y < altura; y++) [y * largura, y * largura + largura - 1].forEach(entrar);
  for (let n = 0; n < fila.length; n++) [fila[n]! - 1, fila[n]! + 1, fila[n]! - largura, fila[n]! + largura].forEach(entrar);
  return fora.map((v) => 1 - v);
}

export function irregular(m: Uint8Array, largura: number): number {
  const s = silhueta(m, largura);
  let borda = 0;
  for (let k = 0; k < s.length; k++) if (s[k] && !(s[k - 1] && s[k + 1] && s[k - largura] && s[k + largura])) borda++;
  return borda / (2 * Math.sqrt(Math.PI * (contar(s) || 1)));
}

/** A máscara só na caixa do que está marcado, com folga para o alisamento. */
function recortar(m: Uint8Array, largura: number): { m: Uint8Array; largura: number } {
  let [x0, y0, x1, y1] = [largura, m.length, 0, 0];
  for (let k = 0; k < m.length; k++) {
    if (!m[k]) continue;
    const [x, y] = [k % largura, Math.floor(k / largura)];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  const folga = RAIO * 2 + 2;
  const [w, h] = [Math.max(0, x1 - x0) + 1 + folga * 2, Math.max(0, y1 - y0) + 1 + folga * 2];
  const r = new Uint8Array(w * h);
  for (let y = y0; y <= y1; y++) r.set(m.subarray(y * largura + x0, y * largura + x1 + 1), (y - y0 + folga) * w + folga);
  return { m: r, largura: w };
}

/** `visto`: a peça como aparece; `sozinha`: a peça sem nada na frente; `alvo`: a região dela na foto; `alheio`: as das outras partes e o que é fora do objeto. */
export function formaDe(visto: Uint8Array, sozinha: Uint8Array, alvo: Uint8Array, alheio: Uint8Array, largura: number): Forma {
  // A borda se olha só na janela da peça: a imagem inteira, peça por peça, custava quase todo o tempo.
  const janela = recortar(visto, largura);
  let [invade, coberto] = [0, 0];
  for (let k = 0; k < visto.length; k++) {
    invade += visto[k]! & alheio[k]! & (1 - alvo[k]!);
    coberto += sozinha[k]! & (1 - visto[k]!);
  }
  return { serrilhado: Math.round(serrilhado(janela.m, janela.largura) * 100) / 100, irregular: Math.round(irregular(janela.m, janela.largura) * 100) / 100, invade: Math.round((invade / (contar(visto) || 1)) * 100), encoberta: Math.round((coberto / (contar(sozinha) || 1)) * 100) };
}

/** O que piorou na forma de uma peça, em palavras; nulo se nada. */
export function pioraDeForma(antes: Forma, depois: Forma): string | null {
  if (depois.serrilhado > antes.serrilhado + 0.3 && depois.serrilhado > 0.6) return `borda serrilhada (${antes.serrilhado}→${depois.serrilhado} px)`;
  if (depois.irregular > antes.irregular * 1.1 + 0.02) return `contorno ganha entalhes ou pontas (${antes.irregular}→${depois.irregular})`;
  if (depois.invade > antes.invade + 6) return `sai sobre as vizinhas ou fora do objeto (${antes.invade}→${depois.invade}%)`;
  if (depois.encoberta > antes.encoberta + 6) return `fica encoberta pelo resto (${antes.encoberta}→${depois.encoberta}%)`;
  return null;
}
