import {
  armaduraEfetiva,
  estatisticasCacheArmadura,
  gerarArmaduraEstrutural,
  pileTypeMap,
  type ArmaduraBarra,
  type ArmaduraDef,
  type ArmaduraGerada,
  type ArmaduraTipo,
  type Element,
  type Id,
  type Project,
} from '@hestia/model';

/**
 * Adaptador único sobre o cache por elemento de `gerarArmaduraEstrutural` (modelo).
 *
 * O modelo já guarda cada geração validada contra as dependências reais do elemento (tipo, regras efetivas, recobrimento,
 * prefixo, cotas, aberturas, estacas e pilar vinculado). Manter outro cache aqui duplicava a checagem e, pior, podia
 * reaproveitar um resultado velho quando uma dependência mudava. Este módulo só expõe a API e os contadores de fluidez
 * usados pelo desenho 3D, pela projeção 2D e pela planta, sem guardar uma segunda geração.
 */

/** Contador opcional de gerações ([fluidez] e testes de CPU). */
export const contagemGeracoesArmadura = { total: 0, porElemento: new Map<string, number>() };

interface ResultadoDaChamada {
  gerado: ArmaduraGerada;
  /** Verdadeiro quando a chamada veio do cache (sem gerar). */
  reuso: boolean;
}

/** Chama a geração única do modelo e classifica a chamada pela variação dos contadores do cache dele. */
function gerarComCacheDoModelo(
  project: Project,
  element: Element,
  tipo: ArmaduraTipo | undefined,
  opts?: { prefixoId?: string },
): ResultadoDaChamada {
  const antes = estatisticasCacheArmadura();
  const gerado = gerarArmaduraEstrutural(project, element, tipo, opts ?? {});
  const depois = estatisticasCacheArmadura();
  const reuso = depois.acertos > antes.acertos;
  if (!reuso) {
    contagemGeracoesArmadura.total += 1;
    contagemGeracoesArmadura.porElemento.set(element.id, (contagemGeracoesArmadura.porElemento.get(element.id) ?? 0) + 1);
  }
  return { gerado, reuso };
}

/** Gera a armadura do elemento com o cache único do modelo; devolve o mesmo resultado enquanto nada nele mudar. */
export function gerarArmaduraComCache(project: Project, element: Element, tipo: ArmaduraTipo): ArmaduraGerada {
  return gerarComCacheDoModelo(project, element, tipo).gerado;
}

/** Vista da geração para o desenho (barras + regras efetivas + tipo), reutilizada pelo objeto gerado do cache único. */
export interface ArmaduraGeradaElemento {
  readonly barras: readonly ArmaduraBarra[];
  readonly avisos: readonly string[];
  readonly regras: readonly ArmaduraDef[];
  readonly tipo: ArmaduraTipo | undefined;
}

export interface EstatisticasGeracaoArmadura {
  /** Chamadas efetivas a `gerarArmaduraEstrutural`. */
  geracoes: number;
  /** Chamadas resolvidas pelo cache sem regenerar. */
  reusos: number;
}

const vistaDoGerado = new WeakMap<object, ArmaduraGeradaElemento>();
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

function tipoDoElemento(project: Project, element: Element): ArmaduraTipo | undefined {
  switch (element.kind) {
    case 'column':
      return project.columnTypes?.[element.typeId];
    case 'beam':
      return project.beamTypes?.[element.typeId];
    case 'footing':
      return project.footingTypes?.[element.typeId];
    case 'pile':
      return pileTypeMap(project)[element.typeId];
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

/** Regras efetivas (próprias da instância ou do tipo) sem normalizar — para chamadas e conferência de UI. */
export function regrasEfetivasDoElemento(project: Project, element: Element): ArmaduraDef[] {
  const tipo = tipoDoElemento(project, element);
  const regras = armaduraEfetiva(element as unknown as { armadura?: ArmaduraDef[] }, tipo as { armadura?: ArmaduraDef[] } | undefined);
  return Array.isArray(regras) ? (regras as ArmaduraDef[]) : [];
}

/**
 * Gera (ou reaproveita do cache único) a armadura de um elemento estrutural. Nunca lança; devolve as regras efetivas e o
 * tipo resolvido junto das barras para o desenho poder montar chamadas e conferir cobrimento.
 */
export function armaduraDoElementoCache(project: Project, element: Element): ArmaduraGeradaElemento {
  const tipo = tipoDoElemento(project, element);
  let resultadoDaChamada: ResultadoDaChamada;
  try {
    resultadoDaChamada = gerarComCacheDoModelo(project, element, tipo, { prefixoId: `${element.id}:arm` });
  } catch (err) {
    const gerado: ArmaduraGerada = {
      barras: [],
      resumo: { pesoTotalKg: 0, porBitola: {}, porPapel: {} },
      avisos: [err instanceof Error ? err.message : String(err)],
    };
    geracoes += 1;
    return {
      barras: gerado.barras,
      avisos: gerado.avisos,
      regras: regrasEfetivasDoElemento(project, element),
      tipo,
    };
  }
  if (resultadoDaChamada.reuso) reusos += 1;
  else geracoes += 1;
  const gerado = resultadoDaChamada.gerado;
  const existente = vistaDoGerado.get(gerado as object);
  if (existente) return existente;
  const resultado: ArmaduraGeradaElemento = {
    barras: gerado.barras,
    avisos: gerado.avisos,
    regras: regrasEfetivasDoElemento(project, element),
    tipo,
  };
  vistaDoGerado.set(gerado as object, resultado);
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
