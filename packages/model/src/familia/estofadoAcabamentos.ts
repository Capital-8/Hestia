import { LIMITE_FACES_CONTROLE } from './malhaEditavel.ts';

/*
 * Acabamentos de costura do estofado inflado: vivo (cordão) em cima e embaixo, e pesponto como geometria leve.
 * As posições são normalizadas em [0, 1]³ pelas medidas do corpo, como no resto de `estofadoInflar.ts`.
 */

const VIVO_SEGMENTOS = 6;
/** Teto de triângulos do pesponto (cada traço é um prisma de 5 faces = 8 triângulos). */
export const LIMITE_TRIANGULOS_PESPONTO = 2400;
const PESPONTO_FACES_POR_TRACO = 5;
const PESPONTO_TRIANGULOS_POR_TRACO = 8;

type Ponto3 = [number, number, number];

export interface ParametrosAcabamentos {
  vivo: boolean;
  vivoDiametroM: number;
  pesponto: boolean;
  pespontoPassoM: number;
  larguraM: number;
  profundidadeM: number;
  altura: number;
}

export interface FaixasAcabamentos {
  inicioVivo: number;
  fimVivo: number;
  inicioPesponto: number;
  fimPesponto: number;
}

function tangentesDe(pontos: Ponto3[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const q = pontos.length;
  for (let k = 0; k < q; k++) {
    const prev = pontos[(k + q - 1) % q]!;
    const next = pontos[(k + 1) % q]!;
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    const comp = Math.hypot(tx, ty);
    if (comp > 1e-12) {
      tx /= comp;
      ty /= comp;
    } else {
      tx = 1;
      ty = 0;
    }
    out.push([tx, ty]);
  }
  return out;
}

/** Acopla à malha o vivo e o pesponto e devolve as faixas de faces de cada acabamento. */
export function adicionarAcabamentos(
  vertices: number[],
  faces: number[][],
  anelTopo: Ponto3[],
  anelFundo: Ponto3[],
  p: ParametrosAcabamentos,
): FaixasAcabamentos {
  const a = p.larguraM / 2;
  const b = p.profundidadeM / 2;
  const normalizarPonto = (x: number, y: number, z: number): Ponto3 => [
    (x + a) / p.larguraM,
    (y + b) / p.profundidadeM,
    z / p.altura,
  ];

  const inicioVivo = faces.length;
  if (p.vivo) {
    const raio = p.vivoDiametroM / 2;
    const segmentos = VIVO_SEGMENTOS;
    const adicionarTubo = (centros: Ponto3[]): void => {
      const q = centros.length;
      if (q < 3) return;
      const tangentes = tangentesDe(centros);
      const inicioVertice = vertices.length / 3;
      for (let k = 0; k < q; k++) {
        const [cx, cy, cz] = centros[k]!;
        const [tx, ty] = tangentes[k]!;
        // Contorno anti-horário visto de cima: (ty, -tx) aponta para fora.
        const nx = ty;
        const ny = -tx;
        for (let s = 0; s < segmentos; s++) {
          const ang = (2 * Math.PI * s) / segmentos;
          const fora = raio * Math.cos(ang);
          const cima = raio * Math.sin(ang);
          const [vx, vy, vz] = normalizarPonto(cx + nx * fora, cy + ny * fora, cz + cima);
          vertices.push(vx, vy, vz);
        }
      }
      for (let k = 0; k < q; k++) {
        const k2 = (k + 1) % q;
        for (let s = 0; s < segmentos; s++) {
          const s2 = (s + 1) % segmentos;
          const q0 = inicioVertice + k * segmentos + s;
          const q1 = inicioVertice + k2 * segmentos + s;
          const q2 = inicioVertice + k2 * segmentos + s2;
          const q3 = inicioVertice + k * segmentos + s2;
          faces.push([q0, q1, q2, q3]);
        }
      }
    };
    adicionarTubo(anelTopo);
    adicionarTubo(anelFundo);
  }
  const fimVivo = faces.length;

  const inicioPesponto = faces.length;
  if (p.pesponto) {
    const perimetroDe = (pontos: Ponto3[]): number => {
      let total = 0;
      for (let k = 0; k < pontos.length; k++) {
        const p0 = pontos[k]!;
        const p1 = pontos[(k + 1) % pontos.length]!;
        total += Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      }
      return total;
    };
    const perimTopo = perimetroDe(anelTopo);
    const perimFundo = perimetroDe(anelFundo);
    const desejadoDe = (perimetro: number): number =>
      perimetro > 1e-9 ? Math.max(1, Math.round(perimetro / p.pespontoPassoM)) : 0;
    const desejadoTopo = desejadoDe(perimTopo);
    const desejadoFundo = desejadoDe(perimFundo);
    const facesLivres = Math.max(0, LIMITE_FACES_CONTROLE - faces.length);
    const maxTracos = Math.max(
      0,
      Math.min(
        Math.floor(LIMITE_TRIANGULOS_PESPONTO / PESPONTO_TRIANGULOS_POR_TRACO),
        Math.floor(facesLivres / PESPONTO_FACES_POR_TRACO),
      ),
    );
    const totalDesejado = desejadoTopo + desejadoFundo;
    let nTopo = desejadoTopo;
    let nFundo = desejadoFundo;
    if (totalDesejado > maxTracos) {
      if (maxTracos <= 0) {
        nTopo = 0;
        nFundo = 0;
      } else {
        const escala = maxTracos / totalDesejado;
        nTopo = Math.min(desejadoTopo, Math.floor(desejadoTopo * escala));
        nFundo = Math.min(desejadoFundo, Math.floor(desejadoFundo * escala));
        let restante = maxTracos - nTopo - nFundo;
        while (restante > 0 && (nTopo < desejadoTopo || nFundo < desejadoFundo)) {
          if (nTopo <= nFundo && nTopo < desejadoTopo) nTopo++;
          else if (nFundo < desejadoFundo) nFundo++;
          else if (nTopo < desejadoTopo) nTopo++;
          else break;
          restante--;
        }
      }
    }
    const comprimentoTraco = Math.max(0.0015, Math.min(0.012, p.pespontoPassoM * 0.55));
    const larguraTraco = Math.max(0.001, Math.min(0.0025, Math.min(p.larguraM, p.profundidadeM) * 0.004));
    const alturaTraco = larguraTraco * 0.85;
    const adicionarTracos = (centros: Ponto3[], quantidade: number): void => {
      const q = centros.length;
      if (q < 3 || quantidade <= 0) return;
      const acumulado: number[] = [0];
      for (let k = 0; k < q; k++) {
        const p0 = centros[k]!;
        const p1 = centros[(k + 1) % q]!;
        acumulado.push(acumulado[k]! + Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
      }
      const total = acumulado[q]!;
      if (total <= 1e-12) return;
      for (let d = 0; d < quantidade; d++) {
        const alvo = ((d + 0.5) * total) / quantidade;
        let k = 0;
        while (k < q - 1 && acumulado[k + 1]! < alvo) k++;
        const p0 = centros[k]!;
        const p1 = centros[(k + 1) % q]!;
        const seg = acumulado[k + 1]! - acumulado[k]!;
        const t = seg > 1e-12 ? (alvo - acumulado[k]!) / seg : 0;
        const px = p0[0] + (p1[0] - p0[0]) * t;
        const py = p0[1] + (p1[1] - p0[1]) * t;
        const pz = p0[2] + (p1[2] - p0[2]) * t;
        let tx = p1[0] - p0[0];
        let ty = p1[1] - p0[1];
        const comp = Math.hypot(tx, ty);
        if (comp > 1e-12) {
          tx /= comp;
          ty /= comp;
        } else {
          tx = 1;
          ty = 0;
        }
        const nx = ty;
        const ny = -tx;
        const w = larguraTraco;
        const h = alturaTraco;
        const secao: Array<[number, number]> = [
          [0.4 * w, h],
          [1.2 * w, -0.6 * h],
          [-0.4 * w, -0.6 * h],
        ];
        const inicioVertice = vertices.length / 3;
        for (const lado of [-1, 1]) {
          const along = (lado * comprimentoTraco) / 2;
          for (const [du, dz] of secao) {
            const [vx, vy, vz] = normalizarPonto(px + tx * along + nx * du, py + ty * along + ny * du, pz + dz);
            vertices.push(vx, vy, vz);
          }
        }
        const [a0, a1, a2] = [inicioVertice, inicioVertice + 1, inicioVertice + 2];
        const [b0, b1, b2] = [inicioVertice + 3, inicioVertice + 4, inicioVertice + 5];
        faces.push([a0, a2, a1]);
        faces.push([b0, b1, b2]);
        faces.push([a0, a1, b1, b0]);
        faces.push([a1, a2, b2, b1]);
        faces.push([a2, a0, b0, b2]);
      }
    };
    adicionarTracos(anelTopo, nTopo);
    adicionarTracos(anelFundo, nFundo);
  }
  const fimPesponto = faces.length;
  return { inicioVivo, fimVivo, inicioPesponto, fimPesponto };
}
