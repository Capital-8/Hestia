import { add3, cross3, mix3, norm3, scale3, sub3, type Vec3 } from './geradorBase.ts';
import { dirDe, quadrante, reducao, type Cartao, type ConstrutorNovas } from './geradorNovasBase.ts';

/**
 * Árvores de copa: tufos distribuídos num envelope (domo, guarda-sol, vaso, irregular) e galhos que saem do tronco e
 * chegam a cada tufo. Os tufos e os galhos são os mesmos nos três níveis; só muda quantas cartelas cada tufo leva.
 */
export interface PerfilCopa {
  envelope: 'domo' | 'guardasol' | 'vaso' | 'irregular';
  /** Base da copa e altura do garfo, em fração da altura. */
  baseCopa: number;
  garfo: number;
  /** Troncos saindo do chão (1 = tronco único). */
  fustes: number;
  /** Tortuosidade do tronco e dos galhos (fração do raio da copa). */
  torto: number;
  primarios: number;
  tufos: number;
  /** Raio do tufo em fração do raio da copa. */
  raioTufo: number;
  achatar: number;
  cartoes: number;
  comp: number;
  larg: number;
  /** Elevação média das cartelas (rad) e espalhamento; negativo = pendem. */
  elevacao: number;
  variacaoElev: number;
  flor?: { onde: 'topo' | 'todo'; fracao: number; cartoes: number; comp: number; larg: number; elevacao: number; fora: number };
  frutos?: { quantos: number; raio: number; alongado: number };
  /** Raio do tronco multiplicador (além do diâmetro do catálogo). */
  raiz?: number;
}

interface Tufo {
  c: Vec3;
  r: number;
  az: number;
}

const OURO = 2.399963229728653;

function tufosDoEnvelope(p: PerfilCopa, H: number, R: number, rng: () => number): Tufo[] {
  const out: Tufo[] = [];
  const zb = H * p.baseCopa;
  const rt = R * p.raioTufo;
  const n = p.tufos;
  for (let i = 0; i < n; i++) {
    const interno = i % 4 === 3;
    const u = (i + 0.5) / n;
    const az = i * OURO + (rng() - 0.5) * 0.5;
    let rad: number;
    let z: number;
    if (p.envelope === 'guardasol') {
      // disco largo e raso: os tufos cobrem o topo abaulado, os internos fecham por baixo
      const q = Math.sqrt((i + 0.5) / n);
      rad = q * (R - rt * 0.75) * (0.92 + 0.16 * rng());
      const cup = Math.sqrt(Math.max(0, 1 - (rad / R) ** 2 * 0.8));
      z = zb + (H - zb) * (interno ? 0.25 + 0.3 * cup : 0.2 + 0.68 * cup) + (rng() - 0.5) * (H - zb) * 0.14;
    } else {
      const s = 1 - 2 * ((u * 1.0 + 0.31 * Math.floor(i / 7)) % 1); // cobre alto e baixo sem faixas
      const lat = Math.asin(Math.max(-0.98, Math.min(0.98, s)));
      const casca = interno ? 0.3 + 0.3 * rng() : 0.74 + 0.22 * rng();
      const hz = (H - zb) * 0.5;
      rad = Math.cos(lat) * (R - rt * 0.55) * casca;
      z = zb + hz + Math.sin(lat) * (hz - rt * p.achatar * 0.55) * casca;
      if (p.envelope === 'vaso') {
        const alto = (z - zb) / (H - zb);
        rad *= 0.55 + 0.62 * alto;
        if (rad < R * 0.3 && alto > 0.55) rad += R * 0.3;
      } else if (p.envelope === 'irregular') {
        const k = 0.78 + 0.42 * rng() * (i % 3 === 0 ? 1 : 0.5);
        rad *= k;
        z += (rng() - 0.5) * (H - zb) * 0.13;
      }
    }
    out.push({ c: [Math.cos(az) * rad, Math.sin(az) * rad, z], r: rt * (0.8 + 0.45 * rng()), az: Math.atan2(Math.sin(az), Math.cos(az)) });
  }
  // Um tufo no alto fecha a copa.
  out.push({ c: [(rng() - 0.5) * R * 0.2, (rng() - 0.5) * R * 0.2, H - rt * p.achatar * (p.envelope === 'guardasol' ? 1.2 : 0.8)], r: rt, az: 0 });
  return out;
}

function esqueleto(b: ConstrutorNovas, p: PerfilCopa, tufos: Tufo[], H: number, R: number, raio: number, rng: () => number): void {
  const zg = H * p.garfo;
  const t = R * p.torto;
  const j = (k = 1): number => (rng() - 0.5) * t * k;
  const garfos: Vec3[] = [];
  for (let f = 0; f < p.fustes; f++) {
    const az = f * OURO * 1.3 + 0.4;
    const abre = p.fustes > 1 ? R * 0.22 : R * 0.03;
    const topo: Vec3 = [Math.cos(az) * abre + j(0.5), Math.sin(az) * abre + j(0.5), zg * (p.fustes > 1 ? 1.0 + 0.2 * rng() : 1)];
    const pe: Vec3 = p.fustes > 1 ? [Math.cos(az) * raio * 0.8, Math.sin(az) * raio * 0.8, 0] : [0, 0, 0];
    const rf = (raio * 1.14) / Math.pow(p.fustes, 0.42);
    const m1: Vec3 = [mix3(pe, topo, 0.33)[0] + j(0.45), mix3(pe, topo, 0.33)[1] + j(0.45), zg * 0.34];
    const m2: Vec3 = [mix3(pe, topo, 0.7)[0] + j(0.45), mix3(pe, topo, 0.7)[1] + j(0.45), zg * 0.69];
    // o topo afina e continua um pouco: o garfo nunca fica com a boca do tronco aberta
    const toco: Vec3 = [topo[0], topo[1], topo[2] + rf * 1.6];
    b.galho([pe, m1, m2, topo, toco], [rf * 1.28, rf * 0.96, rf * 0.84, rf * 0.72, rf * 0.08], 10, 4, 2, 0.5, p.raiz ?? 0.3);
    garfos.push(topo);
  }
  // Cada galho principal atende um setor de tufos.
  const n = p.primarios;
  const setores: Tufo[][] = Array.from({ length: n }, () => []);
  const giro = rng() * Math.PI * 2;
  for (const tf of tufos) {
    const a = ((Math.atan2(tf.c[1], tf.c[0]) - giro) % (Math.PI * 2) + Math.PI * 4) % (Math.PI * 2);
    setores[Math.min(n - 1, Math.floor((a / (Math.PI * 2)) * n))]!.push(tf);
  }
  setores.forEach((lista) => {
    if (lista.length === 0) return;
    const media = scale3(
      lista.reduce<Vec3>((acc, tf) => add3(acc, tf.c), [0, 0, 0]),
      1 / lista.length,
    );
    // sai do fuste do mesmo lado, para os troncos não se cruzarem
    const dist = (g: Vec3): number => Math.hypot(g[0] / (Math.hypot(g[0], g[1]) || 1) - media[0] / (Math.hypot(media[0], media[1]) || 1), g[1] / (Math.hypot(g[0], g[1]) || 1) - media[1] / (Math.hypot(media[0], media[1]) || 1));
    const origem = garfos.reduce((a, g) => (dist(g) < dist(a) ? g : a));
    const fim = mix3(origem, media, 0.86);
    const alto = Math.max(0, fim[2] - origem[2]);
    const m1: Vec3 = [origem[0] + (fim[0] - origem[0]) * 0.24 + j(), origem[1] + (fim[1] - origem[1]) * 0.24 + j(), origem[2] + alto * 0.42];
    const m2: Vec3 = [origem[0] + (fim[0] - origem[0]) * 0.62 + j(), origem[1] + (fim[1] - origem[1]) * 0.62 + j(), origem[2] + alto * 0.76 + j(0.6)];
    const rp = (raio / Math.pow(p.fustes, 0.42)) * 0.66;
    const pts = [origem, m1, m2, fim];
    b.galho(pts, [rp, rp * 0.7, rp * 0.48, rp * 0.24], 7, 4, 1.4, 0.6);
    for (const tf of lista) {
      // sai do ponto do galho principal mais perto do tufo (sempre depois do começo)
      const cand: Vec3[] = [mix3(origem, m1, 0.7), m1, mix3(m1, m2, 0.5), m2, mix3(m2, fim, 0.6)];
      let melhor = cand[1]!;
      let d = Infinity;
      for (const c of cand) {
        const dd = Math.hypot(c[0] - tf.c[0], c[1] - tf.c[1], (c[2] - tf.c[2]) * 1.4) + Math.max(0, c[2] - tf.c[2]) * 2;
        if (dd < d) {
          d = dd;
          melhor = c;
        }
      }
      const meio = mix3(melhor, tf.c, 0.5);
      meio[0] += j(0.8);
      meio[1] += j(0.8);
      meio[2] += Math.abs(tf.c[2] - melhor[2]) * 0.14 + j(0.4);
      b.galho([melhor, meio, tf.c], [rp * 0.3, rp * 0.18, rp * 0.07], 5, 2, 1, 0.8);
      if (b.lod === 0) {
        const a = tf.az + rng() * 2;
        const ponta = add3(tf.c, scale3(dirDe(a, 0.2 + rng() * 0.7), tf.r * 0.6));
        b.galho([meio, ponta], [rp * 0.08, rp * 0.03], 3, 1, 1, 1);
      } else {
        for (let k = 0; k < 3; k++) rng();
      }
    }
  });
}

export function construirCopa(b: ConstrutorNovas, p: PerfilCopa, H: number, D: number, raio: number, floracao: number, rngDe: (chave: number) => () => number): void {
  const R = D * 0.5;
  const tufos = tufosDoEnvelope(p, H, R, rngDe(1));
  esqueleto(b, p, tufos, H, R, raio, rngDe(2));
  const centro: Vec3 = [0, 0, H * (p.baseCopa + (1 - p.baseCopa) * 0.3)];

  const florRng = rngDe(3);
  const temFlor = tufos.map((tf) => {
    const sorte = florRng();
    if (!p.flor || floracao <= 0) return false;
    const alto = (tf.c[2] - H * p.baseCopa) / (H * (1 - p.baseCopa));
    if (p.flor.onde === 'topo') return alto > 0.42 && sorte < p.flor.fracao * floracao * (0.6 + alto);
    return sorte < p.flor.fracao * floracao;
  });

  tufos.forEach((tf, i) => {
    const rng = rngDe(100 + i);
    const { n, escala } = reducao(b.lod, p.cartoes);
    for (let k = 0; k < n; k++) {
      const az = k * OURO + rng() * 0.9;
      const s = 1 - (2 * (k + 0.5)) / p.cartoes + (rng() - 0.5) * 0.3;
      const lat = Math.asin(Math.max(-1, Math.min(1, ((s * 7.31) % 1 + 1) % 2 - 1)));
      const prof = 0.45 + 0.55 * Math.sqrt(rng());
      const fora = dirDe(az, lat);
      const c: Vec3 = [tf.c[0] + fora[0] * tf.r * prof, tf.c[1] + fora[1] * tf.r * prof, tf.c[2] + fora[2] * tf.r * prof * p.achatar];
      const elev = p.elevacao + (rng() - 0.5) * p.variacaoElev;
      const azd = az + (rng() - 0.5) * 1.4;
      const dir = dirDe(azd, elev);
      let lado = norm3(cross3(dir, [0, 0, 1]));
      const rola = (rng() - 0.5) * (Math.abs(p.elevacao) > 0.8 ? 3.1 : 1.1);
      lado = norm3(add3(scale3(lado, Math.cos(rola)), scale3(cross3(dir, lado), Math.sin(rola))));
      const esc = 0.82 + rng() * 0.36;
      const k0: Cartao = {
        slot: 'folha',
        c,
        dir,
        lado,
        comp: p.comp * esc,
        larg: p.larg * esc,
        uv: quadrante(rng()),
        centro: mix3(centro, tf.c, 0.55),
        volume: 0.72,
      };
      b.cartao(k0, escala);
    }
    if (p.flor && temFlor[i]) {
      const f = p.flor;
      const fr = rngDe(5000 + i);
      const red = reducao(b.lod, f.cartoes);
      for (let k = 0; k < red.n; k++) {
        const az = k * OURO + fr() * 1.2;
        const alt = f.onde === 'topo' ? 0.35 + 0.65 * fr() : -0.35 + 1.3 * fr();
        const fora = dirDe(az, Math.max(-1.4, Math.min(1.4, alt)));
        const c: Vec3 = [tf.c[0] + fora[0] * tf.r * f.fora, tf.c[1] + fora[1] * tf.r * f.fora, tf.c[2] + fora[2] * tf.r * f.fora * p.achatar];
        const dir = dirDe(az + (fr() - 0.5), f.elevacao + (fr() - 0.5) * 0.8);
        const lado = norm3(cross3(dir, [0, 0, 1]));
        const esc = 0.8 + fr() * 0.4;
        b.cartao(
          { slot: 'flor', c, dir, lado, comp: f.comp * esc, larg: f.larg * esc, uv: quadrante(fr() * 0.93), centro: mix3(centro, tf.c, 0.55), volume: 0.75 },
          red.escala,
        );
      }
    }
  });

  if (p.frutos) {
    const fr = rngDe(9000);
    // os mesmos lugares nos três níveis (o centro da madeira e dos frutos não anda ao trocar de nível)
    const n = b.lod === 2 ? Math.ceil(p.frutos.quantos / 2) : p.frutos.quantos;
    for (let i = 0; i < n; i++) {
      const tf = tufos[Math.floor(fr() * tufos.length)]!;
      const az = Math.atan2(tf.c[1], tf.c[0]) + (fr() - 0.5) * 0.8;
      const c = add3(tf.c, scale3(dirDe(az, -0.35 - fr() * 0.5), tf.r * 1.02));
      b.fruto(c, p.frutos.raio, p.frutos.alongado);
      if (b.lod < 2) b.galho([sub3(tf.c, [0, 0, tf.r * 0.1]), add3(c, [0, 0, p.frutos.raio * p.frutos.alongado])], [0.008, 0.006], 3, 1);
    }
  }
}
