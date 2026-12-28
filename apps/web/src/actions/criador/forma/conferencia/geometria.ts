/**
 * Defeitos que se veem só pela geometria: bico, dente no eixo, base em ponta, friso solto, frisos que se cruzam,
 * corpo flutuando e material que sai escuro. Nenhum limite depende de um objeto em particular.
 */

import { menos, escalar, type V3 } from '../linear.ts';
import { caixaDe, type CorpoVisto, type Defeito } from './tipos.ts';

const COLUNAS = 96;

/** Silhueta numa vista reta: maior e menor `v` de cada coluna `u` (dos triângulos inteiros, não só dos vértices). */
export function perfil(c: CorpoVisto, eu: 0 | 1, ev: 0 | 2, faixaY?: readonly [number, number]): { u0: number; passo: number; alto: number[]; baixo: number[] } {
  const { min, max } = caixaDe(c.malha.p);
  const u0 = min[eu]!;
  const passo = Math.max(1e-6, (max[eu]! - u0) / COLUNAS);
  const alto = new Array<number>(COLUNAS).fill(-Infinity);
  const baixo = new Array<number>(COLUNAS).fill(Infinity);
  for (const f of c.malha.t) {
    const v = f.map((i) => c.malha.p[i]!);
    for (let k = 0; k < 3; k++) {
      const [a, b] = [v[k]!, v[(k + 1) % 3]!];
      if (faixaY && (Math.min(a[1], b[1]) < faixaY[0] || Math.max(a[1], b[1]) > faixaY[1])) continue;
      const [i0, i1] = [Math.ceil((Math.min(a[eu]!, b[eu]!) - u0) / passo - 0.5), Math.floor((Math.max(a[eu]!, b[eu]!) - u0) / passo - 0.5)];
      for (let i = Math.max(0, i0); i <= Math.min(COLUNAS - 1, i1); i++) {
        const t = (u0 + (i + 0.5) * passo - a[eu]!) / (b[eu]! - a[eu]! || 1);
        const z = a[ev]! + (b[ev]! - a[ev]!) * Math.max(0, Math.min(1, t));
        alto[i] = Math.max(alto[i]!, z);
        baixo[i] = Math.min(baixo[i]!, z);
      }
    }
  }
  return { u0, passo, alto, baixo };
}

const NOMES = { frente: ['x', 'topo visto de frente'], lado: ['y', 'topo visto de lado'] } as const;

/** Bico: num máximo do contorno de cima, a linha sobe e desce em rampa, sem patamar nem arco. */
function bicos(c: CorpoVisto): Defeito[] {
  const saida: Defeito[] = [];
  const { min, max } = caixaDe(c.malha.p);
  const fundo = max[1] - min[1];
  // De frente olha também só a ponta da frente e a do fundo: a parte mais alta do meio esconde um bico ali.
  const vistas = [['frente', 0, undefined], ['lado', 1, undefined], ['frente', 0, [min[1], min[1] + fundo * 0.12]], ['frente', 0, [max[1] - fundo * 0.12, max[1]]]] as const;
  for (const [vista, eu, faixa] of vistas) {
    if (saida.some((d) => d.onde.startsWith(NOMES[vista][1]))) continue;
    const p = perfil(c, eu, 2, faixa);
    const escala = Math.max(max[eu]! - min[eu]!, max[2] - min[2]);
    const janela = 4;
    let pior = { giro: 0, i: -1 };
    for (let i = janela + 2; i < COLUNAS - janela - 2; i++) {
      const z = p.alto[i]!;
      if (!p.alto.slice(i - janela, i + janela + 1).every(Number.isFinite)) continue;
      if (z < Math.max(...p.alto.slice(i - janela, i + janela + 1)) - 1e-6) continue;
      const inclinacao = (a: number, b: number): number => Math.atan2(p.alto[b]! - p.alto[a]!, (b - a) * p.passo);
      const giro = ((inclinacao(i - janela, i) - inclinacao(i, i + janela)) * 180) / Math.PI;
      // Um arco reparte o giro; o bico o concentra: a meia janela gira quase tanto quanto a inteira.
      const perto = ((inclinacao(i - 2, i) - inclinacao(i, i + 2)) * 180) / Math.PI;
      if (giro > pior.giro && perto > giro * 0.75 && (z - Math.min(p.alto[i - janela]!, p.alto[i + janela]!)) / escala > 0.008) pior = { giro, i };
    }
    if (pior.giro > 28) {
      saida.push({
        tipo: 'bico',
        gravidade: Math.min(1, 0.4 + pior.giro / 120),
        corpo: c.id,
        onde: `${NOMES[vista][1]}, em ${NOMES[vista][0]} = ${Math.round(p.u0 + (pior.i + 0.5) * p.passo)} mm`,
        medida: `quina de ${Math.round(pior.giro)}° num topo`,
        sugestao: 'arredonde a seção ou o contorno ali ("suave": true; no eixo de simetria a tangente tem de ser horizontal)',
      });
    }
  }
  return saida;
}

/** Dente: o topo de um corpo simétrico afunda só um pouco, e só no meio. Afundamento grande é forma (assento entre braços). */
function dente(c: CorpoVisto): Defeito[] {
  const p = perfil(c, 0, 2);
  const { min, max } = caixaDe(c.malha.p);
  const altura = max[2] - min[2];
  const meio = COLUNAS / 2;
  const noMeio = Math.min(p.alto[meio - 1]!, p.alto[meio]!);
  const lado = (de: number, ate: number): number => Math.max(...p.alto.slice(de, ate));
  const sobe = Math.min(lado(meio - 24, meio - 2), lado(meio + 2, meio + 24)) - noMeio;
  if (!(sobe > Math.max(4, altura * 0.01) && sobe < altura * 0.18)) return [];
  return [
    {
      tipo: 'dente no eixo',
      gravidade: Math.min(1, 0.5 + (sobe / altura) * 4),
      corpo: c.id,
      onde: `topo, no meio (x = ${Math.round((min[0] + max[0]) / 2)} mm)`,
      medida: `${Math.round(sobe)} mm de afundamento entre dois picos`,
      sugestao: 'o contorno da seção deve ser espelhado no próprio meio e subir sem parar até o eixo',
    },
  ];
}

/** Base em ponta: perto do chão o corpo quase não tem largura. */
function ponta(c: CorpoVisto): Defeito[] {
  const { min, max } = caixaDe(c.malha.p);
  const [largura, altura] = [max[0] - min[0], max[2] - min[2]];
  const z = min[2] + altura * 0.07;
  const xs = c.malha.t.flatMap((f) =>
    [0, 1, 2].flatMap((k) => {
      const [a, b] = [c.malha.p[f[k]!]!, c.malha.p[f[(k + 1) % 3]!]!];
      return a[2] > z !== b[2] > z ? [a[0] + ((b[0] - a[0]) * (z - a[2])) / (b[2] - a[2])] : [];
    }),
  );
  if (xs.length < 2) return [];
  const resto = (Math.max(...xs) - Math.min(...xs)) / largura;
  if (resto >= 0.42 || altura < largura * 0.8) return [];
  return [
    {
      tipo: 'base em ponta',
      gravidade: 0.75 - resto,
      corpo: c.id,
      onde: 'parte de baixo',
      medida: `a 7% da altura a largura é ${Math.round(resto * 100)}% da máxima`,
      sugestao: 'alargue a base da seção (ou da meia largura) para assentar',
    },
  ];
}

/** Distância de um ponto a um triângulo (mm). */
function distancia(p: V3, a: V3, b: V3, c: V3): number {
  const [ab, ac, ap] = [menos(b, a), menos(c, a), menos(p, a)];
  const [d1, d2, d3, d4, d5] = [escalar(ab, ab), escalar(ab, ac), escalar(ac, ac), escalar(ap, ab), escalar(ap, ac)];
  const den = d1 * d3 - d2 * d2 || 1;
  const v = (d3 * d4 - d2 * d5) / den;
  const w = (d1 * d5 - d2 * d4) / den;
  if (v < 0 || w < 0 || v + w > 1) {
    const aresta = (x: V3, y: V3): number => {
      const xy = menos(y, x);
      const t = Math.max(0, Math.min(1, escalar(menos(p, x), xy) / (escalar(xy, xy) || 1)));
      return Math.hypot(...menos(p, [x[0] + xy[0] * t, x[1] + xy[1] * t, x[2] + xy[2] * t]));
    };
    return Math.min(aresta(a, b), aresta(b, c), aresta(c, a));
  }
  return Math.hypot(...menos(p, [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]));
}

/** O ponto do trecho pq mais perto do trecho rs, e a que distância fica dele. */
function maisPerto(p: V3, q: V3, r: V3, s: V3): [V3, number] {
  const [u, v, w] = [menos(q, p), menos(s, r), menos(p, r)];
  const [a, b, c, d, e] = [escalar(u, u), escalar(u, v), escalar(v, v), escalar(u, w), escalar(v, w)];
  const entre = (x: number): number => Math.max(0, Math.min(1, x));
  let t = entre((b * e - c * d) / (a * c - b * b || 1));
  const k = entre((b * t + e) / (c || 1));
  t = entre((b * k - d) / (a || 1));
  const ponto: V3 = [p[0] + u[0] * t, p[1] + u[1] * t, p[2] + u[2] * t];
  return [ponto, Math.hypot(...[0, 1, 2].map((i) => ponto[i]! - r[i]! - v[i]! * k))];
}

/** Triângulos repartidos em células, para achar o mais perto sem varrer a malha toda. `teto` devolvido = nada até ali. */
function repartir(malhas: readonly CorpoVisto['malha'][]): (p: V3, teto: number) => number {
  const LADO = 80;
  const celulas = new Map<number, [V3, V3, V3][]>();
  const chave = (x: number, y: number, z: number): number => (x + 512) * 1_048_576 + (y + 512) * 1024 + (z + 512);
  for (const m of malhas) {
    for (const f of m.t) {
      const v = f.map((i) => m.p[i]!) as [V3, V3, V3];
      const [de, ate] = [0, 1].map((lado) => [0, 1, 2].map((d) => Math.floor((lado ? Math.max : Math.min)(v[0][d]!, v[1][d]!, v[2][d]!) / LADO))) as [number[], number[]];
      for (let x = de[0]!; x <= ate[0]!; x++) {
        for (let y = de[1]!; y <= ate[1]!; y++) {
          for (let z = de[2]!; z <= ate[2]!; z++) {
            const k = chave(x, y, z);
            const lista = celulas.get(k);
            if (lista) lista.push(v);
            else celulas.set(k, [v]);
          }
        }
      }
    }
  }
  return (p, teto) => {
    let melhor = teto;
    const c = p.map((v) => Math.floor(v / LADO));
    // Anel por anel, até o anel seguinte já não poder ter nada mais perto.
    for (let r = 0; r === 0 || (r - 1) * LADO < melhor; r++) {
      for (let x = -r; x <= r; x++) {
        for (let y = -r; y <= r; y++) {
          for (let z = -r; z <= r; z++) {
            if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== r) continue;
            for (const v of celulas.get(chave(c[0]! + x, c[1]! + y, c[2]! + z)) ?? []) melhor = Math.min(melhor, distancia(p, v[0], v[1], v[2]));
          }
        }
      }
    }
    return melhor;
  };
}

function frisos(corpos: readonly CorpoVisto[]): Defeito[] {
  const saida: Defeito[] = [];
  const solidos = corpos.filter((c) => !c.friso);
  const linhas = corpos.filter((c) => c.friso);
  const perto = linhas.length ? repartir(solidos.map((c) => c.malha)) : null;
  for (const c of linhas) {
    const { pontos, diametro } = c.friso!;
    const limite = diametro + 6;
    const longe = pontos.filter((p) => perto!(p, limite + 1) > limite);
    if (longe.length > Math.max(1, pontos.length * 0.08)) {
      saida.push({ tipo: 'friso solto', gravidade: 0.4 + longe.length / pontos.length / 2, corpo: c.id, onde: `junto de ${longe[0]!.map(Math.round).join(', ')}`, medida: `${longe.length} de ${pontos.length} pontos fora de qualquer corpo`, sugestao: 'assente o friso no corpo (contorno sobre ele, "face" ou "moldura")' });
    }
  }
  // Dois frisos que se atravessam em ângulo: molduras de vãos diferentes cruzadas.
  for (let i = 0; i < linhas.length; i++) {
    for (let j = i + 1; j < linhas.length; j++) {
      const [a, b] = [linhas[i]!.friso!, linhas[j]!.friso!];
      const trechos = (l: NonNullable<CorpoVisto['friso']>): [V3, V3][] => l.pontos.slice(l.fechado ? 0 : 1).map((q, k) => [l.pontos[l.fechado ? (k - 1 + l.pontos.length) % l.pontos.length : k]!, q]);
      // Um friso bem mais grosso passa por cima do outro (friso de proteção sobre a fresta): é assim de verdade.
      if (Math.max(a.diametro, b.diametro) >= 1.8 * Math.min(a.diametro, b.diametro)) continue;
      const raio = (a.diametro + b.diametro) / 2;
      // Linha aberta que termina na outra só a encontra.
      const pontas = [a, b].flatMap((l) => (l.fechado ? [] : [l.pontos[0]!, l.pontos[l.pontos.length - 1]!]));
      let onde: V3 | null = null;
      for (const [p, q] of trechos(a)) {
        for (const [r, s] of trechos(b)) {
          const [u, v] = [menos(q, p), menos(s, r)];
          const cos = Math.abs(escalar(u, v)) / (Math.hypot(...u) * Math.hypot(...v) || 1);
          if (cos > 0.82) continue;
          const [meio, afastados] = maisPerto(p, q, r, s);
          if (afastados < raio && !pontas.some((e) => Math.hypot(...menos(meio, e)) < 4 * raio)) onde = meio;
        }
      }
      if (onde) saida.push({ tipo: 'frisos cruzados', gravidade: Math.min(0.7, 0.3 + raio / 40), corpo: `${linhas[i]!.id} × ${linhas[j]!.id}`, onde: `em ${onde.map(Math.round).join(', ')}`, medida: 'os dois se atravessam', sugestao: 'use "moldura" no recorte (segue a borda já aparada) ou separe os contornos' });
    }
  }
  return saida;
}

function soltos(corpos: readonly CorpoVisto[]): Defeito[] {
  const caixas = corpos.map((c) => caixaDe(c.malha.p));
  return corpos.flatMap((c, i) => {
    const a = caixas[i]!;
    const vao = Math.min(Infinity, ...caixas.map((b, j) => (j === i ? Infinity : Math.hypot(...[0, 1, 2].map((d) => Math.max(0, b.min[d]! - a.max[d]!, a.min[d]! - b.max[d]!))))));
    if (corpos.length < 2 || vao <= 4 || a.min[2] <= 4) return [];
    return [{ tipo: 'corpo flutuando', gravidade: 0.8, corpo: c.id, onde: `base em z = ${Math.round(a.min[2])} mm`, medida: `${Math.round(vao)} mm do corpo mais perto`, sugestao: 'encoste ou una a peça ao móvel' }];
  });
}

/**
 * Corpo que fica no plano médio do móvel tem de ser igual dos dois lados dele: cada ponto espelhado cai na superfície.
 * Peça fora do meio (braço, farol) faz par com outra e não se mede aqui.
 */
function assimetria(c: CorpoVisto, meio: number, largura: number): Defeito[] {
  const { min, max } = caixaDe(c.malha.p);
  if (min[0] > meio - largura * 0.05 || max[0] < meio + largura * 0.05 || Math.abs((min[0] + max[0]) / 2 - meio) > largura * 0.15) return [];
  const passo = Math.max(1, Math.floor(c.malha.p.length / 160));
  const amostra = c.malha.p.filter((_, i) => i % passo === 0);
  const limite = Math.max(15, largura * 0.012);
  let [fora, pior, onde] = [0, 0, amostra[0]!];
  const perto = repartir([c.malha]);
  for (const p of amostra) {
    const d = perto([2 * meio - p[0], p[1], p[2]], limite * 12);
    if (d > limite) fora++;
    if (d > pior) [pior, onde] = [d, p];
  }
  if (fora < amostra.length * 0.06) return [];
  return [{ tipo: 'assimetria', gravidade: Math.min(0.9, 0.35 + pior / 300), corpo: c.id, onde: `em ${onde.map(Math.round).join(', ')}`, medida: `até ${Math.round(pior)} mm de diferença entre os dois lados (${Math.round((100 * fora) / amostra.length)}% dos pontos)`, sugestao: 'use "simetrico": true ou centre o contorno no plano médio' }];
}

/** Provas de um corpo só, guardadas pela forma dele: na volta seguinte só o que mudou é medido de novo. */
const guardadas = new Map<string, Defeito[]>();

function assinatura(c: CorpoVisto): string {
  let soma = 0;
  c.malha.p.forEach((p, i) => {
    soma = (soma * 31 + p[0] * 7 + p[1] * 11 + p[2] * 13 + i) % 1_000_000_007;
  });
  return `${c.id}|${c.forma}|${c.malha.p.length}|${c.malha.t.length}|${soma}`;
}

function lembrar(chave: string, medir: () => Defeito[]): Defeito[] {
  let d = guardadas.get(chave);
  if (!d) {
    if (guardadas.size > 2000) guardadas.clear();
    guardadas.set(chave, (d = medir()));
  }
  return d;
}

export function conferirGeometria(corpos: readonly CorpoVisto[]): Defeito[] {
  const principais = corpos.filter((c) => !c.friso);
  const volume = (c: CorpoVisto): number => caixaDe(c.malha.p).max.reduce((s, v, d) => s * Math.max(1, v - caixaDe(c.malha.p).min[d]!), 1);
  const maior = Math.max(1, ...principais.map(volume));
  const tudo = caixaDe(principais.flatMap((c) => Object.values(caixaDe(c.malha.p))));
  const [meio, largura] = [(tudo.min[0] + tudo.max[0]) / 2, tudo.max[0] - tudo.min[0]];
  return [
    // Peças pequenas (vidro, lente) têm borda de corte: as provas de forma valem para os volumes grandes.
    ...principais.filter((c) => c.forma === 'malha' && volume(c) > maior * 0.12).flatMap((c) => lembrar(`forma|${assinatura(c)}`, () => [...bicos(c), ...dente(c), ...ponta(c)])),
    ...frisos(corpos),
    ...principais.flatMap((c) => lembrar(`lado|${meio}|${largura}|${assinatura(c)}`, () => assimetria(c, meio, largura))),
    ...soltos(corpos),
  ];
}
