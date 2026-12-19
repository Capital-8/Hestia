import type { PecaResolvida } from './pecas.ts';

/*
 * Alerta geométrico do editor de famílias (puro, sem interface): uma peça que sai do contorno do móvel ou que atravessa
 * outra peça aparece no painel e no 3D. Tudo em mm; caixas alinhadas aos eixos (x = largura, y = profundidade, z = altura).
 * A tolerância absorve arredondamento (1 mm). Os acabamentos que ficam para fora por projeto (porta, frente, tampo e
 * lateral de acabamento) recebem uma folga própria em `folga`, e não contam como erro se ficarem dentro dela.
 */

export type Vetor3 = readonly [number, number, number];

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
}

export interface ProblemaGeometria {
  tipo: 'fora_do_contorno' | 'atravessa';
  /** Ids das peças envolvidas (uma para "fora", duas para "atravessa"). */
  ids: string[];
  /** Quanto a peça passa do limite ou quanto as duas se sobrepõem, nos eixos de menor folga (mm). */
  mm: number;
}

export const TOLERANCIA_ALERTA_MM = 1;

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

/** Peça resolvida → caixa em mm. Peça sem extensão positiva vira vazia (não entra no alerta). */
export function caixasDeResolucao(pecas: readonly PecaResolvida[]): CaixaAlerta[] {
  return pecas.map((p) => {
    const min: Vetor3 = [p.origem[0] * 1000, p.origem[1] * 1000, p.origem[2] * 1000];
    const max: Vetor3 = [min[0] + p.extensao[0] * 1000, min[1] + p.extensao[1] * 1000, min[2] + p.extensao[2] * 1000];
    const acabamento = p.id.startsWith('cx_tamp_');
    const ferragem = p.id.startsWith('cx_pux_') || p.id.startsWith('cx_cor_') || p.id.startsWith('cx_trilho_');
    // Puxador da folha de correr no segundo plano avança também a espessura do trilho (dois planos).
    const ferragemCorrer = p.id.startsWith('cx_pux_') && p.origem[1] < -0.06;
    const folgaFerragem = ferragemCorrer ? FOLGA_FERRAGEM_MM + 20 : FOLGA_FERRAGEM_MM;
    const folga = acabamento ? FOLGA_ACABAMENTO_MM : (FOLGA_PADRAO_POR_PAPEL[p.papel] ?? 0) + (ferragem ? folgaFerragem : 0);
    return {
      id: p.indice > 1 ? `${p.id}#${p.indice}` : p.id,
      nome: p.nome,
      papel: p.papel,
      min,
      max,
      vazio: p.vazio || p.extensao.some((e) => !(e > 1e-9)),
      folga,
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
      const s = sobreposicao(a, b);
      if (s > tolerancia) problemas.push({ tipo: 'atravessa', ids: [a.id, b.id], mm: Math.round(s * 10) / 10 });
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
