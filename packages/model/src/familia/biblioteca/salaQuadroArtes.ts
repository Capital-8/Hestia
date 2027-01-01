import type { Corpo, Ponto2 } from '../tiposCorpo.ts';
import { perfilDeFrente } from './eletroFormas.ts';
import { XQ, yEm, ZQ } from './salaQuadroCorpos.ts';

/*
 * Gravuras próprias do quadro: figuras planas recortadas, cada tinta 0,25 mm à frente da anterior para as faces nunca coincidirem.
 * Desenhos abstratos feitos aqui, com círculos, arcos e folhas; não reproduzem obra nem marca. Os pontos são frações da
 * área da arte (`wA` × `hA`) ou do menor lado dela (`mA`), contados do centro; a fórmula só os escala.
 */

type Ex = string;
type P = readonly [number, number];
const GRAU = Math.PI / 180;
type Tinta = 'tinta1' | 'tinta2' | 'tinta3' | 'corFundo';

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;
/** Pontos em frações viram fórmulas: `u` da largura `w` e `v` da altura `h`. */
const pontos = (ps: readonly P[], w: Ex, h: Ex): Ponto2[] => ps.map(([u, v]) => [`${w} * ${r4(u)}`, `${h} * ${r4(v)}`]);

/** Figura da tinta `cor` na camada `k` (1 = junto do papel), deslocada `dx`, `dz` do centro e girada `giro` graus. */
function figura(arte: string, k: number, id: string, cor: Tinta, ps: Ponto2[], dx: Ex = '0', dz: Ex = '0', giro: Ex = '0', quando = ''): Corpo {
  const c = perfilDeFrente(`${arte}${id}`, `Gravura: ${id.toLowerCase()}`, { tipo: 'poligono', pontos: ps }, `${XQ} + ${dx}`, `${ZQ} + ${dz}`, yEm('dP + 0.15'), `${r4(0.15 + 0.25 * k)}`, '0', cor, {
    repetir: 'nQ', quando: `arte == "${arte}"${quando}`, detalhe3d: ['medio', 'fino'],
  });
  return { ...c, quadro: { ...c.quadro, rotacao: ['90', giro, '0'] } };
}

const roda = (n: number, f: (a: number) => P): P[] => Array.from({ length: n }, (_, j) => f((360 * j * GRAU) / n));
const circulo = (raio: number): P[] => roda(48, (a) => [raio * Math.cos(a), raio * Math.sin(a)]);
/** Mancha arredondada: elipse com duas ondas suaves no raio. */
const seixo = (ru: number, rv: number, o2: number, f2: number, o3: number, f3: number): P[] => roda(56, (a) => {
  const k = 1 + o2 * Math.cos(2 * a + f2 * GRAU) + o3 * Math.cos(3 * a + f3 * GRAU);
  return [ru * k * Math.cos(a), rv * k * Math.sin(a)];
});
/** Portal: meio círculo de raio `raio` sobre pernas de altura `perna`. */
const portal = (raio: number, perna: number): P[] => [
  [-raio, 0], [raio, 0],
  ...Array.from({ length: 29 }, (_, j): P => [raio * Math.cos((180 * j * GRAU) / 28), perna + raio * Math.sin((180 * j * GRAU) / 28)]),
];
/** Morro: crista em duas ondas, de borda a borda, descendo até a base da arte. */
const morro = (nivel: number, o1: number, f1: number, o2: number, f2: number): P[] => [
  [-0.5, -0.5], [0.5, -0.5],
  ...Array.from({ length: 41 }, (_, j): P => {
    const u = 0.5 - j / 40;
    return [u, nivel + o1 * Math.sin(360 * u * GRAU + f1 * GRAU) + o2 * Math.sin(720 * u * GRAU + f2 * GRAU)];
  }),
];
/** Folha com a base na origem, comprimento 1 e largura `larg`, apontada para `graus`. */
const folha = (comp: number, larg: number, graus: number): P[] => {
  const c = Math.cos(graus * GRAU), s = Math.sin(graus * GRAU);
  const borda = (t: number): number => larg * comp * 0.5 * Math.sin(Math.PI * t ** 0.8);
  const ida = Array.from({ length: 15 }, (_, j): P => [(comp * j) / 14, -borda(j / 14)]);
  const volta = Array.from({ length: 13 }, (_, j): P => [(comp * (13 - j)) / 14, borda((13 - j) / 14)]);
  return [...ida, ...volta].map(([x, y]) => [x * c - y * s, x * s + y * c]);
};

/** Haste da botânica: curva leve, mais fina em cima. */
const hasteEm = (v: number): number => 0.05 * Math.sin((v + 0.45) * 2.2) - 0.03;
const haste: P[] = [
  ...Array.from({ length: 17 }, (_, j): P => { const v = -0.47 + (0.8 * j) / 16; return [hasteEm(v) + 0.0075 * (1 - j / 24), v]; }),
  ...Array.from({ length: 17 }, (_, j): P => { const v = 0.33 - (0.8 * j) / 16; return [hasteEm(v) - 0.0075 * (1 - (16 - j) / 24), v]; }),
];
/** Folhas da botânica: [altura na haste, comprimento, largura relativa, graus, tinta]. */
const FOLHAS: ReadonlyArray<readonly [number, number, number, number, Tinta]> = [
  [-0.24, 0.3, 0.42, 28, 'tinta1'], [-0.17, 0.31, 0.42, 150, 'tinta2'],
  [-0.04, 0.29, 0.42, 34, 'tinta2'], [0.03, 0.28, 0.42, 144, 'tinta1'],
  [0.14, 0.24, 0.42, 42, 'tinta1'], [0.2, 0.22, 0.42, 134, 'tinta1'],
  [0.32, 0.18, 0.46, 86, 'tinta2'],
];

export function corposArte(): Corpo[] {
  const m = (ps: readonly P[]): Ponto2[] => pontos(ps, 'mA', 'mA');
  const area = (ps: readonly P[]): Ponto2[] => pontos(ps, 'wA', 'hA');
  // No conjunto, cada quadro recebe uma variação da mesma gravura.
  const varia = (passo: string): Ex => `(nQ > 1 ? (i - 2) * ${passo} : 0)`;
  const organica = (k: number, id: string, cor: Tinta, ps: Ponto2[], u: number, v: number): Corpo => {
    const s = '(i == 2 ? -1 : 1)';
    return figura('organica', k, id, cor, ps, `${s} * wA * ${u}`, `${s} * hA * ${v}`, `i == 2 ? 180 : 0`);
  };
  const arcos = (k: number, id: string, cor: Tinta, raio: number): Corpo =>
    figura('arcos', k, id, cor, m(portal(raio, 0.3)), '0', '(i == 2 ? 1 : -1) * mA * 0.33', 'i == 2 ? 180 : 0');
  return [
    organica(1, 'Mancha grande', 'tinta1', area(seixo(0.3, 0.27, 0.1, 40, 0.08, 20)), -0.12, -0.14),
    organica(2, 'Mancha média', 'tinta2', area(seixo(0.23, 0.2, 0.12, 200, 0.07, 90)), 0.15, 0.17),
    organica(3, 'Seixo', 'tinta3', m(seixo(0.1, 0.085, 0.1, 30, 0.03, 0)), 0.17, -0.1),
    arcos(1, 'Arco de fora', 'tinta1', 0.38),
    arcos(2, 'Vão 1', 'corFundo', 0.31),
    arcos(3, 'Arco do meio', 'tinta2', 0.27),
    arcos(4, 'Vão 2', 'corFundo', 0.2),
    arcos(5, 'Arco de dentro', 'tinta3', 0.16),
    figura('horizonte', 1, 'Sol', 'tinta1', m(circulo(0.17)), varia('wA * 0.16'), `hA * 0.16 + ${varia('hA * 0.05')}`),
    figura('horizonte', 2, 'Morro do fundo', 'tinta2', area(morro(0.02, 0.05, 30, 0.02, 100))),
    figura('horizonte', 3, 'Morro do meio', 'tinta3', area(morro(-0.14, 0.06, 200, 0.025, 20))),
    figura('horizonte', 4, 'Morro da frente', 'tinta1', area(morro(-0.32, 0.045, 80, 0.02, 250))),
    figura('botanica', 1, 'Haste', 'tinta3', m(haste), '0', '0', varia('6')),
    ...FOLHAS.map(([v, comp, larg, graus, cor], j) => figura('botanica', 2 + (j % 2), `Folha ${j + 1}`, cor,
      m(folha(comp, larg, graus).map(([x, y]): P => [x + hasteEm(v), y + v])), '0', '0', varia('6'))),
  ];
}
