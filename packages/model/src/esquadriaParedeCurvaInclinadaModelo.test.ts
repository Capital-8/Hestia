import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Opening } from './index.ts';

const abertura = (id: string, hostId: string, offset: number, typeId = 'ot_j120'): Opening => ({ id, kind: 'window', typeId, hostId, offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' });

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  const base = { typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 } };
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_reta', ...base }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_ci', ...base, sag: 1, tilt: 10 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_ci_neg', ...base, sag: -1, tilt: -10 }) });
  return s;
}

describe('esquadria em parede curva e inclinada (0.3.0): comandos do modelo', () => {
  it('addOpening aceita porta e janela nas duas orientações (flecha e inclinação positivas ou negativas)', () => {
    const s = projeto();
    for (const hostId of ['w_ci', 'w_ci_neg']) {
      s.exec({ type: 'addOpening', opening: abertura(`j_${hostId}`, hostId, 3) });
      s.exec({ type: 'addOpening', opening: { ...abertura(`p_${hostId}`, hostId, 1, 'ot_p80'), kind: 'door' } });
      expect((s.project.elements[`j_${hostId}`] as Opening).hostId).toBe(hostId);
      expect((s.project.elements[`p_${hostId}`] as Opening).hostId).toBe(hostId);
    }
  });

  it('setOpeningHost entra e sai da parede curva e inclinada', () => {
    const s = projeto();
    s.exec({ type: 'addOpening', opening: abertura('j1', 'w_reta', 3) });
    s.exec({ type: 'setOpeningHost', id: 'j1', hostId: 'w_ci', offset: 3 });
    expect((s.project.elements.j1 as Opening).hostId).toBe('w_ci');
    s.exec({ type: 'setOpeningHost', id: 'j1', hostId: 'w_reta', offset: 2 });
    expect((s.project.elements.j1 as Opening).hostId).toBe('w_reta');
  });

  it('inclinar ou curvar uma parede que já tem esquadria mantém a esquadria', () => {
    const s = projeto();
    s.exec({ type: 'addOpening', opening: abertura('j1', 'w_reta', 3) });
    s.exec({ type: 'setWallTilt', ids: ['w_reta'], tilt: 10 });
    expect((s.project.elements.j1 as Opening).hostId).toBe('w_reta');
  });
});
