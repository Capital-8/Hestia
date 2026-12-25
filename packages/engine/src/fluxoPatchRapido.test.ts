import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeLevel, makeWall, ProjectStore, type Project } from '@hestia/model';
import { calcularAlteracao } from './fluxoPatch.ts';
import type { VersaoProjeto } from './worker/protocolo.ts';
import { niveisAfetados } from './resolveLevels.ts';

/* O atalho por ids tocados não pode refazer menos níveis que a comparação completa. */

const v = 1 as unknown as VersaoProjeto;

describe('atalho do patch por ids tocados', () => {
  it('parede alta unida a uma parede três níveis acima refaz esse nível', () => {
    const p0: Project = createEmptyProject();
    p0.levels = [0, 3, 6, 9].map((z, i) => makeLevel({ id: `lv_${i}`, name: `N${i}`, elevation: z }));
    const s = new ProjectStore(p0);
    const tipo = Object.keys(p0.wallTypes)[0]!;
    s.exec({ type: 'addWall', wall: { ...makeWall({ id: 'alta', typeId: tipo, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), height: 12 } });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'cima', typeId: tipo, levelId: 'lv_3', a: { x: 4, y: 0 }, b: { x: 4, y: 3 } }) });
    const antes = s.project;
    s.exec({ type: 'transform', ids: ['alta'], transform: { kind: 'translate', d: { x: 0, y: 0.05 } } });
    const completo = niveisAfetados(antes, s.project);
    const rapido = calcularAlteracao(antes, s.project, v, v, s.lastTouchedIds).niveis;
    for (const id of completo === 'todos' ? antes.levels.map((l) => l.id) : completo) expect(rapido === 'todos' || rapido.has(id), `nível ${id}`).toBe(true);
  });
});
