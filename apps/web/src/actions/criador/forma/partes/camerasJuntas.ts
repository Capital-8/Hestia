/**
 * Acerta as câmeras de várias fotos JUNTAS. Cada uma sozinha empurra para a própria câmera o erro de forma do móvel; aqui
 * o centro de cada peça vista em duas ou mais fotos vira uma incógnita comum (presa de leve ao modelo, com a simetria
 * esquerda/direita), e as câmeras se ajustam até concordarem sobre onde ela está.
 */

import type { V2, V3 } from '../linear.ts';
import { vistaAjustada, type Ajuste } from '../conferencia/camera.ts';
import { rasterizar } from '../conferencia/mascara.ts';
import { caixaDe, type CorpoVisto } from '../conferencia/tipos.ts';
import { nomeBase } from './cobertura.ts';
import { casa, correspondentes, medidas, prepararVista, type VistaPronta } from './conferirPartes.ts';
import { contar, preencher, semAsDeDentro, type Mapa } from './mapa.ts';
import type { Referencia } from '../sessao.ts';

interface Visto {
  vista: number;
  peca: string;
  /** Centro dos vértices do modelo (mm) e para que lado fica: -1 usa a peça espelhada. */
  no3d: V3;
  lado: 1 | -1;
  /** Centro da região na foto menos o do desenho do modelo, pela câmera de partida (px). */
  falta: V2;
}

/** Quanto se aceita que cada coisa esteja errada: graus, graus, ln, ln, graus, fração, fração. */
const FOLGA_CAMERA: Ajuste = [3, 2, 0.08, 0.02, 1, 0.02, 0.02];
const FOLGA_PECA = 50;

export interface Conjunto {
  vistas: number;
  pecas: number;
  /** Desacordo médio das peças antes e depois, em px. */
  antesPx: number;
  depoisPx: number;
}

function observar(corpos: readonly CorpoVisto[], vistas: readonly VistaPronta[], cx: number): Visto[] {
  const saida: Visto[] = [];
  vistas.forEach((v, n) => {
    const vista = v.foto.vista;
    const { largura, altura } = vista;
    const q = rasterizar(corpos, vista);
    const daFoto = semAsDeDentro(v.partes.map((p) => preencher(p.linha, largura, altura)));
    v.partes.forEach((p, i) => {
      if (p.marca.cortada || v.fora.has(p.marca.nome)) return;
      const meus = new Set(corpos.flatMap((c, k) => (casa(c.id, p.marca.corpos) && !c.friso ? [k] : [])));
      let m: Uint8Array = new Uint8Array(q.dono.length);
      q.dono.forEach((d, k) => (m[k] = meus.has(d) ? 1 : 0));
      if (!contar(m) || !contar(daFoto[i]!)) return;
      m = correspondentes(m, daFoto[i]!, largura);
      const [a, b] = [medidas(daFoto[i]!, largura), medidas(m, largura)];
      // Peça quase toda escondida ou trocada de lugar não serve de ponto comum.
      if (contar(m) < contar(daFoto[i]!) * 0.3 || Math.hypot(a.cx - b.cx, a.cy - b.cy) > largura * 0.08) return;
      // Os vértices do corpo que aparece, não os do par: o centro tem de ser o do lado que se vê.
      const donos = new Map<number, number>();
      for (let k = 0; k < m.length; k++) if (m[k]) donos.set(q.dono[k]!, (donos.get(q.dono[k]!) ?? 0) + 1);
      const maior = corpos[[...donos].sort((x, y) => y[1] - x[1])[0]![0]]!;
      const caixa = caixaDe(maior.malha.p);
      const no3d = [0, 1, 2].map((d) => (caixa.min[d]! + caixa.max[d]!) / 2) as V3;
      saida.push({ vista: n, peca: nomeBase(p.marca.nome), no3d, lado: no3d[0] < cx - 30 ? -1 : 1, falta: [a.cx - b.cx, a.cy - b.cy] });
    });
  });
  return saida;
}

/** Resolve A·x = b (A simétrica positiva) por eliminação. */
function resolver(A: number[][], b: number[]): number[] {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    for (let l = c + 1; l < n; l++) {
      const f = A[l]![c]! / A[c]![c]!;
      for (let k = c; k < n; k++) A[l]![k]! -= f * A[c]![k]!;
      b[l]! -= f * b[c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let l = n - 1; l >= 0; l--) x[l] = (b[l]! - A[l]!.slice(l + 1).reduce((s, a, k) => s + a * x[l + 1 + k]!, 0)) / A[l]![l]!;
  return x;
}

/** Ajusta no lugar a câmera de cada vista. Só entram vistas de foto (com câmera) e peças vistas em duas ou mais. */
export function camerasJuntas(corpos: readonly CorpoVisto[], vistas: readonly VistaPronta[]): Conjunto | null {
  const todos = caixaDe(corpos.flatMap((c) => Object.values(caixaDe(c.malha.p))));
  const cx = (todos.min[0] + todos.max[0]) / 2;
  let vistos = observar(corpos, vistas, cx);
  const quantas = (peca: string): number => new Set(vistos.filter((o) => o.peca === peca).map((o) => o.vista)).size;
  vistos = vistos.filter((o) => quantas(o.peca) >= 2 && vistas[o.vista]!.ref.camera);
  const pecas = [...new Set(vistos.map((o) => o.peca))];
  if (pecas.length < 3) return null;
  const usadas = [...new Set(vistos.map((o) => o.vista))];
  const meio = new Set(pecas.filter((p) => vistos.every((o) => o.peca !== p || Math.abs(o.no3d[0] - cx) < 100)));
  const inicio = usadas.map((n) => vistas[n]!.foto.achada.ajuste);
  const camera = (n: number, d: readonly number[]) => {
    const v = vistas[n]!;
    const k = usadas.indexOf(n) * 7;
    const a = inicio[usadas.indexOf(n)]!.map((x, i) => x + d[k + i]! * FOLGA_CAMERA[i]!) as Ajuste;
    return vistaAjustada(v.ref.camera!, v.centro, a, v.ref.raster.largura, v.ref.raster.altura);
  };
  const NP = usadas.length * 7;
  const x = new Array<number>(NP + pecas.length * 3).fill(0);
  const base = usadas.map((n) => camera(n, x));
  const sigma = usadas.map((n) => vistas[n]!.ref.raster.largura * 0.008);
  // Resíduo de uma observação, em desvios: onde o modelo (com a peça deslocada) cai, contra onde a foto a mostra.
  const residuo = (o: Visto, vista: ReturnType<typeof camera>, d: readonly number[]): [number, number] => {
    const u = usadas.indexOf(o.vista);
    const k = NP + pecas.indexOf(o.peca) * 3;
    const delta: V3 = [meio.has(o.peca) ? 0 : d[k]! * FOLGA_PECA * o.lado, d[k + 1]! * FOLGA_PECA, d[k + 2]! * FOLGA_PECA];
    const de = base[u]!.projetar(o.no3d)!;
    const para = vista.projetar([o.no3d[0] + delta[0], o.no3d[1] + delta[1], o.no3d[2] + delta[2]])!;
    return [(de[0] + o.falta[0] - para[0]) / sigma[u]!, (de[1] + o.falta[1] - para[1]) / sigma[u]!];
  };
  const desacordo = (d: readonly number[]): number => {
    const cams = usadas.map((n) => camera(n, d));
    return vistos.reduce((s, o) => s + Math.hypot(...residuo(o, cams[usadas.indexOf(o.vista)]!, d)) * sigma[usadas.indexOf(o.vista)]!, 0) / vistos.length;
  };
  const antes = desacordo(x);
  const H = 0.05;
  for (let volta = 0; volta < 8; volta++) {
    const cams = usadas.map((n) => camera(n, x));
    const A = x.map((_, i) => x.map((__, j) => (i === j ? 1.001 : 0)));
    const b = x.map((v) => -v);
    for (const o of vistos) {
      const u = usadas.indexOf(o.vista);
      const r = residuo(o, cams[u]!, x);
      const k = NP + pecas.indexOf(o.peca) * 3;
      const livres = [...Array.from({ length: 7 }, (_, i) => u * 7 + i), k, k + 1, k + 2];
      const J = livres.map((i) => {
        const d = x.slice();
        d[i]! += H;
        const s = residuo(o, i < NP ? camera(o.vista, d) : cams[u]!, d);
        return [(s[0] - r[0]) / H, (s[1] - r[1]) / H] as const;
      });
      // Peça fora do lugar de vez (marca errada, outra versão) pesa menos.
      const peso = Math.min(1, 2 / (Math.hypot(...r) || 1));
      livres.forEach((i, a) => {
        b[i]! -= peso * (J[a]![0] * r[0] + J[a]![1] * r[1]);
        livres.forEach((j, c) => (A[i]![j]! += peso * (J[a]![0] * J[c]![0] + J[a]![1] * J[c]![1])));
      });
    }
    resolver(A, b).forEach((d, i) => (x[i]! += d));
  }
  usadas.forEach((n) => {
    const v = vistas[n]!;
    const u = usadas.indexOf(n);
    v.foto.achada = { ...v.foto.achada, ajuste: inicio[u]!.map((val, i) => val + x[u * 7 + i]! * FOLGA_CAMERA[i]!) as Ajuste };
    v.foto.vista = camera(n, x);
  });
  return { vistas: usadas.length, pecas: pecas.length, antesPx: Math.round(antes * 10) / 10, depoisPx: Math.round(desacordo(x) * 10) / 10 };
}

const feitas = new WeakMap<VistaPronta, Conjunto | null>();

/** Prepara as vistas e acerta as câmeras juntas, uma vez por conjunto de mapas: antes e depois se medem com a mesma. */
export function prepararJuntas(corpos: readonly CorpoVisto[], itens: readonly { ref: Referencia; mapa: Mapa }[]): { vistas: VistaPronta[]; conjunto: Conjunto | null } {
  const vistas = itens.map((i) => prepararVista(corpos, i.ref, i.mapa));
  if (vistas.length < 2) return { vistas, conjunto: null };
  if (!vistas.every((v) => feitas.has(v))) {
    const conjunto = camerasJuntas(corpos, vistas);
    for (const v of vistas) feitas.set(v, conjunto);
  }
  return { vistas, conjunto: feitas.get(vistas[0]!) ?? null };
}
