/** Forrações (touceira ou tapete fechado) e plantas de vaso. */
import type { EspecieVegetacao } from './catalogo.ts';
import { ConstrutorMalha } from './construtorMalha.ts';
import {
  add3,
  hashSeed,
  mulberry32,
  norm3,
  sampleCurve,
  scale3,
  type GeometriaMalhaVegetacao,
  type UvRect,
  type Vec3,
} from './geradorBase.ts';
import { arco } from './geradorOutros.ts';

const ATLAS: readonly UvRect[] = [
  [0.002, 0.002, 0.498, 0.498],
  [0.502, 0.002, 0.998, 0.498],
  [0.002, 0.502, 0.498, 0.998],
  [0.502, 0.502, 0.998, 0.998],
];

export function buildForracaoLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  const b = new ConstrutorMalha();
  const rng = mulberry32(hashSeed(sp.id, variacao, 0));
  const R = D * 0.5;
  const centro: Vec3 = [0, 0, -0.25];
  const passo = lod === 0 ? 1 : lod === 1 ? 2 : 3;
  const maior = lod === 0 ? 1 : lod === 1 ? 1.3 : 1.55;

  if (sp.id === 'barba_de_serpente') {
    // Touceira de fitas arqueadas saindo de vários miolos.
    const total = 190;
    for (let i = 0; i < total; i++) {
      const miolo = i % 7;
      const am = miolo * 1.047 + variacao;
      const rm = miolo === 6 ? 0 : R * 0.45;
      const rumo = i * 2.399963;
      const d = 0.03 * Math.sqrt(rng());
      const subida = 0.55 + 0.95 * rng();
      const comp = H * (0.95 + 0.55 * rng());
      const giro = (rng() - 0.5) * 0.5;
      if (i % passo !== 0) continue;
      const base: Vec3 = [Math.cos(am) * rm + Math.cos(rumo) * d, Math.sin(am) * rm + Math.sin(rumo) * d, 0];
      const linha = arco(base, rumo, subida, 1.5 + giro, comp * (lod === 2 ? 1.1 : 1), lod === 0 ? 4 : 2);
      const lado: Vec3 = [-Math.sin(rumo), Math.cos(rumo), giro];
      const larg = 0.0065 * maior * maior;
      b.addLamina('folha', linha.map((p, k) => ({ p, lado, meia: larg * (k === linha.length - 1 ? 0.1 : 1), dobra: 0 })), 2);
    }
    return b.build();
  }

  const amendoim = sp.id === 'grama_amendoim';
  const total = amendoim ? 150 : 135;
  const tam = R * (amendoim ? 0.34 : 0.38);
  for (let i = 0; i < total; i++) {
    const r = Math.sqrt((i + 0.5) / total) * (R - tam * 0.42);
    const th = i * 2.399963 + variacao;
    // Domo baixo e fechado: as cartelas de cima quase deitadas, as da borda mais inclinadas para fora.
    const borda = r / R;
    const z = H * (amendoim ? 0.22 + 0.55 * rng() : 0.18 + 0.66 * rng()) * (1 - 0.55 * borda * borda);
    const inclina = (rng() - 0.35) * 0.7 + borda * 0.35;
    const giro = th + (rng() - 0.5) * 2.4;
    const s = tam * (0.8 + 0.4 * rng());
    const rect = ATLAS[Math.floor(rng() * 4)]!;
    if (i % passo !== 0) continue;
    const fora: Vec3 = [Math.cos(giro), Math.sin(giro), 0];
    const dir = norm3([fora[0] * Math.cos(inclina), fora[1] * Math.cos(inclina), -Math.sin(inclina) * 0.6]);
    const right: Vec3 = [-Math.sin(giro), Math.cos(giro), (rng() - 0.5) * 0.5];
    b.addCartela('folha', [Math.cos(th) * r, Math.sin(th) * r, Math.max(0.012, z)], dir, right, s * maior, s * maior, 0.16, centro, 0.35, rect);
  }
  if (sp.texturaFlor && floracao > 0) {
    const n = Math.round(total * sp.razaoFlores * floracao);
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(rng()) * R * 0.8;
      const th = rng() * Math.PI * 2;
      if (i % passo !== 0) continue;
      const p: Vec3 = [Math.cos(th) * r, Math.sin(th) * r, H * (0.8 - 0.35 * (r / R) ** 2)];
      // Flor pequena amarela: um quarto do atlas (um cachinho de corolas).
      b.addCartela('flor', p, [1, 0, 0.2], [0, 1, 0], 0.045 * maior, 0.045 * maior, 0.3, centro, 0.2, ATLAS[i % 4]);
    }
  }
  return b.build();
}

export function buildVasoLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
): GeometriaMalhaVegetacao {
  const b = new ConstrutorMalha();
  const rng = mulberry32(hashSeed(sp.id, variacao, 0));
  const R = D * 0.5;
  const samambaia = sp.id === 'samambaia';
  const potH = Math.min(0.4, H * (samambaia ? 0.45 : 0.32));
  const potR = Math.min(0.24, Math.max(0.12, R * (samambaia ? 0.34 : 0.42)));
  b.addLathePot('vaso', 'solo', potR * 0.72, potR, potH, lod === 0 ? 18 : lod === 1 ? 12 : 8);
  const z0 = potH * 0.86;
  const vao = H - z0;

  if (sp.id === 'espada_de_sao_jorge') {
    const total = 17;
    for (let i = 0; i < total; i++) {
      const th = i * 2.399963 + variacao;
      const rad = potR * 0.66 * Math.sqrt((i + 0.5) / total);
      const abre = 0.03 + 0.2 * (rad / potR) + 0.06 * rng();
      const comp = vao * (i === 0 ? 1 : 0.55 + 0.42 * rng());
      const larg = Math.min(0.048, D * 0.1) * (0.8 + 0.35 * rng());
      const face = th + (rng() - 0.5) * 1.6;
      const torce = (rng() - 0.5) * 1.4;
      const segs = lod === 0 ? 9 : lod === 1 ? 5 : 3;
      const linhas = [];
      for (let k = 0; k <= segs; k++) {
        const t = k / segs;
        const giro = face + torce * t;
        const ab = abre * (t + 0.5 * t * t);
        const p: Vec3 = [Math.cos(th) * (rad + comp * ab * 0.6), Math.sin(th) * (rad + comp * ab * 0.6), z0 + comp * t];
        // Lança rígida: larga no terço de cima, ponta aguda.
        const meia = larg * (t < 0.55 ? 0.55 + 0.45 * Math.sin((t / 0.55) * (Math.PI / 2)) : Math.max(0.04, Math.cos(((t - 0.55) / 0.45) * (Math.PI / 2)) ** 0.7));
        linhas.push({ p, lado: [-Math.sin(giro), Math.cos(giro), 0] as Vec3, meia, dobra: meia * 0.32 });
      }
      b.addLamina('folha', linhas, 3);
    }
    return b.build();
  }

  if (samambaia) {
    const total = 58;
    const passo = lod === 2 ? 2 : 1;
    for (let i = 0; i < total; i++) {
      const t = i / (total - 1);
      const rumo = i * 2.399963 + variacao;
      const subida = 0.25 + 1.2 * t + (rng() - 0.5) * 0.25;
      const comp = R * (1.22 + 0.3 * rng()) * (t > 0.8 ? 0.75 : 1);
      const torce = (rng() - 0.5) * 0.8;
      if (i % passo !== 0) continue;
      const base: Vec3 = [Math.cos(rumo) * potR * 0.5 * (1 - t), Math.sin(rumo) * potR * 0.5 * (1 - t), z0 + 0.02];
      const linha = arco(base, rumo, subida, 2.4 - 0.9 * t, comp, lod === 0 ? 6 : 4);
      const n = linha.length - 1;
      b.addLamina(
        'folha',
        linha.map((p, k) => {
          const u = k / n;
          const meia = comp * 0.15 * (0.6 + 0.4 * Math.sin(Math.min(1, 0.15 + u * 0.85) * Math.PI)) * (lod === 2 ? 1.4 : 1);
          const roll = torce * u;
          return { p, lado: [-Math.sin(rumo) * Math.cos(roll), Math.cos(rumo) * Math.cos(roll), Math.sin(roll)] as Vec3, meia, dobra: meia * 0.18 };
        }),
        3,
      );
    }
    return b.build();
  }

  // Costela-de-adão: pecíolos curvos e folhas grandes recortadas, com a face voltada para fora e para cima.
  const total = 15;
  for (let i = 0; i < total; i++) {
    const t = (i + 0.5) / total;
    const th = i * 2.399963 + variacao;
    const alt = vao * (0.2 + 0.64 * t) * (0.9 + 0.2 * rng());
    const alcance = R * (0.66 - 0.4 * t) * (0.85 + 0.3 * rng());
    const comp = R * (0.66 + 0.2 * rng()) * (i % 7 === 6 ? 0.7 : 1);
    const base: Vec3 = [Math.cos(th) * potR * 0.25, Math.sin(th) * potR * 0.25, z0];
    const ponta: Vec3 = [Math.cos(th) * alcance, Math.sin(th) * alcance, z0 + alt];
    const meio: Vec3 = [Math.cos(th) * alcance * 0.35, Math.sin(th) * alcance * 0.35, z0 + alt * 0.72];
    const curva = sampleCurve([base, meio, ponta], [0.012, 0.009, 0.006], lod === 0 ? 3 : 2);
    b.addTaperedTube('casca', curva.pts, curva.rads, lod === 0 ? 5 : 3, 1.0, 0.08);
    const rumo = th + (rng() - 0.5) * 0.7;
    const giro = (rng() - 0.5) * 0.5;
    // A folha começa um pouco antes da ponta do pecíolo (os lóbulos do coração envolvem a haste).
    const sobe = 0.15 + 0.5 * t + (rng() - 0.5) * 0.3;
    const inicio = add3(ponta, scale3([Math.cos(rumo), Math.sin(rumo), 0], -comp * 0.1));
    const linha = arco(inicio, rumo, sobe, 1.25 + 0.3 * rng(), comp, lod === 0 ? 5 : 3);
    b.addLamina(
      'folha',
      linha.map((p) => ({ p, lado: [-Math.sin(rumo), Math.cos(rumo), giro] as Vec3, meia: comp * 0.46, dobra: comp * 0.07 })),
      3,
    );
  }
  return b.build();
}
