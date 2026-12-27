/**
 * Conferência numérica do móvel: peça solta, peça atravessando outra, apoio pequeno para o tamanho, medida total
 * diferente da pedida, triângulos demais e material inexistente. Cada aviso diz como corrigir.
 */

import { definicaoMaterialUnico, type Familia, type Material } from '@hestia/model';
import { medidaDoMovel } from './encaixe.ts';
import type { Vec } from './formas.ts';
import { solidosDe, uniao, type Solido } from './geometria.ts';
import { areaDe, dentro, distancia, malhaMm, perto, subdividir, type MalhaMm, type Tri } from './malha.ts';

export type TipoAviso = 'solta' | 'atravessa' | 'apoio' | 'medida' | 'triangulos' | 'material' | 'erro';
export interface Aviso {
  tipo: TipoAviso;
  partes: string[];
  mensagem: string;
}

export interface OpcoesConferir {
  toleranciaMm?: number;
  /** Pares de ids que se cruzam de propósito (solda, encaixe). */
  intencionais?: readonly (readonly string[])[];
  maxTriangulos?: number;
  materiaisProjeto?: Readonly<Record<string, Material>>;
  /** Devolve também cada par ligado, com a penetração (mm) ou, se não entra, a folga. */
  medirLigacoes?: boolean;
}

export interface Ligacao {
  a: string;
  b: string;
  penetracaoMm: number;
  folgaMm: number;
}

interface Parte {
  s: Solido;
  m: MalhaMm;
  nome: string;
  /** Peça da caixaria: o gerador já cuida das folgas (corrediça, dobradiça), então não se acusa como solta. */
  caixaria: boolean;
}

const SAIDA_MINIMA = 4;

const macio = (s: Solido): boolean => s.material !== null && definicaoMaterialUnico(s.material)?.categoria === 'fabric';

const tocamCaixas = (p: Solido, q: Solido, folga: number): boolean => [0, 1, 2].every((d) => p.min[d]! <= q.max[d]! + folga && q.min[d]! <= p.max[d]! + folga);

/** Pontos da superfície de `a` que encostam ou entram em `b`. */
function contato(a: Parte, b: Parte, tol: number): Vec[] {
  const pontos: Vec[] = [];
  const fora = (t: Tri): boolean => [0, 1, 2].some((d) => Math.min(t.a[d]!, t.b[d]!, t.c[d]!) > b.s.max[d]! + tol || Math.max(t.a[d]!, t.b[d]!, t.c[d]!) < b.s.min[d]! - tol);
  const h = Math.max(6, Math.max(...[0, 1, 2].map((d) => Math.min(a.s.max[d]!, b.s.max[d]!) - Math.max(a.s.min[d]!, b.s.min[d]!))) / 60);
  for (const tri of a.m.tris) {
    subdividir(tri, h, (t) => {
      const centro = [0, 1, 2].map((d) => (t.a[d]! + t.b[d]! + t.c[d]!) / 3) as Vec;
      for (const p of [centro, t.a, t.b, t.c]) {
        if (perto(b.m, p, tol) || dentro(b.m, p)) pontos.push(p);
      }
    }, fora);
  }
  return pontos;
}

/** Quanto um entra no outro (maior profundidade dos pontos de dentro); sem entrar, a menor folga. */
function medir(a: Parte, b: Parte, pontosA: Vec[], pontosB: Vec[]): Ligacao {
  let penetracao = 0;
  let folga = 64;
  for (const [pontos, outro] of [[pontosA, b], [pontosB, a]] as const) {
    const passo = Math.max(1, Math.floor(pontos.length / 600));
    for (let k = 0; k < pontos.length; k += passo) {
      const d = distancia(outro.m, pontos[k]!);
      if (dentro(outro.m, pontos[k]!)) penetracao = Math.max(penetracao, d);
      else folga = Math.min(folga, d);
    }
  }
  const um = (n: number): number => Math.round(n * 10) / 10;
  return { a: a.nome, b: b.nome, penetracaoMm: um(penetracao), folgaMm: penetracao > 0.05 ? 0 : um(folga) };
}

/** `b` corta `a` em dois: o que sobra de `a` fora de `b` fica em pedaços separados (atravessou, não só encaixou). */
function atravessa(a: Parte, b: Parte): boolean {
  const espessura = Math.min(...[0, 1, 2].map((d) => b.s.max[d]! - b.s.min[d]!));
  const area = a.m.tris.reduce((s, t) => s + areaDe(t), 0);
  const h = Math.max(2.5, Math.min(10, espessura / 2), Math.sqrt(area / 12000));
  const ids = new Map<string, number>();
  const pai: number[] = [];
  const raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i]!)));
  const vertice = (p: Vec): number => {
    const k = `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)},${Math.round(p[2] * 20)}`;
    let i = ids.get(k);
    if (i === undefined) {
      ids.set(k, (i = pai.length));
      pai.push(i);
    }
    return i;
  };
  const sobras: { v: number; area: number }[] = [];
  const pontos: { v: number; p: Vec }[] = [];
  let cortados = 0;
  for (const tri of a.m.tris) {
    subdividir(tri, h, (t) => {
      const centro = [0, 1, 2].map((d) => (t.a[d]! + t.b[d]! + t.c[d]!) / 3) as Vec;
      if (dentro(b.m, centro) && !perto(b.m, centro, 0.3)) {
        cortados++;
        return;
      }
      const [i, j, k] = [vertice(t.a), vertice(t.b), vertice(t.c)];
      pai[raiz(j)] = raiz(i);
      pai[raiz(k)] = raiz(i);
      sobras.push({ v: i, area: areaDe(t) });
      pontos.push({ v: i, p: t.a }, { v: j, p: t.b }, { v: k, p: t.c });
    });
  }
  if (cortados === 0) return false;
  const grupos = new Map<number, number>();
  for (const s of sobras) grupos.set(raiz(s.v), (grupos.get(raiz(s.v)) ?? 0) + s.area);
  // Só conta o pedaço que avança de verdade para fora de `b`: afundar alguns milímetros (estofado) não é atravessar.
  return [...grupos.entries()].filter(([g, tamanho]) => tamanho > Math.max(15, area * 0.004) && pontos.some((p) => raiz(p.v) === g && !perto(b.m, p.p, SAIDA_MINIMA))).length >= 2;
}

export function conferir(f: Familia, opcoes: OpcoesConferir = {}): { avisos: Aviso[]; triangulos: number; ligacoes?: Ligacao[] } {
  const ligacoes: Ligacao[] = [];
  const tol = opcoes.toleranciaMm ?? 1.5;
  const { solidos, triangulos, erros } = solidosDe(f);
  const avisos: Aviso[] = erros.map((e) => ({ tipo: 'erro', partes: [], mensagem: e }));
  const contagem = new Map<string, number>();
  const partes: Parte[] = solidos.map((s) => {
    const n = (contagem.get(s.id) ?? 0) + 1;
    contagem.set(s.id, n);
    return { s, m: malhaMm(s), nome: n === 1 ? s.id : `${s.id}#${n}`, caixaria: s.id.startsWith('cx_') };
  });

  const pai = partes.map((_, i) => i);
  const raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i]!)));
  const apoios: Vec[][] = partes.map(() => []);
  const livres = new Set((opcoes.intencionais ?? []).map((p) => [...p].sort().join('|')));
  for (let i = 0; i < partes.length; i++) {
    for (let j = i + 1; j < partes.length; j++) {
      const [a, b] = [partes[i]!, partes[j]!];
      if (!tocamCaixas(a.s, b.s, tol)) continue;
      if (a.caixaria && b.caixaria && !opcoes.medirLigacoes) {
        pai[raiz(j)] = raiz(i);
        continue;
      }
      let pontos = contato(a, b, tol);
      if (pontos.length === 0) pontos = contato(b, a, tol);
      if (pontos.length === 0) continue;
      pai[raiz(j)] = raiz(i);
      if (opcoes.medirLigacoes) ligacoes.push(medir(a, b, contato(a, b, tol), contato(b, a, tol)));
      for (const p of pontos) {
        apoios[i]!.push(p);
        apoios[j]!.push(p);
      }
      // Tecido contra tecido cede: almofadas e assentos se apertam sem que isso seja erro de montagem.
      if (a.caixaria || b.caixaria || (macio(a.s) && macio(b.s)) || livres.has([a.s.id, b.s.id].sort().join('|'))) continue;
      for (const [x, y] of [[a, b], [b, a]] as const) {
        if (!atravessa(x, y)) continue;
        avisos.push({ tipo: 'atravessa', partes: [x.nome, y.nome], mensagem: `"${x.nome}" atravessa "${y.nome}". Encurte ou mova uma delas para terminar na face da outra; se o cruzamento é proposital (solda, encaixe), repita com "intencionais": [["${x.s.id}","${y.s.id}"]].` });
        break;
      }
    }
  }

  // Peça solta: fora do maior conjunto ligado.
  const volume = (p: Parte): number => [0, 1, 2].reduce((v, d) => v * Math.max(1, p.s.max[d]! - p.s.min[d]!), 1);
  const grupos = new Map<number, number>();
  partes.forEach((p, i) => grupos.set(raiz(i), (grupos.get(raiz(i)) ?? 0) + volume(p)));
  const principal = [...grupos.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  const soltas = partes.filter((p, i) => !p.caixaria && raiz(i) !== principal).map((p) => p.nome);
  if (soltas.length > 0) {
    avisos.push({ tipo: 'solta', partes: soltas, mensagem: `peça solta (não encosta no restante): ${soltas.slice(0, 12).join(', ')}. Use "encaixe" ou criador.superficie para encostar, ou acrescente a fixação.` });
  }

  // Apoio pequeno: peça grande em duas direções cujos contatos cobrem só um canto ou uma faixa dela.
  partes.forEach((p, i) => {
    const lados = [0, 1, 2].map((d) => p.s.max[d]! - p.s.min[d]!);
    if (p.caixaria || [...lados].sort((x, y) => y - x)[1]! < 200 || apoios[i]!.length === 0) return;
    const fracoes = [0, 1, 2].map((d) => {
      let min = Infinity;
      let max = -Infinity;
      for (const q of apoios[i]!) {
        min = Math.min(min, q[d]!);
        max = Math.max(max, q[d]!);
      }
      return lados[d]! > 0 ? Math.min(1, (max - min) / lados[d]!) : 0;
    }).sort((x, y) => y - x);
    const cobertura = fracoes[0]! * fracoes[1]!;
    if (cobertura < 0.15) {
      avisos.push({ tipo: 'apoio', partes: [p.nome], mensagem: `"${p.nome}" se apoia em uma área pequena para o tamanho (${Math.round(cobertura * 100)}% da peça). Espalhe fixações afastadas que encostem nela (use criador.superficie para achar a altura).` });
    }
  });

  // Portas, frentes de gaveta e puxadores sobrepostos ficam à frente da medida da caixa: não contam na medida pedida.
  const caixa = uniao(solidos.filter((s) => !/^cx_(porta|pux|gav_frente)_/.test(s.id)));
  if (caixa) {
    (['largura', 'profundidade', 'altura'] as const).forEach((nome, d) => {
      const pedido = medidaDoMovel(f, (['L', 'P', 'A'] as const)[d]!);
      const real = caixa.max[d]! - caixa.min[d]!;
      if (pedido > 0 && Math.abs(real - pedido) > Math.max(10, pedido * 0.015)) {
        avisos.push({ tipo: 'medida', partes: [], mensagem: `${nome} do conjunto é ${Math.round(real)} mm, mas o móvel pede ${Math.round(pedido)} mm. Ajuste as peças ou use criador.medidas.` });
      }
    });
  }
  const limite = opcoes.maxTriangulos ?? 200000;
  if (triangulos > limite) avisos.push({ tipo: 'triangulos', partes: [], mensagem: `${triangulos} triângulos (limite ${limite}): reduza "segmentos", "passos" ou "subdivisao".` });
  // Chapas da caixaria (ex.: a padrão de cada parâmetro) valem como material, mesmo fora da biblioteca única.
  const chapas = new Set(f.parametros.filter((x) => x.tipo === 'chapa' || x.tipo === 'material').flatMap((x) => [String(x.padrao), ...(x.opcoes ?? []).map((o) => String(o.valor))]));
  for (const p of partes) {
    const id = p.s.material;
    if (id !== null && !chapas.has(id) && !f.parametros.some((x) => x.id === id) && !opcoes.materiaisProjeto?.[id] && !definicaoMaterialUnico(id)) {
      avisos.push({ tipo: 'material', partes: [p.nome], mensagem: `material inexistente "${id}" em "${p.nome}": consulte material.listar e troque com criador.material.` });
    }
  }
  return { avisos, triangulos, ...(opcoes.medirLigacoes ? { ligacoes } : {}) };
}
