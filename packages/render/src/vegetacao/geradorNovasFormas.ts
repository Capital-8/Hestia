import { add3, cross3, mix3, norm3, sampleCurve, scale3, sub3, type Vec3 } from './geradorBase.ts';
import { dirDe, quadrante, reducao, type ConstrutorNovas } from './geradorNovasBase.ts';

/** Formas próprias: araucária, pinheiro cônico, cipreste colunar, salgueiro-chorão, jasmim-manga e coqueiro. */

type RngDe = (chave: number) => () => number;
const OURO = 2.399963229728653;

/** Cartela deitada ou inclinada, com o "lado" horizontal girado de `rola`. */
function folha(
  b: ConstrutorNovas,
  c: Vec3,
  dir: Vec3,
  comp: number,
  larg: number,
  rng: () => number,
  centro: Vec3,
  volume: number,
  escala: number,
  rola = 0,
): void {
  let lado = norm3(cross3(dir, [0, 0, 1]));
  if (Math.hypot(lado[0], lado[1], lado[2]) < 0.5) lado = [1, 0, 0];
  lado = norm3(add3(scale3(lado, Math.cos(rola)), scale3(cross3(dir, lado), Math.sin(rola))));
  b.cartao({ slot: 'folha', c, dir, lado, comp, larg, uv: quadrante(rng()), centro, volume }, escala);
}

/** Ponto e tangente numa poligonal, em t ∈ [0, 1]. */
function noCaminho(pts: readonly Vec3[], t: number): { p: Vec3; d: Vec3 } {
  const x = Math.max(0, Math.min(0.9999, t)) * (pts.length - 1);
  const i = Math.floor(x);
  return { p: mix3(pts[i]!, pts[i + 1]!, x - i), d: norm3(sub3(pts[i + 1]!, pts[i]!)) };
}

export function construirAraucaria(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void {
  const R = D * 0.5;
  const esq = rngDe(1);
  b.galho(
    [[0, 0, 0], [(esq() - 0.5) * 0.1, (esq() - 0.5) * 0.1, H * 0.35], [(esq() - 0.5) * 0.14, (esq() - 0.5) * 0.14, H * 0.68], [0, 0, H * 0.9]],
    [raio * 1.18, raio * 0.86, raio * 0.6, raio * 0.3],
    14,
    6,
    3,
    0.55,
    0.18,
  );
  // Verticilos: comprimento relativo, altura de inserção e altura da ponta (tudo em fração de H).
  const niveis: Array<[number, number, number, number]> = [
    [0.63, 0.66, 0.73, 4],
    [0.68, 0.9, 0.83, 6],
    [0.735, 1.0, 0.9, 7],
    [0.795, 0.94, 0.945, 7],
    [0.85, 0.8, 0.975, 6],
    [0.905, 0.56, 0.99, 6],
    [0.945, 0.3, 0.995, 5],
  ];
  niveis.forEach(([zi, comp, zf, n], nivel) => {
    for (let i = 0; i < n; i++) {
      const rng = rngDe(100 + nivel * 20 + i);
      const az = (i / n) * Math.PI * 2 + nivel * 0.83 + (rng() - 0.5) * 0.34;
      const L = R * comp * (0.88 + 0.2 * rng());
      const u: Vec3 = [Math.cos(az), Math.sin(az), 0];
      const z0 = H * zi;
      const z1 = H * zf;
      const em = (f: number, z: number): Vec3 => [u[0] * L * f, u[1] * L * f, z];
      // sai quase na horizontal, cede um pouco e vira a ponta para cima
      const ctrl: Vec3[] = [em(0, z0), em(0.34, z0 - H * 0.006), em(0.66, z0 + (z1 - z0) * 0.12), em(0.87, z0 + (z1 - z0) * 0.48), em(0.97, z1)];
      const rb = raio * 0.2 * (1 - 0.06 * nivel);
      b.galho(ctrl, [rb, rb * 0.74, rb * 0.55, rb * 0.42, rb * 0.3], 6, 3, 1, 0.8);
      const caminho = sampleCurve(ctrl, [1, 1, 1, 1, 1], 4).pts;
      const centro: Vec3 = [u[0] * L * 0.6, u[1] * L * 0.6, z0 - H * 0.03];

      // penacho na ponta: ramos curtos em taça, apontando para cima
      const ponta = caminho[caminho.length - 1]!;
      const red = reducao(b.lod, 20);
      const pr = rngDe(1000 + nivel * 20 + i);
      for (let k = 0; k < red.n; k++) {
        const a = k * OURO + pr();
        const elev = 0.25 + 1.2 * ((k * 0.618) % 1);
        const dir = dirDe(a, elev);
        const comprimento = R * (0.15 + 0.05 * pr());
        folha(b, add3(ponta, scale3(dir, comprimento * 0.42)), dir, comprimento, comprimento * 0.48, pr, add3(ponta, [0, 0, -0.3]), 0.6, red.escala, pr() * 3);
      }
      // raminhos laterais com tufos, só na metade de fora
      const nl = 8;
      for (let k = 0; k < nl; k++) {
        const t = 0.36 + 0.6 * (k / (nl - 1));
        const { p, d } = noCaminho(caminho, t);
        const lado = k % 2 === 0 ? 1 : -1;
        const azl = Math.atan2(d[1], d[0]) + lado * (0.75 + 0.3 * rng());
        const cl = R * (0.12 + 0.09 * Math.sin(Math.PI * t)) * (0.85 + 0.3 * rng());
        const fim = add3(p, scale3(dirDe(azl, 0.12 + 0.5 * t), cl));
        const meio = add3(mix3(p, fim, 0.55), [0, 0, -cl * 0.08]);
        if (b.lod < 2) b.galho([p, meio, fim], [rb * 0.2, rb * 0.15, rb * 0.09], 4, 2, 1, 1);
        const rl = reducao(b.lod, 6);
        const kr = rngDe(3000 + nivel * 200 + i * 12 + k);
        for (let m = 0; m < rl.n; m++) {
          const f = 0.35 + 0.65 * ((m * 0.618) % 1);
          const q = mix3(p, fim, f);
          const dir = dirDe(azl + (kr() - 0.5) * 2.2, 0.2 + 0.85 * kr());
          const c = R * (0.11 + 0.04 * kr());
          folha(b, add3(q, scale3(dir, c * 0.3)), dir, c * 1.12, c * 0.56, kr, centro, 0.55, rl.escala, (kr() - 0.5) * 2.6);
        }
      }
    }
  });
  // cume
  const cume = rngDe(9000);
  const red = reducao(b.lod, 60);
  for (let k = 0; k < red.n; k++) {
    const dir = dirDe(k * OURO, 0.15 + 1.3 * ((k * 0.618) % 1));
    const c = R * (0.15 + 0.05 * cume());
    folha(b, add3([0, 0, H * 0.93], scale3(dir, c * (0.4 + cume()))), dir, c, c * 0.62, cume, [0, 0, H * 0.88], 0.65, red.escala, cume() * 3);
  }
}

export function construirPinheiro(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void {
  const R = D * 0.5;
  b.galho([[0, 0, 0], [0.02, 0.01, H * 0.5], [0, 0, H * 0.97]], [raio * 1.2, raio * 0.6, raio * 0.08], 12, 5, 2, 0.55, 0.2);
  const niveis = 19;
  for (let nivel = 0; nivel < niveis; nivel++) {
    const t = nivel / (niveis - 1);
    const z = H * (0.13 + 0.82 * t);
    const L = R * Math.pow(1 - t, 0.8) * 0.95 + R * 0.07;
    const n = 7;
    for (let i = 0; i < n; i++) {
      const rng = rngDe(100 + nivel * 12 + i);
      const az = (i / n) * Math.PI * 2 + nivel * OURO + (rng() - 0.5) * 0.4;
      const l = L * (0.82 + 0.3 * rng());
      const zz = z + (rng() - 0.5) * H * 0.024;
      const u: Vec3 = [Math.cos(az), Math.sin(az), 0];
      const pts: Vec3[] = [
        [0, 0, zz],
        [u[0] * l * 0.5, u[1] * l * 0.5, zz - l * 0.13],
        [u[0] * l * 0.94, u[1] * l * 0.94, zz - l * 0.1],
      ];
      b.galho(pts, [raio * 0.17 * (1 - t * 0.7), raio * 0.09 * (1 - t * 0.7), 0.006], 4, 2, 1, 1);
      const total = Math.max(5, Math.round(6 + l * 5.5));
      const red = reducao(b.lod, total);
      const fr = rngDe(2000 + nivel * 12 + i);
      for (let k = 0; k < red.n; k++) {
        const f = 0.16 + 0.84 * ((k * 0.618 + 0.3) % 1);
        const { p, d } = noCaminho(pts, f);
        const lado = k % 2 === 0 ? 1 : -1;
        const dir = dirDe(Math.atan2(d[1], d[0]) + lado * fr() * 1.15, -0.2 + 0.55 * fr());
        const c = Math.min(0.62, 0.24 + l * 0.2) * (0.85 + 0.3 * fr());
        folha(b, add3(p, scale3(dir, c * 0.22)), dir, c, c * 0.72, fr, [0, 0, zz - l * 0.35], 0.6, Math.min(1.5, red.escala), (fr() - 0.5) * 1.4);
      }
    }
  }
  const topo = rngDe(9000);
  const red = reducao(b.lod, 30);
  for (let k = 0; k < red.n; k++) {
    const f = (k * 0.618) % 1;
    const dir = dirDe(k * OURO, 0.7 + 0.6 * topo());
    folha(b, [dir[0] * 0.12 * (1 - f), dir[1] * 0.12 * (1 - f), H * (0.9 + 0.085 * f)], dir, 0.34, 0.2, topo, [0, 0, H * 0.85], 0.6, red.escala);
  }
}

export function construirCipreste(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void {
  const R = D * 0.5;
  b.galho([[0, 0, 0], [0, 0, H * 0.45], [0, 0, H * 0.9]], [raio * 1.1, raio * 0.6, raio * 0.1], 9, 4, 1.4, 0.6);
  const perfil = (t: number): number => Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.1))), 0.55) * (t > 0.6 ? 1 - Math.pow((t - 0.6) / 0.4, 2) * 0.85 : 1);
  const total = Math.round(1800 + H * 110);
  const red = reducao(b.lod, total);
  const rng = rngDe(10);
  for (let k = 0; k < red.n; k++) {
    const t = (k * 0.7548776662 + 0.13) % 1;
    const z = H * (0.035 + 0.93 * t);
    const az = k * OURO + rng() * 0.6;
    const casca = rng() < 0.82 ? 0.72 + 0.28 * rng() : 0.3 + 0.4 * rng();
    const r = R * perfil(t) * casca;
    // as pontas sobem e abrem um pouco para fora
    const dir = dirDe(az + (rng() - 0.5) * 0.9, 1.0 + 0.45 * rng());
    const c = (0.30 + 0.14 * rng()) * Math.min(1.25, 0.6 + D * 0.26);
    let lado = norm3(cross3(dir, [0, 0, 1]));
    const rola = (rng() - 0.5) * 2.6;
    lado = norm3(add3(scale3(lado, Math.cos(rola)), scale3(cross3(dir, lado), Math.sin(rola))));
    b.cartao(
      { slot: 'folha', c: [Math.cos(az) * r, Math.sin(az) * r, z], dir, lado, comp: c, larg: c * 0.6, uv: quadrante(rng()), centro: [0, 0, z - R * 0.7], volume: 0.82 },
      // a coluna é estreita: cartelas grandes demais engordariam a silhueta ao longe
      Math.min(1.55, red.escala),
    );
  }
  for (let k = 0; k < 8; k++) {
    folha(b, [0, 0, H * (0.94 + 0.006 * k)], dirDe(k * OURO, 1.42), 0.36, 0.14, rng, [0, 0, H * 0.8], 0.6, 1);
  }
}

export function construirChorao(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void {
  const R = D * 0.5;
  const esq = rngDe(1);
  const garfo: Vec3 = [(esq() - 0.5) * R * 0.12, (esq() - 0.5) * R * 0.12, H * 0.27];
  b.galho([[0, 0, 0], [(esq() - 0.5) * R * 0.14, (esq() - 0.5) * R * 0.14, H * 0.13], garfo], [raio * 1.35, raio * 1.0, raio * 0.82], 12, 4, 2, 0.55, 0.4);
  const n = 11;
  let fio = 0;
  const centro: Vec3 = [0, 0, H * 0.55];
  const cortina = (origem: Vec3, az: number, chaoZ: number, rng: () => number): void => {
    const queda = Math.max(0.4, origem[2] - chaoZ);
    const elos = Math.max(2, Math.round(queda / 0.62));
    const saida = 0.06 + 0.16 * rng();
    const red = b.lod === 0 ? 1 : b.lod === 1 ? 2 : 3;
    const giro = az + (rng() - 0.5) * 2.4;
    for (let e = 0; e < elos; e += red) {
      const t = (e + red * 0.5) / elos;
      const c: Vec3 = [origem[0] + Math.cos(az) * saida * t * queda * 0.5, origem[1] + Math.sin(az) * saida * t * queda * 0.5, origem[2] - queda * Math.min(1, t)];
      const comp = Math.min(queda, (queda / elos) * red * 1.3);
      const dir = norm3([Math.cos(az) * saida * 0.5 + (rng() - 0.5) * 0.12, Math.sin(az) * saida * 0.5 + (rng() - 0.5) * 0.12, -1]);
      const lado: Vec3 = [-Math.sin(giro), Math.cos(giro), 0];
      b.cartao({ slot: 'folha', c, dir, lado, comp, larg: 0.46 * (b.lod === 2 ? 1.7 : b.lod === 1 ? 1.3 : 1), uv: quadrante(rng()), centro, volume: 0.8 });
    }
  };
  for (let i = 0; i < n; i++) {
    const rng = rngDe(100 + i);
    const az = i * OURO + (rng() - 0.5) * 0.4;
    const alcance = R * (i % 3 === 0 ? 0.3 : i % 3 === 1 ? 0.55 : 0.8) * (0.85 + 0.3 * rng());
    const alto = H * (i % 3 === 0 ? 0.95 : i % 3 === 1 ? 0.87 : 0.74) * (0.95 + 0.07 * rng());
    const u: Vec3 = [Math.cos(az), Math.sin(az), 0];
    const pts: Vec3[] = [
      garfo,
      [garfo[0] + u[0] * alcance * 0.25, garfo[1] + u[1] * alcance * 0.25, garfo[2] + (alto - garfo[2]) * 0.62],
      [u[0] * alcance * 0.65, u[1] * alcance * 0.65, alto],
      [u[0] * alcance, u[1] * alcance, alto - H * 0.055],
      [u[0] * alcance * 1.16, u[1] * alcance * 1.16, alto - H * 0.17],
    ];
    const rp = raio * 0.42;
    b.galho(pts, [rp, rp * 0.62, rp * 0.36, rp * 0.2, rp * 0.08], 6, 4, 1.2, 0.7);
    const caminho = sampleCurve(pts, [1, 1, 1, 1, 1], 4).pts;
    for (let k = 0; k < 17; k++) {
      const r2 = rngDe(1000 + fio++);
      const t = 0.3 + 0.7 * ((k + r2()) / 17);
      const { p } = noCaminho(caminho, t);
      const desv = R * 0.24;
      const o: Vec3 = [p[0] + (r2() - 0.5) * desv, p[1] + (r2() - 0.5) * desv, p[2] + 0.05 + r2() * 0.25];
      const azo = Math.atan2(o[1], o[0]);
      cortina(o, azo, H * (0.1 + 0.34 * r2()), r2);
    }
  }
  // copa de cima: raminhos arqueados que cobrem os galhos
  const rng = rngDe(9000);
  const red = reducao(b.lod, 620);
  for (let k = 0; k < red.n; k++) {
    const q = Math.sqrt((k * 0.618) % 1);
    const az = k * OURO;
    const r = R * 0.88 * q;
    const z = H * (0.96 - 0.3 * q * q) - rng() * H * 0.12;
    const dir = dirDe(az + (rng() - 0.5), -0.25 - 0.85 * rng());
    folha(b, [Math.cos(az) * r, Math.sin(az) * r, z], dir, 0.6 + 0.25 * rng(), 0.42, rng, centro, 0.8, red.escala, (rng() - 0.5) * 1.6);
  }
}

export function construirJasmimManga(b: ConstrutorNovas, H: number, D: number, raio: number, floracao: number, rngDe: RngDe): void {
  const R = D * 0.5;
  const pontas: Array<{ p: Vec3; d: Vec3 }> = [];
  const esq = rngDe(1);
  const base: Vec3 = [(esq() - 0.5) * 0.12, (esq() - 0.5) * 0.12, H * 0.2];
  b.galho([[0, 0, 0], mix3([0, 0, 0], base, 0.55), base], [raio * 1.25, raio * 1.05, raio * 0.95], 12, 3, 2, 0.6, 0.2);
  const ramo = (o: Vec3, az: number, elev: number, comp: number, r: number, nivel: number): void => {
    const rng = esq;
    const meio = add3(o, scale3(dirDe(az, elev * 0.6), comp * 0.55));
    const fim = add3(meio, scale3(dirDe(az + (rng() - 0.5) * 0.4, Math.min(1.45, elev + 0.45)), comp * 0.52));
    b.galho([o, meio, fim], [r, r * 0.82, r * 0.72], 8, 3, 1, 0.8);
    if (nivel >= 3) {
      pontas.push({ p: fim, d: norm3(sub3(fim, meio)) });
      return;
    }
    const n = nivel === 1 ? 3 : 2 + (rng() < 0.45 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      ramo(fim, az + (i - (n - 1) / 2) * (1.9 - nivel * 0.2) + (rng() - 0.5) * 0.5, 0.25 + 0.85 * rng(), comp * 0.74, r * 0.72, nivel + 1);
    }
    if (nivel === 2) pontas.push({ p: fim, d: [0, 0, 1] });
  };
  for (let i = 0; i < 4; i++) ramo(base, i * 1.62 + esq(), 0.45 + 0.5 * esq(), H * 0.26, raio * 0.72, 1);

  pontas.forEach(({ p, d }, i) => {
    const rng = rngDe(100 + i);
    const red = reducao(b.lod, 13);
    for (let k = 0; k < red.n; k++) {
      const az = k * OURO + rng() * 0.5;
      const dir = norm3(add3(dirDe(az, -0.25 + 0.95 * ((k * 0.618) % 1)), scale3(d, 0.25)));
      const c = R * (0.3 + 0.09 * rng());
      folha(b, add3(p, scale3(dir, c * 0.4)), dir, c, c * 0.8, rng, add3(p, [0, 0, -R * 0.35]), 0.55, Math.min(1.35, red.escala), (rng() - 0.5) * 0.9);
    }
    const sorte = rng();
    if (floracao > 0 && sorte < 0.8 * floracao) {
      const rf = reducao(b.lod, 4);
      for (let k = 0; k < rf.n; k++) {
        const dir = dirDe(k * 1.57 + rng(), 0.1 + 0.3 * rng());
        const c = R * 0.19;
        const q = add3(p, [dir[0] * c * 0.45, dir[1] * c * 0.45, R * 0.13 + 0.04 * rng()]);
        b.cartao({ slot: 'flor', c: q, dir, lado: norm3(cross3(dir, [0, 0, 1])), comp: c, larg: c, uv: quadrante(rng() * 0.93), centro: add3(p, [0, 0, -0.4]), volume: 0.5 }, rf.escala);
      }
    }
  });
}

export function construirCoqueiro(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void {
  const R = D * 0.5;
  const esq = rngDe(1);
  const az0 = esq() * Math.PI * 2;
  const desvio = H * 0.11;
  const em = (f: number, z: number): Vec3 => [Math.cos(az0) * desvio * f, Math.sin(az0) * desvio * f, z];
  const zc = H - R * 0.46;
  const topo = em(1, zc);
  b.galho([[0, 0, 0], em(0.42, zc * 0.22), em(0.74, zc * 0.55), em(0.9, zc * 0.8), topo], [raio * 1.55, raio * 0.98, raio * 0.86, raio * 0.8, raio * 0.76], 14, 5, 1.6, 0.9, 0.1);
  // bainhas verdes no alto
  b.galho([sub3(topo, [0, 0, 0.1]), add3(topo, [0, 0, 0.5])], [raio * 1.05, raio * 0.5], 8, 2, 1, 1);
  const centro = add3(topo, [0, 0, 0.3]);
  const nf = 24;
  for (let i = 0; i < nf; i++) {
    const rng = rngDe(100 + i);
    const idade = (i + 0.5) / nf; // 0 = broto, 1 = folha velha pendente
    const az = i * OURO + rng() * 0.3;
    const elev0 = 1.35 - 1.6 * idade + (rng() - 0.5) * 0.2;
    const L = R * (0.95 + 0.28 * Math.sin(Math.PI * Math.min(1, idade + 0.15))) * (0.92 + 0.16 * rng());
    const pts: Vec3[] = [];
    let p: Vec3 = add3(centro, scale3(dirDe(az, elev0), 0.12));
    const passos = 9;
    let elev = elev0;
    for (let s = 0; s <= passos; s++) {
      pts.push(p);
      p = add3(p, scale3(dirDe(az, elev), L / passos));
      elev -= (0.09 + 0.12 * idade) * (0.5 + (s / passos) * 1.1);
      elev = Math.max(-1.35, elev);
    }
    b.galho([pts[0]!, pts[3]!, pts[6]!, pts[9]!], [0.052, 0.034, 0.02, 0.006], 4, 3, 1, 1);
    const pares = b.lod === 0 ? 34 : b.lod === 1 ? 17 : 9;
    const larg = b.lod === 0 ? 0.23 : b.lod === 1 ? 0.4 : 0.68;
    for (let k = 0; k < pares; k++) {
      const t = 0.07 + 0.92 * ((k + 0.5) / pares);
      const { p: q, d } = noCaminho(pts, t);
      const lado = norm3(cross3(d, [0, 0, 1]));
      const cima = norm3(cross3(lado, d));
      const comp = R * 0.36 * Math.pow(Math.sin(Math.PI * (0.1 + 0.82 * t)), 0.6) * (0.9 + 0.2 * rng());
      for (const s of [1, -1]) {
        const dir = norm3(add3(add3(scale3(lado, s * 0.8), scale3(d, 0.55)), scale3(cima, -0.1 - 0.5 * idade - 0.25 * rng())));
        const c = add3(q, scale3(dir, comp * 0.5));
        const larguraDir = norm3(sub3(d, scale3(dir, d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2])));
        b.cartao({ slot: 'folha', c, dir, lado: larguraDir, comp, larg, uv: quadrante(rng() * (idade > 0.9 ? 1 : 0.92)), centro, volume: 0.35 });
      }
    }
  }
  if (b.lod < 2) {
    const fr = rngDe(900);
    for (let i = 0; i < (b.lod === 0 ? 14 : 7); i++) {
      const a = i * OURO;
      const r = raio * (1.5 + 0.9 * fr());
      b.fruto(add3(topo, [Math.cos(a) * r, Math.sin(a) * r, -0.08 - 0.4 * fr()]), 0.13 + 0.02 * fr(), 1.25);
    }
  }
}
