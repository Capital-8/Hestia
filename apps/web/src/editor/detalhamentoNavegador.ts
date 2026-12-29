/**
 * Organização do detalhamento no navegador: fundação, pilares, vigas, lajes e escadas (por nível), com as peças iguais numa linha
 * só, ordem natural das marcas, contadores e filtros. Só lê referências e a geometria do elemento (nada de gerar
 * armadura): abrir a categoria com centenas de peças é imediato.
 */
import {
  isColumn,
  projectSheets,
  type ElementoEstrutural,
  type Stair,
  type Id,
  type Project,
  projetoComRampas,
} from '@hestia/model';
import { compararMarcas, gruposDePecasIguais, pilhaDoPilar, textoDetalhamento, type Lang } from '@hestia/render';
import {
  ehElementoDetalhavel,
  estadoDetalhe,
  tipoDetalhavelDoElemento,
  type EstadoDetalhe,
  type TipoDetalhamento,
} from './detalhamentoEstrutural.ts';

export type CategoriaDetalhamento = 'fundacao' | 'pilar' | 'viga' | 'laje' | 'escada' | 'rampa';
export const CATEGORIAS_DETALHAMENTO: readonly CategoriaDetalhamento[] = ['fundacao', 'pilar', 'viga', 'laje', 'escada', 'rampa'];

export const categoriaDoTipo = (tipo: TipoDetalhamento): CategoriaDetalhamento =>
  tipo === 'pilar' || tipo === 'viga' || tipo === 'laje' || tipo === 'escada' || tipo === 'rampa' ? tipo : 'fundacao';

export interface LinhaDetalhamento {
  /** Peça que representa o grupo (a primeira na ordem natural das marcas). */
  id: Id;
  ids: Id[];
  tipo: TipoDetalhamento;
  categoria: CategoriaDetalhamento;
  /** "P1 – Lance 1", "V101", "P3=P4=…=P19". */
  rotulo: string;
  /** Marcas de todas as peças do grupo, em ordem natural. */
  marcas: string[];
  estado: EstadoDetalhe;
  semPrancha: boolean;
  levelId: Id;
  /** Número do lance quando o pilar tem mais de um. */
  lance?: number;
}

export interface NivelDetalhamento {
  levelId: Id;
  nome: string;
  linhas: LinhaDetalhamento[];
}

export interface GrupoCategoria {
  categoria: CategoriaDetalhamento;
  /** Linhas de todos os níveis (na fundação não há subdivisão). */
  linhas: LinhaDetalhamento[];
  niveis: NivelDetalhamento[];
  /** Contadores de PEÇAS (não de linhas). */
  total: number;
  desatualizados: number;
}

export interface FiltroDetalhamento {
  marca?: string;
  soDesatualizados?: boolean;
  soSemPrancha?: boolean;
}

/** Quantas marcas aparecem por extenso antes de encurtar com reticências. */
const MARCAS_POR_EXTENSO = 3;

export function rotuloDasMarcas(marcas: readonly string[]): string {
  const ord = [...new Set(marcas)].sort(compararMarcas);
  if (ord.length <= MARCAS_POR_EXTENSO) return ord.join('=');
  return `${ord[0]}=${ord[1]}=…=${ord[ord.length - 1]}`;
}

/** Elementos que já têm alguma vista de armadura numa prancha (por id ou por marca + tipo). */
export function elementosEmPrancha(project: Project): { ids: Set<Id>; marcas: Set<string> } {
  const ids = new Set<Id>();
  const marcas = new Set<string>();
  for (const s of projectSheets(project)) {
    for (const v of s.viewports) {
      if (v.view.kind !== 'armaduraDetail') continue;
      if (v.view.elementId !== undefined) ids.add(v.view.elementId);
      else if (v.view.marca) marcas.add(v.view.marca);
    }
  }
  return { ids, marcas };
}

interface Estrutura {
  project: Project;
  lang: Lang;
  linhas: LinhaBase[];
}

type LinhaBase = Omit<LinhaDetalhamento, 'estado' | 'semPrancha'>;

let ultima: Estrutura | null = null;

/** Linhas sem o estado (só dependem do projeto): montadas uma vez por versão do projeto. */
function linhasDoProjeto(project: Project, lang: Lang): LinhaBase[] {
  if (ultima?.project === project && ultima.lang === lang) return ultima.linhas;
  const linhas: LinhaBase[] = [];
  const visto = projetoComRampas(project);
  for (const g of gruposDePecasIguais(project).lista) {
    const e = visto.elements[g.ids[0]!];
    if (!e || !ehElementoDetalhavel(e)) continue;
    const tipo = tipoDetalhavelDoElemento(visto, e);
    if (!tipo) continue;
    const lance = lanceDoPilar(project, e);
    const rotulo = lance === undefined ? rotuloDasMarcas(g.marcas) : `${rotuloDasMarcas(g.marcas)} – ${textoDetalhamento(lang, 'lanceTitulo')} ${lance}`;
    linhas.push({
      id: g.ids[0]!,
      ids: g.ids,
      tipo,
      categoria: categoriaDoTipo(tipo),
      rotulo,
      marcas: g.marcas,
      levelId: (e as { levelId: Id }).levelId,
      ...(lance === undefined ? {} : { lance }),
    });
  }
  linhas.sort((a, b) => compararMarcas(a.marcas[0]!, b.marcas[0]!) || (a.lance ?? 0) - (b.lance ?? 0) || (a.id < b.id ? -1 : 1));
  ultima = { project, lang, linhas };
  return linhas;
}

function lanceDoPilar(project: Project, e: ElementoEstrutural | Stair): number | undefined {
  if (!isColumn(e)) return undefined;
  const pilha = pilhaDoPilar(project, e);
  return pilha.length > 1 ? pilha.findIndex((l) => l.coluna.id === e.id) + 1 : undefined;
}

const passaFiltro = (l: LinhaDetalhamento, f: FiltroDetalhamento): boolean => {
  const q = f.marca?.trim().toLocaleLowerCase() ?? '';
  if (q !== '' && !l.marcas.some((m) => m.toLocaleLowerCase().includes(q))) return false;
  if (f.soDesatualizados && l.estado !== 'desatualizado') return false;
  if (f.soSemPrancha && !l.semPrancha) return false;
  return true;
};

/** Árvore do detalhamento, já filtrada. Os contadores contam as peças das linhas que passaram no filtro. */
export function arvoreDeDetalhamento(project: Project, filtro: FiltroDetalhamento = {}, lang: Lang = project.lang ?? 'pt'): GrupoCategoria[] {
  const prancha = elementosEmPrancha(project);
  const linhas: LinhaDetalhamento[] = linhasDoProjeto(project, lang)
    .map((l) => ({
      ...l,
      // O desenho é o da representante (as peças iguais têm o mesmo); só ela é gerada.
      estado: estadoDetalhe(project, l.id),
      semPrancha: !l.ids.some((id) => prancha.ids.has(id)) && !l.marcas.some((m) => prancha.marcas.has(m)),
    }))
    .filter((l) => passaFiltro(l, filtro));
  const elevacao = new Map(project.levels.map((n) => [n.id, n]));
  return CATEGORIAS_DETALHAMENTO.map((categoria) => {
    const da = linhas.filter((l) => l.categoria === categoria);
    const porNivel = new Map<Id, LinhaDetalhamento[]>();
    if (categoria !== 'fundacao') {
      for (const l of da) {
        const g = porNivel.get(l.levelId);
        if (g) g.push(l);
        else porNivel.set(l.levelId, [l]);
      }
    }
    const niveis = [...porNivel.entries()]
      .sort(([a], [b]) => (elevacao.get(a)?.elevation ?? 0) - (elevacao.get(b)?.elevation ?? 0))
      .map(([levelId, ls]) => ({ levelId, nome: elevacao.get(levelId)?.name ?? levelId, linhas: ls }));
    const total = da.reduce((n, l) => n + l.ids.length, 0);
    const desatualizados = da.filter((l) => l.estado === 'desatualizado').reduce((n, l) => n + l.ids.length, 0);
    return { categoria, linhas: da, niveis, total, desatualizados };
  });
}

/** Linha (grupo de peças iguais) a que um elemento pertence. */
export function linhaDoElemento(project: Project, elementoId: Id, lang: Lang = project.lang ?? 'pt'): LinhaBase | undefined {
  return linhasDoProjeto(project, lang).find((l) => l.ids.includes(elementoId));
}
