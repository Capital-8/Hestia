/**
 * Peças iguais: as que geram o mesmo desenho (mesmo tipo, armadura e geometria lida pelo gerador) viram um grupo só,
 * com as marcas juntas no título (P3=P4=P5). Só lê referências e a geometria das peças, sem gerar armadura, e guarda o
 * resultado por versão do projeto. Conservadora: na dúvida, as peças ficam separadas.
 */
import {
  apoiosIntermediariosDaViga,
  columnElevationSpan,
  isBeam,
  isColumn,
  footingTypeMap,
  isFooting,
  isPile,
  isSlab,
  isStair,
  projetoComRampas,
  stairBaseZ,
  stairTopZ,
  type Column,
  type ElementoEstrutural,
  type Id,
  type Project,
  type Stair,
} from '@hestia/model';
import { pilhaDoPilar } from './pilarPilha.ts';
import { apoiosDaViga } from './vigaDados.ts';
import { marcasDeExibicao } from './marcas.ts';

export interface GrupoIguais {
  /** Peças do grupo, na ordem natural das marcas; a primeira é a representante. */
  ids: Id[];
  /** Marcas mostradas (sem repetição), em ordem natural. */
  marcas: string[];
}

const COLATOR = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });
export const compararMarcas = (a: string, b: string): number => COLATOR.compare(a, b);

/** Marca estrutural exibida: `marca`, depois `mark`, depois a automática do projeto (ou o id sem projeto). */
export function marcaDaPeca(e: ElementoEstrutural | Stair, project?: Project): string {
  if (project) {
    const auto = marcasDeExibicao(project).get(e.id);
    if (auto) return auto;
  }
  const marcaExplicita = (e as { marca?: unknown }).marca;
  const marca = typeof marcaExplicita === 'string' ? marcaExplicita.trim() : '';
  if (marca !== '') return marca;
  const mark = typeof (e as { mark?: unknown }).mark === 'string' ? (e as { mark: string }).mark.trim() : '';
  return mark || e.id;
}

/** Marca da peça no título: no pilar de vários lances, a do lance mais baixo. */
export function marcaDeTitulo(project: Project, e: ElementoEstrutural | Stair): string {
  if (isColumn(e)) {
    const pilha = pilhaDoPilar(project, e);
    if (pilha.length > 1) return marcaDaPeca(pilha[0]!.coluna, project);
  }
  return marcaDaPeca(e, project);
}

const mm = (v: number): number => Math.round(v * 1000);

/** Campos que distinguem uma peça da outra sem mudar o desenho (identidade e posição). */
const FORA_DA_ASSINATURA = new Set(['id', 'mark', 'marca', 'order', 'comments', 'name', 'at', 'a', 'b', 'rotation', 'columnId', 'boundary', 'holes', 'ifcGuid', 'guid']);

const corpo = (e: ElementoEstrutural | Stair): string => JSON.stringify(e, (k, v: unknown) => (FORA_DA_ASSINATURA.has(k) ? undefined : v));

const detalhavel = (e: unknown): e is ElementoEstrutural | Stair => {
  const el = e as Parameters<typeof isBeam>[0];
  return isBeam(el) || isColumn(el) || isFooting(el) || isPile(el) || isSlab(el) || isStair(el);
};

interface Apoios {
  emTorno: (p: { x: number; y: number }, levelId: Id) => string;
  fundacaoSob: (columnId: Id) => string;
}

/** Índice (uma varredura) dos pilares por célula e das fundações por pilar. */
function indexarApoios(project: Project): Apoios {
  const celula = (v: number): number => Math.floor(v);
  const grade = new Map<string, Column[]>();
  const fundacoes = new Map<Id, string>();
  for (const e of Object.values(project.elements)) {
    if (!e) continue;
    if (isColumn(e)) {
      const k = `${celula(e.at.x)},${celula(e.at.y)}`;
      const g = grade.get(k);
      if (g) g.push(e);
      else grade.set(k, [e]);
    } else if (isFooting(e) && e.columnId) fundacoes.set(e.columnId, corpo(e));
  }
  return {
    emTorno: (p) => {
      const achados: string[] = [];
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const c of grade.get(`${celula(p.x) + i},${celula(p.y) + j}`) ?? []) {
            const d = Math.hypot(c.at.x - p.x, c.at.y - p.y);
            if (d < 0.6) achados.push(`${c.typeId}@${mm(d)}`);
          }
      return achados.length ? achados.sort()[0]! : 'livre';
    },
    fundacaoSob: (id) => fundacoes.get(id) ?? '',
  };
}

function assinatura(project: Project, e: ElementoEstrutural | Stair, apoios: Apoios): string {
  const partes: (string | number)[] = [corpo(e)];
  if (isBeam(e)) {
    const comprimento = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
    partes.push(mm(comprimento));
    // A largura ao longo do eixo (pilar girado) muda cotas e zonas de emenda, nas pontas e no meio.
    for (const a of apoiosDaViga(project, e, comprimento)) partes.push(`p${mm(a.s)}:${mm(a.larguraM)}:${a.tipo ?? 'pilar'}`);
    for (const a of apoiosIntermediariosDaViga(project, e)) partes.push(`i${mm(a.s)}:${mm(a.larguraM)}:${a.tipo}`);
    for (const ponta of [e.a, e.b]) partes.push(apoios.emTorno(ponta, e.levelId));
  } else if (isColumn(e)) {
    const pilha = pilhaDoPilar(project, e);
    partes.push(mm(columnElevationSpan(project, e).height), pilha.findIndex((l) => l.coluna.id === e.id), pilha.length, apoios.fundacaoSob(e.id));
    for (const l of pilha) if (l.coluna.id !== e.id) partes.push(`${corpo(l.coluna)}:${mm(l.z1 - l.z0)}`);
  } else if (isFooting(e)) {
    const col = e.columnId ? project.elements[e.columnId] : undefined;
    // Na sapata o detalhe lê do pilar a seção e a posição relativa: o topo do lance não muda o desenho e não separa
    // grupos iguais (S2=S5=S10=S11=S12). O bloco sobre estacas continua com a assinatura completa do pilar.
    const bloco = footingTypeMap(project)[e.typeId]?.shape === 'blocoEstaca';
    if (col && isColumn(col)) {
      if (bloco) partes.push(corpo(col));
      else partes.push(col.typeId);
      partes.push(mm(col.at.x - e.at.x), mm(col.at.y - e.at.y), mm(col.rotation - e.rotation));
    } else partes.push('sem-pilar');
  } else if (isSlab(e)) {
    // Negativas e continuidade dependem das lajes vizinhas: cada laje é um grupo próprio.
    partes.push(e.id);
  } else if (isStair(e)) {
    // Cota de base e topo e geometria dos lances/patamares definem o desenho da escada.
    partes.push(mm(stairBaseZ(project, e)), mm(stairTopZ(project, e)));
  }
  return partes.join('|');
}

interface Grupos {
  lista: GrupoIguais[];
  porId: Map<Id, GrupoIguais>;
}

const CACHE = new WeakMap<Project['elements'], { project: Project; grupos: Grupos }>();

/** Grupos de peças iguais do projeto inteiro (uma vez por versão do projeto). */
export function gruposDePecasIguais(project: Project): { lista: readonly GrupoIguais[]; porId: ReadonlyMap<Id, GrupoIguais> } {
  project = projetoComRampas(project);
  const salvo = CACHE.get(project.elements);
  if (salvo?.project === project) return salvo.grupos;
  const apoios = indexarApoios(project);
  const porAssinatura = new Map<string, { id: Id; marca: string }[]>();
  for (const e of Object.values(project.elements)) {
    if (!e || !detalhavel(e)) continue;
    const chave = assinatura(project, e, apoios);
    const item = { id: e.id, marca: marcaDeTitulo(project, e) };
    const g = porAssinatura.get(chave);
    if (g) g.push(item);
    else porAssinatura.set(chave, [item]);
  }
  const grupos: Grupos = { lista: [], porId: new Map() };
  for (const g of porAssinatura.values()) {
    g.sort((a, b) => compararMarcas(a.marca, b.marca) || (a.id < b.id ? -1 : 1));
    const grupo: GrupoIguais = { ids: g.map((x) => x.id), marcas: [...new Set(g.map((x) => x.marca))] };
    grupos.lista.push(grupo);
    for (const x of g) grupos.porId.set(x.id, grupo);
  }
  CACHE.set(project.elements, { project, grupos });
  return grupos;
}

/** Quantas marcas o título mostra por extenso antes de encurtar e contar as peças. */
const MARCAS_NO_TITULO = 6;

/** Título de um desenho que vale para várias peças: "P3=P4=P5"; muitas peças viram "P3=P4=…=P19 (12x)". */
export function tituloDeIguais(marca: string, iguais: readonly string[] | undefined): string {
  const marcas = [...new Set([marca, ...(iguais ?? [])])].sort(compararMarcas);
  if (marcas.length <= MARCAS_NO_TITULO) return marcas.join('=');
  return `${marcas[0]}=${marcas[1]}=…=${marcas[marcas.length - 1]} (${marcas.length}x)`;
}

/** Marcas das OUTRAS peças iguais à dada (vazio quando é única). */
export function marcasIguaisDoElemento(project: Project, id: Id): string[] {
  const g = gruposDePecasIguais(project).porId.get(id);
  const e = project.elements[id];
  if (!g || g.ids.length < 2 || !e) return [];
  const propria = marcaDeTitulo(project, e as ElementoEstrutural | Stair);
  return g.marcas.filter((m) => m !== propria);
}
