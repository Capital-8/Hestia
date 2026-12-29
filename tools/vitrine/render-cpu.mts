/**
 * Desenhista 3D só com CPU para conferir malhas (sem abrir o app e sem placa de vídeo): z-buffer com superamostragem,
 * sombra projetada, oclusão simples e chão. Verso de triângulo aparece em magenta (buraco ou normal virada).
 */
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

export type V = [number, number, number];
export interface Solido {
  positions: number[];
  normals: number[];
  indices: number[];
  cor: V;
  brilho?: number;
}
export interface Camera {
  /** Graus: azimute 0 = olhando para +Y; positivo gira a câmera para a direita. Elevação acima do horizonte. */
  azimute: number;
  elevacao: number;
  /** Fator sobre o enquadramento automático (maior = mais perto). */
  zoom?: number;
  /** Plano de parede em y (m), desenhado como fundo que recebe sombra. */
  parede?: number;
  /** Pinta a normal de cada ponto (conferência de sombreamento), sem luz nem sombra. */
  normais?: boolean;
  /** Diagnóstico da imagem: desliga a sombra projetada ou a oclusão. */
  semSombra?: boolean;
  semOclusao?: boolean;
  /** Alvo em metros; ausente = centro dos sólidos. */
  alvo?: V;
}

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cruz = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

interface Projetor {
  (p: V): V;
}

function rasterizar(solidos: Solido[], proj: Projetor, w: number, h: number, escrever: (i: number, s: number, t: number, b0: number, b1: number, b2: number) => void, z: Float32Array): void {
  solidos.forEach((s, si) => {
    const n = s.positions.length / 3;
    const tela = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) tela.set(proj([s.positions[i * 3]!, s.positions[i * 3 + 1]!, s.positions[i * 3 + 2]!]), i * 3);
    for (let t = 0; t < s.indices.length; t += 3) {
      const a = s.indices[t]! * 3, b = s.indices[t + 1]! * 3, c = s.indices[t + 2]! * 3;
      const ax = tela[a]!, ay = tela[a + 1]!, bx = tela[b]!, by = tela[b + 1]!, cx = tela[c]!, cy = tela[c + 1]!;
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5;
          const l0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
          const l1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
          const l2 = 1 - l0 - l1;
          if (l0 < -1e-7 || l1 < -1e-7 || l2 < -1e-7) continue;
          const d = l0 * tela[a + 2]! + l1 * tela[b + 2]! + l2 * tela[c + 2]!;
          const i = y * w + x;
          if (d < z[i]!) {
            z[i] = d;
            escrever(i, si, t, l0, l1, l2);
          }
        }
      }
    }
  });
}

export function desenhar(solidos: Solido[], cam: Camera, largura: number, altura: number): Uint8Array {
  const E = 2;
  const w = largura * E, h = altura * E;
  const min: V = [Infinity, Infinity, Infinity], max: V = [-Infinity, -Infinity, -Infinity];
  for (const s of solidos) {
    for (let i = 0; i < s.positions.length; i++) {
      const k = i % 3;
      min[k] = Math.min(min[k]!, s.positions[i]!);
      max[k] = Math.max(max[k]!, s.positions[i]!);
    }
  }
  const centro: V = cam.alvo ?? [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const raio = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  const chaoZ = min[2] - raio * 0.004;
  const az = (cam.azimute * Math.PI) / 180, el = (cam.elevacao * Math.PI) / 180;
  const frente: V = [-Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), -Math.sin(el)];
  const direita = unit(cruz(frente, [0, 0, 1]));
  const cima = cruz(direita, frente);
  const dist = raio * 6;
  const olho: V = [centro[0] - frente[0] * dist, centro[1] - frente[1] * dist, centro[2] - frente[2] * dist];
  const foco = (Math.min(w, h) / 2 / (raio / dist)) * 0.95 * (cam.zoom ?? 1);
  const proj: Projetor = (p) => {
    const d = sub(p, olho);
    const zc = dot(d, frente);
    return [w / 2 + (foco * dot(d, direita)) / zc, h / 2 - (foco * dot(d, cima)) / zc, -1 / zc];
  };

  // Sombra da luz principal (ortográfica).
  const luz = unit([-0.45 * Math.cos(az) - 0.55 * Math.sin(az), -0.55 * Math.cos(az) + 0.45 * Math.sin(az), 0.75]);
  const ld = unit(cruz([0, 0, 1], luz));
  const lc = cruz(luz, ld);
  const S = 2400;
  const meia = raio * 1.5;
  const projLuz: Projetor = (p) => {
    const d = sub(p, centro);
    return [S / 2 + (dot(d, ld) / meia) * (S / 2), S / 2 - (dot(d, lc) / meia) * (S / 2), -dot(d, luz)];
  };
  const zl = new Float32Array(S * S).fill(Infinity);
  rasterizar(solidos, projLuz, S, S, () => undefined, zl);

  /** Fração iluminada do ponto: amostras com pesos bilineares no mapa de sombra. */
  const iluminado = (p: V, nl: number): number => {
    const [sx, sy, sd] = projLuz(p);
    const folga = raio * (0.006 + 0.02 * (1 - nl));
    let soma = 0, total = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = sx + dx * 2 - 0.5, y = sy + dy * 2 - 0.5;
        const u = Math.floor(x), v = Math.floor(y);
        const fx = x - u, fy = y - v;
        for (const [du, dv, q] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]] as const) {
          const a = u + du, b = v + dv;
          total += q;
          if (!(a >= 0 && b >= 0 && a < S && b < S && zl[b * S + a]! < sd - folga)) soma += q;
        }
      }
    }
    return soma / total;
  };

  const z = new Float32Array(w * h).fill(Infinity);
  const cor = new Float32Array(w * h * 3);
  const fundo = new Uint8Array(w * h).fill(1);
  // Chão (e parede) calculados por raio, com horizonte nivelado.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / foco, dy = (h / 2 - y - 0.5) / foco;
      const r: V = [0, 1, 2].map((e) => frente[e]! + direita[e]! * dx + cima[e]! * dy) as V;
      let t = r[2] < -1e-6 ? (chaoZ - olho[2]) / r[2] : Infinity;
      let n: V = [0, 0, 1];
      if (cam.parede !== undefined && r[1] > 1e-6) {
        const tp = (cam.parede - olho[1]) / r[1];
        if (tp > 0 && tp < t) { t = tp; n = [0, -1, 0]; }
      }
      let tom = 0.9;
      if (t < Infinity) {
        const p: V = [olho[0] + r[0] * t, olho[1] + r[1] * t, olho[2] + r[2] * t];
        const nl = Math.max(0, dot(n, luz));
        const claro = (n[2] > 0 ? 0.9 : 0.84) * (0.7 + 0.3 * (nl > 0 ? iluminado(p, nl) : 1));
        const longe = Math.min(1, Math.max(0, (t - dist * 1.5) / (dist * 4)));
        tom = claro * (1 - longe) + 0.9 * longe;
      }
      for (let e = 0; e < 3; e++) cor[(y * w + x) * 3 + e] = tom;
    }
  }
  rasterizar(solidos, proj, w, h, (i, si, t, l0, l1, l2) => {
    const s = solidos[si]!;
    const ids = [s.indices[t]!, s.indices[t + 1]!, s.indices[t + 2]!];
    const ls = [l0, l1, l2];
    // Correção de perspectiva dos atributos.
    const q = ids.map((v, k) => ls[k]! / dot(sub([s.positions[v * 3]!, s.positions[v * 3 + 1]!, s.positions[v * 3 + 2]!], olho), frente));
    const soma = q[0]! + q[1]! + q[2]!;
    const interp = (a: number[]): V => [0, 1, 2].map((e) => (a[ids[0]! * 3 + e]! * q[0]! + a[ids[1]! * 3 + e]! * q[1]! + a[ids[2]! * 3 + e]! * q[2]!) / soma) as V;
    const p = interp(s.positions);
    const n = unit(interp(s.normals));
    const vista = unit(sub(olho, p));
    const P = ids.map((v) => [s.positions[v * 3]!, s.positions[v * 3 + 1]!, s.positions[v * 3 + 2]!] as V);
    const geo = unit(cruz(sub(P[1]!, P[0]!), sub(P[2]!, P[0]!)));
    const verso = dot(geo, vista) < -0.02;
    const nl = dot(n, luz);
    const sombra = nl > 0 && !cam.normais && !cam.semSombra ? iluminado(p, nl) : 1;
    const difusa = Math.max(0, nl) * 0.56 * sombra;
    const preench = Math.max(0, dot(n, unit([direita[0] - frente[0] * 0.6, direita[1] - frente[1] * 0.6, 0.15]))) * 0.18;
    const ambiente = 0.44 + 0.12 * n[2];
    const meio = unit([luz[0] + vista[0], luz[1] + vista[1], luz[2] + vista[2]]);
    const espec = Math.pow(Math.max(0, dot(n, meio)), 40) * (s.brilho ?? 0.14) * sombra;
    for (let e = 0; e < 3; e++) {
      cor[i * 3 + e] = verso ? [1, 0, 1][e]! : cam.normais ? n[e]! * 0.5 + 0.5 : Math.min(1, s.cor[e]! * (ambiente + difusa + preench) + espec);
    }
    fundo[i] = 0;
  }, z);

  // Oclusão de ambiente em espaço de tela: pontos vizinhos mais próximos da câmera escurecem o pixel.
  const prof = (i: number): number => -1 / z[i]!;
  const passo = raio * 0.025;
  const alc = Math.max(3, Math.round((passo * foco) / dist));
  const amostras = Array.from({ length: 48 }, (_, k) => [Math.cos(k * 2.4) * alc * Math.sqrt((k + 1) / 48), Math.sin(k * 2.4) * alc * Math.sqrt((k + 1) / 48)] as const);
  const saida = new Uint8Array(largura * altura * 3);
  const oclusao = new Float32Array(w * h).fill(1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (fundo[i] || cam.normais || cam.semOclusao) continue;
      const d = prof(i);
      let soma = 0;
      // Giro diferente em cada pixel: troca as faixas em anel por granulado fino, que o borrão abaixo apaga.
      const giro = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * Math.PI * 2;
      const cg = Math.cos(giro), sg = Math.sin(giro);
      for (const [ax, ay] of amostras) {
        const dx = ax * cg - ay * sg, dy = ax * sg + ay * cg;
        const u = Math.round(x + dx), v = Math.round(y + dy), uo = Math.round(x - dx), vo = Math.round(y - dy);
        if (u < 0 || v < 0 || u >= w || v >= h || uo < 0 || vo < 0 || uo >= w || vo >= h) continue;
        // Concavidade: o par oposto, em média, mais perto que o centro (planos inclinados se cancelam).
        const c = d - (prof(v * w + u) + prof(vo * w + uo)) / 2;
        if (c > passo * 0.04 && c < passo * 3) soma += Math.min(1, c / passo);
      }
      oclusao[i] = 1 - Math.min(0.25, (soma / amostras.length) * 0.55);
    }
  }
  // Borra a oclusão (só entre pontos do objeto): sem isso as amostras fixas desenham anéis nas superfícies côncavas.
  const borrar = (dx: number, dy: number): void => {
    const antes = oclusao.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (fundo[y * w + x]) continue;
        let soma = 0, n = 0;
        for (let k = -7; k <= 7; k++) {
          const u = x + k * dx, v = y + k * dy;
          if (u < 0 || v < 0 || u >= w || v >= h || fundo[v * w + u]) continue;
          soma += antes[v * w + u]!;
          n++;
        }
        oclusao[y * w + x] = soma / n;
      }
    }
  };
  borrar(1, 0);
  borrar(0, 1);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const ac = [0, 0, 0];
      for (let j = 0; j < E; j++) {
        for (let k = 0; k < E; k++) {
          const i = (y * E + j) * w + x * E + k;
          for (let e = 0; e < 3; e++) ac[e] = ac[e]! + cor[i * 3 + e]! * oclusao[i]!;
        }
      }
      for (let e = 0; e < 3; e++) saida[(y * largura + x) * 3 + e] = Math.round((ac[e]! / (E * E)) * 255);
    }
  }
  return saida;
}

export function gravarPng(arquivo: string, rgb: Uint8Array, w: number, h: number): void {
  const bloco = (tipo: string, dados: Buffer): Buffer => {
    const cab = Buffer.alloc(8);
    cab.writeUInt32BE(dados.length, 0);
    cab.write(tipo, 4, 'ascii');
    const fim = Buffer.alloc(4);
    fim.writeUInt32BE(crc32(Buffer.concat([cab.subarray(4), dados])) >>> 0, 0);
    return Buffer.concat([cab, dados, fim]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const cru = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) cru.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  writeFileSync(arquivo, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bloco('IHDR', ihdr), bloco('IDAT', deflateSync(cru)), bloco('IEND', Buffer.alloc(0))]));
}
