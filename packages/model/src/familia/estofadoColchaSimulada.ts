import { MIN_M } from './estofadoOpcoes.ts';
import type { MalhaControle } from './malhaEditavel.ts';
import {
  COLCHA_DOBRA_M,
  COLCHA_ESPESSURA_M,
  COLCHA_FOLGA_Z_M,
  COLCHA_MARGEM_M,
  LIMITE_TRIANGULOS_SIMULACAO_PADRAO,
  criarRng,
  escolherGrade,
  limitar,
  num,
  suave,
  triangulosDaGrade,
  type OpcoesColchaSimulada,
} from './estofadoSimulacaoBase.ts';

// ─────────────────────────────────────────────── colcha ───────────────────────────────────────────────

function medidasColcha(o: OpcoesColchaSimulada): {
  W: number;
  D: number;
  H: number;
  queda: number;
  dobra: boolean;
  semente: number;
  limite: number;
  esp: number;
  dimsX: number;
  dimsY: number;
  dimsZ: number;
} {
  const W = Math.max(MIN_M, num(o.larguraM, 1.38));
  const D = Math.max(MIN_M, num(o.profundidadeM, 1.88));
  const H = Math.max(MIN_M, num(o.alturaColchaoM, 0.25));
  const queda = Math.min(H, Math.max(0.002, num(o.quedaM, Math.min(0.3, H))));
  const dobra = o.dobraCabeca === true;
  const esp = limitar(num(o.espessuraM, COLCHA_ESPESSURA_M), 0.001, 0.02);
  const acima = esp + COLCHA_FOLGA_Z_M + (dobra ? COLCHA_DOBRA_M : 0);
  return {
    W,
    D,
    H,
    queda,
    dobra,
    semente: num(o.semente, 0),
    limite: Math.max(triangulosDaGrade(3, 3), num(o.limiteTriangulos, LIMITE_TRIANGULOS_SIMULACAO_PADRAO)),
    esp,
    dimsX: W + 2 * COLCHA_MARGEM_M,
    dimsY: D + 2 * COLCHA_MARGEM_M,
    dimsZ: H + acima,
  };
}

export function dimensoesColchaSimulada(o: OpcoesColchaSimulada): [number, number, number] {
  const m = medidasColcha(o);
  return [m.dimsX, m.dimsY, m.dimsZ];
}

export function simularColcha(o: OpcoesColchaSimulada): MalhaControle {
  const m = medidasColcha(o);
  const { W, D, H, queda: q, dobra, esp, dimsX, dimsY, dimsZ } = m;
  const rng = criarRng(m.semente);
  const alvoY = 26;
  const alvoX = limitar(Math.round(alvoY * (W / D)), 18, 36);
  const [nx, ny] = escolherGrade(m.limite, 3, 3, alvoX, alvoY);

  const nxTopo = limitar(Math.round(nx * (W / (W + 2 * q))), 1, nx - 2);
  const sobraX = nx - nxTopo;
  const nxEsq = Math.max(1, Math.floor(sobraX / 2));
  const nxDir = Math.max(1, sobraX - nxEsq);
  const nyTopo = limitar(Math.round(ny * (D / (D + q))), 1, ny - 1);
  const nyPe = Math.max(1, ny - nyTopo);

  const xs: number[] = [];
  for (let k = 0; k <= nxEsq; k++) xs.push(-q + (q * k) / nxEsq);
  for (let k = 1; k <= nxTopo; k++) xs.push((W * k) / nxTopo);
  for (let k = 1; k <= nxDir; k++) xs.push(W + (q * k) / nxDir);
  const ys: number[] = [];
  for (let k = 0; k <= nyPe; k++) ys.push(-q + (q * k) / nyPe);
  for (let k = 1; k <= nyTopo; k++) ys.push((D * k) / nyTopo);

  const lado = nx + 1;
  const n = lado * (ny + 1);
  const iIniTopo = nxEsq;
  const iFimTopo = nxEsq + nxTopo;
  const jIniTopo = nyPe;
  const margemCol = esp / 2 + 0.001;
  const dobraH = dobra ? COLCHA_DOBRA_M : 0;
  const foldLargura = Math.min(0.18, D * 0.25);
  const periodo = 0.16 + rng() * 0.12;
  const fase = rng() * Math.PI * 2;
  const fase2 = rng() * Math.PI * 2;
  const ampDobra = Math.min(0.007, Math.max(0.002, (COLCHA_MARGEM_M - esp - 0.003) / 2));
  const noPiso = H + esp / 2 + 0.001;

  const topZ = (x0: number, y0: number): number => {
    const onda = 0.0012 * Math.sin(x0 * 9 + fase) * Math.cos(y0 * 7 - fase * 0.5) + 0.0006 * Math.sin((x0 + y0) * 13 + fase2);
    let z = noPiso + Math.max(0, onda);
    if (dobraH > 0 && y0 > D - foldLargura) z += dobraH * suave(D - foldLargura, D, y0);
    return z;
  };
  const ondaDobra = (t: number, prof: number): number => {
    const env = Math.min(1, prof / 0.08);
    return ampDobra * env * (0.55 * Math.sin((2 * Math.PI * t) / periodo + fase) + 0.45 * Math.sin((2 * Math.PI * t) / (periodo * 0.63) + fase2));
  };

  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const pz = new Float64Array(n);
  const fixo = new Uint8Array(n);
  const xBaseLado = -(margemCol + ampDobra);
  const yBasePe = -(margemCol + ampDobra);

  for (let j = 0; j <= ny; j++) {
    const y0 = ys[j]!;
    for (let i = 0; i <= nx; i++) {
      const x0 = xs[i]!;
      const idx = j * lado + i;
      const topo = i >= iIniTopo && i <= iFimTopo && j >= jIniTopo;
      if (topo) {
        px[idx] = x0;
        py[idx] = y0;
        pz[idx] = topZ(x0, y0);
        fixo[idx] = 1;
        continue;
      }
      const dEsq = Math.max(0, -x0);
      const dDir = Math.max(0, x0 - W);
      const dPe = Math.max(0, -y0);
      if (dEsq > 0 && dPe > 0) {
        const d = Math.hypot(dEsq, dPe);
        px[idx] = xBaseLado + ondaDobra(y0, dEsq);
        py[idx] = yBasePe + ondaDobra(x0, dPe);
        pz[idx] = Math.max(margemCol, noPiso - d);
      } else if (dDir > 0 && dPe > 0) {
        const d = Math.hypot(dDir, dPe);
        px[idx] = W - xBaseLado - ondaDobra(y0, dDir);
        py[idx] = yBasePe + ondaDobra(x0, dPe);
        pz[idx] = Math.max(margemCol, noPiso - d);
      } else if (dEsq > 0) {
        px[idx] = xBaseLado + ondaDobra(y0, dEsq);
        py[idx] = y0;
        pz[idx] = Math.max(margemCol, noPiso - dEsq);
      } else if (dDir > 0) {
        px[idx] = W - xBaseLado - ondaDobra(y0, dDir);
        py[idx] = y0;
        pz[idx] = Math.max(margemCol, noPiso - dDir);
      } else {
        px[idx] = x0;
        py[idx] = yBasePe + ondaDobra(x0, dPe);
        pz[idx] = Math.max(margemCol, noPiso - dPe);
      }
    }
  }

  // Restrições de distância a partir da configuração inicial já caída (tecido conserva o comprimento).
  const restH = new Float64Array(n);
  const restV = new Float64Array(n);
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const idx = j * lado + i;
      if (i < nx) {
        const b = idx + 1;
        restH[j * nx + i] = Math.hypot(px[b]! - px[idx]!, py[b]! - py[idx]!, pz[b]! - pz[idx]!);
      }
      if (j < ny) {
        const b = idx + lado;
        restV[j * lado + i] = Math.hypot(px[b]! - px[idx]!, py[b]! - py[idx]!, pz[b]! - pz[idx]!);
      }
    }
  }

  const dentroCaixa = (x: number, y: number, z: number): boolean => {
    if (x < 0 || x > W || y < 0 || y > D || z < 0 || z > H) return false;
    return true;
  };
  const colidir = (indice: number): void => {
    let x = px[indice]!;
    let y = py[indice]!;
    let z = pz[indice]!;
    // Caixa do colchão expandida pela margem da casca: mantém o tecido fora/por cima.
    const x0 = -margemCol;
    const x1 = W + margemCol;
    const y0 = -margemCol;
    const y1 = D + margemCol;
    const z1 = H + margemCol;
    if (x > x0 && x < x1 && y > y0 && y < y1 && z > -margemCol && z < z1) {
      const dEsq = x - x0;
      const dDir = x1 - x;
      const dPe = y - y0;
      const dCab = y1 - y;
      const dTopo = z1 - z;
      const dFundo = z + margemCol;
      let menor = dEsq;
      let face = 0;
      if (dDir < menor) { menor = dDir; face = 1; }
      if (dPe < menor) { menor = dPe; face = 2; }
      if (dTopo < menor) { menor = dTopo; face = 3; }
      if (dFundo < menor) { menor = dFundo; face = 4; }
      // A cabeceira não tem queda: empurra para o topo em vez de descer atrás da cabeceira.
      if (dCab <= menor) face = 3;
      if (face === 0) x = x0;
      else if (face === 1) x = x1;
      else if (face === 2) y = y0;
      else if (face === 3) z = z1;
      else z = -margemCol;
    }
    if (z < margemCol) z = margemCol;
    if (dentroCaixa(x, y, z)) z = H + margemCol;
    px[indice] = x;
    py[indice] = y;
    pz[indice] = z;
  };

  const resolver = (): void => {
    for (let it = 0; it < 2; it++) {
      for (let j = 0; j <= ny; j++) {
        for (let i = 0; i < nx; i++) {
          const a = j * lado + i;
          const b = a + 1;
          if (fixo[a] === 1 && fixo[b] === 1) continue;
          const dx = px[b]! - px[a]!;
          const dy = py[b]! - py[a]!;
          const dz = pz[b]! - pz[a]!;
          const d = Math.hypot(dx, dy, dz);
          if (d < 1e-12) continue;
          const corr = (d - restH[j * nx + i]!) / d;
          const wa = fixo[a] === 1 ? 0 : 1;
          const wb = fixo[b] === 1 ? 0 : 1;
          const soma = wa + wb;
          if (soma === 0) continue;
          const ka = (corr * wa) / soma;
          const kb = (corr * wb) / soma;
          px[a] = px[a]! + dx * ka;
          py[a] = py[a]! + dy * ka;
          pz[a] = pz[a]! + dz * ka;
          px[b] = px[b]! - dx * kb;
          py[b] = py[b]! - dy * kb;
          pz[b] = pz[b]! - dz * kb;
        }
      }
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i <= nx; i++) {
          const a = j * lado + i;
          const b = a + lado;
          if (fixo[a] === 1 && fixo[b] === 1) continue;
          const dx = px[b]! - px[a]!;
          const dy = py[b]! - py[a]!;
          const dz = pz[b]! - pz[a]!;
          const d = Math.hypot(dx, dy, dz);
          if (d < 1e-12) continue;
          const corr = (d - restV[j * lado + i]!) / d;
          const wa = fixo[a] === 1 ? 0 : 1;
          const wb = fixo[b] === 1 ? 0 : 1;
          const soma = wa + wb;
          if (soma === 0) continue;
          const ka = (corr * wa) / soma;
          const kb = (corr * wb) / soma;
          px[a] = px[a]! + dx * ka;
          py[a] = py[a]! + dy * ka;
          pz[a] = pz[a]! + dz * ka;
          px[b] = px[b]! - dx * kb;
          py[b] = py[b]! - dy * kb;
          pz[b] = pz[b]! - dz * kb;
        }
      }
    }
  };

  const passos = limitar(Math.round(num(o.passos, 6)), 1, 12);
  for (let passo = 0; passo < passos; passo++) {
    resolver();
    for (let idx = 0; idx < n; idx++) {
      if (fixo[idx] === 1) continue;
      pz[idx] = pz[idx]! - 0.002;
      colidir(idx);
    }
  }
  // Repõe o topo fixo na altura final (dobra, ondulação e apoio) e colide o contorno livre uma última vez.
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const idx = j * lado + i;
      if (fixo[idx] === 1) {
        px[idx] = xs[i]!;
        py[idx] = ys[j]!;
        pz[idx] = topZ(xs[i]!, ys[j]!);
      } else {
        colidir(idx);
      }
    }
  }

  // Normais por diferenças centrais na grade; a casca de espessura constante fica fechada nas bordas.
  const normais = new Float64Array(n * 3);
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const idx = j * lado + i;
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(nx, i + 1);
      const j0 = Math.max(0, j - 1);
      const j1 = Math.min(ny, j + 1);
      const a = j * lado + i0;
      const b = j * lado + i1;
      const c = j0 * lado + i;
      const d = j1 * lado + i;
      const ux = px[b]! - px[a]!;
      const uy = py[b]! - py[a]!;
      const uz = pz[b]! - pz[a]!;
      const vx = px[d]! - px[c]!;
      const vy = py[d]! - py[c]!;
      const vz = pz[d]! - pz[c]!;
      let nxv = uy * vz - uz * vy;
      let nyv = uz * vx - ux * vz;
      let nzv = ux * vy - uy * vx;
      const comp = Math.hypot(nxv, nyv, nzv);
      if (comp > 1e-12) {
        nxv /= comp;
        nyv /= comp;
        nzv /= comp;
      } else {
        nxv = 0;
        nyv = 0;
        nzv = 1;
      }
      const k = idx * 3;
      normais[k] = nxv;
      normais[k + 1] = nyv;
      normais[k + 2] = nzv;
    }
  }

  const vertices: number[] = [];
  const anexarCasca = (sinal: number): void => {
    for (let idx = 0; idx < n; idx++) {
      const k = idx * 3;
      let x = px[idx]! + normais[k]! * sinal * (esp / 2);
      let y = py[idx]! + normais[k + 1]! * sinal * (esp / 2);
      let z = pz[idx]! + normais[k + 2]! * sinal * (esp / 2);
      // Nunca entra na caixa do colchão: sobre a planta, fica acima do topo.
      if (x > 0 && x < W && y > 0 && y < D && z < H + 0.0002) z = H + 0.0002;
      if (z < 0.0002) z = 0.0002;
      x = limitar(x, -COLCHA_MARGEM_M + 0.0002, W + COLCHA_MARGEM_M - 0.0002);
      y = limitar(y, -COLCHA_MARGEM_M + 0.0002, D + COLCHA_MARGEM_M - 0.0002);
      z = limitar(z, 0, dimsZ);
      vertices.push((x + COLCHA_MARGEM_M) / dimsX, (y + COLCHA_MARGEM_M) / dimsY, z / dimsZ);
    }
  };
  anexarCasca(1);
  const baseInterna = n;
  anexarCasca(-1);

  const faces: number[][] = [];
  const externoId = (i: number, j: number): number => j * lado + i;
  const internoId = (i: number, j: number): number => baseInterna + j * lado + i;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      faces.push([externoId(i, j), externoId(i + 1, j), externoId(i + 1, j + 1), externoId(i, j + 1)]);
      faces.push([internoId(i, j), internoId(i, j + 1), internoId(i + 1, j + 1), internoId(i + 1, j)]);
    }
  }
  const contorno: Array<[number, number]> = [];
  for (let i = 0; i < nx; i++) contorno.push([i, 0]);
  for (let j = 0; j < ny; j++) contorno.push([nx, j]);
  for (let i = nx; i > 0; i--) contorno.push([i, ny]);
  for (let j = ny; j > 0; j--) contorno.push([0, j]);
  for (let k = 0; k < contorno.length; k++) {
    const [i0, j0] = contorno[k]!;
    const [i1, j1] = contorno[(k + 1) % contorno.length]!;
    faces.push([externoId(i0, j0), internoId(i0, j0), internoId(i1, j1), externoId(i1, j1)]);
  }
  return { vertices, faces };
}
