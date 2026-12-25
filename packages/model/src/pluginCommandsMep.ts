import { checkAxesMepCommand, AXES_MEP_COMMANDS } from './pluginCommandsMepAxes.ts';
import { checkComponentMepCommand, COMPONENT_MEP_COMMANDS } from './pluginCommandsMepComponents.ts';
import { checkElectricalMepCommand, ELECTRICAL_MEP_COMMANDS } from './pluginCommandsMepElectrical.ts';
import type { MepScope } from './pluginCommandsMepShared.ts';

/**
 * Comandos de instalações, conjuntos, estacas, eixos e criação de níveis liberados a plugins com `model.write`
 * (ficha plugins-escrita). A lista única junta os grupos (componentes/famílias, elétrica, eixos/níveis/estacas),
 * cada um em seu módulo pequeno; usam a MESMA lista, o mesmo ensaio e os mesmos limites do lote. Toda referência a
 * elemento precisa existir no projeto ou ter sido criada antes no mesmo lote; ids novos seguem a regra do host.
 */
export const MEP_ALLOWED_COMMANDS: ReadonlySet<string> = new Set([
  ...COMPONENT_MEP_COMMANDS,
  ...ELECTRICAL_MEP_COMMANDS,
  ...AXES_MEP_COMMANDS,
]);

/** Valida um comando novo da família MEP/eixos/níveis (chamado por `pluginCommands.ts`). */
export function checkPluginMepCommand(sc: MepScope, c: Record<string, unknown>): void {
  const type = c.type as string;
  if (COMPONENT_MEP_COMMANDS.has(type)) checkComponentMepCommand(sc, c);
  else if (ELECTRICAL_MEP_COMMANDS.has(type)) checkElectricalMepCommand(sc, c);
  else if (AXES_MEP_COMMANDS.has(type)) checkAxesMepCommand(sc, c);
  else throw new Error(`Comando "${String(c.type)}" não é permitido a plugins.`);
}
