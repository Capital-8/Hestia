import { encontrarVao } from './caixaria.ts';
import { areasSeSobrepoem, type AreaFrente } from './frentesGrade.ts';
import {
  definirFrente,
  folhasDaCaixaria,
  gradeDaCaixaria,
  idAreaCelula,
  type AberturaFolha,
  type FrenteModulo,
  type MedidasFrentes,
} from './frentesModulo.ts';
import { folhaDoVaoNaGrade, type FolhaVao } from './frenteModoTres.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Vão → frente, para os botões Porta e Gavetas do 3D quando a família tem frentes. Funções puras, sem tela.
 *
 * O clique entrega o id de um vão. O picking do 3D pode pegar um vão que não é folha (o maior vão perto da borda):
 * então o vão é resolvido para a FOLHA do lado clicado (`folhaDoVaoClicado`). A frente que vale é a que cobre a folha;
 * sem frente nenhuma cobrindo, nasce uma frente com a área da folha.
 */

/** Lado do clique dentro do vão (o mesmo `ladoHorizontal` do 3D). */
export type LadoVao = 'esquerda' | 'direita';

/** Modo do botão que define a frente: porta ou gavetas. */
export type ModoTipoFrente = 'porta' | 'gavetas';

/** Opções do botão: folhas e correr (porta), lado de abertura (porta de 1 folha) e quantidade (gavetas). */
export interface OpcoesTipoFrente {
  /** Porta de giro: 1 ou 2 folhas. Porta de correr: 2 a 4. Padrão 1. */
  folhas?: number;
  correr?: boolean;
  /** Lado da dobradiça na porta de 1 folha (padrão 'esquerda'). */
  lado?: AberturaFolha;
  /** Gavetas: quantas gavetas (padrão 3, o mesmo do modelo). */
  quantidade?: number;
}

/** Campos de tipo de uma frente, sem id nem área: só os campos do tipo vêm preenchidos. */
export type DadosTipoFrente = Omit<FrenteModulo, 'id' | 'area'>;

const QUANTIDADE_GAVETAS_MODELO = 3;

/**
 * Tipo que o botão grava na frente. Porta de 1 folha leva `abre`; porta de giro de 2 folhas leva `correr: false`;
 * porta de correr leva `correr: true` (sem `abre`); gavetas levam `quantidade`. Campos ausentes não aparecem no objeto.
 */
export function tipoDeFrenteDoModo(modo: ModoTipoFrente, opcoes: OpcoesTipoFrente): DadosTipoFrente {
  if (modo === 'gavetas') return { tipo: 'gavetas', quantidade: opcoes.quantidade ?? QUANTIDADE_GAVETAS_MODELO };
  const folhas = opcoes.folhas ?? 1;
  if (opcoes.correr === true) return { tipo: 'porta', folhas, correr: true };
  if (folhas === 1) return { tipo: 'porta', folhas: 1, abre: opcoes.lado ?? 'esquerda' };
  return { tipo: 'porta', folhas, correr: false };
}

/**
 * Folha do vão clicado. Vão folha devolve ele mesmo; vão com divisão devolve a folha da borda do lado clicado (a mais à
 * esquerda ou a mais à direita, descendo pela árvore). É aproximado: numa divisão de empilhamento (eixo z) a folha de
 * baixo ou de cima é a da ponta. `null` quando o id não existe na árvore.
 */
export function folhaDoVaoClicado(cx: Caixaria, vaoId: string, lado: LadoVao): string | null {
  const achado = encontrarVao(cx.raiz, vaoId);
  if (achado === null) return null;
  let vao = achado.vao;
  while (vao.divisao !== undefined && vao.filhos !== undefined && vao.filhos.length > 0) {
    const filhos = vao.filhos;
    vao = lado === 'esquerda' ? filhos[0]! : filhos[filhos.length - 1]!;
  }
  return vao.id;
}

/** Células da grade (com as linhas extras) que a folha ocupa; `null` se a folha não tem célula na grade. */
function celulasDaFolha(cx: Caixaria, folhaId: string, medidas: MedidasFrentes): FolhaVao | null {
  const esp = medidas.esp ?? 18;
  const folha = folhasDaCaixaria(cx, medidas.L, medidas.A, esp).find((f) => f.id === folhaId);
  if (folha === undefined) return null;
  const grade = gradeDaCaixaria(cx, medidas.L, medidas.A, 0, esp);
  return folhaDoVaoNaGrade({ id: folhaId, x0: folha.x0, x1: folha.x1, z0: folha.z0, z1: folha.z1 }, grade);
}

/**
 * Frente que cobre a FOLHA de id `vaoId` (a área da frente tem célula em comum com as células da folha). Só vale para
 * folha: vão com divisão devolve `null` (use `folhaDoVaoClicado` antes). Sem `frentes` no registro, `null`.
 */
export function frenteDoVao(cx: Caixaria, vaoId: string, medidas: MedidasFrentes): FrenteModulo | null {
  if (cx.frentes === undefined) return null;
  const celulas = celulasDaFolha(cx, vaoId, medidas);
  if (celulas === null) return null;
  return cx.frentes.frentes.find((f) => areasSeSobrepoem(f.area, celulas)) ?? null;
}

/** Id livre para uma frente nova na área de célula (c, r); repete o padrão de `idAreaCelula` com sufixo se já houver. */
function idLivreDaArea(cx: Caixaria, c: number, r: number): string {
  const base = idAreaCelula(c, r);
  const usados = new Set((cx.frentes?.frentes ?? []).map((f) => f.id));
  let id = base;
  for (let n = 2; usados.has(id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * Grava o tipo no 3D: resolve o vão clicado para a folha do lado, acha a frente que a cobre e define o tipo dela. Se
 * nenhuma frente cobre a folha, cria uma frente com a área da folha já com o tipo. Devolve o motivo da recusa (a caixa
 * não muda) ou `null`. Não mexe nas divisões nem no preenchimento dos vãos.
 */
export function definirTipoNoVao(
  cx: Caixaria,
  vaoId: string,
  lado: LadoVao,
  medidas: MedidasFrentes,
  dados: DadosTipoFrente,
): string | null {
  const folhaId = folhaDoVaoClicado(cx, vaoId, lado);
  if (folhaId === null) return 'vão não existe';
  const celulas = celulasDaFolha(cx, folhaId, medidas);
  if (celulas === null) return 'vão sem células na grade';
  const grade = gradeDaCaixaria(cx, medidas.L, medidas.A, 0, medidas.esp ?? 18);
  const existente = frenteDoVao(cx, folhaId, medidas);
  const area: AreaFrente = existente !== null
    ? { ...existente.area }
    : { id: idLivreDaArea(cx, celulas.c0, celulas.r0), c0: celulas.c0, c1: celulas.c1, r0: celulas.r0, r1: celulas.r1 };
  const frente: FrenteModulo = { ...dados, id: existente?.id ?? area.id, area };
  return definirFrente(cx, frente, grade.xs.length - 1, grade.zs.length - 1);
}
