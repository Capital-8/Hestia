import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';
import type { DadosCarro, GaiolaCarro } from './carrosMalha.gerado.ts';
import { corpo } from './mepCorposComum.ts';

/*
 * Corpos do carro. Medidas em mm; `x` é contado do eixo do carro, `y` do para-choque da frente e `z` do chão. Tudo é fração de L, P e A
 * (medidas de referência em `RefCarro`), para o carro inteiro acompanhar os ajustes pequenos sem nada sair do lugar.
 */

export type P3 = readonly [number, number, number];

/** Medidas em que o carro foi desenhado, eixos das rodas e pneu. */
export interface RefCarro {
  L: number; P: number; A: number;
  eixoF: number; eixoT: number;
  /** Raio e largura do pneu e raio do aro. */
  raio: number; larguraPneu: number; aro: number;
  /** Face de fora do pneu, contada do eixo do carro. */
  faceRoda: number;
}

const f5 = (v: number): string => String(Math.round(v * 1e5) / 1e5);
const fr = (v: number, total: number, p: string): string => (Math.abs(v) < 1e-9 ? '0' : `${p} * ${f5(v / total)}`);
const t = (v: number): string => String(Math.round(v * 100) / 100);

const PAR: Partial<Corpo> = { espelho: { eixo: 'x', posicao: 'L / 2', vivo: true } };
const SEIS: Array<[number, number]> = Array.from({ length: 6 }, (_, k) => [Math.cos((Math.PI * k) / 3), Math.sin((Math.PI * k) / 3)]);

export function corposDoCarro(d: DadosCarro, r: RefCarro): Corpo[] {
  const em = ([x, y, z]: P3): Ponto3 => [fr(x + r.L / 2, r.L, 'L'), fr(y, r.P, 'P'), fr(z, r.A, 'A')];
  const malha = (id: string, nome: string, g: GaiolaCarro, material: string, papel: Corpo['papel'] = 'corpo'): Corpo => {
    const [x, y, z, dx, dy, dz] = g.caixa;
    const cores = g.cores;
    const forma: FormaCorpo = {
      tipo: 'malhaEditavel', largura: fr(dx, r.L, 'L'), profundidade: fr(dy, r.P, 'P'), altura: fr(dz, r.A, 'A'),
      vertices: g.vertices, faces: g.faces, subdivisao: g.subdivisao, ...(g.vincos === undefined ? {} : { vincos: g.vincos }),
      ...(cores === undefined || g.corDaFace === undefined ? {} : { materiais: g.corDaFace.map((k) => cores[k] ?? '') }),
    };
    return corpo(id, nome, papel, forma, em([x, y, z]), material);
  };
  return [
    malha('carroceria', 'Carroceria com vidros', d.carroceria, 'cor'),
    ...d.pecas.map((p): Corpo => ({ ...malha(p.id, p.nome, p.gaiola, p.material), ...(p.par ? PAR : {}) })),
    ...d.linhas.map((l): Corpo => ({
      ...corpo(l.id, l.nome, 'corpo', {
        tipo: 'varredura', perfil: { tipo: 'poligono', pontos: SEIS.map(([c, s]) => [t((c * l.d) / 2), t((s * l.d) / 2)]) },
        caminho: { pontos: l.pontos.map(em), ...(l.fechada ? { fechado: true } : {}) },
      }, ['0', '0', '0'], l.material),
      ...(l.par ? PAR : {}),
    })),
    ...d.discos.map((c): Corpo => ({
      ...corpo(c.id, c.nome, 'corpo', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: t(2 * c.raio), segmentos: '20' }, comprimento: '14', arredondarArestas: '4' }, em([c.em[0], c.em[1] + 6, c.em[2]]), 'comp_cromado', ['90', '0', '0']),
      ...PAR,
    })),
    ...d.placas.flatMap((p): Corpo[] => {
      // Placa no padrão Mercosul, 400 × 130, sem letras: chapa branca com a faixa azul em cima.
      const [y0, y1] = p.y;
      const graus = (Math.atan2(y1 - y0, 106) * 180) / Math.PI;
      const chapa = (id: string, nome: string, alt: number, z: number, saida: number, material: string): Corpo => corpo(id, nome, 'corpo',
        { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '400', altura: t(alt), raioCanto: alt > 60 ? '8' : '3' }, comprimento: '3' },
        em([0, y0 + ((y1 - y0) * (z - p.z - 12)) / 106 + p.lado * saida, z]), material, [t(90 - graus), '0', '0']);
      return [chapa(p.id, p.nome, 130, p.z + 65, p.lado > 0 ? 14 : 10, 'comp_placa_branco'), chapa(`${p.id}Faixa`, 'Faixa da placa', 26, p.z + 115, p.lado > 0 ? 15 : 11, 'comp_pintura_azul')];
    }),
    ...rodas(r, em),
  ];
}

/** Seção do pneu (raio, distância do meio da banda): flanco, ombro e quatro sulcos. */
function secaoPneu(r: number, aro: number, l: number): Array<[number, number]> {
  const h = l / 2;
  const meia: Array<[number, number]> = [[aro - 4, h * 0.78], [aro + 4, h * 0.94], [aro + (r - aro) * 0.45, h], [r - 26, h * 0.97], [r - 9, h * 0.88], [r - 2, h * 0.76], [r - 1, h * 0.52], [r - 8, h * 0.5], [r - 8, h * 0.42], [r - 0.5, h * 0.4], [r, h * 0.16], [r - 8, h * 0.14], [r - 8, h * 0.05], [r, h * 0.03]];
  return [...meia, ...meia.slice().reverse().map(([a, x]): [number, number] => [a, -x])];
}

/** Quatro rodas de liga com cinco raios duplos, disco de freio e fundo escuro. */
function rodas(r: RefCarro, em: (p: P3) => Ponto3): Corpo[] {
  const a = r.aro;
  const meio = r.faceRoda - r.larguraPneu / 2;
  const giro: Ponto3 = ['90', '0', '90'];
  return ([['F', 'dianteira', r.eixoF], ['T', 'traseira', r.eixoT]] as const).flatMap(([s, nome, y]): Corpo[] => {
    const centro = (x: number): Ponto3 => { const [px, py] = em([x, y, 0]); return [px, py, t(r.raio)]; };
    const torneado = (id: string, n: string, pontos: Array<[number, number]>, x: number, material: string, seg: number): Corpo => ({
      ...corpo(id + s, `${n} ${nome}`, 'corpo', { tipo: 'revolucao', angulo: '360', segmentos: String(seg), perfil: { tipo: 'poligono', pontos: pontos.map(([u, v]) => [t(u), t(v)]) } }, centro(x), material, giro), ...PAR,
    });
    const k = a / 190;
    // Raio duplo em Y: nasce junto no cubo e abre até o aro.
    const raio: Array<[number, number]> = [[-27, 34], [27, 34], [31, 70], [40, 120], [58, 176], [66, 186], [30, 193], [26, 176], [10, 104], [0, 92], [-10, 104], [-26, 176], [-30, 193], [-66, 186], [-58, 176], [-40, 120], [-31, 70]];
    const [cx, cy, cz] = centro(r.faceRoda - 34);
    return [
      torneado('pneu', 'Pneu', secaoPneu(r.raio, a, r.larguraPneu), meio, 'comp_borracha_pneu', 44),
      torneado('aro', 'Aro', [[a + 3, 8], [a + 4, 0], [a - 4, -4], [a - 9, -16], [a - 14, -30], [a - 16, -r.larguraPneu + 30], [a - 22, -r.larguraPneu + 30], [a - 20, -34], [a - 15, -14], [a - 8, 2], [a - 3, 8]], r.faceRoda - 12, 'corRoda', 48),
      {
        ...corpo(`raio${s}`, `Raio da roda ${nome}`, 'corpo', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: raio.map(([u, v]) => [t(u * k), t(v * k)]) }, comprimento: '20', arredondarArestas: '5' }, [cx, cy, cz], 'corRoda', giro),
        matriz: { tipo: 'circular', quantidade: '5', eixo: 'x', centro: [cx, cy, cz] }, ...PAR,
      },
      torneado('cubo', 'Cubo da roda', [[0, -10], [44 * k, -10], [44 * k, 14], [38 * k, 20], [27 * k, 21], [25 * k, 17], [0, 17]], r.faceRoda - 34, 'corRoda', 24),
      torneado('disco', 'Disco de freio da roda', [[30, -10], [a * 0.74, -10], [a * 0.74, 10], [62, 10], [62, 22], [30, 22]], r.faceRoda - 78, 'comp_aco', 36),
      torneado('fundo', 'Fundo da roda', [[0, -6], [a - 24, -6], [a - 24, 0], [0, 0]], r.faceRoda - 98, 'comp_preto_fosco', 32),
    ];
  });
}
