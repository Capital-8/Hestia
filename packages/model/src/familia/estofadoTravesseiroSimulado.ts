import { MIN_M } from './estofadoOpcoes.ts';
import type { MalhaControle } from './malhaEditavel.ts';
import {
  LIMITE_TRIANGULOS_SIMULACAO_PADRAO,
  criarRng,
  escolherGrade,
  limitar,
  num,
  type OpcoesTravesseiroSimulado,
} from './estofadoSimulacaoBase.ts';

// ───────────────────────────────────────────── travesseiro ─────────────────────────────────────────────

function medidasTravesseiro(o: OpcoesTravesseiroSimulado): {
  W: number;
  D: number;
  H: number;
  borda: number;
  pressao: number;
  semente: number;
  limite: number;
  vincos: number;
} {
  const W = Math.max(MIN_M, num(o.larguraM, 0.65));
  const D = Math.max(MIN_M, num(o.profundidadeM, 0.4));
  const bordaBruta = num(o.espessuraBordaM, -1);
  const pressao = Math.max(0, num(o.pressaoM, 0.07));
  const alturaBruta = num(o.alturaM, 0);
  const alturaPadrao = Math.max(0.13, (bordaBruta >= 0 ? bordaBruta : 0.04) + pressao);
  const H = Math.max(MIN_M, alturaBruta > 0 ? alturaBruta : alturaPadrao);
  const borda = limitar(bordaBruta >= 0 ? bordaBruta : H * 0.32, H * 0.06, H * 0.72);
  return {
    W,
    D,
    H,
    borda,
    pressao,
    semente: num(o.semente, 0),
    limite: Math.max(32, num(o.limiteTriangulos, LIMITE_TRIANGULOS_SIMULACAO_PADRAO)),
    vincos: limitar(Math.round(num(o.vincos, 1)), 1, 2),
  };
}

export function dimensoesTravesseiroSimulado(o: OpcoesTravesseiroSimulado): [number, number, number] {
  const m = medidasTravesseiro(o);
  return [m.W, m.D, m.H];
}

interface VincoTravesseiro {
  cx: number;
  cy: number;
  cos: number;
  sin: number;
  largura: number;
  fundo: number;
}

function vincosDoTravesseiro(rng: () => number, quantidade: number): VincoTravesseiro[] {
  const out: VincoTravesseiro[] = [];
  const base = (rng() - 0.5) * 1.5;
  for (let k = 0; k < quantidade; k++) {
    const ang = base + (k === 0 ? 0 : (0.5 + rng() * 0.9) * (rng() < 0.5 ? -1 : 1));
    out.push({
      cx: (rng() - 0.5) * 0.45,
      cy: (rng() - 0.5) * 0.45,
      cos: Math.cos(ang),
      sin: Math.sin(ang),
      largura: 0.17 + 0.11 * rng(),
      fundo: 0.2 + 0.12 * rng(),
    });
  }
  return out;
}

function resolverDistancias(
  px: Float64Array,
  py: Float64Array,
  pz: Float64Array,
  nx: number,
  ny: number,
  restH: Float64Array,
  restV: Float64Array,
): void {
  const lado = nx + 1;
  for (let it = 0; it < 2; it++) {
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * lado + i;
        const b = a + 1;
        const dx = px[b]! - px[a]!;
        const dy = py[b]! - py[a]!;
        const dz = pz[b]! - pz[a]!;
        const d = Math.hypot(dx, dy, dz);
        if (d < 1e-12) continue;
        const corr = ((d - restH[j * nx + i]!) / d) * 0.5;
        px[a] = px[a]! + dx * corr;
        py[a] = py[a]! + dy * corr;
        pz[a] = pz[a]! + dz * corr;
        px[b] = px[b]! - dx * corr;
        py[b] = py[b]! - dy * corr;
        pz[b] = pz[b]! - dz * corr;
      }
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const a = j * lado + i;
        const b = a + lado;
        const dx = px[b]! - px[a]!;
        const dy = py[b]! - py[a]!;
        const dz = pz[b]! - pz[a]!;
        const d = Math.hypot(dx, dy, dz);
        if (d < 1e-12) continue;
        const corr = ((d - restV[j * lado + i]!) / d) * 0.5;
        px[a] = px[a]! + dx * corr;
        py[a] = py[a]! + dy * corr;
        pz[a] = pz[a]! + dz * corr;
        px[b] = px[b]! - dx * corr;
        py[b] = py[b]! - dy * corr;
        pz[b] = pz[b]! - dz * corr;
      }
    }
  }
}

export function simularTravesseiro(o: OpcoesTravesseiroSimulado): MalhaControle {
  const m = medidasTravesseiro(o);
  const { W, D, H, borda } = m;
  const rng = criarRng(m.semente);
  const vincos = vincosDoTravesseiro(rng, m.vincos);
  const inclinacaoU = (rng() - 0.5) * 0.22;
  const inclinacaoV = (rng() - 0.5) * 0.22;
  const dentU = (rng() - 0.5) * 0.9;
  const dentV = (rng() - 0.5) * 0.9;
  const dentRaio = 0.24 + 0.14 * rng();
  const dentFundo = 0.05 + 0.07 * rng();
  const alvoY = 14;
  const alvoX = limitar(Math.round(alvoY * (W / D)), 6, 30);
  const [nx, ny] = escolherGrade(m.limite, 2, 2, alvoX, alvoY);
  const lado = nx + 1;
  const n = lado * (ny + 1);

  const alturaTopo = (u: number, v: number): number => {
    const ru = Math.abs(u);
    const rv = Math.abs(v);
    const r = Math.pow(Math.pow(ru, 2.7) + Math.pow(rv, 2.7), 1 / 2.7);
    const d = Math.min(1, r);
    const bojo = Math.pow(Math.max(0, 1 - d * d), 0.55);
    let h = borda + (H - borda) * bojo * (1 + inclinacaoU * u * 0.6 + inclinacaoV * v * 0.6);
    let corte = 0;
    for (const vc of vincos) {
      const dist = Math.abs((u - vc.cx) * -vc.sin + (v - vc.cy) * vc.cos);
      if (dist < vc.largura * 2.2) {
        const t = Math.exp(-((dist / vc.largura) ** 2));
        corte = Math.max(corte, vc.fundo * t);
      }
    }
    const dd = Math.hypot(u - dentU, v - dentV);
    const dent = dentFundo * Math.exp(-((dd / dentRaio) ** 2));
    const amassado = Math.max(corte, dent) * Math.min(1, bojo * 2.6);
    h -= (H - borda) * amassado;
    return limitar(h, borda * 0.3 + H * 0.02, H * 0.98);
  };

  const tx = new Float64Array(n);
  const ty = new Float64Array(n);
  const tz = new Float64Array(n);
  const bx = new Float64Array(n);
  const by = new Float64Array(n);
  const bz = new Float64Array(n);
  const restHT = new Float64Array(n);
  const restVT = new Float64Array(n);
  const restHB = new Float64Array(n);
  const restVB = new Float64Array(n);
  for (let j = 0; j <= ny; j++) {
    const v = (2 * j) / ny - 1;
    for (let i = 0; i <= nx; i++) {
      const u = (2 * i) / nx - 1;
      const idx = j * lado + i;
      const x = (i / nx) * W;
      const y = (j / ny) * D;
      tx[idx] = x;
      ty[idx] = y;
      tz[idx] = alturaTopo(u, v);
      bx[idx] = x;
      by[idx] = y;
      bz[idx] = 0;
    }
  }
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const idx = j * lado + i;
      if (i < nx) {
        const b = idx + 1;
        restHT[j * nx + i] = Math.hypot(tx[b]! - tx[idx]!, ty[b]! - ty[idx]!, tz[b]! - tz[idx]!);
        restHB[j * nx + i] = W / nx;
      }
      if (j < ny) {
        const b = idx + lado;
        restVT[j * lado + i] = Math.hypot(tx[b]! - tx[idx]!, ty[b]! - ty[idx]!, tz[b]! - tz[idx]!);
        restVB[j * lado + i] = D / ny;
      }
    }
  }

  const caixa = o.apoio === 'caixa' && o.apoioCaixaM !== undefined ? o.apoioCaixaM : null;
  const caixaX0 = caixa === null ? 0 : Math.max(0, (W - num(caixa.larguraM, W)) / 2);
  const caixaX1 = caixa === null ? W : Math.min(W, (W + num(caixa.larguraM, W)) / 2);
  const caixaY0 = caixa === null ? 0 : Math.max(0, (D - num(caixa.profundidadeM, D)) / 2);
  const caixaY1 = caixa === null ? D : Math.min(D, (D + num(caixa.profundidadeM, D)) / 2);
  const colidir = (px: Float64Array, py: Float64Array, pz: Float64Array, indice: number): void => {
    let z = pz[indice]!;
    if (z < 0) z = 0;
    else if (z > H) z = H;
    if (caixa !== null) {
      const x = px[indice]!;
      const y = py[indice]!;
      if (x >= caixaX0 && x <= caixaX1 && y >= caixaY0 && y <= caixaY1 && z < 0) z = 0;
    }
    pz[indice] = z;
  };

  const passos = limitar(Math.round(num(o.passos, 5)), 1, 10);
  for (let passo = 0; passo < passos; passo++) {
    resolverDistancias(tx, ty, tz, nx, ny, restHT, restVT);
    resolverDistancias(bx, by, bz, nx, ny, restHB, restVB);
    for (let idx = 0; idx < n; idx++) {
      colidir(tx, ty, tz, idx);
      colidir(bx, by, bz, idx);
    }
  }

  let maxZ = 0;
  for (let idx = 0; idx < n; idx++) {
    if (tz[idx]! > maxZ) maxZ = tz[idx]!;
    if (bz[idx]! > maxZ) maxZ = bz[idx]!;
  }
  const escalaZ = maxZ > 1e-12 ? H / maxZ : 1;
  const vertices: number[] = [];
  const anexar = (ax: Float64Array, ay: Float64Array, az: Float64Array): void => {
    for (let idx = 0; idx < n; idx++) {
      vertices.push(
        limitar(ax[idx]! / W, 0, 1),
        limitar(ay[idx]! / D, 0, 1),
        limitar((az[idx]! * escalaZ) / H, 0, 1),
      );
    }
  };
  anexar(tx, ty, tz);
  const baseFundo = n;
  anexar(bx, by, bz);

  const faces: number[][] = [];
  const topoId = (i: number, j: number): number => j * lado + i;
  const fundoId = (i: number, j: number): number => baseFundo + j * lado + i;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      faces.push([topoId(i, j), topoId(i + 1, j), topoId(i + 1, j + 1), topoId(i, j + 1)]);
      faces.push([fundoId(i, j), fundoId(i, j + 1), fundoId(i + 1, j + 1), fundoId(i + 1, j)]);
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
    faces.push([topoId(i0, j0), fundoId(i0, j0), fundoId(i1, j1), topoId(i1, j1)]);
  }
  return { vertices, faces };
}
