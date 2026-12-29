import type { IfcProperty } from '@hestia/model';
import type { Body } from './geometry.ts';
import type { IfcFile } from './ifc.ts';
import { withoutHestiaProperties } from './hestia.ts';
import { storedPropertiesOf } from './psets.ts';
import type { Ctx } from './mapping.ts';
import type { StepEntity } from './step.ts';

export const guid = (f: IfcFile, e: StepEntity | undefined): string => f.text(e, 0) || `#${e?.id ?? 0}`;

/** Campo opcional `ifcProperties`: só entra no elemento quando há propriedade lida (instância + tipo). */
export function psetOf(ctx: Ctx, e: StepEntity): { ifcProperties?: IfcProperty[] } {
  const props = withoutHestiaProperties(storedPropertiesOf(ctx.f, e, ctx.typeOf.get(e.id)));
  return props.length ? { ifcProperties: props } : {};
}

/** Corpos já contados no relatório (o mesmo produto pode passar por heurística nativa e cair no genérico). */
const notedBodies = new WeakSet<Body>();

/** Soma ao relatório os itens de geometria que o leitor não representou (corte, extrusão inclinada...). */
export function noteGeometry(ctx: Ctx, body: Body | null): void {
  if (!body || !body.unsupported.length || notedBodies.has(body)) return;
  notedBodies.add(body);
  for (const motivo of body.unsupported) ctx.report.geometry[motivo] = (ctx.report.geometry[motivo] ?? 0) + 1;
}
