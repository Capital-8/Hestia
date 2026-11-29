import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, paredeAceitaEsquadria, paredeCurvaEInclinada, tDoModelo, type Opening, type Project } from './index.ts';

const abertura = (id: string, hostId: string, offset: number): Opening => ({ id, kind: 'window', typeId: 'ot_j120', hostId, offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' });

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  const base = { typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 } };
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_reta', ...base }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_curva', ...base, sag: 1 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_incl', ...base, tilt: 10 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_ci', ...base, sag: 1, tilt: 10 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_ci_neg', ...base, sag: -1, tilt: -10 }) });
  return s;
}

describe('paredeAceitaEsquadria (0.2.7)', () => {
  it('curva e inclinada ao mesmo tempo: bloqueia (nos dois sentidos de flecha e inclinação)', () => {
    expect(paredeAceitaEsquadria({ sag: 1, tilt: 10 })).toBe(false);
    expect(paredeAceitaEsquadria({ sag: -0.4, tilt: -5 })).toBe(false);
    expect(paredeAceitaEsquadria({ sag: 1, tilt: -10 })).toBe(false);
    expect(paredeCurvaEInclinada({ sag: 1, tilt: 10 })).toBe(true);
  });

  it('só curva, só inclinada e reta aceitam', () => {
    expect(paredeAceitaEsquadria({ sag: 1, tilt: 0 })).toBe(true);
    expect(paredeAceitaEsquadria({ sag: 1 })).toBe(true);
    expect(paredeAceitaEsquadria({ sag: 0, tilt: 10 })).toBe(true);
    expect(paredeAceitaEsquadria({ sag: 0, tilt: 0 })).toBe(true);
    expect(paredeAceitaEsquadria({ sag: 0 })).toBe(true);
    expect(paredeCurvaEInclinada({ sag: 0, tilt: 10 })).toBe(false);
  });
});

describe('mensagem do bloqueio nos sete idiomas', () => {
  it('existe e é distinta em cada idioma', () => {
    const langs = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    const textos = langs.map((l) => tDoModelo(l, 'md_cmd_opening_host_curved_tilted'));
    for (const x of textos) expect(x.length).toBeGreaterThan(20);
    expect(new Set(textos).size).toBe(7);
  });
});

describe('comando addOpening em parede curva e inclinada', () => {
  it('recusa com a mensagem do idioma e não cria a abertura', () => {
    const s = projeto();
    for (const hostId of ['w_ci', 'w_ci_neg']) {
      expect(() => s.exec({ type: 'addOpening', opening: abertura('j1', hostId, 3) })).toThrow('Paredes curvas e inclinadas não aceitam esquadrias nesta versão.');
      expect(s.project.elements.j1).toBeUndefined();
    }
    expect(() => s.exec({ type: 'addOpening', opening: abertura('j1', 'w_ci', 3) }, undefined, 'en')).toThrow('Curved and tilted walls do not accept doors or windows in this version.');
  });

  it('a parede curva e inclinada pode ser criada; reta, curva e inclinada aceitam a esquadria', () => {
    const s = projeto();
    expect(s.project.elements.w_ci).toBeDefined();
    for (const hostId of ['w_reta', 'w_curva', 'w_incl']) {
      s.exec({ type: 'addOpening', opening: abertura(`j_${hostId}`, hostId, 3) });
      expect(s.project.elements[`j_${hostId}`]).toBeDefined();
    }
  });

  it('com `legado` (cópia, projeto antigo) a esquadria é mantida', () => {
    const s = projeto();
    s.exec({ type: 'addOpening', opening: abertura('j_antiga', 'w_ci', 3), legado: true });
    expect(s.project.elements.j_antiga).toBeDefined();
  });

  it('setOpeningHost para parede curva e inclinada é recusado; sair dela ou ficar nela segue permitido', () => {
    const s = projeto();
    s.exec({ type: 'addOpening', opening: abertura('j1', 'w_reta', 3) });
    expect(() => s.exec({ type: 'setOpeningHost', id: 'j1', hostId: 'w_ci', offset: 3 })).toThrow('Paredes curvas e inclinadas');
    expect((s.project.elements.j1 as Opening).hostId).toBe('w_reta');
    s.exec({ type: 'addOpening', opening: abertura('j_antiga', 'w_ci', 3), legado: true });
    s.exec({ type: 'setOpeningHost', id: 'j_antiga', hostId: 'w_ci', offset: 4 });
    s.exec({ type: 'setOpeningHost', id: 'j_antiga', hostId: 'w_curva', offset: 3 });
    expect((s.project.elements.j_antiga as Opening).hostId).toBe('w_curva');
  });

  it('inclinar ou curvar uma parede que já tem esquadria não apaga a esquadria', () => {
    const s = projeto();
    s.exec({ type: 'addOpening', opening: abertura('j1', 'w_curva', 3) });
    s.exec({ type: 'setWallTilt', ids: ['w_curva'], tilt: 10 });
    expect((s.project.elements.j1 as Opening).hostId).toBe('w_curva');
    const p: Project = s.project;
    expect(paredeAceitaEsquadria(p.elements.w_curva as never)).toBe(false);
  });
});
