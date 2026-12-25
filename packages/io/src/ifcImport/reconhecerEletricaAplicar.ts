import {
  isComponent,
  isGeneric,
  levelElevation,
  type Command,
  type Component,
  type Familia,
  type Generic,
  type Id,
  type Project,
} from '@hestia/model';
import { familiaPara, limitesLocais, rotacionar2D } from './reconhecerEletricaGeometria.ts';

function centroDaMalha(g: Generic): { x: number; y: number; z: number } {
  const p = g.mesh.positions;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < p.length; i += 3) {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (minX === Infinity) return { x: 0, y: 0, z: 0 };
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 };
}

function componenteDoGenerico(
  project: Project,
  familia: Familia,
  typeId: string | null,
  g: Generic,
): Component {
  const centro = centroDaMalha(g);
  const elev = levelElevation(project, g.levelId);
  const temHInst = familia.parametros.some((p) => p.id === 'hInst');
  const valores: Record<string, string | number | boolean> = {};
  let bounds = limitesLocais(project, familia, typeId, temHInst ? { ...valores, hInst: 0 } : valores);
  if (temHInst) {
    const hInst = Math.max(0, Math.round((centro.z - elev - bounds.centro.z) * 1000));
    valores.hInst = hInst;
    bounds = limitesLocais(project, familia, typeId, valores);
  }
  const girado = rotacionar2D({ x: bounds.centro.x, y: bounds.centro.y }, 0);
  const component: Component = {
    id: g.id,
    kind: 'component',
    familyId: familia.id,
    typeId,
    levelId: g.levelId,
    order: g.order,
    x: centro.x - girado.x,
    y: centro.y - girado.y,
    z: temHInst ? 0 : centro.z - elev - bounds.centro.z,
    rotation: 0,
    mirrored: false,
    ...(Object.keys(valores).length ? { values: valores } : {}),
    mark: '',
    ...(g.ifcProperties && g.ifcProperties.length ? { ifcProperties: g.ifcProperties } : {}),
  };
  return component;
}

/** Um alvo de troca: os elementos de um grupo de conferência e a família/tipo escolhidos. */
export interface AlvoFamiliaGenericos {
  elementoIds: readonly Id[];
  familyId: string;
  typeId?: string | null;
}

function comandosDeTroca(
  project: Project,
  familia: Familia,
  typeId: string | null,
  elementoIds: readonly Id[],
  vistos: Set<Id>,
  familiasInseridas: Set<string>,
  comandos: Command[],
): void {
  if (!project.componentFamilies?.[familia.id] && !familiasInseridas.has(familia.id)) {
    familiasInseridas.add(familia.id);
    comandos.push({ type: 'upsertFamily', family: structuredClone(familia) });
  }
  const tipoFinal = typeId && familia.tipos.some((t) => t.id === typeId)
    ? typeId
    : (familia.tipoPadrao ?? familia.tipos[0]?.id ?? null);
  for (const id of elementoIds) {
    if (vistos.has(id)) continue;
    vistos.add(id);
    const el = project.elements[id];
    if (!el) continue;
    if (isComponent(el)) {
      if (el.familyId === familia.id && el.typeId === tipoFinal) continue;
      comandos.push({ type: 'updateComponent', id, patch: { familyId: familia.id, typeId: tipoFinal } });
      continue;
    }
    if (isGeneric(el)) {
      const comp = componenteDoGenerico(project, familia, tipoFinal, el);
      comandos.push({ type: 'deleteElements', ids: [id] });
      comandos.push({ type: 'addComponent', component: comp });
    }
  }
}

function comoLote(comandos: Command[]): Command & Iterable<Command> {
  const batch = { type: 'batch' as const, commands: comandos } as Command & Iterable<Command>;
  Object.defineProperty(batch, Symbol.iterator, { value: () => comandos[Symbol.iterator]() });
  return batch;
}

/**
 * Troca genéricos (ou componentes já reconhecidos) de VÁRIOS grupos pelas famílias/tipos pedidos, de uma vez.
 * PURO: não altera `project`; devolve um `batch` que o `ProjectStore.exec` grava num só passo de desfazer.
 */
export function aplicarFamiliasAosGenericos(
  project: Project,
  alvos: readonly AlvoFamiliaGenericos[],
): Command & Iterable<Command> {
  const comandos: Command[] = [];
  const vistos = new Set<Id>();
  const familiasInseridas = new Set<string>();
  for (const alvo of alvos) {
    const familia = familiaPara(project, alvo.familyId);
    if (!familia) throw new Error(`Família não encontrada: ${alvo.familyId}`);
    comandosDeTroca(project, familia, alvo.typeId ?? null, alvo.elementoIds, vistos, familiasInseridas, comandos);
  }
  return comoLote(comandos);
}

/**
 * Troca os genéricos (ou componentes já reconhecidos) dados pela família/tipo pedidos, na mesma posição.
 * PURO: não altera `project`; devolve um comando `batch` que o `ProjectStore.exec` grava num só passo de desfazer
 * (também iterável nos comandos internos, para quem prefere transacionar à mão).
 */
export function aplicarFamiliaAosGenericos(
  project: Project,
  elementoIds: readonly Id[],
  familyId: string,
  typeId?: string | null,
): Command & Iterable<Command> {
  const familia = familiaPara(project, familyId);
  if (!familia) throw new Error(`Família não encontrada: ${familyId}`);
  const comandos: Command[] = [];
  const vistos = new Set<Id>();
  const familiasInseridas = new Set<string>();
  comandosDeTroca(project, familia, typeId ?? null, elementoIds, vistos, familiasInseridas, comandos);
  return comoLote(comandos);
}
