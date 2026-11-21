import { FOLGA_FRENTES_PADRAO } from './frentesModulo.ts';
import { mesclarCelulas, retanguloDaArea, type AreaFrente } from './frentesGrade.ts';

/*
 * Regras puras do modo "Frente" no 3D (F3D-1): sem tela, sem estado.
 *
 * Dois cliques em vãos da grade (ou um só) definem a área da frente. A seleção percorre a linha (ou a coluna) dos
 * vãos escolhidos e inclui as células intermediárias: a faixa de uma divisória que fica ENTRE dois vãos entra na
 * área, pois a frente cobre a divisória até o meio (F1). Vãos em diagonal não formam retângulo.
 */

/** Vão folha da árvore já posicionado na grade: retângulo inclusivo de células. */
export interface FolhaVao {
  id: string;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
}

/** Retângulo da frente em mm, no plano da caixa. */
export interface FantasmaDaFrente {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** O que o clique significa no modo Frente: primeiro clique, segundo em outro vão ou cancelamento (Escape). */
export type DecisaoCliqueFrente = 'criar' | 'criar-entre' | 'cancelar';

/**
 * Decide o que fazer com um clique: sem vão inicial é o primeiro clique ('criar'); em outro vão, a frente cobre os
 * dois ('criar-entre'); `vaoId` nulo é o Escape ('cancelar'). Repetir o mesmo vão equivale a um clique só.
 */
export function decisaoDoClique(inicio: string | null, vaoId: string | null): DecisaoCliqueFrente {
  if (vaoId === null) return 'cancelar';
  if (inicio === null || inicio === vaoId) return 'criar';
  return 'criar-entre';
}

/** Tolerância (mm) para reconhecer a faixa de uma divisória, a mesma da grade. */
const TOLERANCIA_MM = 0.5;
const ERRO_VAO = 'vão não existe';
const ERRO_RETANGULO = 'a seleção não forma um retângulo';
const ERRO_AREA = 'área fora da grade';

/** Arredonda a 0,001 mm e nunca devolve `-0`. */
function mm(v: number): number {
  const r = Math.sign(v) * (Math.round(Math.abs(v) * 1000) / 1000);
  return r === 0 ? 0 : r;
}

/** Todas as células de uma folha, na ordem coluna a coluna. */
function celulasDaFolha(folha: FolhaVao): { c: number; r: number }[] {
  const celulas: { c: number; r: number }[] = [];
  for (let r = folha.r0; r <= folha.r1; r++) {
    for (let c = folha.c0; c <= folha.c1; c++) celulas.push({ c, r });
  }
  return celulas;
}

/** Área de uma folha isolada; a própria folha já é retangular. */
function areaDaFolha(folha: FolhaVao): AreaFrente | string {
  const area = mesclarCelulas(celulasDaFolha(folha));
  return typeof area === 'string' ? ERRO_RETANGULO : area;
}

/**
 * Células que a seleção dos dois vãos percorre, ou `null` se eles não estão na mesma linha (ou coluna).
 * Mesma linha: todas as colunas entre os dois, incluindo as faixas de divisória do meio. Mesma coluna: idem em z.
 */
function celulasEntre(a: FolhaVao, b: FolhaVao): { c: number; r: number }[] | null {
  const mesmaLinha = a.r0 === b.r0 && a.r1 === b.r1;
  const mesmaColuna = a.c0 === b.c0 && a.c1 === b.c1;
  if (!mesmaLinha && !mesmaColuna) return null;
  const c0 = Math.min(a.c0, b.c0);
  const c1 = Math.max(a.c1, b.c1);
  const r0 = Math.min(a.r0, b.r0);
  const r1 = Math.max(a.r1, b.r1);
  const celulas: { c: number; r: number }[] = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) celulas.push({ c, r });
  }
  return celulas;
}

/**
 * Área que a frente deve ocupar a partir de um clique (`vaoIdFim` nulo) ou de dois cliques em vãos da grade.
 * Dois vãos alinhados percorrem a linha/coluna inteira entre eles; a faixa da divisória no meio vira célula de faixa.
 * Vãos em diagonal, ou id desconhecido, devolvem o motivo da recusa.
 */
export function frenteDoClique(
  vaoIdInicio: string,
  vaoIdFim: string | null,
  folhas: FolhaVao[],
): AreaFrente | string {
  const porId = new Map(folhas.map((folha) => [folha.id, folha]));
  const inicio = porId.get(vaoIdInicio);
  if (inicio === undefined) return ERRO_VAO;
  if (vaoIdFim === null || vaoIdFim === vaoIdInicio) return areaDaFolha(inicio);

  const fim = porId.get(vaoIdFim);
  if (fim === undefined) return ERRO_VAO;
  const celulas = celulasEntre(inicio, fim);
  if (celulas === null) return ERRO_RETANGULO;

  const area = mesclarCelulas(celulas);
  return typeof area === 'string' ? ERRO_RETANGULO : area;
}

/** Retângulo de um vão em mm no plano da frente (x de largura, z de altura). */
export interface VaoMm {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/**
 * Células da grade cujo CENTRO cai dentro do vão (mm). Um vão folha sem linhas extras ocupa uma célula só; com linhas
 * extras, ocupa todas as células que ele cobre. `null` se nenhuma célula cai dentro (vão sem área na grade).
 */
export function folhaDoVaoNaGrade(vao: VaoMm, grade: { xs: number[]; zs: number[] }): FolhaVao | null {
  const intervalo = (linhas: readonly number[], inicio: number, fim: number): [number, number] | null => {
    let c0 = -1;
    let c1 = -1;
    for (let k = 0; k + 1 < linhas.length; k++) {
      const centro = (linhas[k]! + linhas[k + 1]!) / 2;
      if (centro > inicio && centro < fim) {
        if (c0 < 0) c0 = k;
        c1 = k;
      }
    }
    return c0 < 0 ? null : [c0, c1];
  };
  const colunas = intervalo(grade.xs, vao.x0, vao.x1);
  const linhas = intervalo(grade.zs, vao.z0, vao.z1);
  if (colunas === null || linhas === null) return null;
  return { id: vao.id, c0: colunas[0], c1: colunas[1], r0: linhas[0], r1: linhas[1] };
}

/** Célula `k` (entre `linhas[k]` e `linhas[k + 1]`) é faixa de divisória quando mede `esp`. */
function faixasDaGrade(linhas: readonly number[], esp: number): boolean[] {
  return linhas.slice(1).map((fim, k) => Math.abs(fim - linhas[k]! - esp) <= TOLERANCIA_MM);
}

type TipoBorda = 'externa' | 'divisoria' | 'linha';

/** Tipo de uma borda (F1): externa na face da caixa; divisória se a célula do outro lado é faixa; senão linha. */
function tipoBorda(faixas: readonly boolean[], face: number, n: number, ini: boolean): TipoBorda {
  if (ini ? face === 0 : face === n - 2) return 'externa';
  return faixas[ini ? face - 1 : face + 1] ? 'divisoria' : 'linha';
}

/**
 * Deslocamento (mm) de uma borda, regra da F1: a face externa recua a folga (não estende); a divisória avança até
 * o meio da faixa (`esp / 2`) e recua `folga / 2`; uma linha sem faixa só recua `folga / 2`.
 */
function deslocamentoDaBorda(tipo: TipoBorda, ini: boolean, esp: number, folga: number): number {
  const s = ini ? 1 : -1;
  if (tipo === 'externa') return s * folga;
  if (tipo === 'linha') return (s * folga) / 2;
  return (-s * esp) / 2 + (s * folga) / 2;
}

/**
 * Retângulo da frente (mm) para a área, já com a folga padrão de 2 mm: cobre metade da faixa das divisórias vizinhas
 * e não estende para fora da caixa (a face externa recua a folga, como na compilação da F1). Área fora da grade é
 * recusada com `'área fora da grade'`.
 */
export function fantasmaDaFrente(
  area: AreaFrente,
  grade: { xs: number[]; zs: number[] },
  esp: number,
): FantasmaDaFrente | string {
  const r = retanguloDaArea(area, grade);
  if (r === null) return ERRO_AREA;
  const folga = FOLGA_FRENTES_PADRAO;
  const fx = faixasDaGrade(grade.xs, esp);
  const fz = faixasDaGrade(grade.zs, esp);
  const nx = grade.xs.length;
  const nz = grade.zs.length;
  return {
    x0: mm(r.x0 + deslocamentoDaBorda(tipoBorda(fx, area.c0, nx, true), true, esp, folga)),
    x1: mm(r.x1 + deslocamentoDaBorda(tipoBorda(fx, area.c1, nx, false), false, esp, folga)),
    z0: mm(r.z0 + deslocamentoDaBorda(tipoBorda(fz, area.r0, nz, true), true, esp, folga)),
    z1: mm(r.z1 + deslocamentoDaBorda(tipoBorda(fz, area.r1, nz, false), false, esp, folga)),
  };
}

/**
 * Encaixa `z` na divisória mais próxima quando está a até `tolerancia` mm dela. Sem divisória ao alcance, devolve
 * `z` arredondado a 1 mm. Empate de distância fica com a divisória menor (resultado determinístico).
 */
export function encaixeNaDivisoria(z: number, divisoriasZ: number[], tolerancia: number): number {
  let melhor: number | null = null;
  let menorDistancia = Infinity;
  for (const d of divisoriasZ) {
    if (!Number.isFinite(d)) continue;
    const distancia = Math.abs(z - d);
    if (distancia > tolerancia) continue;
    if (distancia < menorDistancia || (distancia === menorDistancia && (melhor === null || d < melhor))) {
      menorDistancia = distancia;
      melhor = d;
    }
  }
  if (melhor !== null) return melhor;
  const arredondado = Math.round(z);
  return arredondado === 0 ? 0 : arredondado;
}
