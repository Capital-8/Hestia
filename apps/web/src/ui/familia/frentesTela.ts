import { FOLGA_FRENTES_PADRAO, encontrarVao, idAreaCelula, type AberturaFolha, type AreaFrente, type Caixaria, type EixoLinha, type FrenteModulo } from '@hestia/model';

/*
 * Funções puras da tela de frentes (sem React): rótulos, opções e valores dos campos, e a lista de unidades da grade.
 * Testadas em frentesTela.test.ts. Os rótulos são fixos em português.
 */

export type TipoFrenteTela = FrenteModulo['tipo'];

export const ROTULO_TIPO_FRENTE: Record<TipoFrenteTela, string> = { porta: 'Porta', gavetas: 'Gavetas', nenhuma: 'Nenhuma' };

export function nomeDoVao(id: string, t: (k: 'famf_movel_inteiro' | 'famf_espaco_n', args?: Record<string, string | number>) => string): string {
  if (id === 'raiz') return t('famf_movel_inteiro');
  const m = /^v(\d+)$/.exec(id);
  return m ? t('famf_espaco_n', { n: m[1]! }) : id;
}

type TradutorParte = (
  k: 'famf_movel_inteiro' | 'famf_espaco_n' | 'famf_parte_porta_n' | 'famf_parte_gaveta_n' | 'famf_parte_frente_n' | 'famf_parte_area_aberta' | 'famf_parte_frente',
  args?: Record<string, string | number>,
) => string;

/** Nome humano de uma parte da fachada: sem ids técnicos (`gaveta-2`, `porta-1`, `area-c0-r8`, `vao:v1`). */
export function nomeDaParteFachada(cx: Caixaria | undefined, parteId: string, t: TradutorParte): string {
  if (parteId.startsWith('vao:')) {
    const vaoId = parteId.slice(4);
    const vao = cx === undefined ? null : encontrarVao(cx.raiz, vaoId)?.vao ?? null;
    if (vao?.preenchimento?.tipo === 'gavetas') return t('famf_parte_gaveta_n', { n: vao.preenchimento.quantidade });
    return nomeDoVao(vaoId, t);
  }
  const gaveta = /^gavetas?-(\d+)$/.exec(parteId);
  if (gaveta !== null) return t('famf_parte_gaveta_n', { n: gaveta[1]! });
  const porta = /^porta-(\d+)$/.exec(parteId);
  if (porta !== null) return t('famf_parte_porta_n', { n: porta[1]! });
  const frente = /^parte-(\d+)$/.exec(parteId);
  if (frente !== null) return t('famf_parte_frente_n', { n: frente[1]! });
  if (/^area-c\d+-r\d+$/.test(parteId)) return t('famf_parte_area_aberta');
  return t('famf_parte_frente');
}

/** Quantidade de gavetas de uma frente nova (mesmo padrão do modelo). */
export const QUANTIDADE_GAVETAS_PADRAO = 3;

/** Medidas usadas para desenhar a grade: as mesmas de `resolverVaosCaixaria` (L 800, A 720, P 560, espessura 18). */
export interface MedidasGrade {
  L: number;
  A: number;
  P: number;
  esp: number;
}

/** Rótulo de uma área pela posição (coluna e linha de 1 em diante). Áreas de toda a largura ou altura dizem 'todas'. */
export function rotuloDaArea(area: AreaFrente, numCol: number, numLin: number): string {
  const colunas = area.c0 === area.c1
    ? `Coluna ${area.c0 + 1}`
    : area.c0 === 0 && area.c1 === numCol - 1 ? 'Todas as colunas' : `Colunas ${area.c0 + 1} a ${area.c1 + 1}`;
  const linhas = area.r0 === area.r1
    ? `linha ${area.r0 + 1}`
    : area.r0 === 0 && area.r1 === numLin - 1 ? 'todas as linhas' : `linhas ${area.r0 + 1} a ${area.r1 + 1}`;
  return `${colunas}, ${linhas}`;
}

/** Opções do campo Folhas por tipo: só a porta tem (1, 2 ou Correr). Gavetas usam quantidade e nenhuma não tem campos. */
export function opcoesDoTipo(tipo: TipoFrenteTela): readonly string[] {
  return tipo === 'porta' ? [...Array.from({ length: 12 }, (_, i) => String(i + 1)), 'Correr'] : [];
}

/** Folhas e correr de uma opção de `opcoesDoTipo` (sem diferenciar maiúsculas). Qualquer outro texto vale 1 folha. */
export function valorDeFolhas(opcao: string): { folhas: number; correr: boolean } {
  const chave = opcao.trim().toLowerCase();
  if (chave === 'correr') return { correr: true, folhas: 2 };
  const n = Number(chave);
  if (Number.isInteger(n) && n >= 2 && n <= 12) return { folhas: n, correr: false };
  return { folhas: 1, correr: false };
}

/** Frente nova do tipo, com os campos padrão do tipo: porta de 1 folha, gavetas com a quantidade padrão. */
export function frenteDoTipo(area: AreaFrente, tipo: TipoFrenteTela): FrenteModulo {
  const frente: FrenteModulo = { id: area.id, area: { ...area }, tipo };
  if (tipo === 'porta') frente.folhas = 1;
  if (tipo === 'gavetas') frente.quantidade = QUANTIDADE_GAVETAS_PADRAO;
  return frente;
}

/**
 * Porta montada pelos campos da tela: correr tem `folhas` de 2 a 4 e sem lado; giro de 1 folha leva o lado de abertura
 * (padrão esquerda); giro de 2 folhas não leva lado (abre dos dois lados).
 */
export function frentePorta(area: AreaFrente, folhas: number, correr: boolean, abre: AberturaFolha | undefined): FrenteModulo {
  const frente: FrenteModulo = { id: area.id, area: { ...area }, tipo: 'porta', folhas };
  if (correr) frente.correr = true;
  else if (folhas === 1) frente.abre = abre ?? 'esquerda';
  return frente;
}

/** Primeiro id livre da linha extra do eixo (`linha-x1`, `linha-z2`...), entre os ids já usados. */
export function novoIdLinha(eixo: EixoLinha, usados: readonly string[]): string {
  let n = 1;
  while (usados.includes(`linha-${eixo}${n}`)) n++;
  return `linha-${eixo}${n}`;
}

/** Motivo de uma medida de linha nova em mm (fixa a partir da esquerda ou de baixo), dada a medida da grade; `null` se cabe. */
export function erroValorLinha(valor: number, limite: number): string | null {
  if (!Number.isFinite(valor)) return 'informe a medida em mm';
  if (valor <= 0) return 'a linha precisa estar acima de 0 mm';
  if (valor >= limite) return `a linha precisa ficar dentro da caixa (menos de ${limite} mm)`;
  return null;
}

/** Folga mostrada no campo: a do registro de frentes, ou a padrão (2 mm) quando não há registro ou não há folga gravada. */
export function valorDaFolha(registroFolga: number | undefined): number {
  return registroFolga ?? FOLGA_FRENTES_PADRAO;
}

/** Aviso das células sem frente, ou `null` quando não há nenhuma. Não bloqueia nada. */
export function textoCelulasSemFrente(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? '1 célula sem frente (fica aberta)' : `${n} células sem frente (ficam abertas)`;
}

/**
 * Medidas L, A, P e espessura para a grade: a variável no ambiente da resolução, senão o padrão do parâmetro,
 * senão o padrão de `resolverVaosCaixaria`. A espessura vem de `esp` ou `corpo.esp` (18 mm quando nenhum).
 */
export function medidasParaGrade(
  env: Record<string, unknown>,
  parametros: ReadonlyArray<{ id: string; padrao?: unknown }>,
): MedidasGrade {
  const numero = (id: string, padrao: number): number => {
    const bruto = env[id];
    if (typeof bruto === 'number' && Number.isFinite(bruto)) return bruto;
    const pa = parametros.find((p) => p.id === id)?.padrao;
    return typeof pa === 'number' && Number.isFinite(pa) ? pa : padrao;
  };
  const espBruta = [env['esp'], env['corpo.esp']].find((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
  return {
    L: numero('L', 800),
    A: numero('A', 720),
    P: numero('P', 560),
    esp: typeof espBruta === 'number' ? espBruta : 18,
  };
}

/** Células (coluna `c`, linha `r`) de uma área, por linha. */
export function celulasDaArea(area: AreaFrente): Array<{ c: number; r: number }> {
  const saida: Array<{ c: number; r: number }> = [];
  for (let r = area.r0; r <= area.r1; r++) {
    for (let c = area.c0; c <= area.c1; c++) saida.push({ c, r });
  }
  return saida;
}

/** Uma linha da lista da tela: uma área (frente existente ou célula ainda sem frente) e a frente dela, se houver. */
export interface UnidadeTela {
  area: AreaFrente;
  frente?: FrenteModulo;
}

/** Unidades da grade: as frentes existentes e, como 1 célula cada, as células que nenhuma frente cobre. Ordem por linha e coluna. */
export function unidadesDaTela(numCol: number, numLin: number, frentes: readonly FrenteModulo[]): UnidadeTela[] {
  const cobertas = new Set<string>();
  const saida: UnidadeTela[] = [];
  for (const frente of frentes) {
    saida.push({ area: frente.area, frente });
    for (const { c, r } of celulasDaArea(frente.area)) cobertas.add(`${c},${r}`);
  }
  for (let r = 0; r < numLin; r++) {
    for (let c = 0; c < numCol; c++) {
      if (cobertas.has(`${c},${r}`)) continue;
      saida.push({ area: { id: idAreaCelula(c, r), c0: c, c1: c, r0: r, r1: r } });
    }
  }
  return saida.sort((a, b) => a.area.r0 - b.area.r0 || a.area.c0 - b.area.c0);
}
