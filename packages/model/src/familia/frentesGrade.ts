/*
 * Geometria pura da GRADE DE FRENTES (B1a). Sem UI, sem estado, sem dependências de caixaria.
 *
 * Linhas da grade = divisórias internas da caixa (vindas da árvore `Vao`) MAIS linhas extras da frente,
 * que não alteram o interior. Uma ÁREA é um retângulo de células da grade; cada área recebe depois uma
 * frente (porta, gavetas ou nada), o que não é tratado aqui.
 *
 * Convenções:
 * - `x` = linha vertical (posição em largura); `z` = linha horizontal (altura).
 * - Índices de célula são inclusivos: `c` = coluna (x), `r` = linha (z). Com `n` posições em `xs`,
 *   há `n - 1` colunas de células (célula `c` vai de `xs[c]` a `xs[c + 1]`).
 * - Posições em mm, arredondadas a 0,001 mm; `-0` vira `0`.
 */

export type EixoLinha = 'x' | 'z';

export interface LinhaFrente {
  id: string;
  eixo: EixoLinha;
  modo: 'proporcional' | 'fixo_inicio' | 'fixo_fim';
  valor: number;
}

/** Intervalo inclusivo de células: `c` = coluna (x), `r` = linha (z). */
export interface AreaFrente {
  id: string;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
}

/** Tolerância (mm) para considerar duas posições da grade como a mesma linha. */
const TOLERANCIA_MM = 0.5;

/** Arredonda a 0,001 mm, simétrico em torno de zero, e nunca devolve `-0`. */
function mm(v: number): number {
  const r = Math.sign(v) * (Math.round(Math.abs(v) * 1000) / 1000);
  return r === 0 ? 0 : r;
}

/** Posição em mm de uma linha dentro do intervalo `[inicio, fim]` do vão pai. */
export function posicoesDaLinha(linha: LinhaFrente, inicio: number, fim: number): number {
  if (linha.modo === 'proporcional') return mm(inicio + linha.valor * (fim - inicio));
  if (linha.modo === 'fixo_inicio') return mm(inicio + linha.valor);
  return mm(fim - linha.valor);
}

/**
 * Grade ordenada de posições (mm) em x e z. Inclui sempre os extremos; linhas fora dos extremos
 * (além da tolerância) são descartadas; posições a menos de 0,5 mm umas das outras contam como uma só,
 * preferindo o extremo quando houver.
 */
export function gradeDeLinhas(
  extremos: { x0: number; x1: number; z0: number; z1: number },
  linhasX: number[],
  linhasZ: number[],
): { xs: number[]; zs: number[] } {
  const numero = (v: number): { v: number; item: number } => ({ v, item: mm(v) });
  return {
    xs: ordenarEixo(numero(extremos.x0), numero(extremos.x1), linhasX.map(numero)),
    zs: ordenarEixo(numero(extremos.z0), numero(extremos.z1), linhasZ.map(numero)),
  };
}

/** Posição de uma linha da grade: `v` (número usado para ordenar e fundir) e `item` (o que a grade devolve). */
export interface PosicaoGrade<T> {
  v: number;
  item: T;
}

/**
 * Ordena um eixo da grade. `inicio` e `fim` são os extremos (sempre incluídos); as linhas fora dos extremos (além
 * da tolerância) saem; posições a menos de 0,5 mm umas das outras contam como uma só, preferindo o extremo.
 * Genérico: o chamador escolhe o `item` devolvido (número, fórmula ou outro), e `v` decide a ordem e a fusão.
 */
export function ordenarEixo<T>(
  inicio: PosicaoGrade<T>,
  fim: PosicaoGrade<T>,
  linhas: readonly PosicaoGrade<T>[],
): T[] {
  const lo = Math.min(inicio.v, fim.v);
  const hi = Math.max(inicio.v, fim.v);
  const candidatos: { p: PosicaoGrade<T>; extremo: boolean }[] = [
    { p: inicio, extremo: true },
    { p: fim, extremo: true },
  ];
  for (const linha of linhas) {
    if (!Number.isFinite(linha.v)) continue;
    if (linha.v < lo - TOLERANCIA_MM || linha.v > hi + TOLERANCIA_MM) continue;
    candidatos.push({ p: linha, extremo: false });
  }
  candidatos.sort((a, b) => a.p.v - b.p.v || Number(b.extremo) - Number(a.extremo));
  const saida: { p: PosicaoGrade<T>; extremo: boolean }[] = [];
  for (const cand of candidatos) {
    const ultimo = saida[saida.length - 1];
    if (!ultimo || cand.p.v - ultimo.p.v >= TOLERANCIA_MM) {
      saida.push(cand);
    } else if (cand.extremo && !ultimo.extremo) {
      saida[saida.length - 1] = cand;
    }
  }
  return saida.map((s) => s.p.item);
}

/** Retângulo de uma área com as posições do tipo `T` (mm ou fórmulas); `null` se os índices estiverem fora da grade. */
export function retanguloDaArea<T = number>(
  area: AreaFrente,
  grade: { xs: readonly T[]; zs: readonly T[] },
): { x0: T; x1: T; z0: T; z1: T } | null {
  const { c0, c1, r0, r1 } = area;
  if (!Number.isInteger(c0) || !Number.isInteger(c1) || !Number.isInteger(r0) || !Number.isInteger(r1)) {
    return null;
  }
  if (c0 < 0 || r0 < 0 || c0 > c1 || r0 > r1) return null;
  // Último índice de célula válido é `n - 2`, pois `n` posições formam `n - 1` células.
  if (c1 > grade.xs.length - 2 || r1 > grade.zs.length - 2) return null;
  return {
    x0: grade.xs[c0]!,
    x1: grade.xs[c1 + 1]!,
    z0: grade.zs[r0]!,
    z1: grade.zs[r1 + 1]!,
  };
}

/** Duas áreas se sobrepõem quando compartilham ao menos uma célula. */
export function areasSeSobrepoem(a: AreaFrente, b: AreaFrente): boolean {
  return a.c0 <= b.c1 && b.c0 <= a.c1 && a.r0 <= b.r1 && b.r0 <= a.r1;
}

/** Valida áreas contra uma grade de `numColunas` × `numLinhas` células. `null` quando estão corretas. */
export function validarAreas(
  areas: readonly AreaFrente[],
  numColunas: number,
  numLinhas: number,
): string | null {
  const ids = new Set<string>();
  for (const a of areas) {
    if (ids.has(a.id)) return 'área repetida';
    ids.add(a.id);
  }
  for (const a of areas) {
    const dentro =
      Number.isInteger(a.c0) &&
      Number.isInteger(a.c1) &&
      Number.isInteger(a.r0) &&
      Number.isInteger(a.r1) &&
      a.c0 >= 0 &&
      a.r0 >= 0 &&
      a.c0 <= a.c1 &&
      a.r0 <= a.r1 &&
      a.c1 < numColunas &&
      a.r1 < numLinhas;
    if (!dentro) return 'área fora da grade';
  }
  for (let i = 0; i < areas.length; i++) {
    for (let j = i + 1; j < areas.length; j++) {
      if (areasSeSobrepoem(areas[i]!, areas[j]!)) return 'áreas sobrepostas';
    }
  }
  return null;
}

/** Quantas células da grade não pertencem a nenhuma área. Áreas que saem da grade são recortadas. */
export function celulasSemFrente(
  areas: readonly AreaFrente[],
  numColunas: number,
  numLinhas: number,
): number {
  const total = Math.max(0, numColunas) * Math.max(0, numLinhas);
  const ocupada = new Uint8Array(total);
  for (const a of areas) {
    const c0 = Math.max(0, a.c0);
    const c1 = Math.min(numColunas - 1, a.c1);
    const r0 = Math.max(0, a.r0);
    const r1 = Math.min(numLinhas - 1, a.r1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) ocupada[r * numColunas + c] = 1;
    }
  }
  let livres = 0;
  for (let i = 0; i < total; i++) if (ocupada[i] === 0) livres++;
  return livres;
}

/**
 * Como `celulasSemFrente`, mas a faixa de espessura do corpo não conta. Uma célula de largura (ou altura) igual a `esp`
 * (± 0,5 mm) é a faixa de uma divisória, que fica atrás da frente, e não é vão: sai da contagem. `xs` e `zs` são as
 * posições da grade (como em `gradeDeLinhas`), então há `xs.length - 1` colunas e `zs.length - 1` linhas.
 */
export function celulasSemFrenteReais(
  areas: readonly AreaFrente[],
  xs: readonly number[],
  zs: readonly number[],
  esp: number,
): number {
  const numColunas = Math.max(0, xs.length - 1);
  const numLinhas = Math.max(0, zs.length - 1);
  const ehFaixa = (inicio: number, fim: number): boolean => Math.abs(fim - inicio - esp) <= TOLERANCIA_MM;
  const ocupada = new Uint8Array(numColunas * numLinhas);
  for (const a of areas) {
    const c0 = Math.max(0, a.c0);
    const c1 = Math.min(numColunas - 1, a.c1);
    const r0 = Math.max(0, a.r0);
    const r1 = Math.min(numLinhas - 1, a.r1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) ocupada[r * numColunas + c] = 1;
    }
  }
  let livres = 0;
  for (let r = 0; r < numLinhas; r++) {
    for (let c = 0; c < numColunas; c++) {
      if (ocupada[r * numColunas + c] !== 0) continue;
      if (ehFaixa(xs[c]!, xs[c + 1]!) || ehFaixa(zs[r]!, zs[r + 1]!)) continue;
      livres++;
    }
  }
  return livres;
}

/**
 * Área retangular que cobre exatamente as células selecionadas, ou a mensagem do motivo.
 * Índices não inteiros ou negativos são recusados como 'célula inválida'.
 */
export function mesclarCelulas(
  celulas: readonly { c: number; r: number }[],
): AreaFrente | string {
  if (celulas.length === 0) return 'nenhuma célula selecionada';
  const vistas = new Set<string>();
  for (const { c, r } of celulas) {
    if (!Number.isInteger(c) || !Number.isInteger(r) || c < 0 || r < 0) return 'célula inválida';
    const chave = `${c},${r}`;
    if (vistas.has(chave)) return 'célula repetida';
    vistas.add(chave);
  }
  let c0 = Infinity;
  let c1 = -Infinity;
  let r0 = Infinity;
  let r1 = -Infinity;
  for (const { c, r } of celulas) {
    c0 = Math.min(c0, c);
    c1 = Math.max(c1, c);
    r0 = Math.min(r0, r);
    r1 = Math.max(r1, r);
  }
  const area = (c1 - c0 + 1) * (r1 - r0 + 1);
  if (area !== celulas.length) return 'seleção não forma um retângulo';
  return { id: `area-c${c0}-r${r0}`, c0, c1, r0, r1 };
}
