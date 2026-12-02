// Verificações da escada: altura livre sob a laje e encontro dos vazios entre pavimentos.
import { TOL, eixoDe, sentidoDe, sobrepos } from './geometria.js';

/**
 * Altura livre: o degrau k (k = 1..n-1) tem altura livre = pe_direito do pavimento inferior - k*espelho
 * sob a laje. Se for menor que o mínimo, a projeção em planta do piso desse degrau precisa estar
 * inteira dentro do vazio de laje do pavimento superior (vazioSup, retângulo ou null).
 * @returns {{ok:boolean, pior:null|{k:number, livre:number}}}
 */
export function verificarAlturaLivre({ pegada, direcao, degraus, piso, espelho, largura, peDireito, alturaLivreMin, vazioSup }) {
  const ax = eixoDe(direcao) === 'x';
  const s = sentidoDe(direcao);
  const ini = ax ? (s > 0 ? pegada.x0 : pegada.x1) : (s > 0 ? pegada.y0 : pegada.y1);
  let pior = null;
  for (let k = 1; k < degraus; k += 1) {
    const livre = peDireito - k * espelho;
    if (livre >= alturaLivreMin - TOL) continue;
    const t0 = ini + s * (k - 1) * piso;
    const t1 = ini + s * k * piso;
    const [a0, a1] = [Math.min(t0, t1), Math.max(t0, t1)];
    const coberto = vazioSup
      && sobrepos(a0, a1, ax ? vazioSup.x0 : vazioSup.y0, ax ? vazioSup.x1 : vazioSup.y1) >= piso - TOL
      && sobrepos(ax ? pegada.y0 : pegada.x0, ax ? pegada.y1 : pegada.x1, ax ? vazioSup.y0 : vazioSup.x0, ax ? vazioSup.y1 : vazioSup.x1) >= largura - TOL;
    if (!coberto && (!pior || livre < pior.livre)) pior = { k, livre };
  }
  return { ok: !pior, pior };
}

/** Vazios coincidem em x, y, largura e profundidade? (retângulos {x0,y0,x1,y1}) */
export function vaziosCoincidem(a, b) {
  return ['x0', 'y0', 'x1', 'y1'].every((k) => Math.abs(a[k] - b[k]) <= TOL);
}
