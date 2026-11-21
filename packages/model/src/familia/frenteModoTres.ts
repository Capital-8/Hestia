import { FOLGA_FRENTES_PADRAO } from './frentesModulo.ts';
import { mesclarCelulas, retanguloDaArea, type AreaFrente } from './frentesGrade.ts';

/*
 * Regras puras do modo "Frente" no 3D (F3D-1): sem tela, sem estado.
 *
 * Os vãos marcados (F3D-3) definem a área da frente. A seleção percorre a linha (ou a coluna) dos vãos escolhidos e
 * inclui as células intermediárias: a faixa de uma divisória que fica ENTRE dois vãos entra na área, pois a frente
 * cobre a divisória até o meio (F1). Vãos em diagonal não formam retângulo.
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

/** O que o clique significa no modo Frente: marcar o vão, criar uma linha (Alt) ou nada (sem vão). */
export type DecisaoCliqueFrente = 'marcar' | 'linha' | 'nada';

/** Clique sem Alt marca o vão (a marcação acumula); Alt+clique cria a linha horizontal; sem vão não faz nada. */
export function decisaoDoClique(vaoId: string | null, alt: boolean): DecisaoCliqueFrente {
  if (vaoId === null) return 'nada';
  return alt ? 'linha' : 'marcar';
}

/** Tolerância (mm) para reconhecer a faixa de uma divisória, a mesma da grade. */
const TOLERANCIA_MM = 0.5;
const ERRO_VAO = 'vão não existe';
const ERRO_NENHUM = 'nenhum vão marcado';
const ERRO_RETANGULO = 'os vãos marcados não formam um retângulo';
const ERRO_AREA = 'área fora da grade';

/** Arredonda a 0,001 mm e nunca devolve `-0`. */
function mm(v: number): number {
  const r = Math.sign(v) * (Math.round(Math.abs(v) * 1000) / 1000);
  return r === 0 ? 0 : r;
}

/**
 * Área da frente que cobre os vãos marcados: a caixa envolvente deles (células c0..c1, r0..r1, com as divisórias do
 * meio). Regra híbrida: se todos os marcados estão na mesma linha da grade ou na mesma coluna, a caixa vale mesmo com
 * vãos do meio desmarcados (v0+v2 numa linha de três vira a frente inteira). Em mais de uma linha e mais de uma coluna,
 * a caixa só vale se todo vão folha inteiro dentro dela estiver marcado; senão, recusada. Repetir um id não muda nada.
 */
export function frenteDosMarcados(ids: readonly string[], folhas: readonly FolhaVao[]): AreaFrente | string {
  if (ids.length === 0) return ERRO_NENHUM;
  const porId = new Map(folhas.map((folha) => [folha.id, folha]));
  const marcadas: FolhaVao[] = [];
  for (const id of ids) {
    const folha = porId.get(id);
    if (folha === undefined) return ERRO_VAO;
    marcadas.push(folha);
  }
  const primeira = marcadas[0]!;
  const mesmaLinha = marcadas.every((f) => f.r0 === primeira.r0 && f.r1 === primeira.r1);
  const mesmaColuna = marcadas.every((f) => f.c0 === primeira.c0 && f.c1 === primeira.c1);
  const c0 = Math.min(...marcadas.map((f) => f.c0));
  const c1 = Math.max(...marcadas.map((f) => f.c1));
  const r0 = Math.min(...marcadas.map((f) => f.r0));
  const r1 = Math.max(...marcadas.map((f) => f.r1));
  // Numa só linha ou numa só coluna, a caixa vale inteira (os vãos do meio entram). Em mais de uma linha e coluna, a
  // caixa é a frente: qualquer vão que caiba inteiro nela precisa estar marcado, senão cobriria um vão não escolhido.
  // Assim: linha, coluna e 2x2 completo valem; diagonal, L e três de quatro são recusados.
  if (!mesmaLinha && !mesmaColuna) {
    const marcados = new Set(ids);
    for (const folha of folhas) {
      const inteiro = folha.c0 >= c0 && folha.c1 <= c1 && folha.r0 >= r0 && folha.r1 <= r1;
      if (inteiro && !marcados.has(folha.id)) return ERRO_RETANGULO;
    }
  }
  const celulas: { c: number; r: number }[] = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) celulas.push({ c, r });
  }
  const area = mesclarCelulas(celulas);
  return typeof area === 'string' ? ERRO_RETANGULO : area;
}

/** Área da frente de um clique (`vaoIdFim` nulo) ou de dois vãos: caso particular de `frenteDosMarcados`. */
export function frenteDoClique(
  vaoIdInicio: string,
  vaoIdFim: string | null,
  folhas: FolhaVao[],
): AreaFrente | string {
  const ids = vaoIdFim === null || vaoIdFim === vaoIdInicio ? [vaoIdInicio] : [vaoIdInicio, vaoIdFim];
  return frenteDosMarcados(ids, folhas);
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
