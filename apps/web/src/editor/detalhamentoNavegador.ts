/**
 * Organização do detalhamento no navegador: fundação, pilares, vigas e lajes (por nível), com as peças iguais numa linha
 * só, ordem natural das marcas, contadores e filtros. Só lê referências e a geometria do elemento (nada de gerar
 * armadura): abrir a categoria com centenas de peças é imediato.
 */
import {
  apoiosIntermediariosDaViga,
  columnElevationSpan,
  isBeam,
  isColumn,
  isFooting,
  isSlab,
  projectSheets,
  type ElementoEstrutural,
  type Id,
  type Project,
} from '@hestia/model';
import { pilhaDoPilar, textoDetalhamento, type Lang } from '@hestia/render';
import {
  estadoDetalhe,
  listarDetalhamentos,
  marcaDoElementoDetalhavel,
  type EstadoDetalhe,
  type ItemDetalhamento,
  type TipoDetalhamento,
} from './detalhamentoEstrutural.ts';

export type CategoriaDetalhamento = 'fundacao' | 'pilar' | 'viga' | 'laje';
export const CATEGORIAS_DETALHAMENTO: readonly CategoriaDetalhamento[] = ['fundacao', 'pilar', 'viga', 'laje'];

export const categoriaDoTipo = (tipo: TipoDetalhamento): CategoriaDetalhamento =>
  tipo === 'pilar' ? 'pilar' : tipo === 'viga' ? 'viga' : tipo === 'laje' ? 'laje' : 'fundacao';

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

const COLATOR = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });
export const compararMarcas = (a: string, b: string): number => COLATOR.compare(a, b);

/** Quantas marcas aparecem por extenso antes de encurtar com reticências. */
const MARCAS_POR_EXTENSO = 3;

export function rotuloDasMarcas(marcas: readonly string[]): string {
  if (marcas.length <= MARCAS_POR_EXTENSO) return marcas.join('=');
  return `${marcas[0]}=${marcas[1]}=…=${marcas[marcas.length - 1]}`;
}

const mm = (v: number): number => Math.round(v * 1000);

/** Campos que distinguem uma peça da outra sem mudar o desenho (identidade e posição). */
const FORA_DA_ASSINATURA = new Set(['id', 'mark', 'marca', 'order', 'at', 'a', 'b', 'rotation', 'columnId', 'boundary', 'holes', 'ifcGuid', 'guid']);

function corpoDoElemento(e: ElementoEstrutural): string {
  return JSON.stringify(e, (k, v: unknown) => (FORA_DA_ASSINATURA.has(k) ? undefined : v));
}

/**
 * Assinatura do desenho de uma peça: tipo, nível, parâmetros próprios (inclusive armadura sobrescrita) e a geometria que
 * o desenho lê (vão e apoios da viga, altura e posição na pilha do pilar, pilar sobre a sapata, contorno da laje).
 * Conservadora: na dúvida, as peças ficam em linhas separadas.
 */
function assinaturaDaPeca(project: Project, e: ElementoEstrutural, tipo: TipoDetalhamento, apoios: IndiceApoios): string {
  const partes: (string | number)[] = [tipo, corpoDoElemento(e)];
  if (isBeam(e)) {
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const L = Math.hypot(dx, dy);
    partes.push(mm(L));
    for (const a of apoiosIntermediariosDaViga(project, e)) partes.push(`i${mm(a.s)}`);
    for (const ponta of [e.a, e.b]) partes.push(apoios.emTorno(ponta, e.levelId));
  } else if (isColumn(e)) {
    const s = columnElevationSpan(project, e);
    const pilha = pilhaDoPilar(project, e);
    partes.push(mm(s.height), pilha.findIndex((l) => l.coluna.id === e.id), pilha.length, apoios.fundacaoSob(e.id));
    for (const l of pilha) if (l.coluna.id !== e.id) partes.push(`${l.coluna.typeId}:${mm(l.z1 - l.z0)}`);
  } else if (isFooting(e)) {
    const col = e.columnId ? project.elements[e.columnId] : undefined;
    if (col && isColumn(col)) partes.push(col.typeId, mm(col.at.x - e.at.x), mm(col.at.y - e.at.y), mm(col.rotation - e.rotation));
    else partes.push('sem-pilar');
  } else if (isSlab(e)) {
    const o = e.boundary[0]!;
    partes.push(e.boundary.map((q) => `${mm(q.x - o.x)},${mm(q.y - o.y)}`).join(';'), JSON.stringify((e.holes ?? []).map((h) => h.map((q) => [mm(q.x - o.x), mm(q.y - o.y)]))));
    // Negativas e continuidade dependem das lajes vizinhas: só juntar lajes iguais isoladas seria enganoso, então cada uma é uma linha.
    partes.push(e.id);
  }
  return partes.join('|');
}

interface IndiceApoios {
  emTorno: (p: { x: number; y: number }, levelId: Id) => string;
  fundacaoSob: (columnId: Id) => string;
}

/** Índice (uma varredura) dos pilares por célula e das fundações por pilar. */
function indexarApoios(project: Project): IndiceApoios {
  const celula = (v: number): number => Math.floor(v);
  const grade = new Map<string, { x: number; y: number; typeId: Id }[]>();
  const fundacoes = new Map<Id, string>();
  for (const e of Object.values(project.elements)) {
    if (!e) continue;
    if (isColumn(e)) {
      const k = `${celula(e.at.x)},${celula(e.at.y)}`;
      const g = grade.get(k);
      const item = { x: e.at.x, y: e.at.y, typeId: e.typeId };
      if (g) g.push(item);
      else grade.set(k, [item]);
    } else if (isFooting(e) && e.columnId) fundacoes.set(e.columnId, e.typeId);
  }
  return {
    emTorno: (p) => {
      const achados: string[] = [];
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const c of grade.get(`${celula(p.x) + i},${celula(p.y) + j}`) ?? []) {
            const d = Math.hypot(c.x - p.x, c.y - p.y);
            if (d < 0.6) achados.push(`${c.typeId}@${mm(d)}`);
          }
      return achados.length ? achados.sort()[0]! : 'livre';
    },
    fundacaoSob: (id) => fundacoes.get(id) ?? '',
  };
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
  const apoios = indexarApoios(project);
  const grupos = new Map<string, { item: ItemDetalhamento; marca: string }[]>();
  for (const item of listarDetalhamentos(project)) {
    const chave = assinaturaDaPeca(project, item.elemento, item.tipo, apoios);
    const g = grupos.get(chave);
    const marca = marcaDoPilarOuPeca(project, item);
    if (g) g.push({ item, marca });
    else grupos.set(chave, [{ item, marca }]);
  }
  const linhas: LinhaBase[] = [];
  for (const g of grupos.values()) {
    g.sort((a, b) => compararMarcas(a.marca, b.marca) || (a.item.id < b.item.id ? -1 : 1));
    const primeiro = g[0]!.item;
    const marcas = [...new Set(g.map((x) => x.marca))];
    const lance = lanceDoPilar(project, primeiro.elemento);
    const rotulo = lance === undefined ? rotuloDasMarcas(marcas) : `${rotuloDasMarcas(marcas)} – ${textoDetalhamento(lang, 'lanceTitulo')} ${lance}`;
    linhas.push({
      id: primeiro.id,
      ids: g.map((x) => x.item.id),
      tipo: primeiro.tipo,
      categoria: categoriaDoTipo(primeiro.tipo),
      rotulo,
      marcas,
      levelId: (primeiro.elemento as { levelId: Id }).levelId,
      ...(lance === undefined ? {} : { lance }),
    });
  }
  linhas.sort((a, b) => compararMarcas(a.marcas[0]!, b.marcas[0]!) || (a.lance ?? 0) - (b.lance ?? 0) || (a.id < b.id ? -1 : 1));
  ultima = { project, lang, linhas };
  return linhas;
}

function lanceDoPilar(project: Project, e: ElementoEstrutural): number | undefined {
  if (!isColumn(e)) return undefined;
  const pilha = pilhaDoPilar(project, e);
  return pilha.length > 1 ? pilha.findIndex((l) => l.coluna.id === e.id) + 1 : undefined;
}

/** Marca mostrada: no pilar de vários lances, a do lance mais baixo (a mesma do título da folha). */
function marcaDoPilarOuPeca(project: Project, item: ItemDetalhamento): string {
  const e = item.elemento;
  if (isColumn(e)) {
    const pilha = pilhaDoPilar(project, e);
    if (pilha.length > 1) return marcaDoElementoDetalhavel(pilha[0]!.coluna);
  }
  return item.marca;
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
      estado: (l.ids.every((id) => estadoDetalhe(project, id) === 'atualizado') ? 'atualizado' : 'desatualizado') as EstadoDetalhe,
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

/** Marcas das OUTRAS peças iguais (para o título do desenho: P3=P4=P5). */
export function marcasIguaisDe(project: Project, elementoId: Id): string[] {
  const l = linhaDoElemento(project, elementoId);
  if (!l || l.ids.length < 2) return [];
  const e = project.elements[elementoId];
  if (!e) return [];
  const propria = marcaDoPilarOuPeca(project, { id: elementoId, tipo: l.tipo, marca: marcaDoElementoDetalhavel(e as ElementoEstrutural), elemento: e as ElementoEstrutural });
  return l.marcas.filter((m) => m !== propria);
}
