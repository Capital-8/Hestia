/** Leva para o projeto os móveis decididos na planta: famílias da biblioteca e componentes no lugar combinado. */

import type { ActionContext } from '@hestia/action-api';
import type { Vec2 } from '@hestia/geom';
import { BIBLIOTECA_BASE, DEFAULT_CEILING_HEIGHT, dependenciasDaFamilia, type Command, type Component, type Familia, type Project } from '@hestia/model';
import { applyCommand } from '../../common.ts';
import type { Frente, Movel } from './espaco.ts';

const GIRO: Record<Frente, number> = { S: 0, N: Math.PI, L: Math.PI / 2, O: -Math.PI / 2 };
/** Altura das peças de teto que não trazem medida própria (mm). */
const ALTURA_DO_PLAFON = 80;

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

export interface MobiliaCriada {
  readonly componentes: string[];
}

/** `piso`: espessura do acabamento sobre o nível, onde os móveis pousam. */
export function materializarMoveis(ctx: ActionContext, sim: Project, commands: Command[], levelId: string, moveis: readonly Movel[], desloca: Vec2, piso: number): MobiliaCriada {
  const aplicar = (cmd: Command): void => {
    applyCommand(sim, cmd);
    commands.push(cmd);
  };
  const daBiblioteca = (id: string): Familia | undefined => BIBLIOTECA_BASE.find((f) => f.id === id);
  /** Põe no projeto a família e as que ela aninha. */
  const garantir = (id: string): boolean => {
    if (sim.componentFamilies?.[id]) return true;
    const familia = daBiblioteca(id);
    if (!familia) return false;
    for (const f of [...dependenciasDaFamilia(familia, daBiblioteca), familia]) if (!sim.componentFamilies?.[f.id]) aplicar({ type: 'upsertFamily', family: f });
    return true;
  };
  const componentes: string[] = [];
  for (const m of moveis) {
    if (!garantir(m.familia)) continue;
    const rotation = GIRO[m.frente];
    const [c, s] = [Math.cos(rotation), Math.sin(rotation)];
    // A família nasce no canto: do centro da peça até ele, já girado.
    const x = m.x + desloca.x - ((c * m.L) / 2 - (s * m.P) / 2);
    const y = m.y + desloca.y - ((s * m.L) / 2 + (c * m.P) / 2);
    const altura = typeof m.valores?.A === 'number' ? m.valores.A : ALTURA_DO_PLAFON;
    const z = m.doTeto !== undefined ? DEFAULT_CEILING_HEIGHT - m.doTeto - altura / 1000 : piso + (m.z ?? 0);
    const component: Omit<Component, 'order'> = {
      id: ctx.newId('mv'),
      kind: 'component',
      familyId: m.familia,
      typeId: null,
      levelId,
      x: r4(x),
      y: r4(y),
      z: r4(z),
      rotation,
      mirrored: false,
      // O valor próprio da peça vence: na mesa com cadeiras `P` é o tampo, não a caixa.
      values: { L: Math.round(m.L * 1000), P: Math.round(m.P * 1000), ...m.valores },
      mark: '',
    };
    aplicar({ type: 'addComponent', component });
    componentes.push(component.id);
  }
  return { componentes };
}
