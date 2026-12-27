/** Estatísticas do roteiro e o texto que a pessoa copia ou salva. */
import { ETAPAS, type Amostra, type Etapa, type MedidorAtraso } from './medidor.ts';
import type { TextosMedicao } from './textos.ts';

export interface Distribuicao {
  n: number;
  mediana: number;
  p95: number;
  pior: number;
}

/** Percentil por posição mais próxima; lista vazia devolve `NaN`. Ignora `NaN` (etapa não separada). */
export function distribuicao(valores: readonly number[]): Distribuicao {
  const v = valores.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  const n = v.length;
  const em = (p: number): number => (n === 0 ? Number.NaN : v[Math.max(0, Math.ceil(p * n) - 1)]!);
  const meio = n === 0 ? Number.NaN : (v[Math.floor((n - 1) / 2)]! + v[Math.floor(n / 2)]!) / 2;
  return { n, mediana: meio, p95: em(0.95), pior: em(1) };
}

export interface ResumoFase {
  total: Distribuicao;
  /** Total só das amostras em que as etapas se separam (a comparar com elas). */
  totalExatas: Distribuicao;
  etapas: Record<Etapa, Distribuicao>;
  qps: number;
  resolucoes: string[];
  niveis: number[];
  escalas: number[];
}

const unicos = <T>(lista: T[]): T[] => [...new Set(lista)];
const numeros = (amostras: readonly Amostra[], coluna: 'nivel' | 'escala'): number[] =>
  unicos(amostras.map((a) => a[coluna]).filter((x) => !Number.isNaN(x))).sort((a, b) => a - b);

export function resumirFase(medidor: Pick<MedidorAtraso, 'amostrasEntre' | 'quadrosEntre'>, de: number, ate: number): ResumoFase {
  const amostras = medidor.amostrasEntre(de, ate);
  return {
    total: distribuicao(amostras.map((a) => a.total)),
    totalExatas: distribuicao(amostras.map((a) => (Number.isNaN(a.desenho) ? Number.NaN : a.total))),
    etapas: Object.fromEntries(ETAPAS.map((e) => [e, distribuicao(amostras.map((a) => a[e]))])) as Record<Etapa, Distribuicao>,
    qps: (medidor.quadrosEntre(de, ate) * 1000) / (ate - de),
    resolucoes: unicos(amostras.map((a) => `${a.largura}×${a.altura}`)),
    niveis: numeros(amostras, 'nivel'),
    escalas: numeros(amostras, 'escala'),
  };
}

// units-ok: tempo em ms no relatório de medição, não é medida do projeto
const ms = (v: number): string => (Number.isNaN(v) ? '—' : `${v.toFixed(1)} ms`);
const lista = (v: readonly (string | number)[]): string => (v.length === 0 ? '—' : v.join(', '));

export function textoDoResumo(t: TextosMedicao, fases: { girar: ResumoFase; andar: ResumoFase }, preset: string): string {
  const linhas: string[] = [t.titulo];
  for (const [nome, f] of [[t.girar, fases.girar], [t.andar, fases.andar]] as const) {
    linhas.push('', `${nome} (${f.total.n} ${t.amostras})`);
    linhas.push(`  ${t.total}: ${t.mediana} ${ms(f.total.mediana)} · ${t.p95} ${ms(f.total.p95)} · ${t.piorCaso} ${ms(f.total.pior)}`);
    // units-ok: quadros por segundo, não é medida do projeto
    linhas.push(`  ${t.qps}: ${f.qps.toFixed(1)}`);
    linhas.push(`  ${t.totalExatas}: ${t.mediana} ${ms(f.totalExatas.mediana)} (${f.totalExatas.n})`);
    for (const e of ETAPAS) {
      const d = f.etapas[e];
      linhas.push(`  ${t.etapa[e]}: ${t.mediana} ${ms(d.mediana)} · ${t.p95} ${ms(d.p95)} (${d.n})`);
    }
    linhas.push(`  ${t.resolucao}: ${lista(f.resolucoes)}`);
    linhas.push(`  ${t.qualidade}: ${preset} · ${t.economia} ${lista(f.niveis)} · ${t.escala} ${lista(f.escalas)} %`);
  }
  linhas.push('', t.nota);
  return linhas.join('\n');
}
