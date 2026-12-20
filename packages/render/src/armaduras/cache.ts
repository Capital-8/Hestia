import { gerarArmaduraEstrutural, type ArmaduraGerada, type ArmaduraTipo, type Element, type Project } from '@hestia/model';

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
