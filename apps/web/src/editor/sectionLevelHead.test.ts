import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, migrateProject, serializeProject, type Command } from '@hestia/model';
import { levelBreakToggleHead, levelHeadAfterDrag, sectionLevelHeadCommand } from './sectionLevel.ts';

function montar(): ProjectStore {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'addView', view: { id: 'sv', name: 'Corte', kind: 'section', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, depth: 5 } });
  return store;
}
const cabeca = (s: ProjectStore) => s.project.views.find((v) => v.id === 'sv')!.levelHeads?.lv_0;

describe('quebra da cabeça do nível', () => {
  it('liga com o desnível padrão em mm de papel (1:100 → 0,30 × 0,60 m) e desliga voltando à ponta', () => {
    expect(levelBreakToggleHead(undefined, 100)).toEqual({ dx: 0.3, dy: 0.6 });
    expect(levelBreakToggleHead(undefined, 50)).toEqual({ dx: 0.15, dy: 0.3 });
    expect(levelBreakToggleHead({ dx: 0.3, dy: 0.6 }, 100)).toBeUndefined();
    expect(levelBreakToggleHead({ dx: 0, dy: 0 }, 100)).toEqual({ dx: 0.3, dy: 0.6 });
  });

  it('o clique grava e desfaz em um passo; clicar de novo desliga, também em um passo', () => {
    const s = montar();
    s.exec(sectionLevelHeadCommand(s.project, 'sv', 'lv_0', levelBreakToggleHead(cabeca(s), 100)) as Command);
    expect(cabeca(s)).toEqual({ dx: 0.3, dy: 0.6 });
    s.exec(sectionLevelHeadCommand(s.project, 'sv', 'lv_0', levelBreakToggleHead(cabeca(s), 100)) as Command);
    expect(s.project.views[0]!.levelHeads).toBeUndefined();
    s.undo();
    expect(cabeca(s)).toEqual({ dx: 0.3, dy: 0.6 });
    s.undo();
    expect(s.project.views[0]!.levelHeads).toBeUndefined();
  });
});

describe('arraste da bolinha da cabeça', () => {
  it('desloca a partir da cabeça de partida, no centímetro, acima e abaixo da linha', () => {
    expect(levelHeadAfterDrag(undefined, { x: 6.5, y: 0 }, { x: 6.9049, y: 0.5 })).toEqual({ dx: 0.4, dy: 0.5 });
    expect(levelHeadAfterDrag({ dx: 0.4, dy: 0.5 }, { x: 7, y: 0.6 }, { x: 7.1, y: -0.1 })).toEqual({ dx: 0.5, dy: -0.2 });
  });

  it('soltar grava a cabeça (um passo de desfazer, acima ou abaixo); sem mudança, nenhum comando', () => {
    const s = montar();
    for (const dy of [0.5, -0.5]) {
      const antes = cabeca(s);
      const nova = levelHeadAfterDrag(antes, { x: 0, y: 0 }, { x: 0.4, y: dy });
      s.exec(sectionLevelHeadCommand(s.project, 'sv', 'lv_0', nova) as Command);
      expect(cabeca(s)!.dy).toBeCloseTo(dy + (antes?.dy ?? 0));
      s.undo();
      expect(cabeca(s)).toEqual(antes);
    }
    expect(sectionLevelHeadCommand(s.project, 'sv', 'lv_0', undefined)).toBeNull();
    expect(sectionLevelHeadCommand(s.project, 'sv', 'lv_0', { dx: 0, dy: 0 })).toBeNull();
    s.exec(sectionLevelHeadCommand(s.project, 'sv', 'lv_0', { dx: 0.2, dy: -0.3 }) as Command);
    expect(sectionLevelHeadCommand(s.project, 'sv', 'lv_0', { dx: 0.2, dy: -0.3 })).toBeNull();
  });

  it('a cabeça arrastada sobrevive a salvar e abrir o projeto', () => {
    const s = montar();
    s.exec(sectionLevelHeadCommand(s.project, 'sv', 'lv_0', { dx: 0.2, dy: -0.3 }) as Command);
    const lido = migrateProject(JSON.parse(serializeProject(s.project)));
    expect(lido.views.find((v) => v.id === 'sv')!.levelHeads).toEqual({ lv_0: { dx: 0.2, dy: -0.3 } });
  });
});
