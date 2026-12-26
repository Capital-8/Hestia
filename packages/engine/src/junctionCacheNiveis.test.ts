/**
 * O recorte de um nível é guardado entre edições. Tudo o que ele lê fora do próprio nível tem de invalidar o guardado:
 * a referência é a mesma junção calculada sobre uma CÓPIA do projeto (objetos novos, nada reaproveitado por identidade).
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeFloor, makePool, makeWall, type Element, type Id, type Project } from '@hestia/model';
import { junctionLevel } from './junctionLevel.ts';

function com(p: Project, e: Omit<Element, 'order'>): Project {
  const order = (p.elements[e.id] as { order?: number } | undefined)?.order ?? p.nextOrder;
  return { ...p, elements: { ...p.elements, [e.id]: { ...e, order } as Element }, nextOrder: Math.max(p.nextOrder, order + 1) };
}
function sem(p: Project, id: Id): Project {
  const elements = { ...p.elements };
  delete elements[id];
  return { ...p, elements };
}

/** Parede do térreo que sobe até dentro do piso do nível de cima (cota 3 m, piso com ~6 cm de espessura). */
const paredeDoTerreo = (y: number): Omit<Element, 'order'> => makeWall({ id: 'baixo', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 2, y }, b: { x: 6, y }, height: 3 });

function cena(): Project {
  let p = com(createEmptyProject(), paredeDoTerreo(2));
  p = com(p, makeWall({ id: 'cima', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 20, y: 2 }, b: { x: 23, y: 2 }, height: 2.8 }));
  return com(p, makeFloor({ id: 'piso', typeId: 'ft_ceram', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }] }));
}

const retrato = (p: Project): string => JSON.stringify([...junctionLevel(p, 'lv_1').elements]);

function conferir(antes: Project, depois: Project): void {
  const velho = retrato(antes);
  const novo = retrato(depois);
  expect(novo).toBe(retrato(structuredClone(depois)));
  // Sem mudança no recorte o caso não provaria nada.
  expect(novo).not.toBe(velho);
}

describe('junção guardada de um nível: edição fora dele invalida', () => {
  it('mover a parede do nível de baixo que corta o piso', () => {
    const p = cena();
    conferir(p, com(p, paredeDoTerreo(5)));
  });

  it('apagar a parede do nível de baixo', () => {
    const p = cena();
    conferir(p, sem(p, 'baixo'));
  });

  it('criar a parede no nível de baixo', () => {
    const p = cena();
    conferir(sem(p, 'baixo'), p);
  });

  it('piso vinculado: parede alta do nível de baixo que fecha o contorno', () => {
    const alta = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Element, 'order'> =>
      makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by }, height: 6 });
    const fundo = (x: number): Project => {
      let p = com(createEmptyProject(), alta('s', 0, 0, x, 0));
      p = com(p, alta('l', x, 0, x, 6));
      p = com(p, alta('n', x, 6, 0, 6));
      return com(p, alta('o', 0, 6, 0, 0));
    };
    const piso = makeFloor({ id: 'piso', typeId: 'ft_ceram', levelId: 'lv_1', boundary: [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }], outlineSource: { linked: true, mode: 'walls-finish', seed: { x: 3, y: 3 }, reference: 'base' } } as never);
    const p = com(fundo(8), piso);
    let depois = com(p, alta('s', 0, 0, 10, 0));
    depois = com(depois, alta('l', 10, 0, 10, 6));
    depois = com(depois, alta('n', 10, 6, 0, 6));
    conferir(p, depois);
  });

  it('componente com abertura vertical movido fura o piso no lugar novo', () => {
    const chamine = (x: number): Omit<Element, 'order'> =>
      ({ id: 'ch', kind: 'component', familyId: 'fam_churrasqueira_bancada', typeId: null, levelId: 'lv_1', x, y: 5, z: -1, rotation: 0, mirrored: false, mark: 'CH' }) as never;
    const base: Project = { ...cena(), componentFamilies: { fam_churrasqueira_bancada: structuredClone(familiaDaBiblioteca('fam_churrasqueira_bancada')!) } };
    const p = com(base, chamine(3));
    conferir(p, com(p, chamine(7)));
  });

  it('piscina criada e movida no próprio nível', () => {
    const p = cena();
    const piscina = (x: number): Omit<Element, 'order'> => makePool({ id: 'pisc', typeId: 'pool_alvenaria', levelId: 'lv_1', params: { center: { x, y: 5 }, width: 2, length: 3 } });
    const com1 = com(p, piscina(3));
    conferir(p, com1);
    conferir(com1, com(com1, piscina(7)));
  });
});
