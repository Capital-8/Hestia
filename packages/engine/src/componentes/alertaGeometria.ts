import { triangulate } from '@hestia/geom';
import { direcaoParaMundo, paraMundo, pontosDoPlano } from './malhaGeometria.ts';
import type { PecaResolvida } from './pecas.ts';

/*
 * Alerta geométrico do editor de famílias (puro, sem interface): uma peça que sai do contorno do móvel ou que atravessa
 * outra peça aparece no painel e no 3D. Tudo em mm; caixas alinhadas aos eixos (x = largura, y = profundidade, z = altura).
 * A tolerância absorve arredondamento (1 mm). Os acabamentos que ficam para fora por projeto (porta, frente, tampo e
 * lateral de acabamento) recebem uma folga própria em `folga`, e não contam como erro se ficarem dentro dela.
 *
 * Peças com contorno (polígono/arredondado) ou inclinação não são conferidas pela caixa envolvente: o sólido real
 * (prisma extrudado, triangulado quando o contorno é côncavo) evita falsos avisos em pernas contínuas, assentos
 * recortados e travessas inclinadas. Peças retangulares sem inclinação continuam na conferência exata por caixa.
 */

export type Vetor3 = readonly [number, number, number];

/** Sólido convexo (mm) para a conferência de peças com forma: vértices, normais das faces e direções das arestas. */
export interface SolidoConvexo {
  vertices: readonly Vetor3[];
  normais: readonly Vetor3[];
  arestas: readonly Vetor3[];
}

export interface CaixaAlerta {
  id: string;
  nome: string;
  papel: string;
  /** Canto mínimo e máximo da caixa (mm). */
  min: Vetor3;
  max: Vetor3;
  /** Peça vazia (recorte, bloco de referência) não entra no alerta. */
  vazio: boolean;
  /** Quanto a peça pode sair do contorno sem ser erro (mm). Padrão: 0. */
  folga: number;
  /** Sólidos reais da peça (mm) quando há contorno ou inclinação; ausente = caixa alinhada aos eixos. */
  solidos?: readonly SolidoConvexo[];
  /** Peça esbelta (barra/perna): seção máxima (mm) e as duas pontas (4 cantos cada) no mundo, para o encaixe de ponta. */
  ponta?: { secao: number; pontas: readonly [readonly Vetor3[], readonly Vetor3[]] };
}

export interface ProblemaGeometria {
  tipo: 'fora_do_contorno' | 'atravessa';
  /** Ids das peças envolvidas (uma para "fora", duas para "atravessa"). */
  ids: string[];
  /** Quanto a peça passa do limite ou quanto as duas se sobrepõem, nos eixos de menor folga (mm). */
  mm: number;
}

export const TOLERANCIA_ALERTA_MM = 1;
/** Penetração máxima (mm) aceita como encaixe de ponta em peça esbelta (também limitada à metade da seção). */
export const TOLERANCIA_ENCAIXE_MM = 20;
/** Maior seção transversal (mm) de uma peça esbelta (travessa, perna, braço) para o encaixe de ponta. */
export const SECAO_MAXIMA_ENCAIXE_MM = 80;

/** Folga padrão de cada papel: porta e frente saem à frente, tampo e lateral de acabamento saem para os lados. */
export const FOLGA_PADRAO_POR_PAPEL: Readonly<Record<string, number>> = Object.freeze({
  porta: 40,
  frente_gaveta: 40,
  tampo: 20,
});
/** Folga das laterais de acabamento (tamponamentos), que são peças `painel` com id `cx_tamp_*`. */
export const FOLGA_ACABAMENTO_MM = 20;
/** Folga das ferragens com forma (E10): puxadores `cx_pux_*` e corrediças `cx_cor_*` saem à frente por natureza. */
export const FOLGA_FERRAGEM_MM = 60;

// ───────────────────────── geometria das peças com forma ─────────────────────────

const multiplicar = (a: Vetor3, k: number): Vetor3 => [a[0] * k, a[1] * k, a[2] * k];
const produtoVetorial = (a: Vetor3, b: Vetor3): Vetor3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const comprimento = (a: Vetor3): number => Math.hypot(a[0], a[1], a[2]);
const unitario = (a: Vetor3): Vetor3 | null => {
  const n = comprimento(a);
  return n > 1e-9 ? [a[0] / n, a[1] / n, a[2] / n] : null;
};
const ponto3 = (v: readonly number[]): Vetor3 => [v[0]!, v[1]!, v[2]!];

/** Sólido convexo de um prisma: polígono (u, v) em mm, extrudado de w = 0 a w = espessura. */
function prismaConvexo(
  eixo: PecaResolvida['eixo'],
  origem: Vetor3,
  inc: number,
  pontos: readonly number[],
  espessura: number,
): SolidoConvexo | null {
  const n = pontos.length / 2;
  if (n < 3 || !(espessura > 0)) return null;
  const vertices: Vetor3[] = [];
  for (let k = 0; k < n; k++) {
    const u = pontos[2 * k]!;
    const v = pontos[2 * k + 1]!;
    vertices.push(ponto3(paraMundo(eixo, origem, u, v, 0, inc)));
    vertices.push(ponto3(paraMundo(eixo, origem, u, v, espessura, inc)));
  }
  const w = unitario(ponto3(direcaoParaMundo(eixo, 0, 0, 1, inc)));
  if (w === null) return null;
  const normais: Vetor3[] = [w, multiplicar(w, -1)];
  const arestas: Vetor3[] = [w];
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    const du = pontos[2 * j]! - pontos[2 * k]!;
    const dv = pontos[2 * j + 1]! - pontos[2 * k + 1]!;
    if (Math.hypot(du, dv) <= 1e-9) continue;
    const normalLocal = unitario(ponto3(direcaoParaMundo(eixo, dv, -du, 0, inc)));
    if (normalLocal !== null) normais.push(normalLocal);
    const aresta = unitario(ponto3(direcaoParaMundo(eixo, du, dv, 0, inc)));
    if (aresta !== null) arestas.push(aresta);
  }
  return { vertices, normais, arestas };
}

/** Polígono em (u, v) orientado em sentido anti-horário; devolve novos pontos (mm). */
function orientarCCW(pontos: readonly number[]): number[] {
  let area = 0;
  const n = pontos.length / 2;
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    area += pontos[2 * k]! * pontos[2 * j + 1]! - pontos[2 * j]! * pontos[2 * k + 1]!;
  }
  if (area >= 0) return [...pontos];
  const saida: number[] = [];
  for (let k = n - 1; k >= 0; k--) saida.push(pontos[2 * k]!, pontos[2 * k + 1]!);
  return saida;
}

/** Verdadeiro quando o polígono anti-horário é convexo (admite vértices colineares). */
function ehConvexo(pontos: readonly number[]): boolean {
  const n = pontos.length / 2;
  for (let k = 0; k < n; k++) {
    const i = (k + n - 1) % n;
    const j = (k + 1) % n;
    const ax = pontos[2 * k]! - pontos[2 * i]!;
    const ay = pontos[2 * k + 1]! - pontos[2 * i + 1]!;
    const bx = pontos[2 * j]! - pontos[2 * k]!;
    const by = pontos[2 * j + 1]! - pontos[2 * k + 1]!;
    if (ax * by - ay * bx < -1e-7) return false;
  }
  return true;
}

/** Sólidos convexos reais de uma peça (contorno/inclinação): um prisma se convexo, triângulos se côncavo. */
function solidosDaPeca(p: PecaResolvida): SolidoConvexo[] {
  const origem: Vetor3 = [p.origem[0] * 1000, p.origem[1] * 1000, p.origem[2] * 1000];
  const inc = p.inclinacao ?? 0;
  const espessura = p.espessura * 1000;
  const pontos = orientarCCW(pontosDoPlano(p).map((x) => x * 1000));
  const solidos: SolidoConvexo[] = [];
  if (ehConvexo(pontos)) {
    const solido = prismaConvexo(p.eixo, origem, inc, pontos, espessura);
    if (solido !== null) solidos.push(solido);
    return solidos;
  }
  const anel = [];
  for (let k = 0; k + 1 < pontos.length; k += 2) anel.push({ x: pontos[k]!, y: pontos[k + 1]! });
  if (anel.length < 3) return solidos;
  const plana = triangulate([anel]);
  for (let t = 0; t + 2 < plana.indices.length; t += 3) {
    const tri: number[] = [];
    for (let v = 0; v < 3; v++) {
      const idx = plana.indices[t + v]! * 2;
      tri.push(plana.positions[idx]!, plana.positions[idx + 1]!);
    }
    const solido = prismaConvexo(p.eixo, origem, inc, orientarCCW(tri), espessura);
    if (solido !== null) solidos.push(solido);
  }
  return solidos;
}

/** Ponta de uma peça esbelta retangular (sem contorno): seção e os 4 cantos de cada extremidade, no mundo. */
function pontaDaPeca(p: PecaResolvida): CaixaAlerta['ponta'] {
  if (p.contorno !== null) return undefined;
  const dims: [number, number, number] = [p.tamanho[0] * 1000, p.tamanho[1] * 1000, p.espessura * 1000];
  const ordem = [0, 1, 2].sort((a, b) => dims[a]! - dims[b]!);
  const [menor, medio, maior] = ordem as [number, number, number];
  if (!(dims[maior]! >= 2 * dims[medio]!) || dims[medio]! > SECAO_MAXIMA_ENCAIXE_MM || dims[menor]! <= 0) return undefined;
  const origem: Vetor3 = [p.origem[0] * 1000, p.origem[1] * 1000, p.origem[2] * 1000];
  const inc = p.inclinacao ?? 0;
  const cantos = (extremo: 0 | 1): Vetor3[] => {
    const fixo = extremo === 0 ? 0 : dims[maior]!;
    const outros = [0, 1, 2].filter((i) => i !== maior);
    const pts: Vetor3[] = [];
    for (const a of [0, 1]) {
      for (const b of [0, 1]) {
        const coords = [0, 0, 0];
        coords[maior] = fixo;
        coords[outros[0]!] = a === 0 ? 0 : dims[outros[0]!]!;
        coords[outros[1]!] = b === 0 ? 0 : dims[outros[1]!]!;
        pts.push(ponto3(paraMundo(p.eixo, origem, coords[0]!, coords[1]!, coords[2]!, inc)));
      }
    }
    return pts;
  };
  return { secao: dims[medio]!, pontas: [cantos(0), cantos(1)] };
}

/** Sólido convexo de uma caixa alinhada aos eixos (mm). */
function solidoDaCaixa(c: CaixaAlerta): SolidoConvexo {
  const [x0, y0, z0] = c.min;
  const [x1, y1, z1] = c.max;
  const vertices: Vetor3[] = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  return {
    vertices,
    normais: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
    arestas: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  };
}

function projecao(vertices: readonly Vetor3[], eixo: Vetor3): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of vertices) {
    const s = v[0] * eixo[0] + v[1] * eixo[1] + v[2] * eixo[2];
    if (s < min) min = s;
    if (s > max) max = s;
  }
  return [min, max];
}

/** Penetração (mm) entre dois sólidos convexos por SAT; 0 quando separados, encostados ou dentro da tolerância. */
function penetracaoConvexa(a: SolidoConvexo, b: SolidoConvexo, tolerancia: number): number {
  let menor = Infinity;
  const conferir = (eixo: Vetor3): boolean => {
    const [amin, amax] = projecao(a.vertices, eixo);
    const [bmin, bmax] = projecao(b.vertices, eixo);
    const sobre = Math.min(amax, bmax) - Math.max(amin, bmin);
    if (sobre < menor) menor = sobre;
    return menor > tolerancia;
  };
  for (const n of a.normais) if (!conferir(n)) return 0;
  for (const n of b.normais) if (!conferir(n)) return 0;
  for (const ea of a.arestas) {
    for (const eb of b.arestas) {
      const eixo = unitario(produtoVetorial(ea, eb));
      if (eixo !== null && !conferir(eixo)) return 0;
    }
  }
  return menor > tolerancia ? menor : 0;
}

function pontoDentroDoSolido(pt: Vetor3, s: SolidoConvexo): boolean {
  for (const n of s.normais) {
    let apoio = -Infinity;
    for (const v of s.vertices) {
      const d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
      if (d > apoio) apoio = d;
    }
    if (pt[0] * n[0] + pt[1] * n[1] + pt[2] * n[2] > apoio + 1e-6) return false;
  }
  return true;
}

function pontoDentroDaPeca(pt: Vetor3, c: CaixaAlerta): boolean {
  if (c.solidos !== undefined) return c.solidos.some((s) => pontoDentroDoSolido(pt, s));
  return pt[0] >= c.min[0] - 1e-6 && pt[0] <= c.max[0] + 1e-6
    && pt[1] >= c.min[1] - 1e-6 && pt[1] <= c.max[1] + 1e-6
    && pt[2] >= c.min[2] - 1e-6 && pt[2] <= c.max[2] + 1e-6;
}

/**
 * Ponta de peça esbelta dentro da outra (espiga/encaixe): uma das pontas da barra tem canto dentro da outra peça,
 * com penetração até a metade da seção da barra (caso da travessa na perna, braço no montante e barra em X no trilho).
 */
function ehEncaixeDePonta(a: CaixaAlerta, b: CaixaAlerta, penetracao: number): boolean {
  if (a.papel !== 'bloco' || b.papel !== 'bloco') return false;
  for (const [p, outra] of [[a, b], [b, a]] as const) {
    const ponta = p.ponta;
    if (ponta === undefined) continue;
    if (penetracao > Math.min(TOLERANCIA_ENCAIXE_MM, ponta.secao / 2)) continue;
    for (const extremo of ponta.pontas) {
      for (const canto of extremo) {
        if (pontoDentroDaPeca(canto, outra)) return true;
      }
    }
  }
  return false;
}

/** Penetração (mm) entre duas peças, usando o sólido real quando houver contorno/inclinação. */
function penetracaoEntre(a: CaixaAlerta, b: CaixaAlerta, tolerancia: number): number {
  if (a.solidos === undefined && b.solidos === undefined) {
    const s = sobreposicao(a, b);
    return s > tolerancia ? s : 0;
  }
  const solidosA = a.solidos ?? [solidoDaCaixa(a)];
  const solidosB = b.solidos ?? [solidoDaCaixa(b)];
  let pior = 0;
  for (const sa of solidosA) {
    for (const sb of solidosB) {
      // Descarte rápido pelo AABB dos sólidos antes do SAT.
      let separado = false;
      for (let i = 0; i < 3 && !separado; i++) {
        let amin = Infinity; let amax = -Infinity; let bmin = Infinity; let bmax = -Infinity;
        for (const v of sa.vertices) { if (v[i]! < amin) amin = v[i]!; if (v[i]! > amax) amax = v[i]!; }
        for (const v of sb.vertices) { if (v[i]! < bmin) bmin = v[i]!; if (v[i]! > bmax) bmax = v[i]!; }
        if (Math.min(amax, bmax) - Math.max(amin, bmin) <= tolerancia) separado = true;
      }
      if (separado) continue;
      const p = penetracaoConvexa(sa, sb, tolerancia);
      if (p > pior) pior = p;
    }
  }
  return pior;
}

/** Peça resolvida → caixa em mm. Peça sem extensão positiva vira vazia (não entra no alerta). */
export function caixasDeResolucao(pecas: readonly PecaResolvida[]): CaixaAlerta[] {
  return pecas.map((p) => {
    const min: [number, number, number] = [p.origem[0] * 1000, p.origem[1] * 1000, p.origem[2] * 1000];
    const max: [number, number, number] = [min[0] + p.extensao[0] * 1000, min[1] + p.extensao[1] * 1000, min[2] + p.extensao[2] * 1000];
    const acabamento = p.id.startsWith('cx_tamp_');
    const ferragem = p.id.startsWith('cx_pux_') || p.id.startsWith('cx_cor_') || p.id.startsWith('cx_trilho_');
    // Puxador da folha de correr no segundo plano avança também a espessura do trilho (dois planos).
    const ferragemCorrer = p.id.startsWith('cx_pux_') && p.origem[1] < -0.06;
    const folgaFerragem = ferragemCorrer ? FOLGA_FERRAGEM_MM + 20 : FOLGA_FERRAGEM_MM;
    const folga = acabamento ? FOLGA_ACABAMENTO_MM : (FOLGA_PADRAO_POR_PAPEL[p.papel] ?? 0) + (ferragem ? folgaFerragem : 0);
    const vazio = p.vazio || p.extensao.some((e) => !(e > 1e-9));
    const comForma = !vazio && (p.contorno !== null || (p.inclinacao !== undefined && Math.abs(p.inclinacao) > 1e-9));
    const solidos = comForma ? solidosDaPeca(p) : undefined;
    const ponta = vazio ? undefined : pontaDaPeca(p);
    if (solidos !== undefined && solidos.length > 0) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const s of solidos) for (const v of s.vertices) {
        if (v[0] < x0) x0 = v[0]; if (v[0] > x1) x1 = v[0];
        if (v[1] < y0) y0 = v[1]; if (v[1] > y1) y1 = v[1];
        if (v[2] < z0) z0 = v[2]; if (v[2] > z1) z1 = v[2];
      }
      min[0] = x0; min[1] = y0; min[2] = z0;
      max[0] = x1; max[1] = y1; max[2] = z1;
    }
    return {
      id: p.indice > 1 ? `${p.id}#${p.indice}` : p.id,
      nome: p.nome,
      papel: p.papel,
      min,
      max,
      vazio,
      folga,
      ...(solidos !== undefined && solidos.length > 0 ? { solidos } : {}),
      ...(ponta !== undefined ? { ponta } : {}),
    };
  });
}

/** Quanto a caixa `a` sai de `b` (0 se cabe). Olha os três eixos e pega o maior excesso. */
export function excessoForaDe(a: CaixaAlerta, envelope: { min: Vetor3; max: Vetor3 }, folga = 0): number {
  let excesso = 0;
  for (let i = 0; i < 3; i++) {
    excesso = Math.max(excesso, envelope.min[i]! - folga - a.min[i]!, a.max[i]! - (envelope.max[i]! + folga));
  }
  return excesso;
}

/** Quanto duas caixas se sobrepõem em todos os eixos (mm). 0 quando alguma não se toca por dentro. */
export function sobreposicao(a: CaixaAlerta, b: CaixaAlerta): number {
  let menor = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 3; i++) {
    const s = Math.min(a.max[i]!, b.max[i]!) - Math.max(a.min[i]!, b.min[i]!);
    if (s <= 0) return 0;
    menor = Math.min(menor, s);
  }
  return menor;
}

/**
 * Problemas de geometria: peça que sai do envelope (móvel, em mm) além da sua folga e pares de peças que se atravessam
 * (sobreposição maior que a tolerância nos três eixos). Peças vazias não entram. Ordem: por id das peças.
 */
export function problemasDeGeometria(
  caixas: readonly CaixaAlerta[],
  envelope: { min: Vetor3; max: Vetor3 },
  tolerancia = TOLERANCIA_ALERTA_MM,
): ProblemaGeometria[] {
  const vivas = caixas.filter((c) => !c.vazio);
  const problemas: ProblemaGeometria[] = [];
  for (const c of vivas) {
    const excesso = excessoForaDe(c, envelope, c.folga);
    if (excesso > tolerancia) problemas.push({ tipo: 'fora_do_contorno', ids: [c.id], mm: Math.round(excesso * 10) / 10 });
  }
  for (let i = 0; i < vivas.length; i++) {
    for (let j = i + 1; j < vivas.length; j++) {
      const a = vivas[i]!;
      const b = vivas[j]!;
      if (sobreposicao(a, b) <= tolerancia) continue;
      const s = penetracaoEntre(a, b, tolerancia);
      if (s > tolerancia && !ehEncaixeDePonta(a, b, s)) {
        problemas.push({ tipo: 'atravessa', ids: [a.id, b.id], mm: Math.round(s * 10) / 10 });
      }
    }
  }
  return problemas;
}

/** Tamanho total (mm) da caixa que envolve todas as peças não vazias: inclui tampo, laterais de acabamento e portas. */
export function tamanhoTotalDasCaixas(caixas: readonly CaixaAlerta[]): { x: number; y: number; z: number } | null {
  const vivas = caixas.filter((c) => !c.vazio);
  if (vivas.length === 0) return null;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const c of vivas) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, c.min[i]!);
      max[i] = Math.max(max[i]!, c.max[i]!);
    }
  }
  const dim = (i: number): number => Math.round((max[i]! - min[i]!) * 10) / 10;
  return { x: dim(0), y: dim(1), z: dim(2) };
}

/** Envelope do móvel (mm) a partir das medidas finais L, A e P: x em [0, L], y (profundidade) em [0, P], z (altura) em [0, A]. */
export function envelopeDoMovel(env: Readonly<Record<string, unknown>>): { min: Vetor3; max: Vetor3 } | null {
  const L = env['L'];
  const A = env['A'];
  const P = env['P'];
  if (typeof L !== 'number' || typeof A !== 'number' || typeof P !== 'number') return null;
  if (!(L > 0 && A > 0 && P > 0)) return null;
  return { min: [0, 0, 0], max: [L, P, A] };
}

/**
 * Diagnóstico da resolução para o editor: problemas de geometria, índices (na ordem de `pecas`) das peças envolvidas e
 * o nome de cada peça. Sem medidas válidas no ambiente, não há diagnóstico.
 */
export function diagnosticoDeGeometria(
  pecas: readonly PecaResolvida[],
  env: Readonly<Record<string, unknown>>,
): { problemas: ProblemaGeometria[]; indices: number[]; nomes: Record<string, string> } {
  const envelope = envelopeDoMovel(env);
  const caixas = caixasDeResolucao(pecas);
  const nomes: Record<string, string> = {};
  for (const c of caixas) nomes[c.id] = c.nome;
  if (envelope === null) return { problemas: [], indices: [], nomes };
  const problemas = problemasDeGeometria(caixas, envelope);
  const indices = new Set<number>();
  for (const pr of problemas) for (const id of pr.ids) indices.add(caixas.findIndex((c) => c.id === id));
  return { problemas, indices: [...indices].filter((i) => i >= 0).sort((a, b) => a - b), nomes };
}
