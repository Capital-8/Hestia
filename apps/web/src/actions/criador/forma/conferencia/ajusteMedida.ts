/** Medida do ajuste automático: quanto o modelo, desenhado pela câmera de uma foto, se afasta do traçado dela. */

import { reamostrar } from '../curva.ts';
import type { V2, V3 } from '../linear.ts';
import { dentro } from '../recorte.ts';
import type { Vista } from '../vista.ts';
import { encaixarCamera, type Achada } from './camera.ts';
import type { EntradaFoto } from './foto.ts';
import { bordaDaMascara, bordaExterna, rasterizar, type Quadro } from './mascara.ts';
import type { CorpoVisto } from './tipos.ts';

export interface ErroFoto {
  foto: string;
  medioMm: number;
  /** 95 em cada 100 pontos do contorno ficam até esta distância (um ponto espúrio não manda). */
  p95Mm: number;
}

export interface Foto {
  entrada: EntradaFoto;
  vista: Vista;
  achada: Achada;
  alvo: V2[];
  /** Pixels do quadro reduzido por pixel da foto. */
  f: number;
  dim: number;
  mmPorPx: number;
  partes: { linha: V2[]; fechada: boolean; corpos: Set<number> }[];
  /** Peças pequenas que o traçado não contornou (retrovisor, antena): fora da medida, decidido no início. */
  soltas: Set<number>;
}

export interface Medicao {
  erro: ErroFoto;
  medio: number;
  p95: number;
  /** O que o ajuste reduz (sem unidade). */
  valor: number;
}

const LARGURA = 400;
/** Câmera com desencontro maior que isto não serve de régua. */
const RESIDUO_MAXIMO = 0.03;

export function reduzir(v: Vista, f: number): Vista {
  return {
    ...v,
    largura: Math.round(v.largura * f),
    altura: Math.round(v.altura * f),
    projetar(p) {
      const q = v.projetar(p);
      return q && [q[0] * f, q[1] * f];
    },
    raio: () => v.raio([v.largura / 2, v.altura / 2]),
  };
}

export function maisPerto(p: V2, lista: readonly V2[]): { i: number; d: number } {
  let [i, d] = [-1, Infinity];
  for (let k = 0; k < lista.length; k++) {
    const x = (p[0] - lista[k]![0]) ** 2 + (p[1] - lista[k]![1]) ** 2;
    if (x < d) [i, d] = [k, x];
  }
  return { i, d: Math.sqrt(d) };
}

const ralear = (l: V2[], maximo: number): V2[] => (l.length <= maximo ? l : l.filter((_, i) => i % Math.ceil(l.length / maximo) === 0));

export function bordas(q: Quadro, foto: Pick<Foto, 'soltas' | 'partes'>): { fora: V2[]; partes: V2[][] } {
  return { fora: bordaExterna(q, (d) => !foto.soltas.has(d)), partes: foto.partes.map((p) => bordaDaMascara(q, (d) => p.corpos.has(d))) };
}

/** Contorno de fora nos dois sentidos e, separado, as partes. Cada distância tem teto: ponto espúrio não domina. */
export function medir(corpos: readonly CorpoVisto[], foto: Foto): Medicao {
  const b = bordas(rasterizar(corpos, reduzir(foto.vista, foto.f)), foto);
  const teto = foto.dim * 0.12;
  const um = (de: readonly V2[], para: readonly V2[]): number[] => de.map((p) => Math.min(maisPerto(p, para).d, teto)).sort((x, y) => x - y);
  const media = (d: number[]): number => (d.length ? d.reduce((s, x) => s + x, 0) / d.length : teto);
  const alto = (d: number[]): number => d[Math.floor((d.length - 1) * 0.95)] ?? teto;
  const fora = ralear(b.fora, 700);
  const [ida, volta] = [um(foto.alvo, b.fora), um(fora, foto.alvo)];
  const medio = (media(ida) + media(volta)) / 2;
  let [soma, n] = [0, 0];
  foto.partes.forEach((p, k) => {
    if (b.partes[k]!.length < 8) return;
    soma += Math.min(media(um(p.linha, b.partes[k]!)), foto.dim * 0.08);
    n++;
  });
  const mm = foto.mmPorPx / foto.f;
  const p95 = Math.max(alto(ida), alto(volta)) * mm;
  return {
    erro: { foto: foto.entrada.nome, medioMm: Math.round(medio * mm), p95Mm: Math.round(p95) },
    medio: medio * mm,
    p95,
    valor: (medio + (media(ida.slice(-Math.ceil(ida.length / 10))) + media(volta.slice(-Math.ceil(volta.length / 10)))) * 0.1 + (n ? (0.5 * soma) / n : 0)) / foto.dim,
  };
}

/** Acerta a câmera da foto pelo modelo e prepara o que é medido. Nulo sem contorno traçado. */
export function preparar(corpos: readonly CorpoVisto[], e: EntradaFoto, centro: V3): Foto | null {
  if (!e.silhueta) return null;
  const cheio = reamostrar(e.silhueta, 300, true) as V2[];
  const uteis = e.partes.filter((p) => !p.soCor && !p.firme && p.corpos.length);
  let vista = e.vista;
  let achada: Achada = { ajuste: [0, 0, 0, 0, 0, 0, 0], residuo: 0 };
  if (e.camera) {
    const firmes = e.partes.filter((p) => p.firme && p.corpos.length);
    const r = encaixarCamera(corpos, { camera: e.camera, centro, largura: e.vista.largura, altura: e.vista.altura, silhueta: cheio, firmes, partes: uteis, ...(e.inicio ? { inicio: e.inicio } : {}) });
    [vista, achada] = [r.vista, { ajuste: r.ajuste, residuo: r.residuo }];
  }
  const f = Math.min(1, LARGURA / e.vista.largura);
  const emQuadro = (l: V2[]): V2[] => l.map(([x, y]) => [x * f, y * f] as V2);
  const alvo = emQuadro(cheio);
  const xs = alvo.map((p) => p[0]);
  const ys = alvo.map((p) => p[1]);
  const dim = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const q = rasterizar(corpos, reduzir(vista, f));
  const area = new Map<number, number>();
  for (const d of q.dono) if (d >= 0) area.set(d, (area.get(d) ?? 0) + 1);
  const total = [...area.values()].reduce((s, v) => s + v, 0);
  const soltas = new Set<number>();
  for (const [x, y] of bordaDaMascara(q, () => true)) {
    const d = q.dono[y * q.largura + x]!;
    if ((area.get(d) ?? 0) < total * 0.015 && !dentro([x, y], alvo) && maisPerto([x, y], alvo).d > dim * 0.03) soltas.add(d);
  }
  const [a, b] = [vista.projetar(centro), vista.projetar([centro[0], centro[1], centro[2] + 100])];
  return {
    entrada: e,
    vista,
    achada,
    f,
    alvo,
    dim,
    soltas,
    mmPorPx: a && b ? 100 / Math.max(0.01, Math.hypot(a[0] - b[0], a[1] - b[1])) : 1,
    partes: uteis.map((p) => ({ linha: emQuadro(reamostrar(p.linha, 60, p.fechada) as V2[]), fechada: p.fechada, corpos: new Set(p.corpos.map((c) => corpos.indexOf(c))) })),
  };
}

/** Por que cada vista não entra no ajuste (nulo = entra): câmera ruim ou encaixe muito pior que o das outras. */
export function descartes(fotos: readonly Foto[], medicoes: readonly Medicao[]): (string | null)[] {
  const relativo = medicoes.map((m, i) => (m.medio * fotos[i]!.f) / fotos[i]!.mmPorPx / fotos[i]!.dim);
  return fotos.map((f, i) => {
    if (f.achada.residuo > RESIDUO_MAXIMO) return `câmera não confiável (${Math.round(f.achada.residuo * 1000) / 10}% de desencontro)`;
    const outras = relativo.filter((_, j) => j !== i).sort((a, b) => a - b);
    const meio = outras.length ? (outras[Math.floor((outras.length - 1) / 2)]! + outras[Math.ceil((outras.length - 1) / 2)]!) / 2 : Infinity;
    return relativo[i]! > 0.04 && relativo[i]! > 2.5 * meio ? 'encaixe inicial muito pior que o das outras fotos: confira os pontos e o traçado dela' : null;
  });
}
