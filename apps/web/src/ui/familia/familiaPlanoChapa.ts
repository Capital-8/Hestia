import {
  ROTULOS_LISTA_CORTE_PT,
  KERF_PADRAO_MM,
  listaDoComponente,
  multiplicarLinhas,
  planoDeChapas,
  type AjusteChapa,
  type LinhaLista,
  type OrcamentoProjeto,
  type PlanoDeChapas,
  type RotulosListaCorte,
  type RotulosSvgChapa,
} from '@hestia/engine';
import type { Catalogo, Material, Project } from '@hestia/model';
import { chapaPorId } from '@hestia/model';
import { nomeDoIdentificador } from './familiaLista.ts';

/*
 * Apoio puro da "Lista de corte" e do "Plano de chapa" (E12): escopo (projeto inteiro ou um móvel), agrupamento da
 * tabela por chapa, ajustes de chapa e textos de exportação. Sem estado nem DOM: a interface só liga isto às telas.
 */

/** Valor do seletor de escopo para o projeto inteiro. */
export const ESCOPO_PROJETO = '';

/** Valor do seletor para o móvel de índice `i` do orçamento (`OrcamentoProjeto.moveis`). */
export function valorDoMovel(indice: number): string {
  return `m${indice}`;
}

/** Índice do móvel do valor do seletor, ou `null` para o projeto inteiro (e para valor que não é de móvel). */
export function indiceDoMovel(valor: string): number | null {
  const achado = /^m(\d+)$/.exec(valor);
  if (achado === null) return null;
  return Number(achado[1]);
}

export interface OpcaoEscopo {
  valor: string;
  rotulo: string;
}

/** Opções do seletor: projeto inteiro e depois um item por móvel agrupado. */
export function opcoesDeEscopo(
  orcamento: OrcamentoProjeto,
  rotuloProjeto: string,
  rotuloMovel: (nome: string, quantidade: number) => string,
): OpcaoEscopo[] {
  return [
    { valor: ESCOPO_PROJETO, rotulo: rotuloProjeto },
    ...orcamento.moveis.map((movel, indice) => ({ valor: valorDoMovel(indice), rotulo: rotuloMovel(movel.nome, movel.quantidade) })),
  ];
}

/** O valor existe nas opções? Senão o seletor volta ao projeto inteiro. */
export function escopoValido(orcamento: OrcamentoProjeto, valor: string): string {
  const indice = indiceDoMovel(valor);
  if (indice === null) return ESCOPO_PROJETO;
  return orcamento.moveis[indice] === undefined ? ESCOPO_PROJETO : valor;
}

/** Quantas unidades tem o móvel do escopo (1 para o projeto inteiro). */
export function quantidadeDoEscopo(orcamento: OrcamentoProjeto, valor: string): number {
  const indice = indiceDoMovel(valor);
  const movel = indice === null ? undefined : orcamento.moveis[indice];
  return movel === undefined ? 1 : movel.quantidade;
}

/**
 * Lista de corte do escopo: o projeto inteiro (já sem laterais compartilhadas) ou UM móvel agrupado. Com `todasUnidades`,
 * o móvel vem multiplicado pela quantidade dele no projeto; sem, é uma unidade.
 */
export function linhasDoEscopo(p: Project, orcamento: OrcamentoProjeto, valor: string, todasUnidades: boolean): LinhaLista[] {
  const indice = indiceDoMovel(valor);
  if (indice === null) return orcamento.linhas;
  const movel = orcamento.moveis[indice];
  const primeiro = movel?.ids[0];
  if (movel === undefined || primeiro === undefined) return orcamento.linhas;
  const unidade = listaDoComponente(p, primeiro);
  return todasUnidades ? multiplicarLinhas(unidade, movel.quantidade) : unidade;
}

/** Grupo da tabela: todas as linhas da mesma chapa (ou material), com a soma de peças e de área. */
export interface GrupoDeMaterial {
  chave: string;
  nome: string;
  pecas: number;
  areaM2: number;
  linhas: LinhaLista[];
}

/** Agrupa as linhas por chapa (nome do catálogo) ou, sem chapa, por material, na ordem em que cada grupo aparece. */
export function agruparPorMaterial(
  linhas: readonly LinhaLista[],
  catalogo: Catalogo,
  materiais: readonly Material[] = [],
): GrupoDeMaterial[] {
  const grupos = new Map<string, GrupoDeMaterial>();
  for (const linha of linhas) {
    const chave = linha.chapa ?? linha.material ?? '';
    let grupo = grupos.get(chave);
    if (grupo === undefined) {
      const chapa = linha.chapa === null ? undefined : chapaPorId(catalogo, linha.chapa);
      grupo = {
        chave,
        nome: chave === '' ? '—' : chapa?.nome ?? nomeDoIdentificador(catalogo, materiais, chave),
        pecas: 0,
        areaM2: 0,
        linhas: [],
      };
      grupos.set(chave, grupo);
    }
    grupo.pecas += linha.quantidade;
    grupo.areaM2 += linha.quantidade * linha.area;
    grupo.linhas.push(linha);
  }
  return [...grupos.values()];
}

/** Quantas linhas não têm chapa do catálogo (não entram no plano). */
export function linhasSemChapa(linhas: readonly LinhaLista[], catalogo: Catalogo): number {
  return linhas.filter((linha) => linha.chapa === null || chapaPorId(catalogo, linha.chapa) === undefined).length;
}

/* ------------------------------------------------------------------ ajustes por chapa */

export type AjustesPorChapa = Readonly<Record<string, AjusteChapa>>;

/** Campo editável do ajuste. */
export type CampoAjuste = keyof AjusteChapa;

/** Novo mapa de ajustes com um campo trocado; `undefined` apaga o campo (e a chapa, se ficar sem campos). Não altera o original. */
export function comAjuste(ajustes: AjustesPorChapa, chapaId: string, campo: CampoAjuste, valor: number | boolean | undefined): AjustesPorChapa {
  const atual: Record<string, unknown> = { ...(ajustes[chapaId] ?? {}) };
  if (valor === undefined) delete atual[campo];
  else atual[campo] = valor;
  const proximo: Record<string, AjusteChapa> = { ...ajustes };
  if (Object.keys(atual).length === 0) delete proximo[chapaId];
  else proximo[chapaId] = atual as AjusteChapa;
  return proximo;
}

/** Aplica o tamanho de um atalho (largura e altura juntas). */
export function comTamanho(ajustes: AjustesPorChapa, chapaId: string, largura: number, altura: number): AjustesPorChapa {
  return comAjuste(comAjuste(ajustes, chapaId, 'largura', largura), chapaId, 'altura', altura);
}

/** Volta uma chapa ao catálogo (e à serra padrão). */
export function semAjuste(ajustes: AjustesPorChapa, chapaId: string): AjustesPorChapa {
  const proximo: Record<string, AjusteChapa> = { ...ajustes };
  delete proximo[chapaId];
  return proximo;
}

/** A chapa tem algum ajuste feito pelo usuário? */
export function temAjuste(ajustes: AjustesPorChapa, chapaId: string): boolean {
  return ajustes[chapaId] !== undefined;
}

export interface MemoPlanoChapas {
  obter(linhas: readonly LinhaLista[], catalogo: Catalogo, ajustes: AjustesPorChapa): PlanoDeChapas;
  /** Quantas vezes o cálculo do plano rodou desde a criação (prova de fluidez). */
  recalculos(): number;
}

/**
 * Cache do plano por identidade de `linhas` e `catalogo` (WeakMap) e por conteúdo dos ajustes. Serve ao painel: abrir,
 * trocar de aba ou reeditar uma chapa não refaz o plano das outras nem recalcula por quadro. `calcular` é injetável nos testes.
 */
export function criarMemoDePlanoChapas(
  calcular: (linhas: readonly LinhaLista[], catalogo: Catalogo, ajustes: AjustesPorChapa) => PlanoDeChapas = planoDeChapas,
): MemoPlanoChapas {
  const cache = new WeakMap<readonly LinhaLista[], WeakMap<Catalogo, Map<string, PlanoDeChapas>>>();
  let vezes = 0;
  return {
    obter(linhas, catalogo, ajustes) {
      let porCatalogo = cache.get(linhas);
      if (porCatalogo === undefined) {
        porCatalogo = new WeakMap();
        cache.set(linhas, porCatalogo);
      }
      let porAjuste = porCatalogo.get(catalogo);
      if (porAjuste === undefined) {
        porAjuste = new Map();
        porCatalogo.set(catalogo, porAjuste);
      }
      const chave = JSON.stringify(Object.keys(ajustes).sort().map((id) => [id, ajustes[id]]));
      const existente = porAjuste.get(chave);
      if (existente !== undefined) return existente;
      vezes++;
      const plano = calcular(linhas, catalogo, ajustes);
      porAjuste.set(chave, plano);
      return plano;
    },
    recalculos: () => vezes,
  };
}

/** Valida o texto de um campo numérico: `null` quando serve, senão a chave do erro. */
export function erroDoCampo(
  campo: 'largura' | 'altura' | 'refilo' | 'kerf' | 'margem',
  valor: number,
): 'famcorte_erro_tamanho' | 'famcorte_erro_refilo' | 'famcorte_erro_serra' | 'famcorte_erro_margem' | null {
  if (!Number.isFinite(valor)) {
    if (campo === 'kerf') return 'famcorte_erro_serra';
    if (campo === 'refilo') return 'famcorte_erro_refilo';
    if (campo === 'margem') return 'famcorte_erro_margem';
    return 'famcorte_erro_tamanho';
  }
  if ((campo === 'largura' || campo === 'altura') && valor <= 0) return 'famcorte_erro_tamanho';
  if (campo === 'refilo' && valor < 0) return 'famcorte_erro_refilo';
  if (campo === 'kerf' && valor < 0) return 'famcorte_erro_serra';
  if (campo === 'margem' && valor < 0) return 'famcorte_erro_margem';
  return null;
}

export { KERF_PADRAO_MM };

/* ------------------------------------------------------------------ textos de exportação */

type ChaveCsv = 'famcorte_csv_cab_lista' | 'famcorte_csv_cab_plano' | 'famcorte_csv_veio';
type ChaveSvg = 'famcorte_svg_titulo' | 'famcorte_svg_rodape';

/** Cabeçalhos e palavras do CSV a partir do dicionário do idioma; texto com tamanho errado cai no português. */
export function rotulosDoCsv(texto: (chave: ChaveCsv) => string): { lista: RotulosListaCorte; plano: string[] } {
  const cabLista = texto('famcorte_csv_cab_lista').split('|');
  const cabPlano = texto('famcorte_csv_cab_plano').split('|');
  const veio = texto('famcorte_csv_veio').split('|');
  const lista: RotulosListaCorte = cabLista.length === 12 && veio.length === 3
    ? { cabecalho: cabLista, veio: { comprimento: veio[0]!, largura: veio[1]!, livre: veio[2]! } }
    : ROTULOS_LISTA_CORTE_PT;
  const plano = cabPlano.length === 8 ? cabPlano : ['Chapa', 'Nº da chapa', 'Peça', 'X', 'Y', 'Comprimento', 'Largura', 'Girada'];
  return { lista, plano };
}

/** Título e rodapé do SVG a partir do dicionário (os marcadores `{n}`, `{nome}`, `{aprov}`, `{pecas}` ficam para o motor). */
export function rotulosDoSvg(texto: (chave: ChaveSvg) => string): RotulosSvgChapa {
  return { titulo: texto('famcorte_svg_titulo'), rodape: texto('famcorte_svg_rodape') };
}
