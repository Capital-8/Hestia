/** Recupera a câmera de uma foto a partir de pontos marcados (pixel e posição conhecida em mm). */

import { minimizar, vezes, type V2, type V3 } from './linear.ts';
import { vistaDaCamera, type CameraFoto } from './vista.ts';

export interface Marca {
  px: V2;
  mm: V3;
  nome?: string;
}

export interface CameraAjustada {
  camera: CameraFoto;
  erroMedioPx: number;
  errosPx: number[];
}

const RAD = Math.PI / 180;

/** Parâmetros livres: olho (m), azimute, elevação, giro (graus/10) e log do fov. */
function cameraDe(p: number[], centro: V3): CameraFoto {
  const [x, y, z, az, el, giro, lf] = p as [number, number, number, number, number, number, number];
  const olho: V3 = [x, y, z];
  const a = az * RAD * 10;
  const e = Math.max(-89, Math.min(89, el * 10)) * RAD;
  const frente: V3 = [-Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), -Math.sin(e)];
  const d = Math.max(0.2, (centro[0] - x) * frente[0] + (centro[1] - y) * frente[1] + (centro[2] - z) * frente[2]);
  const alvo: V3 = [x + frente[0] * d, y + frente[1] * d, z + frente[2] * d];
  return { olho, alvo, giro: giro * 10, fov: Math.max(3, Math.min(100, Math.exp(lf))) };
}

function errosDe(c: CameraFoto, marcas: readonly Marca[], largura: number, altura: number): { r: number[]; erros: number[] } {
  const vista = vistaDaCamera(c, largura, altura);
  const r: number[] = [];
  const erros = marcas.map((m) => {
    const q = vista.projetar(m.mm);
    const du = q ? q[0] - m.px[0] : largura * 5;
    const dv = q ? q[1] - m.px[1] : largura * 5;
    r.push(du, dv);
    return Math.hypot(du, dv);
  });
  return { r, erros };
}

export function ajustarCamera(marcas: readonly Marca[], largura: number, altura: number): CameraAjustada {
  const centro = [0, 1, 2].map((d) => marcas.reduce((s, m) => s + m.mm[d]!, 0) / marcas.length / 1000) as V3;
  const raio3d = Math.max(0.05, Math.sqrt(marcas.reduce((s, m) => s + [0, 1, 2].reduce((t, d) => t + (m.mm[d]! / 1000 - centro[d]!) ** 2, 0), 0) / marcas.length));
  const meio = [0, 1].map((d) => marcas.reduce((s, m) => s + m.px[d]!, 0) / marcas.length);
  const raioPx = Math.max(10, Math.sqrt(marcas.reduce((s, m) => s + (m.px[0] - meio[0]!) ** 2 + (m.px[1] - meio[1]!) ** 2, 0) / marcas.length));
  const residuos = (p: number[]): number[] => {
    const c = cameraDe(p, centro);
    // Freios fracos: foto quase nunca sai torta, e com poucos pontos o fov e a distância se confundem.
    return [...errosDe(c, marcas, largura, altura).r, c.giro * 0.6, (Math.log(c.fov) - Math.log(32)) * 2];
  };
  let melhor: { x: number[]; custo: number } | null = null;
  const partidas: number[][] = [];
  for (const fov of [14, 40]) {
    const distancia = (raio3d * (altura / 2 / Math.tan((fov * RAD) / 2))) / raioPx;
    for (let az = 0; az < 360; az += 45) {
      for (const el of [3, 18, 45]) {
        const dir: V3 = [Math.sin(az * RAD) * Math.cos(el * RAD), -Math.cos(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD)];
        const olho = vezes(dir, distancia).map((v, d) => v + centro[d]!) as V3;
        partidas.push([...olho, az / 10, el / 10, 0, Math.log(fov)]);
      }
    }
  }
  // Uma passada curta em todas as partidas e o acabamento só nas melhores.
  const curtas = partidas.map((p) => minimizar(residuos, p, { iteracoes: 8 })).sort((a, b) => a.custo - b.custo);
  for (const c of curtas.slice(0, 6)) {
    const fim = minimizar(residuos, c.x, { iteracoes: 80 });
    if (!melhor || fim.custo < melhor.custo) melhor = fim;
  }
  const camera = cameraDe(melhor!.x, centro);
  const { erros } = errosDe(camera, marcas, largura, altura);
  return { camera, errosPx: erros, erroMedioPx: erros.reduce((s, v) => s + v, 0) / erros.length };
}
