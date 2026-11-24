import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, levelGraphicsOf, sectionGraphicsOf } from '@hestia/model';
import { applyPenSet } from './penSetActions.ts';

const store = (): ProjectStore => new ProjectStore(createEmptyProject());

describe('estilo de prancha e linhas finas da tela', () => {
  it('aplicar o conjunto Prancha técnica desliga as linhas finas na planta e no corte (os pesos de pena passam a valer)', () => {
    const s = store();
    expect(levelGraphicsOf(s.project, 'lv_0').thinLines).toBe(true);
    expect(applyPenSet(s, 'sheet').ok).toBe(true);
    expect(levelGraphicsOf(s.project, 'lv_0').thinLines).toBe(false);
    expect(sectionGraphicsOf(s.project).thinLines).toBe(false);
  });

  it('voltar ao Padrão do Hestia religa as linhas finas das vistas que estavam em prancha', () => {
    const s = store();
    applyPenSet(s, 'sheet');
    applyPenSet(s, 'standard');
    expect(levelGraphicsOf(s.project, 'lv_0').thinLines).toBe(true);
    expect(sectionGraphicsOf(s.project).thinLines).toBe(true);
  });

  it('aplicar o Padrão num projeto que nunca ligou o estilo não grava gráficos nas vistas', () => {
    const s = store();
    applyPenSet(s, 'standard');
    expect(s.project.levels[0]!.graphics).toBeUndefined();
    expect(s.project.sectionGraphics).toBeUndefined();
  });
});
