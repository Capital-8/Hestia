import {
  armaduraEfetiva,
  findPileType,
  gerarArmaduraEstrutural,
  type ArmaduraBarra,
  type ArmaduraDef,
  type ArmaduraGerada,
  type ArmaduraTipo,
  type Element,
  type Id,
  type Project,
} from '@hestia/model';


/** Contador opcional de gerações ([fluidez] e testes de CPU). */
export const contagemGeracoesArmadura = { total: 0, porElemento: new Map<string, number>() };

/**
 * Cache por identidade do elemento e do tipo (o projeto é imutável: cada edição troca só os objetos tocados).
 * Mover, selecionar ou inserir outro elemento reaproveita a geração já feita dos elementos intactos: não recalcula o projeto inteiro.
 * Desfazer/refazer cria uma nova referência para o elemento restaurado; o índice por tipo devolve a geração anterior
 * quando o elemento restaurado é estruturalmente igual, sem recalcular.
 */
interface EntradaArmadura {
  elemento: Element;
  tipo: object;
  pileTypes: object | undefined;
  levels: object;
  gerado: ArmaduraGerada;
}

const CACHE = new WeakMap<object, EntradaArmadura>();
const POR_TIPO = new WeakMap<object, Map<string, EntradaArmadura>>();

function igualEstrutural(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!igualEstrutural(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!igualEstrutural((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/** Gera a armadura do elemento com cache por elemento + tipo; devolve o mesmo resultado enquanto nada nele mudar. */
export function gerarArmaduraComCache(project: Project, element: Element, tipo: ArmaduraTipo): ArmaduraGerada {
  const guardada = CACHE.get(element);
  if (guardada && guardada.tipo === (tipo as object) && guardada.pileTypes === project.pileTypes) return guardada.gerado;
  const porTipo = POR_TIPO.get(tipo as object);
  const anterior = porTipo?.get(element.id);
  if (
    anterior &&
    anterior.tipo === (tipo as object) &&
    anterior.pileTypes === project.pileTypes &&
    anterior.levels === project.levels &&
    igualEstrutural(anterior.elemento, element)
  ) {
    CACHE.set(element, { ...anterior, elemento: element });
    return anterior.gerado;
  }
  const gerado = gerarArmaduraEstrutural(project, element, tipo);
  contagemGeracoesArmadura.total += 1;
  contagemGeracoesArmadura.porElemento.set(element.id, (contagemGeracoesArmadura.porElemento.get(element.id) ?? 0) + 1);
  const entrada: EntradaArmadura = { elemento: element, tipo: tipo as object, pileTypes: project.pileTypes, levels: project.levels, gerado };
  CACHE.set(element, entrada);
  if (!porTipo) POR_TIPO.set(tipo as object, new Map([[element.id, entrada]]));
  else porTipo.set(element.id, entrada);
  return gerado;
}

/**
 * Cache por elemento da geração paramétrica de armaduras (`gerarArmaduraEstrutural`).
 *
 * O projeto é imutável (immer): uma edição cria só os objetos novos dos elementos/tipos alterados e preserva a identidade
 * dos demais. A chave primária é a identidade do objeto do elemento; o contexto (elevações dos níveis e tipos de estaca)
 * e as dependências (pilar vinculado a uma sapata, para o arranque) são conferidos por identidade/valor. Assim mover,
 * selecionar ou inserir um elemento regenera só o que mudou, mesmo em projetos grandes.
 */

export interface ArmaduraGeradaElemento {
  readonly barras: readonly ArmaduraBarra[];
  readonly avisos: readonly string[];
  readonly regras: readonly ArmaduraDef[];
  readonly tipo: ArmaduraTipo | undefined;
}

interface EntradaCache {
  ctx: string;
  tipo: unknown;
  deps: readonly unknown[];
  resultado: ArmaduraGeradaElemento;
}

export interface EstatisticasGeracaoArmadura {
  /** Chamadas efetivas a `gerarArmaduraEstrutural`. */
  geracoes: number;
  /** Chamadas resolvidas pelo cache sem regenerar. */
  reusos: number;
}

const cacheElemento = new WeakMap<object, EntradaCache>();
const cacheContexto = new WeakMap<Project, string>();
let geracoes = 0;
let reusos = 0;

/** Zera os contadores de geração/reuso (usado pelos testes de fluidez). */
export function zerarEstatisticasGeracaoArmadura(): void {
  geracoes = 0;
  reusos = 0;
}

/** Contadores acumulados desde o último `zerarEstatisticasGeracaoArmadura`. */
export function estatisticasGeracaoArmadura(): EstatisticasGeracaoArmadura {
  return { geracoes, reusos };
}

/** Contexto global de geração do projeto: mudanças de cota dos níveis ou dos tipos de estaca invalidam o cache. */
function contextoDoProjeto(project: Project): string {
  const salvo = cacheContexto.get(project);
  if (salvo !== undefined) return salvo;
  let ctx = '';
  try {
    const niveis = (project.levels ?? []).map((l) => [l.id, l.elevation]);
    const estacas = Object.values(project.pileTypes ?? {}).map((p) => [
      p.id,
      p.radiusM,
      p.secaoArmadura ?? null,
      p.recobrimentoMm ?? null,
      p.armadura ?? null,
    ]);
    ctx = JSON.stringify([niveis, estacas]);
  } catch {
    ctx = '';
  }
  cacheContexto.set(project, ctx);
  return ctx;
}

function tipoDoElemento(project: Project, element: Element): ArmaduraTipo | undefined {
  switch (element.kind) {
    case 'column':
      return project.columnTypes?.[element.typeId];
    case 'beam':
      return project.beamTypes?.[element.typeId];
    case 'footing':
      return project.footingTypes?.[element.typeId];
    case 'pile':
      return project.pileTypes?.[element.typeId] ?? findPileType(project, element.typeId);
    case 'wall':
      return project.wallTypes?.[element.typeId];
    case 'slab':
      return project.slabTypes?.[element.typeId];
    case 'floor':
      return project.floorTypes?.[element.typeId];
    default:
      return undefined;
  }
}

/** Dependências externas ao objeto do elemento e ao seu tipo (pilar vinculado ao arranque da sapata). */
function dependenciasDoElemento(project: Project, element: Element): readonly unknown[] {
  if (element.kind !== 'footing') return [];
  const col = element.columnId ? project.elements[element.columnId] : undefined;
  const colType = col && col.kind === 'column' ? project.columnTypes?.[col.typeId] : undefined;
  return [col, colType];
}

function mesmasDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Regras efetivas (próprias da instância ou do tipo) sem normalizar — para chamadas e conferência de UI. */
export function regrasEfetivasDoElemento(project: Project, element: Element): ArmaduraDef[] {
  const tipo = tipoDoElemento(project, element);
  const regras = armaduraEfetiva(element as unknown as { armadura?: ArmaduraDef[] }, tipo as { armadura?: ArmaduraDef[] } | undefined);
  return Array.isArray(regras) ? (regras as ArmaduraDef[]) : [];
}

/**
 * Gera (ou reaproveita do cache) a armadura de um elemento estrutural. Nunca lança; devolve as regras efetivas e o tipo
 * resolvido junto das barras para o desenho poder montar chamadas e conferir cobrimento.
 */
export function armaduraDoElementoCache(project: Project, element: Element): ArmaduraGeradaElemento {
  const tipo = tipoDoElemento(project, element);
  const ctx = contextoDoProjeto(project);
  const deps = dependenciasDoElemento(project, element);
  const chave = element as unknown as object;
  const salvo = cacheElemento.get(chave);
  if (salvo && salvo.ctx === ctx && salvo.tipo === tipo && mesmasDeps(salvo.deps, deps)) {
    reusos += 1;
    return salvo.resultado;
  }
  geracoes += 1;
  let gerado: ArmaduraGerada;
  try {
    gerado = gerarArmaduraEstrutural(project, element, tipo, { prefixoId: `${element.id}:arm` });
  } catch (err) {
    gerado = {
      barras: [],
      resumo: { pesoTotalKg: 0, porBitola: {}, porPapel: {} },
      avisos: [err instanceof Error ? err.message : String(err)],
    };
  }
  const regras = regrasEfetivasDoElemento(project, element);
  const resultado: ArmaduraGeradaElemento = {
    barras: gerado.barras,
    avisos: gerado.avisos,
    regras,
    tipo,
  };
  cacheElemento.set(chave, { ctx, tipo, deps, resultado });
  return resultado;
}

/** Apenas as barras geradas (API curta para a projeção de planta). */
export function barrasDoElementoCache(project: Project, element: Element): readonly ArmaduraBarra[] {
  return armaduraDoElementoCache(project, element).barras;
}

/** Helper de teste: identifica os ids de elementos com armadura efetiva no nível. */
export function idsComArmaduraNoNivel(project: Project, levelId: Id): Id[] {
  const out: Id[] = [];
  for (const e of Object.values(project.elements)) {
    if (!('levelId' in e) || (e as { levelId?: Id }).levelId !== levelId) continue;
    if (e.kind !== 'column' && e.kind !== 'beam' && e.kind !== 'footing') continue;
    const arm = armaduraDoElementoCache(project, e);
    if (arm.barras.length > 0) out.push(e.id);
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
