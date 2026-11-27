import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Component, type Project } from '@hestia/model';
import { ajustarLuminariasAoTeto, luminariasNoPiso } from './luminariaTeto.ts';

/*
 * Aviso/ação "luminária no piso — ajustar ao teto" (ficha W57). Instâncias antigas de luminária de teto ficaram em z = 0
 * (a pendente inteira apoiada no piso, a lâmpada presa na cúpula). O aviso só alcança quem ainda está em z = 0; instância
 * que o usuário moveu tem outro z e nunca é tocada.
 */

const pendente = familiaDaBiblioteca('fam_luz_pendente')!;
const plafon = familiaDaBiblioteca('fam_luz_plafon')!;
const arandela = familiaDaBiblioteca('fam_luz_arandela')!;

const componente = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id,
  kind: 'component',
  familyId,
  typeId: null,
  levelId: 'lv_0',
  order: 0,
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: '',
  ...extra,
});

const projeto = (...componentes: Component[]): Project => {
  const p = createEmptyProject('t');
  p.componentFamilies = {
    [pendente.id]: structuredClone(pendente),
    [plafon.id]: structuredClone(plafon),
    [arandela.id]: structuredClone(arandela),
  };
  for (const c of componentes) p.elements[c.id] = c;
  p.nextOrder = componentes.length + 1;
  return p;
};

const ler = (store: ProjectStore, id: string): Component => store.project.elements[id] as Component;

describe('aviso de luminária no piso', () => {
  it('pendente em z = 0 num nível de 3,0 m entra na lista com z = 1,5', () => {
    const p = projeto(componente('c1', pendente.id));
    expect(luminariasNoPiso(p, ['c1'])).toEqual([{ id: 'c1', z: 1.5 }]);
  });

  it('plafon em z = 0 entra com z = 2,92', () => {
    const p = projeto(componente('c1', plafon.id));
    expect(luminariasNoPiso(p, ['c1'])).toEqual([{ id: 'c1', z: 2.92 }]);
  });

  it('instância que o usuário já moveu (z ≠ 0) nunca aparece', () => {
    const p = projeto(componente('c1', pendente.id, { z: 1.5 }));
    expect(luminariasNoPiso(p, ['c1'])).toEqual([]);
  });

  it('arandela de parede em z = 0 não é luminária de teto e fica fora', () => {
    const p = projeto(componente('c1', arandela.id));
    expect(luminariasNoPiso(p, ['c1'])).toEqual([]);
  });

  it('luminária no piso sem vínculo de nível em projeto sem nível acima não vira aviso', () => {
    const p = projeto(componente('c1', pendente.id));
    // Pé-direito de 1,0 m < altura da pendente (1,5 m): o z de teto seria 0, então não há o que ajustar.
    p.levels = [p.levels[0]!, { ...p.levels[1]!, elevation: 1 }];
    expect(luminariasNoPiso(p, ['c1'])).toEqual([]);
  });

  it('id que não é componente ou não existe é ignorado', () => {
    const p = projeto(componente('c1', pendente.id));
    expect(luminariasNoPiso(p, ['nao_existe'])).toEqual([]);
  });
});

describe('ajustar luminárias ao teto', () => {
  it('grava o z de teto numa transação desfazível e conta as instâncias', () => {
    const store = new ProjectStore(projeto(componente('c1', pendente.id), componente('c2', pendente.id, { z: 2 })));
    expect(ler(store, 'c1').z).toBe(0);
    expect(ler(store, 'c2').z).toBe(2);

    expect(ajustarLuminariasAoTeto(store, ['c1', 'c2'])).toBe(1);
    expect(ler(store, 'c1').z).toBe(1.5);
    expect(ler(store, 'c2').z).toBe(2);

    expect(store.canUndo).toBe(true);
    store.undo();
    expect(ler(store, 'c1').z).toBe(0);
  });

  it('sem candidatos não cria passo de desfazer', () => {
    const store = new ProjectStore(projeto(componente('c1', pendente.id, { z: 1.5 })));
    expect(ajustarLuminariasAoTeto(store, ['c1'])).toBe(0);
    expect(store.canUndo).toBe(false);
    expect(ler(store, 'c1').z).toBe(1.5);
  });
});
