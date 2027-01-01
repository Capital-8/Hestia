import type { Corpo } from '../tiposCorpo.ts';
import { ACO, ALTURA_EIXO, ALUMINIO, caixa, EIXO_D, EIXO_T, eixoX, FUNDIDO, GIRO_GARFO, LATERAL, noGarfo, peca, PNEU, PRETO, recorte, RODA, torneado, type P3 } from './motoApoio.ts';

/*
 * Rodas da moto: liga leve de seis raios com pneu de perfil redondo 80/100-18 na frente (Ø 617 × 80) e 100/80-18 atrás (Ø 617 × 100),
 * disco de Ø 240 com pinça na frente e tambor de Ø 130 atrás, coroa e corrente do lado esquerdo.
 */

const DIANTEIRA: P3 = [0, EIXO_D, ALTURA_EIXO];
const TRASEIRA: P3 = [0, EIXO_T, ALTURA_EIXO];

/** Seção do pneu (raio, x): banda redonda com dois sulcos, flanco e talão. `l` = meia largura. */
function pneu(l: number, d: number): [number, number][] {
  const meia: [number, number][] = [[228, l * 0.5], [236, l * 0.72], [252, l * 0.95], [266, l], [281, l * 0.93], [293, l * 0.76], [301.5, l * 0.54], [304.5, l * 0.42], [300.5, l * 0.38], [300.5, l * 0.3], [307.2, l * 0.26], [308.5, l * 0.08]];
  return [...meia, ...meia.slice().reverse().map(([r, x]): [number, number] => [r, -x])].map(([r, x]): [number, number] => [r! - d, x!]);
}

/** Aro de liga (raio, x): canal fundo com as duas abas. */
function aro(l: number, d: number): [number, number][] {
  const fora: [number, number][] = [[238, l], [240, l - 3], [229, l - 6], [224, l * 0.45]];
  const dentro: [number, number][] = [[204, l * 0.3], [208, l * 0.62], [220, l - 5], [228, l]];
  return [...fora, ...fora.slice().reverse().map(([r, x]): [number, number] => [r, -x]), ...dentro.slice().reverse().map(([r, x]): [number, number] => [r, -x]), ...dentro].map(([r, x]): [number, number] => [r! - d, x!]);
}

/** Roda completa. `d` = quanto o raio fica abaixo do da roda de 18" (308,5 mm); `raios` = número de raios da liga. */
export function roda(s: string, nome: string, em: P3, lPneu: number, lAro: number, lCubo: number, d = 0, raios = 6): Corpo[] {
  const [, y, z] = em;
  return [
    torneado(`pneu${s}`, `Pneu ${nome}`, pneu(lPneu, d), em, PNEU, {}, 56),
    torneado(`aro${s}`, `Aro da roda ${nome}`, aro(lAro, d), em, RODA, {}, 44),
    torneado(`cubo${s}`, `Cubo da roda ${nome}`, [[9, -lCubo], [30, -lCubo], [34, -lCubo + 5], [36, -14], [44, -12], [44, 12], [36, 14], [34, lCubo - 5], [30, lCubo], [9, lCubo]], em, RODA, {}, 24),
    // Raio de liga: mais largo no cubo, afina no meio e abre de novo na raiz do aro.
    recorte(`raio${s}`, `Raio da roda ${nome}`, [[-25, 30], [25, 30], [16, 70], [11, 130], [11, 168], [17, 190], [34, 206], [-34, 206], [-17, 190], [-11, 168], [-11, 130], [-16, 70]].map(([u, v]): [number, number] => [Number(y) + u!, Number(z) + (v! <= 30 ? v! : 30 + ((v! - 30) * (176 - d)) / 176)]), -12, 24, RODA,
      { matriz: { tipo: 'circular', quantidade: String(raios), eixo: 'x', centro: ['L / 2', String(y), String(z)] } }, { quina: 5 }),
    eixoX(`bico${s}`, `Bico do pneu ${nome}`, 9, 9, [-4.5, y, Number(z) - 205 + d], PRETO, {}, 8),
  ];
}

/** Coroa e corrente: contorno com dentes ou elos, visto de lado. */
function dentado(raio: number, dentes: number, fundo: number): [string, string][] {
  return Array.from({ length: dentes * 4 }, (_, k): [string, string] => {
    const a = (2 * Math.PI * k) / (dentes * 4);
    const r = k % 4 < 2 ? raio : raio - fundo;
    return [(r * Math.cos(a)).toFixed(2), (r * Math.sin(a)).toFixed(2)]; // units-ok: coordenada de fórmula em mm
  });
}

const PINHAO = { y: 1098, z: 348, r: 31 };
const COROA = { y: EIXO_T, z: ALTURA_EIXO, r: 84 };

/** Volta da corrente: dois arcos ligados pelas tangentes, com a borda em elos (ondulada). `d` afasta da linha dos roletes. */
function corrente(d: number, ondula: number): [string, string][] {
  const dy = COROA.y - PINHAO.y;
  const dz = COROA.z - PINHAO.z;
  const dist = Math.hypot(dy, dz);
  const base = Math.atan2(dz, dy);
  const abre = Math.acos((PINHAO.r - COROA.r) / dist);
  const pontos: [number, number, number, number][] = [];
  const arco = (c: { y: number; z: number; r: number }, a0: number, a1: number, n: number): void => {
    for (let k = 0; k <= n; k++) {
      const a = a0 + ((a1 - a0) * k) / n;
      pontos.push([c.y + c.r * Math.cos(a), c.z + c.r * Math.sin(a), Math.cos(a), Math.sin(a)]);
    }
  };
  const reta = (de: number, ate: number, n: number): void => {
    const [y0, z0, cy, cz] = pontos[de]!;
    const y1 = (ate === 1 ? PINHAO : COROA).y + (ate === 1 ? PINHAO : COROA).r * cy;
    const z1 = (ate === 1 ? PINHAO : COROA).z + (ate === 1 ? PINHAO : COROA).r * cz;
    for (let k = 1; k < n; k++) pontos.push([y0 + ((y1 - y0) * k) / n, z0 + ((z1 - z0) * k) / n, cy, cz]);
  };
  arco(COROA, base - abre, base + abre, 42);
  reta(pontos.length - 1, 1, 60);
  arco(PINHAO, base + abre, base + 2 * Math.PI - abre, 12);
  reta(pontos.length - 1, 2, 60);
  return pontos.map(([y, z, ny, nz], k): [string, string] => {
    const f = d + (k % 4 < 2 ? ondula : -ondula);
    return [(y + ny * f).toFixed(2), (z + nz * f).toFixed(2)]; // units-ok: coordenada de fórmula em mm
  });
}

/** Furos do disco de freio em duas voltas desencontradas. */
const furosDisco = (r0: number): { tipo: 'circulo'; centro: [string, string]; diametro: string; segmentos: string }[] => Array.from({ length: 24 }, (_, k) => {
  const a = (2 * Math.PI * k) / 24;
  const r = k % 2 === 0 ? r0 - 10 : r0 - 24;
  return { tipo: 'circulo' as const, centro: [(r * Math.cos(a)).toFixed(2), (r * Math.sin(a)).toFixed(2)] as [string, string], diametro: '8', segmentos: '8' }; // units-ok: coordenada de fórmula em mm
});

/** Disco de freio perfurado de diâmetro `d`, com 4 mm. */
export const disco = (d: number, em: P3): Corpo => peca('disco', `Disco de freio Ø ${d}`, 'corpo', {
  tipo: 'extrusao', comprimento: '4',
  perfil: { tipo: 'contorno', externo: { tipo: 'circulo', diametro: String(d), segmentos: '56' }, furos: [{ tipo: 'circulo', diametro: String(d - 74), segmentos: '40' }, ...furosDisco(d / 2)] },
}, em, ACO, LATERAL);

const X_DISCO = -62;
const X_CORRENTE = 74;

export const CORPOS_RODAS: Corpo[] = [
  ...roda('D', 'dianteira', DIANTEIRA, 40, 27, 50),
  ...roda('T', 'traseira', TRASEIRA, 50, 32, 60),
  eixoX('eixoD', 'Eixo dianteiro', 15, 232, [-116, EIXO_D, ALTURA_EIXO], ACO, {}, 12),
  eixoX('eixoT', 'Eixo traseiro', 17, 276, [-138, EIXO_T, ALTURA_EIXO], ACO, {}, 12),
  // Freio dianteiro, do lado direito.
  disco(240, [X_DISCO, EIXO_D, ALTURA_EIXO]),
  torneado('aranhaDisco', 'Fixação do disco no cubo', [[9, 2], [84, 2], [84, 5], [46, 7], [40, 16], [9, 16]], [X_DISCO, EIXO_D, ALTURA_EIXO], PRETO, {}, 24),
  ...[0, 1].map((k) => caixa(`pinca${k}`, k === 0 ? 'Pinça de freio' : 'Suporte da pinça', k === 0 ? 46 : 26, k === 0 ? 44 : 78, k === 0 ? 92 : 30, noGarfo(-64, k === 0 ? 62 : 92, k === 0 ? 82 : 44), k === 0 ? ALUMINIO : FUNDIDO, GIRO_GARFO, {}, 8, 5)),
  // Freio traseiro a tambor, do lado direito, com o espelho e a alavanca.
  torneado('tambor', 'Tambor traseiro Ø 130', [[9, -84], [30, -84], [34, -78], [68, -74], [72, -68], [72, -30], [40, -24], [9, -24]], TRASEIRA, FUNDIDO, {}, 36),
  peca('alavancaTambor', 'Alavanca do freio traseiro', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '16', altura: '84', raio: '7' }, comprimento: '5' }, [-92, EIXO_T - 40, ALTURA_EIXO - 62], ACO, LATERAL),
  // Transmissão, do lado esquerdo.
  peca('coroa', 'Coroa', 'corpo', { tipo: 'extrusao', comprimento: '6', perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: dentado(86, 43, 5), curva: false }, furos: [{ tipo: 'circulo', diametro: '60', segmentos: '24' }, ...[0, 1, 2, 3, 4].map((k) => ({ tipo: 'circulo' as const, centro: [(53 * Math.cos(k * 1.2566)).toFixed(2), (53 * Math.sin(k * 1.2566)).toFixed(2)] as [string, string], diametro: '26', segmentos: '14' }))] } }, [X_CORRENTE - 3, EIXO_T, ALTURA_EIXO], ACO, LATERAL), // units-ok: coordenada de fórmula em mm
  torneado('flangeCoroa', 'Flange da coroa', [[9, 40], [46, 40], [46, 62], [36, 66], [36, 79], [9, 79]], TRASEIRA, FUNDIDO, {}, 24),
  peca('corrente', 'Corrente', 'corpo', { tipo: 'extrusao', comprimento: '11', perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: corrente(5.2, 0.9), curva: false }, furos: [{ tipo: 'pontos', pontos: corrente(-4.2, -0.9), curva: false }] } }, [X_CORRENTE - 5.5, 0, 0], PRETO, LATERAL),
];
