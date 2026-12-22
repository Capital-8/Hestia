/**
 * Árvores e arbustos ramificados: a copa é sorteada como um conjunto de âncoras dentro de um volume próprio da espécie;
 * o tronco e os galhos curvos vão até cada âncora e terminam dentro de um tufo de folhas ou flores (nenhum galho nu).
 * Os três níveis de detalhe usam as mesmas âncoras e galhos; mudam a resolução e a quantidade de cartelas.
 */
import { ConstrutorMalha } from './construtorMalha.ts';
import {
  add3,
  cross3,
  hashSeed,
  len3,
  mix3,
  mulberry32,
  norm3,
  sampleCurve,
  scale3,
  sub3,
  type SlotVegetacao,
  type UvRect,
  type Vec3,
} from './geradorBase.ts';

export interface FormaDeCopa {
  /** Troncos que saem do chão (1 = tronco único). */
  readonly troncos: number;
  /** Altura da forquilha, como fração da altura. */
  readonly forquilha: number;
  /** Base, meio (parte mais larga) e topo da copa, como frações da altura. */
  readonly copa: readonly [number, number, number];
  /** Ramos principais (com tronco único). */
  readonly ramos: number;
  readonly ancoras: number;
  /** Irregularidade do contorno (0 = liso). */
  readonly gomos: number;
  /** Cartelas de folha por âncora e tamanho delas (m, na planta adulta). */
  readonly folhas: number;
  readonly tamFolha: number;
  /** Cartelas de flor por âncora florida e tamanho delas. */
  readonly flores: number;
  readonly tamFlor: number;
  /** Altura relativa da copa acima da qual a âncora conta como exposta (floresce mais). */
  readonly florAcima: number;
  /** Folhas que sobram numa âncora florida. */
  readonly folhasNaFlor: number;
  /** Raio dos galhos finos (m). */
  readonly raioGalho: number;
  /** Sapopemba na base do tronco. */
  readonly raiz: number;
}

const ATLAS: readonly UvRect[] = [
  [0.002, 0.002, 0.498, 0.498],
  [0.502, 0.002, 0.998, 0.498],
  [0.002, 0.502, 0.498, 0.998],
  [0.502, 0.502, 0.998, 0.998],
];

type Rng = () => number;

function direcao(rng: Rng): Vec3 {
  const z = rng() * 2 - 1;
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return [Math.cos(a) * r, Math.sin(a) * r, z];
}

/** Um tufo: cartelas quase tangentes à superfície da copa, embaralhadas, em volta da âncora. */
export function tufo(
  b: ConstrutorMalha,
  slot: SlotVegetacao,
  ancora: Vec3,
  centro: Vec3,
  n: number,
  tam: number,
  rng: Rng,
  espalha = 0.55,
  domo = 0.6,
  acaso = 0.95,
): void {
  const fora = norm3(sub3(ancora, centro));
  for (let c = 0; c < n; c++) {
    let nrm = norm3(add3(add3(fora, [0, 0, 0.45]), scale3(direcao(rng), acaso)));
    // A face da cartela nunca olha para dentro da copa (senão a normal de luz fica contra a geométrica).
    const dentro = nrm[0] * fora[0] + nrm[1] * fora[1] + nrm[2] * fora[2];
    if (dentro < 0.3) nrm = norm3(add3(nrm, scale3(fora, 0.3 - dentro + 0.3)));
    const ref = direcao(rng);
    const dir = norm3(cross3(nrm, len3(cross3(nrm, ref)) > 1e-3 ? ref : [1, 0, 0]));
    const right = cross3(dir, nrm);
    const d = direcao(rng);
    const raio = c === 0 ? 0 : tam * espalha * Math.cbrt(rng());
    const s = tam * (0.82 + 0.3 * rng());
    const rect = ATLAS[Math.floor(rng() * 4)]!;
    b.addCartela(slot, add3(ancora, [d[0] * raio, d[1] * raio, d[2] * raio * 0.75]), dir, right, s, s, 0.22 + 0.2 * rng(), centro, domo, rect, slot === 'folha');
  }
}

export function construirCopa(
  id: string,
  forma: FormaDeCopa,
  H: number,
  D: number,
  troncoD: number,
  alturaPadrao: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
  razaoFlores: number,
  b: ConstrutorMalha,
): void {
  const rng = mulberry32(hashSeed(id, variacao, 0));
  const escala = H / alturaPadrao;
  const R = D * 0.5;
  const tamFolha = forma.tamFolha * escala;
  const tamFlor = forma.tamFlor * Math.min(1.05, escala);
  const zBase = H * forma.copa[0];
  const zMeio = H * forma.copa[1];
  const zTopo = H * forma.copa[2];
  const centro: Vec3 = [0, 0, zMeio];
  const raioH = R - tamFolha * 0.42;
  const raioCima = zTopo - zMeio - tamFolha * 0.35;
  const raioBaixo = zMeio - zBase - tamFolha * 0.25;

  // Âncoras: espiral áurea na casca do volume, com uma parte para dentro para a copa não ficar oca.
  const fase1 = rng() * 7;
  const fase2 = rng() * 7;
  const ancoras: { p: Vec3; fundo: boolean }[] = [];
  const N = forma.ancoras;
  for (let i = 0; i < N; i++) {
    const dz = 1 - (2 * (i + 0.5)) / N;
    const rz = Math.sqrt(1 - dz * dz);
    const az = i * 2.399963 + variacao + (rng() - 0.5) * 0.5;
    const fundo = i % 4 === 3;
    const gomo = 1 + forma.gomos * Math.sin(3 * az + fase1) * Math.cos(2.4 * dz * Math.PI + fase2);
    const rf = (fundo ? 0.4 + 0.25 * rng() : 0.83 + 0.17 * rng()) * gomo;
    ancoras.push({
      p: [Math.cos(az) * rz * rf * raioH, Math.sin(az) * rz * rf * raioH, zMeio + dz * Math.min(1.04, rf) * (dz > 0 ? raioCima : raioBaixo)],
      fundo,
    });
  }

  const rTronco = troncoD * 0.5 * Math.pow(escala, 0.85);
  const ladosTronco = rTronco > 0.08 ? 10 : 5;
  const fino = forma.raioGalho < 0.01;
  const ladosRamo = fino ? 3 : lod === 0 ? 5 : lod === 1 ? 4 : 3;
  const ladosGalho = 3;
  const tubo = (pts: Vec3[], raios: number[], lados: number, passos: number, raiz = 0): Vec3[] => {
    const curva = sampleCurve(pts, raios, passos);
    b.addTaperedTube('casca', curva.pts, curva.rads, lados, 2, 0.5, raiz);
    return curva.pts;
  };

  // Tronco(s) e ramos principais.
  const forquilha = H * forma.forquilha;
  const nTroncos = forma.troncos;
  const nRamos = nTroncos > 1 ? nTroncos : forma.ramos;
  const rumos: Vec3[] = [];
  for (let k = 0; k < nRamos; k++) {
    const az = (k / Math.max(1, nRamos - (nTroncos > 1 ? 0 : 1))) * Math.PI * 2 + variacao * 1.3 + (rng() - 0.5) * 0.45;
    const lider = nTroncos === 1 && k === nRamos - 1;
    const el = lider ? 1.5 : 0.25 + 0.65 * rng();
    rumos.push([Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)]);
  }
  const grupos: number[][] = rumos.map(() => []);
  const origemRumo: Vec3 = [0, 0, nTroncos > 1 ? zBase * 0.5 : forquilha];
  ancoras.forEach((a, i) => {
    const d = norm3(sub3(a.p, origemRumo));
    let melhor = 0;
    let valor = -2;
    rumos.forEach((r, k) => {
      const v = d[0] * r[0] + d[1] * r[1] + d[2] * r[2];
      if (v > valor) {
        valor = v;
        melhor = k;
      }
    });
    grupos[melhor]!.push(i);
  });

  const topoTronco: Vec3 = [(rng() - 0.5) * H * 0.05, (rng() - 0.5) * H * 0.05, forquilha];
  if (nTroncos === 1) {
    const s1: Vec3 = [topoTronco[0] * 0.2 + (rng() - 0.5) * H * 0.035, topoTronco[1] * 0.2 + (rng() - 0.5) * H * 0.035, forquilha * 0.45];
    tubo([[0, 0, 0], s1, topoTronco], [rTronco * 1.25, rTronco * 0.92, rTronco * 0.78], ladosTronco, lod === 0 ? 5 : 3, forma.raiz);
  }

  grupos.forEach((grupo, k) => {
    const alvo: Vec3 = [0, 0, 0];
    for (const i of grupo) for (let e = 0; e < 3; e++) alvo[e]! += ancoras[i]!.p[e]! / grupo.length;
    if (grupo.length === 0) return;
    let pontos: Vec3[];
    const raioRamo = Math.max(forma.raioGalho * 1.6, rTronco * (nTroncos > 1 ? 0.62 : 0.66) * Math.sqrt(Math.min(1, (grupo.length * nRamos) / N / 1.6)));
    const torto = (): Vec3 => [(rng() - 0.5) * R * 0.16, (rng() - 0.5) * R * 0.16, (rng() - 0.5) * H * 0.04];
    if (nTroncos > 1) {
      const az = Math.atan2(rumos[k]![1], rumos[k]![0]);
      const pe: Vec3 = [Math.cos(az) * rTronco * 1.3, Math.sin(az) * rTronco * 1.3, 0];
      const meio = add3(mix3(pe, alvo, 0.3), add3(torto(), [0, 0, H * 0.08]));
      const fim = mix3(pe, alvo, 0.82);
      pontos = tubo([pe, meio, add3(mix3(meio, fim, 0.55), torto()), fim], [raioRamo * 1.15, raioRamo * 0.8, raioRamo * 0.55, raioRamo * 0.3], ladosRamo + (fino ? 0 : 1), lod === 0 && !fino ? 4 : 2);
    } else {
      const fim = mix3(topoTronco, alvo, 0.8);
      const meio = add3(mix3(topoTronco, fim, 0.45), add3(torto(), [0, 0, len3(sub3(fim, topoTronco)) * 0.16]));
      pontos = tubo([topoTronco, meio, add3(mix3(meio, fim, 0.55), torto()), fim], [raioRamo, raioRamo * 0.72, raioRamo * 0.5, raioRamo * 0.26], ladosRamo, lod === 0 && !fino ? 4 : 2);
    }
    for (const i of grupo) {
      const a = ancoras[i]!.p;
      // Sai do ponto do ramo que ainda fica abaixo e antes da âncora: ramificação em ângulo, sem voltar.
      let melhor = Math.floor(pontos.length * 0.25);
      let valor = Infinity;
      for (let j = melhor; j < pontos.length; j++) {
        const q = pontos[j]!;
        const v = len3(sub3(a, q)) + Math.max(0, q[2] - a[2] + H * 0.03) * 1.5 + Math.max(0, Math.hypot(q[0], q[1]) - Math.hypot(a[0], a[1])) * 2;
        if (v < valor) {
          valor = v;
          melhor = j;
        }
      }
      const de = pontos[melhor]!;
      const comp = len3(sub3(a, de));
      const meio = add3(mix3(de, a, 0.5), [(rng() - 0.5) * comp * 0.3, (rng() - 0.5) * comp * 0.3, comp * (0.08 + 0.14 * rng())]);
      const r0 = Math.min(raioRamo * 0.6, forma.raioGalho * (1.1 + comp * 0.5));
      tubo([de, meio, a], [r0, r0 * 0.66, forma.raioGalho * 0.35], ladosGalho, 1);
    }
  });

  // Folhas e flores. Menos cartelas e maiores nos níveis distantes.
  const fracao = lod === 0 ? 1 : lod === 1 ? 0.58 : 0.34;
  const maior = lod === 0 ? 1 : lod === 1 ? 1.22 : forma.tamFolha < 0.4 ? 1.34 : 1.5;
  const maiorFlor = lod === 0 ? 1 : lod === 1 ? 1.04 : 1.07;
  const chanceFlor = Math.max(0, Math.min(1, razaoFlores * floracao));
  ancoras.forEach((a, i) => {
    const r = mulberry32(hashSeed(id, variacao, 1000 + i));
    const exposta = !a.fundo && a.p[2] > zBase + (zTopo - zBase) * forma.florAcima;
    const florida = forma.flores > 0 && chanceFlor > 0 && r() < (chanceFlor > 0.9 ? 1 : exposta ? chanceFlor * 1.25 : chanceFlor * 0.4);
    const nFolhas = florida ? forma.folhasNaFlor : forma.folhas;
    if (nFolhas > 0) tufo(b, 'folha', a.p, centro, Math.max(1, Math.round(nFolhas * fracao)), tamFolha * maior, mulberry32(hashSeed(id, variacao, 5000 + i)), forma.tamFolha >= 0.34 && forma.tamFolha <= 0.55 ? 1.15 : 0.7);
    if (florida) {
      // As flores ficam um pouco para fora, por cima das folhas.
      const fora = norm3(sub3(a.p, centro));
      const p = add3(a.p, scale3(fora, tamFolha * (forma.flores > 8 ? 0.22 : 0.55)));
      tufo(b, 'flor', p, centro, Math.max(1, Math.round(forma.flores * fracao)), tamFlor * maiorFlor, mulberry32(hashSeed(id, variacao, 9000 + i)), forma.flores > 8 ? (tamFolha * 0.75) / tamFlor : 0.55, 0.72, forma.flores > 8 ? 0.95 : 0.65);
    }
  });
}
