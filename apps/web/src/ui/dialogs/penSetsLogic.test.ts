import { describe, expect, it } from 'vitest';
import { createEmptyProject, penSetById, ProjectStore } from '@hestia/model';
import { editProjectGraphics } from '../../editor/graphicsActions.ts';
import { applyPenSet } from '../../editor/penSetActions.ts';
import { emUso, paredeCortada } from './penSetsLogic.ts';

const novoProjeto = (): ProjectStore => new ProjectStore(createEmptyProject());

describe('conjunto de penas em uso', () => {
  it('projeto vazio usa o padrão do Hestia', () => {
    expect(emUso(novoProjeto().project)).toBe('standard');
  });

  it('acompanha o conjunto aplicado, inclusive quando os dados são iguais (prancha técnica)', () => {
    const store = novoProjeto();
    expect(applyPenSet(store, 'sheet').ok).toBe(true);
    expect(emUso(store.project)).toBe('sheet');
    expect(applyPenSet(store, 'heavy').ok).toBe(true);
    expect(emUso(store.project)).toBe('heavy');
    expect(applyPenSet(store, 'light').ok).toBe(true);
    expect(emUso(store.project)).toBe('light');
  });

  it('peso adulterado deixa o conjunto como personalizado', () => {
    const store = novoProjeto();
    expect(editProjectGraphics(store, { categories: { wall: { cutWeight: 7 } } }).ok).toBe(true);
    expect(emUso(store.project)).toBeNull();
  });
});

describe('amostra da parede cortada em 1:100', () => {
  it('padrão do Hestia: 0,50 mm; executivo: 0,70 mm', () => {
    expect(paredeCortada(penSetById('standard')!, 100, 'pt')).toBe('0,50 mm');
    expect(paredeCortada(penSetById('heavy')!, 100, 'pt')).toBe('0,70 mm');
  });
});
