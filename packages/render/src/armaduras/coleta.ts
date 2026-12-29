import {
  armaduraEfetiva,
  findPileType,
  lajeTemArmaduraApoio,
  pileTypeMap,
  type ArmaduraDef,
  type ArmaduraElemento,
  type ArmaduraTipo,
  type Element,
  type FootingType,
  type Id,
  type Project,
} from '@hestia/model';
import {
  MAX_BARRAS_PROJECAO_ARMADURA,
  type ColetaArmaduras,
  type OpcoesColetaArmaduras,
  type TipoElementoArmadura,
} from './tipos.ts';
import { gerarArmaduraComCache } from './cache.ts';

const TIPOS_ESTRUTURAIS: readonly TipoElementoArmadura[] = ['column', 'beam', 'footing', 'pile', 'wall', 'slab', 'floor'];

function tipoDoElemento(project: Project, element: Element): { estrutural?: boolean; armadura?: ArmaduraDef[] } | undefined {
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
      return project.wallTypes[element.typeId];
    case 'slab':
      return project.slabTypes[element.typeId];
    case 'floor':
      return project.floorTypes[element.typeId];
    default:
      return undefined;
  }
}

function tipoTemArmadura(project: Project, element: Element, tipo: { estrutural?: boolean; armadura?: ArmaduraDef[] }): boolean {
  const regras = armaduraEfetiva(element as unknown as ArmaduraElemento, tipo as ArmaduraTipo);
  if (Array.isArray(regras) && regras.length > 0) return true;
  if (element.kind === 'slab' && lajeTemArmaduraApoio(element)) return true;
  if (element.kind !== 'footing') return false;
  const ft = tipo as Partial<FootingType>;
  if (ft.shape !== 'blocoEstaca') return false;
  return (ft.piles ?? []).some((pl) => (findPileType(project, pl.pileTypeId).armadura?.length ?? 0) > 0);
}

/** O elemento estrutural tem armadura efetiva no seu tipo/instância (sem gerar barras). */
export function elementoEstruturalTemArmadura(project: Project, element: Element): boolean {
  if (!TIPOS_ESTRUTURAIS.includes(element.kind as TipoElementoArmadura)) return false;
  const tipo = tipoDoElemento(project, element);
  if (!tipo) return false;
  if ((element.kind === 'wall' || element.kind === 'slab' || element.kind === 'floor') && tipo.estrutural !== true) return false;
  return tipoTemArmadura(project, element, tipo);
}

function conjuntoDeIds(v: ReadonlySet<Id> | readonly Id[] | undefined): ReadonlySet<Id> | null {
  if (!v) return null;
  return v instanceof Set ? v : new Set(v);
}

/**
 * Coleta as barras paramétricas de todos os elementos estruturais do projeto que têm regras de armadura no tipo
 * (`gerarArmaduraEstrutural`), filtradas por nível, ocultação e ids. Determinística: elementos ordenados por id; a
 * ordem das barras é a do gerador. Não altera o projeto e nunca lança.
 */
export function coletarBarrasEstruturais(project: Project, opts: OpcoesColetaArmaduras = {}): ColetaArmaduras {
  const maxBarras =
    typeof opts.maxBarras === 'number' && Number.isFinite(opts.maxBarras) && opts.maxBarras >= 0
      ? Math.floor(opts.maxBarras)
      : MAX_BARRAS_PROJECAO_ARMADURA;
  const levelIds = conjuntoDeIds(opts.levelIds);
  const elementosPermitidos = opts.elementos ? new Set(opts.elementos) : null;
  const out: ColetaArmaduras = { barras: [], avisos: [], truncado: false };
  const elementos = Object.values(project.elements).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const element of elementos) {
    if (out.truncado) break;
    if (!TIPOS_ESTRUTURAIS.includes(element.kind as TipoElementoArmadura)) continue;
    if (elementosPermitidos && !elementosPermitidos.has(element.id)) continue;
    if (opts.hidden?.has(element.id)) continue;
    if (levelIds && !levelIds.has((element as { levelId?: Id }).levelId ?? '')) continue;
    const tipo = tipoDoElemento(project, element);
    if (!tipo || !tipoTemArmadura(project, element, tipo)) continue;
    if ((element.kind === 'wall' || element.kind === 'slab' || element.kind === 'floor') && tipo.estrutural !== true) continue;
    const gerado = gerarArmaduraComCache(project, element, tipo as ArmaduraTipo);
    if (gerado.avisos.length > 0) out.avisos.push(...gerado.avisos);
    for (const barra of gerado.barras) {
      if (out.barras.length >= maxBarras) {
        out.truncado = true;
        break;
      }
      out.barras.push({ elementoId: element.id, elementoKind: element.kind as TipoElementoArmadura, barra });
    }
  }
  return out;
}
