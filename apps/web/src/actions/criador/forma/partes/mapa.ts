/**
 * Mapa de partes de uma referência: cada parte é uma região fechada com nome, marcada com poucos pontos e presa à borda
 * da foto. Vizinhas dividem a MESMA linha (sem fresta nem sobreposição): a marcada antes é dona dela. Guarda as marcas,
 * não o resultado: corrigir uma parte refaz o mapa sem remarcar as outras. Fica só na memória do app.
 */

import { ActionError } from '@hestia/action-api';
import { tracar } from '../contorno.ts';
import { acharQuinas, alisar, comprimento, reamostrar } from '../curva.ts';
import type { V2 } from '../linear.ts';
import { bordaDe, type Referencia } from '../sessao.ts';

export interface Marcacao {
  nome: string;
  /** [u, v] ou [u, v, 1] para quina. */
  pontos: number[][];
  /** Corpos do móvel que são esta parte ("id" ou "prefixo*"). */
  corpos: string[];
  faixa?: number;
  livre?: boolean;
  /** Roda, pé ou quina de posição certa: ajuda a acertar a câmera. */
  firme?: boolean;
  /** Parte escondida em parte (atrás de outra coisa, na beirada da foto): o tamanho dela não se cobra. */
  cortada?: boolean;
}

export interface Mapa {
  contorno: Marcacao;
  partes: Map<string, Marcacao>;
  /** Ano, mercado e acabamento do objeto desta foto. */
  versao?: string;
  /** Partes que nesta foto são de outra versão: não contam nela. */
  divergem?: string[];
}

export interface Regiao {
  marca: Marcacao;
  linha: V2[];
  /** Fração do traçado que caiu sobre borda da foto. */
  apoio: number;
}

const PASSO = 2;

function tracado(ref: Referencia, m: Marcacao): Regiao {
  const { largura, altura } = ref.raster;
  for (const p of m.pontos) {
    if (!(p[0]! >= -2 && p[1]! >= -2 && p[0]! <= largura + 2 && p[1]! <= altura + 2)) throw new ActionError('invalid_params', `parte "${m.nome}": o ponto [${p[0]}, ${p[1]}] está fora da imagem de ${largura}×${altura} px`);
  }
  const marcados = m.pontos.map((p): V2 => [Math.max(0, Math.min(largura - 1, p[0]!)), Math.max(0, Math.min(altura - 1, p[1]!))]);
  const quinas = new Set(m.pontos.flatMap((p, i) => (p[2] === 1 ? [i] : [])));
  // Faixa estreita: numa parte, a borda vizinha está perto e não pode puxar o traçado.
  const t = tracar(bordaDe(ref), marcados, { faixa: m.faixa ?? Math.max(5, largura * 0.005), fechado: true, livre: m.livre === true, quinas });
  const n = Math.max(12, Math.min(1500, Math.round(comprimento(t.pontos, true) / PASSO)));
  // Alisa o serrilhado do traçado; as quinas marcadas e as que a foto tem ficam.
  const denso = reamostrar(t.pontos, n, true);
  const marcadas = [...quinas].map((i) => maisPerto(denso, t.pontos[t.marcas[i]!]!));
  const achadas = acharQuinas(alisar(denso, 2, new Set(marcadas), true), 6, 50, true).filter((i) => marcadas.every((j) => Math.abs(i - j) > 14));
  const linha = alisar(denso, 3.5, new Set([...marcadas, ...achadas]), true) as V2[];
  return { marca: m, linha, apoio: m.livre ? 1 : t.apoio };
}

const maisPerto = (linha: readonly number[][], q: V2): number => linha.reduce((m, p, i) => (Math.hypot(p[0]! - q[0], p[1]! - q[1]) < Math.hypot(linha[m]![0]! - q[0], linha[m]![1]! - q[1]) ? i : m), 0);

/** Os trechos de `linha` que passam junto de uma linha já traçada vão para cima dela. */
function colar(linha: readonly V2[], donas: readonly (readonly V2[])[], perto: number): V2[] {
  return linha.map((p) => {
    let [melhor, d] = [p, perto];
    for (const dona of donas) {
      for (let i = 0; i < dona.length; i++) {
        const a = dona[i]!;
        const b = dona[(i + 1) % dona.length]!;
        const [vx, vy] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (vx * vx + vy * vy || 1)));
        const q: V2 = [a[0] + vx * t, a[1] + vy * t];
        const e = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (e < d) [melhor, d] = [q, e];
      }
    }
    return melhor;
  });
}

export function regioes(ref: Referencia, mapa: Mapa): { contorno: Regiao; partes: Regiao[] } {
  const contorno = tracado(ref, { ...mapa.contorno, faixa: mapa.contorno.faixa ?? Math.max(8, ref.raster.largura * 0.009) });
  const perto = Math.max(6, ref.raster.largura * 0.008);
  const partes: Regiao[] = [];
  for (const m of mapa.partes.values()) {
    const r = tracado(ref, m);
    r.linha = colar(r.linha, [contorno.linha, ...partes.map((p) => p.linha)], perto);
    partes.push(r);
  }
  return { contorno, partes };
}

/** Pixels de dentro do polígono, numa grade `largura`×`altura` (linha a linha, regra par-ímpar). */
export function preencher(linha: readonly V2[], largura: number, altura: number): Uint8Array {
  const m = new Uint8Array(largura * altura);
  for (let y = 0; y < altura; y++) {
    const xs: number[] = [];
    for (let i = 0; i < linha.length; i++) {
      const a = linha[i]!;
      const b = linha[(i + 1) % linha.length]!;
      if (a[1] > y !== b[1] > y) xs.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) m.fill(1, y * largura + Math.max(0, Math.ceil(xs[k]!)), y * largura + Math.max(0, Math.min(largura, Math.floor(xs[k + 1]!) + 1)));
  }
  return m;
}

export function contar(m: Uint8Array): number {
  let n = 0;
  for (let k = 0; k < m.length; k++) n += m[k]!;
  return n;
}

/** Área de cada parte sem as partes que estão dentro dela (a lanterna não é área da tampa). */
export function semAsDeDentro(mascaras: readonly Uint8Array[]): Uint8Array[] {
  const areas = mascaras.map(contar);
  return mascaras.map((m, i) => {
    const r = m.slice();
    mascaras.forEach((outra, j) => {
      if (i === j || areas[j]! >= areas[i]!) return;
      let comum = 0;
      for (let k = 0; k < m.length; k++) comum += m[k]! & outra[k]!;
      if (comum > areas[j]! * 0.85) for (let k = 0; k < m.length; k++) if (outra[k]) r[k] = 0;
    });
    return r;
  });
}

export interface Aviso {
  parte?: string;
  aviso: string;
}

/** Avisos objetivos, para quem marcou conferir antes de ajustar o modelo. */
export function avisosDe(contorno: Regiao, partes: readonly Regiao[], largura: number, altura: number): Aviso[] {
  const f = Math.min(1, 500 / largura);
  const [w, h] = [Math.round(largura * f), Math.round(altura * f)];
  const cheia = (l: V2[]): Uint8Array => preencher(l.map(([x, y]) => [x * f, y * f] as V2), w, h);
  const todo = cheia(contorno.linha);
  const mascaras = partes.map((p) => cheia(p.linha));
  const areas = mascaras.map(contar);
  const avisos: Aviso[] = [];
  partes.forEach((p, i) => {
    const nome = p.marca.nome;
    if (p.apoio < 0.5) avisos.push({ parte: nome, aviso: `sem borda clara: só ${Math.round(p.apoio * 100)}% do traçado caiu sobre uma borda da foto; marque mais pontos ou confira na imagem` });
    let fora = 0;
    for (let k = 0; k < todo.length; k++) fora += mascaras[i]![k]! & (1 - todo[k]!);
    if (fora > areas[i]! * 0.12) avisos.push({ parte: nome, aviso: `${Math.round((fora / areas[i]!) * 100)}% fica fora do contorno do objeto` });
    for (let j = i + 1; j < partes.length; j++) {
      let comum = 0;
      for (let k = 0; k < todo.length; k++) comum += mascaras[i]![k]! & mascaras[j]![k]!;
      const menor = Math.min(areas[i]!, areas[j]!) || 1;
      if (comum > menor * 0.08 && comum < menor * 0.85) avisos.push({ parte: nome, aviso: `cruza com "${partes[j]!.marca.nome}" em ${Math.round((comum / menor) * 100)}% da menor: uma das duas passou do limite` });
    }
  });

  const sobra = todo.map((v, k) => (v && !mascaras.some((m) => m[k]) ? 1 : 0));
  const total = contar(todo) || 1;
  if (contar(sobra) > total * 0.1) {
    let maior: number[] = [];
    const visto = new Uint8Array(sobra.length);
    for (let s = 0; s < sobra.length; s++) {
      if (!sobra[s] || visto[s]) continue;
      const fila = [s];
      visto[s] = 1;
      for (let n = 0; n < fila.length; n++) {
        const k = fila[n]!;
        for (const v of [k - 1, k + 1, k - w, k + w]) {
          if (v >= 0 && v < sobra.length && sobra[v] && !visto[v]) {
            visto[v] = 1;
            fila.push(v);
          }
        }
      }
      if (fila.length > maior.length) maior = fila;
    }
    const meio = maior.reduce<V2>((s, k) => [s[0] + (k % w), s[1] + Math.floor(k / w)], [0, 0]).map((v) => Math.round(v / maior.length / f));
    avisos.push({ aviso: `${Math.round((contar(sobra) / total) * 100)}% do contorno não tem nome (maior pedaço em torno de [${meio.join(', ')}]). É aceitável se for o corpo liso do objeto (lataria, casco, estrutura); crie parte só para o que tem borda própria na foto e proporção a conferir` });
  }
  return avisos;
}
