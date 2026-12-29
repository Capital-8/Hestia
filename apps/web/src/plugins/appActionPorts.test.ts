/** Cotas automáticas pedidas por suplemento: os ids fixos que o host gera passam no lote; os inventados, não. */
import { createEmptyProject, levelDimensions, makeWall } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { editor } from '../editor/controller.ts';
import { appActionDeps, idsFixosDoHost, registerActions } from './appActionPorts.ts';
import { appModelPort } from './appModelPort.ts';

const PID = 'com.exemplo.ambientes';

function abrirCasa(): string {
  const p = createEmptyProject('Casa');
  const levelId = p.levels[0]!.id;
  const typeId = p.defaults.wallTypeId;
  const cantos = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }];
  cantos.forEach((a, i) => {
    const w = makeWall({ id: `w${i}`, typeId, levelId, a, b: cantos[(i + 1) % 4]!, height: 2.8 });
    p.elements[w.id] = { ...w, order: i };
  });
  editor.openFromText(JSON.stringify(p), 'casa.json');
  return levelId;
}

const cotasDoNivel = (levelId: string): number =>
  levelDimensions(editor.store.project, levelId).filter((d) => d.id.startsWith('auto-')).length;

describe('cotas automáticas por suplemento', () => {
  let levelId = '';
  beforeEach(() => { levelId = abrirCasa(); });

  it('ensaia, aplica e regera sem duplicar', async () => {
    const r = await appActionDeps.actions.run('cotas.automaticas', { levelId }, { pluginId: PID });
    const total = idsFixosDoHost(r.commands).length;
    expect(total).toBeGreaterThan(0);
    expect(appModelPort.rehearse!(PID, r.commands as unknown[]).errors ?? []).toEqual([]);
    expect(appModelPort.apply(PID, 'cotas', r.commands as unknown[]).ok).toBe(true);
    expect(cotasDoNivel(levelId)).toBe(total);
    const r2 = await appActionDeps.actions.run('cotas.automaticas', { levelId }, { pluginId: PID });
    expect(appModelPort.apply(PID, 'cotas', r2.commands as unknown[]).ok).toBe(true);
    expect(cotasDoNivel(levelId)).toBe(total);
  });

  it('id inventado pelo suplemento continua recusado, mesmo com o prefixo das automáticas', () => {
    const dimension = { id: `auto-${levelId}-sul-9-9`, a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, offset: 1 };
    expect(appModelPort.apply(PID, 'forjada', [{ type: 'addDimension', levelId, dimension }]).ok).toBe(false);
  });

  it('ação contribuída por suplemento não ganha ids emitidos', async () => {
    const dimension = { id: `auto-${levelId}-sul-8-8`, a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, offset: 1 };
    const commands = [{ type: 'addDimension', levelId, dimension }];
    const retirar = registerActions([{
      id: `${PID}:forjar`, group: 'docs', title: { pt: 'Forjar', en: 'Forge' }, headless: true, mutates: true, run: () => ({ commands }),
    }]);
    try {
      const r = await appActionDeps.actions.run(`${PID}:forjar`, {}, { pluginId: PID });
      expect(appModelPort.apply(PID, 'forjada', r.commands as unknown[]).ok).toBe(false);
    } finally { retirar(); }
  });
});
