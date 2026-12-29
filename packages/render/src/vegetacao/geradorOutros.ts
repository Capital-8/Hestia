import type { EspecieVegetacao } from './catalogo.ts';
import { ConstrutorMalha } from './construtorMalha.ts';
import { construirCopa, type FormaDeCopa } from './copa.ts';
import {
  add3,
  hashSeed,
  mulberry32,
  norm3,
  sampleCurve,
  scale3,
  type GeometriaMalhaVegetacao,
  type Vec3,
} from './geradorBase.ts';

/** Pontos da nervura de uma folha que sai com inclinação `subida` e vai caindo `queda` radianos até a ponta. */
export function arco(origem: Vec3, rumo: number, subida: number, queda: number, comp: number, passos: number): Vec3[] {
  const pts: Vec3[] = [origem];
  let p = origem;
  for (let i = 0; i < passos; i++) {
    const t = (i + 0.5) / passos;
    const el = subida - queda * t * t;
    p = add3(p, scale3([Math.cos(rumo) * Math.cos(el), Math.sin(rumo) * Math.cos(el), Math.sin(el)], comp / passos));
    pts.push(p);
  }
  return pts;
}

/** Fronde pinada: a textura traz os folíolos; a malha dá o arco, a dobra em V e a torção. */
function fronde(
  b: ConstrutorMalha,
  pts: readonly Vec3[],
  rumo: number,
  largura: number,
  dobra: number,
  torcao: number,
): void {
  const n = pts.length - 1;
  b.addLamina(
    'folha',
    pts.map((p, i) => {
      const t = i / n;
      const meia = largura * 0.5 * (0.45 + 0.55 * Math.sin(Math.min(1, 0.2 + t * 0.75) * Math.PI));
      const roll = torcao * t;
      const lado: Vec3 = [-Math.sin(rumo) * Math.cos(roll), Math.cos(rumo) * Math.cos(roll), Math.sin(roll)];
      return { p, lado, meia, dobra: meia * dobra };
    }),
    3,
  );
}

export function buildPalmeiraLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
): GeometriaMalhaVegetacao {
  const rng = mulberry32(hashSeed(sp.id, variacao, 0));
  const b = new ConstrutorMalha();
  const R = D * 0.5;
  const segs = lod === 0 ? 8 : lod === 1 ? 5 : 3;

  if (sp.id === 'areca_bambu') {
    // Touceira: muitas canas de alturas diferentes, as baixas fechando a base.
    const canas = 13;
    for (let c = 0; c < canas; c++) {
      const az = c * 2.399963 + variacao + (rng() - 0.5) * 0.4;
      const d0 = 0.05 + 0.2 * Math.sqrt(c / canas) * R;
      const alt = H * (c === 0 ? 0.72 : c < 8 ? 0.34 + 0.34 * rng() : 0.07 + 0.2 * rng());
      const abre = R * 0.3 * (0.4 + rng());
      const p0: Vec3 = [Math.cos(az) * d0, Math.sin(az) * d0, 0];
      const p1: Vec3 = [p0[0] + Math.cos(az) * abre * 0.35, p0[1] + Math.sin(az) * abre * 0.35, alt * 0.55];
      const topo: Vec3 = [p0[0] + Math.cos(az) * abre, p0[1] + Math.sin(az) * abre, alt];
      const r = sp.troncoDiametroM * 0.3 * (0.6 + 0.4 * (alt / H));
      const curva = sampleCurve([p0, p1, topo], [r * 1.2, r, r * 0.7], lod === 2 ? 1 : 3);
      b.addTaperedTube('casca', curva.pts, curva.rads, lod === 0 ? 5 : 3, 1, 1.2);
      const folhas = 7;
      for (let f = 0; f < folhas; f++) {
        const rumo = az + f * 2.399963 + (rng() - 0.5) * 0.5;
        const subida = 1.35 - (f / folhas) * 0.85 + (rng() - 0.5) * 0.2;
        const comp = Math.min(H - alt, R * (0.95 + 0.35 * rng())) * (c >= 8 ? 0.85 : 1);
        fronde(b, arco(topo, rumo, subida, 1.3 + 0.5 * rng(), Math.max(0.5 * R, comp), segs), rumo, comp * 0.46, 0.38, (rng() - 0.5) * 0.7);
      }
    }
    return b.build();
  }

  const imperial = sp.id === 'palmeira_imperial';
  const jeriva = sp.id === 'jeriva';
  const tamareira = sp.id === 'tamareira_fenix';
  const topoTronco = imperial ? H * 0.68 : tamareira ? H * 0.62 : H * 0.76;
  const bendX = (rng() - 0.5) * H * (jeriva ? 0.07 : tamareira ? 0.12 : 0.022);
  const bendY = (rng() - 0.5) * H * (jeriva ? 0.07 : tamareira ? 0.12 : 0.022);
  const trunkR = sp.troncoDiametroM * 0.5 * Math.pow(H / sp.alturaPadraoM, 0.78) * (tamareira ? 0.62 : 1);
  const aneis = 14;
  const pts: Vec3[] = [];
  const raios: number[] = [];
  for (let i = 0; i <= aneis; i++) {
    const t = i / aneis;
    pts.push([bendX * Math.sin(t * Math.PI * 0.65), bendY * Math.sin(t * Math.PI * 0.65), topoTronco * t]);
    const barriga = imperial ? Math.sin(t * Math.PI) * 0.08 : 0;
    const bulbo = Math.pow(Math.max(0, 1 - t * 4.5), 2) * (imperial ? 0.48 : 0.28);
    raios.push(trunkR * (1 + bulbo + barriga - (tamareira ? 0.05 : 0.32) * t));
  }
  b.addTaperedTube('casca', pts, raios, 14, 2.0, 0.45);
  let copa: Vec3 = pts[pts.length - 1]!;
  const topoR = raios[raios.length - 1]!;

  if (imperial) {
    const capH = Math.max(1.8, Math.min(2.25, H * 0.115));
    const meio: Vec3 = [copa[0] + bendX * 0.04, copa[1] + bendY * 0.04, topoTronco + capH * 0.48];
    const fim: Vec3 = [copa[0] + bendX * 0.08, copa[1] + bendY * 0.08, topoTronco + capH];
    const curva = sampleCurve([copa, meio, fim], [topoR * 0.98, topoR * 1.1, topoR * 0.7], 4);
    b.addTaperedTube('capitel', curva.pts, curva.rads, 14, 1.0, 0.9);
    copa = fim;
  } else if (tamareira) {
    // Tocos das folhas velhas, em espiral pelo estipe.
    const tocos = lod === 0 ? 72 : lod === 1 ? 36 : 14;
    for (let i = 0; i < tocos; i++) {
      const t = 0.12 + 0.88 * (i / tocos);
      const az = i * 2.399963;
      const k = Math.min(aneis, Math.round(t * aneis));
      const c: Vec3 = [pts[k]![0], pts[k]![1], topoTronco * t];
      const r = raios[k]!;
      const de = add3(c, [Math.cos(az) * r * 0.7, Math.sin(az) * r * 0.7, 0]);
      const ate = add3(c, [Math.cos(az) * (r + 0.07), Math.sin(az) * (r + 0.07), 0.09]);
      b.addTaperedTube('casca', [de, ate], [0.04 * (lod === 2 ? 1.5 : 1), 0.012], 3, 1, 2);
    }
  }

  const total = imperial ? 22 : jeriva ? 24 : 46;
  for (let f = 0; f < total; f++) {
    const idade = f / (total - 1); // 0 = folha velha, de baixo; 1 = nova, do centro
    const rumo = f * 2.399963 + variacao * 1.3 + (rng() - 0.5) * 0.2;
    const subida = (imperial ? -0.1 + 1.45 * idade : jeriva ? -0.05 + 1.4 * idade : -0.35 + 1.75 * idade) + (rng() - 0.5) * 0.22;
    const queda = (imperial ? 1.55 : jeriva ? 1.9 : 1.25) * (1 - 0.45 * idade) + 0.25 * rng();
    const comp = R * (imperial ? 1.22 : jeriva ? 1.3 : 1.12) * (idade > 0.85 ? 0.78 : 0.92 + 0.16 * rng());
    const origem: Vec3 = [copa[0] + Math.cos(rumo) * topoR * 0.5, copa[1] + Math.sin(rumo) * topoR * 0.5, copa[2] + (idade - 0.5) * (imperial ? 0.5 : 0.22)];
    const linha = arco(origem, rumo, subida, queda, comp, segs);
    const largura = comp * (imperial ? 0.34 : jeriva ? 0.36 : 0.27);
    const torcao = (rng() - 0.5) * (imperial ? 0.9 : 0.6);
    fronde(b, linha, rumo, largura, 0.34, torcao);
    // Copa plumosa (imperial e jerivá): segundo plano de folíolos, caídos.
    if (!tamareira && lod < 2) fronde(b, linha, rumo, largura * 0.82, -0.5, -torcao);
    // Ráquis (igual nos três níveis, para o esqueleto não mudar de um para o outro).
    const guia = arco(origem, rumo, subida, queda, comp, 4);
    b.addTaperedTube(imperial ? 'capitel' : 'casca', [guia[0]!, guia[2]!, guia[3]!], [imperial ? 0.05 : 0.022, imperial ? 0.028 : 0.012, 0.006], 3, 1, 0.8);
  }
  return b.build();
}

/** Forma própria de cada arbusto ramificado. */
const FORMAS: Readonly<Record<string, FormaDeCopa>> = {
  buxinho: { troncos: 5, forquilha: 0.1, copa: [0.0, 0.5, 1.0], ramos: 5, ancoras: 58, gomos: 0.03, folhas: 11, tamFolha: 0.17, flores: 0, tamFlor: 0, florAcima: 0.2, folhasNaFlor: 0, raioGalho: 0.006, raiz: 0 },
  ixora: { troncos: 5, forquilha: 0.12, copa: [0.02, 0.5, 1.0], ramos: 5, ancoras: 55, gomos: 0.1, folhas: 10, tamFolha: 0.2, flores: 3, tamFlor: 0.135, florAcima: 0.45, folhasNaFlor: 5, raioGalho: 0.007, raiz: 0 },
  clusia: { troncos: 7, forquilha: 0.1, copa: [0.02, 0.55, 1.0], ramos: 7, ancoras: 72, gomos: 0.13, folhas: 9, tamFolha: 0.36, flores: 0, tamFlor: 0, florAcima: 0.2, folhasNaFlor: 0, raioGalho: 0.012, raiz: 0 },
};

export function buildArbustoLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  const b = new ConstrutorMalha();
  if (sp.id !== 'dracena') {
    construirCopa(sp.id, FORMAS[sp.id] ?? FORMAS.clusia!, H, D, sp.troncoDiametroM, sp.alturaPadraoM, variacao, lod, floracao, sp.razaoFlores, b);
    return b.build();
  }

  // Dracena: poucas hastes finas e, na ponta de cada uma, um tufo redondo de folhas estreitas e arqueadas.
  const rng = mulberry32(hashSeed(sp.id, variacao, 0));
  const R = D * 0.5;
  const canas = 4;
  for (let c = 0; c < canas; c++) {
    const az = (c / canas) * Math.PI * 2 + variacao * 0.9 + (rng() - 0.5) * 0.5;
    const alt = H * [0.8, 0.62, 0.46, 0.3][c]!;
    const abre = c === 0 ? R * 0.08 : R * (0.3 + 0.12 * rng());
    const p0: Vec3 = [Math.cos(az) * 0.04, Math.sin(az) * 0.04, 0];
    const p1: Vec3 = [Math.cos(az) * abre * 0.8, Math.sin(az) * abre * 0.8, alt * 0.45];
    const topo: Vec3 = [Math.cos(az) * abre, Math.sin(az) * abre, alt];
    const curva = sampleCurve([p0, p1, topo], [0.034, 0.026, 0.019], lod === 0 ? 4 : 2);
    b.addTaperedTube('casca', curva.pts, curva.rads, lod === 0 ? 7 : 4, 1.0, 1.6);
    const cr = mulberry32(hashSeed(sp.id, variacao, 300 + c));
    const total = 62;
    const passo = lod === 0 ? 1 : lod === 1 ? 2 : 4;
    for (let i = 0; i < total; i++) {
      const t = i / (total - 1);
      const rumo = i * 2.399963 + c;
      const subida = -0.35 + 1.85 * t + (cr() - 0.5) * 0.25;
      const comp = R * (0.62 + 0.2 * cr()) * (t > 0.85 ? 0.8 : 1);
      if (i % passo !== 0) continue;
      const base = add3(topo, [0, 0, (t - 0.5) * 0.14]);
      const linha = arco(base, rumo, subida, 0.9 * (1 - t), comp, lod === 0 ? 3 : 2);
      const lado: Vec3 = norm3([-Math.sin(rumo), Math.cos(rumo), 0]);
      const larg = 0.025 * (lod === 0 ? 1 : lod === 1 ? 1.6 : 2.6);
      b.addLamina('folha', linha.map((p, k) => ({ p, lado, meia: larg * (k === linha.length - 1 ? 0.08 : 1), dobra: 0 })), 2);
    }
  }
  return b.build();
}
