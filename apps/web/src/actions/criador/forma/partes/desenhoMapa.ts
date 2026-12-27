/** A foto com o mapa de partes por cima: cada parte com sua cor, contorno e nome. */

import { copiar, linha, type Cor, type Rotulo } from '../desenho.ts';
import type { Raster } from '../imagem.ts';
import type { V2 } from '../linear.ts';
import type { Quadro } from '../conferencia/mascara.ts';
import { casa } from './conferirPartes.ts';
import { preencher, type Regiao } from './mapa.ts';

export const CORES_DAS_PARTES: readonly { nome: string; rgb: Cor }[] = [
  { nome: 'vermelho', rgb: [230, 40, 40] },
  { nome: 'verde', rgb: [30, 190, 60] },
  { nome: 'azul', rgb: [40, 100, 240] },
  { nome: 'amarelo', rgb: [240, 210, 0] },
  { nome: 'magenta', rgb: [220, 40, 210] },
  { nome: 'ciano', rgb: [0, 200, 220] },
  { nome: 'laranja', rgb: [245, 130, 0] },
  { nome: 'roxo', rgb: [130, 60, 200] },
  { nome: 'rosa', rgb: [255, 130, 170] },
  { nome: 'oliva', rgb: [140, 150, 20] },
  { nome: 'marrom', rgb: [150, 80, 30] },
  { nome: 'turquesa', rgb: [0, 140, 120] },
];

export const corDaParte = (i: number): { nome: string; rgb: Cor } => CORES_DAS_PARTES[i % CORES_DAS_PARTES.length]!;

export function pintarMapa(foto: Raster, contorno: Regiao | null, partes: readonly Regiao[]): { raster: Raster; rotulos: Rotulo[] } {
  const r = copiar(foto);
  const rotulos: Rotulo[] = [];
  partes.forEach((p, i) => {
    const { rgb } = corDaParte(i);
    const m = preencher(p.linha, r.largura, r.altura);
    let [sx, sy, n] = [0, 0, 0];
    for (let k = 0; k < m.length; k++) {
      if (!m[k]) continue;
      for (let c = 0; c < 3; c++) r.rgb[k * 3 + c] = foto.rgb[k * 3 + c]! * 0.55 + rgb[c]! * 0.45;
      sx += k % r.largura;
      sy += Math.floor(k / r.largura);
      n++;
    }
    linha(r, p.linha, rgb, 2, true);
    const em: V2 = n ? [sx / n - p.marca.nome.length * 4, sy / n] : p.linha[0]!;
    rotulos.push({ texto: p.marca.nome, em, cor: rgb });
  });
  if (contorno) linha(r, contorno.linha, [255, 255, 255], 2, true);
  return { raster: r, rotulos };
}

/** O modelo com cada corpo na cor da parte que o cita (cinza = fora do mapa) e, por cima, o traçado da foto. */
export function pintarModelo(q: Quadro, ids: readonly string[], contorno: Regiao, partes: readonly Regiao[]): { raster: Raster; rotulos: Rotulo[] } {
  const r: Raster = { largura: q.largura, altura: q.altura, rgb: new Uint8ClampedArray(q.largura * q.altura * 3).fill(238) };
  const cores = ids.map((id): Cor => {
    // Um corpo citado por duas partes (linha entre duas portas) fica com a primeira.
    const i = partes.findIndex((p) => casa(id, p.marca.corpos));
    return i < 0 ? [165, 165, 165] : corDaParte(i).rgb;
  });
  q.dono.forEach((d, k) => d >= 0 && r.rgb.set(cores[d]!, k * 3));
  // Divisa entre corpos, para se ver cada peça.
  for (let k = q.largura; k < q.dono.length - q.largura; k++) if (q.dono[k] !== q.dono[k + 1] || q.dono[k] !== q.dono[k + q.largura]) r.rgb.set([90, 90, 90], k * 3);
  partes.forEach((p, i) => linha(r, p.linha, corDaParte(i).rgb.map((v) => v * 0.55) as Cor, 2.5, true));
  linha(r, contorno.linha, [200, 0, 0], 2.5, true);
  return { raster: r, rotulos: [] };
}
