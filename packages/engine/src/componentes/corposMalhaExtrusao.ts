import type { Malha } from './malha.ts';
import type { PerfilResolvido } from './corposTipos.ts';
import { tampaFechada } from './corposTampa.ts';
import { insetPoligono } from './corposCanto.ts';
import { adicionarTriangulo, aneisDoPerfil, faixasLaterais, malhaVazia, tampa, type Mapa, type Pt2 } from './corposMalhaApoio.ts';
import { cruzV, dotV, normV, somaV, subV, unitV, type V3 } from './corposQuadro.ts';

/*
 * Malha da extrusão (CONTRATO.md §2.3 "Extrusão"): o perfil no plano XY, de z = 0 a z = `comprimento` (m).
 * Quando `arredondarArestas` ou `chanfrarArestas` > 0 (F3), as bordas das tampas recebem bisel (1 degrau) ou
 * filete (4 degraus em quarto de círculo), mantendo a malha estanque com normais voltadas para fora.
 */

const mapaExtrusao: Mapa = (u, v, nu, nv, z) => ({ p: [u, v, z], n: [nu, nv, 0] });
const PASSOS_ARESTA = 4;
/** Peças pequenas (maior dimensão até 150 mm) usam um passo de filete: o quarto de círculo de 4 passos não se vê a 1 m e quadruplica os triângulos. */
const PASSOS_ARESTA_PEQUENA = 1;
const LIMITE_PEQUENO_M = 0.15;
const COS_SUAVE = 0.5;

export interface OpcoesExtrusao {
  arredondar?: number;
  chanfrar?: number;
  /** Peças pequenas de famílias elétricas/preventivo/quadro usam um passo de filete; nas demais a malha exata é preservada. */
  reduzirPequenos?: boolean;
}

function faixasComArestas(m: Malha, aneisOriginais: Pt2[][], comprimento: number, arredondar: number, chanfrar: number, passosAresta = PASSOS_ARESTA, alargarFuros = false): boolean {
  const e = Math.min(chanfrar > 0 ? chanfrar : arredondar, comprimento * 0.45);
  if (!(e > 1e-6)) return false;

  const passos: Array<{ z: number; recuo: number }> = [];
  if (chanfrar > 0) {
    passos.push({ z: 0, recuo: e }, { z: e, recuo: 0 }, { z: comprimento - e, recuo: 0 }, { z: comprimento, recuo: e });
  } else {
    for (let k = 0; k <= passosAresta; k++) {
      const a = (Math.PI / 2) * (k / passosAresta);
      passos.push({ z: e * (1 - Math.cos(a)), recuo: e * (1 - Math.sin(a)) });
    }
    for (let k = 0; k <= passosAresta; k++) {
      const a = (Math.PI / 2) * (k / passosAresta);
      passos.push({ z: comprimento - e + e * Math.sin(a), recuo: e * (1 - Math.cos(a)) });
    }
  }

  const aneisPorPasso: Pt2[][][] = [];
  for (const p of passos) {
    const grupo: Pt2[][] = [];
    for (const anel of aneisOriginais) {
      // Furo alargado: invertido, o recuo "para dentro do laço" passa a entrar no material.
      const furo = alargarFuros && grupo.length > 0;
      const recuado = p.recuo > 1e-9 ? (furo ? alargar(anel, p.recuo) : insetPoligono(anel, p.recuo)) : anel;
      if (!recuado || recuado.length !== anel.length) return false;
      grupo.push(recuado);
    }
    aneisPorPasso.push(grupo);
  }

  for (let ai = 0; ai < aneisOriginais.length; ai++) {
    const M = aneisOriginais[ai]!.length;
    for (let s = 0; s + 1 < passos.length; s++) {
      const zb = passos[s]!.z;
      const zt = passos[s + 1]!.z;
      if (Math.abs(zt - zb) < 1e-9 && Math.abs(passos[s + 1]!.recuo - passos[s]!.recuo) < 1e-9) continue;
      const ab = aneisPorPasso[s]![ai]!;
      const at = aneisPorPasso[s + 1]![ai]!;
      const normais: V3[] = [];
      for (let i = 0; i < M; i++) {
        const j = (i + 1) % M;
        const p0: V3 = [ab[i]![0], ab[i]![1], zb];
        const p1: V3 = [ab[j]![0], ab[j]![1], zb];
        const p2: V3 = [at[j]![0], at[j]![1], zt];
        const p3: V3 = [at[i]![0], at[i]![1], zt];
        const aresta = somaV(subV(p1, p0), subV(p2, p3));
        const geratriz = somaV(subV(p3, p0), subV(p2, p1));
        const c = cruzV(aresta, geratriz);
        normais.push(normV(c) > 1e-12 ? unitV(c) : [0, 0, 1]);
      }
      // Chave numérica: a suavidade depende só de `i`, então (nível, i) e, quando não suave, o lado identificam o vértice.
      const cache = new Map<number, number>();
      const vert = (nivel: 0 | 1, i: number, lado: 0 | 1): number => {
        const ant = normais[(i - 1 + M) % M]!;
        const atu = normais[i]!;
        const suave = dotV(ant, atu) >= COS_SUAVE;
        const chave = (nivel * M + i) * 2 + (suave ? 0 : lado);
        const hit = cache.get(chave);
        if (hit !== undefined) return hit;
        const nr = suave ? unitV(somaV(ant, atu)) : lado === 0 ? ant : atu;
        const pt = nivel === 0 ? ab[i]! : at[i]!;
        const z = nivel === 0 ? zb : zt;
        m.positions.push(pt[0], pt[1], z);
        m.normals.push(nr[0], nr[1], nr[2]);
        const idx = m.positions.length / 3 - 1;
        cache.set(chave, idx);
        return idx;
      };
      for (let i = 0; i < M; i++) {
        const j = (i + 1) % M;
        const v0 = vert(0, i, 1), v1 = vert(0, j, 0), v2 = vert(1, j, 0), v3 = vert(1, i, 1);
        adicionarTriangulo(m, v0, v1, v2);
        adicionarTriangulo(m, v0, v2, v3);
      }
    }
  }
  const tampasIni = aneisPorPasso[0]!;
  const tampasFim = aneisPorPasso[passos.length - 1]!;
  const fechar = alargarFuros ? tampaFechada : tampa;
  fechar(m, tampasIni, (u, v) => [u, v, 0], [0, 0, -1]);
  fechar(m, tampasFim, (u, v) => [u, v, comprimento], [0, 0, 1]);
  return true;
}

/** Recuo de um furo para fora dele (para dentro do material), mantendo o sentido horário do anel. */
function alargar(anel: Pt2[], dist: number): Pt2[] | null {
  let s = 0;
  const n = anel.length;
  const saida: Pt2[] = [];
  for (let i = 0; i < n; i++) {
    const a = anel[(i - 1 + n) % n]!;
    const p = anel[i]!;
    const b = anel[(i + 1) % n]!;
    s += p[0] * b[1] - b[0] * p[1];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1;
    const l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    // Normal à esquerda de cada aresta: no anel horário aponta para fora do furo.
    const n1: Pt2 = [-(p[1] - a[1]) / l1, (p[0] - a[0]) / l1];
    const n2: Pt2 = [-(b[1] - p[1]) / l2, (b[0] - p[0]) / l2];
    const den = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    if (den < 0.08) return null;
    saida.push([p[0] + (dist * (n1[0] + n2[0])) / den, p[1] + (dist * (n1[1] + n2[1])) / den]);
  }
  return s < 0 ? saida : null;
}

export function malhaExtrusao(perfil: PerfilResolvido, comprimento: number, opcoes?: OpcoesExtrusao): Malha {
  const m = malhaVazia();
  if (!(comprimento > 0) || !Number.isFinite(comprimento)) return m;
  const aneis = aneisDoPerfil(perfil);
  const arredondar = opcoes?.arredondar ?? 0;
  const chanfrar = opcoes?.chanfrar ?? 0;
  let maxExt = comprimento;
  for (const anel of aneis) for (const [u, v] of anel) maxExt = Math.max(maxExt, Math.abs(u), Math.abs(v));
  for (const anel of aneis) for (const [u, v] of anel) maxExt = Math.max(maxExt, Math.abs(u) + Math.abs(v));
  const reduzir = opcoes?.reduzirPequenos !== false;
  const passosAresta = reduzir && maxExt <= LIMITE_PEQUENO_M && arredondar >= 0.0008 ? PASSOS_ARESTA_PEQUENA : PASSOS_ARESTA;
  if ((arredondar > 0 || chanfrar > 0) && faixasComArestas(m, aneis, comprimento, arredondar, chanfrar, passosAresta, perfil.furosArredondados === true)) {
    return m;
  }
  const m2 = malhaVazia();
  for (const anel of aneis) faixasLaterais(m2, anel, [0, comprimento], false, mapaExtrusao);
  // Perfis das formas novas têm lados retos amostrados e furos alinhados: tampa sem emendas em T.
  const fechar = perfil.furosArredondados === true ? tampaFechada : tampa;
  fechar(m2, aneis, (u, v) => [u, v, 0], [0, 0, -1]);
  fechar(m2, aneis, (u, v) => [u, v, comprimento], [0, 0, 1]);
  return m2;
}
