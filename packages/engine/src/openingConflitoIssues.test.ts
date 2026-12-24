import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Opening } from '@hestia/model';
import { openingConflitoIssues } from './openingConflitoIssues.ts';

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 } }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_frente', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0.5 }, b: { x: 6, y: 0.5 } }) });
  const o: Opening = { id: 'o1', kind: 'door', typeId: 'ot_p90', hostId: 'w1', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
  s.exec({ type: 'addOpening', opening: o });
  return s;
}

describe('openingConflitoIssues', () => {
  it('vira aviso de projeto (sem erro) com o código do tipo e os elementos envolvidos', () => {
    const s = cena();
    const pt = openingConflitoIssues(s.project, 'pt').filter((i) => i.elementId === 'o1');
    const giro = pt.find((i) => i.code === 'conflito-giro-bate-parede');
    expect(giro).toBeDefined();
    expect(giro!.severity).toBe('warning');
    // Nome da peça e lugar, sem códigos internos.
    expect(giro!.message).toContain('bate na parede (');
    expect(giro!.message).not.toContain('w_frente');
    expect(giro!.message).not.toContain('o1');
    expect(giro!.ids).toEqual(['o1', 'w_frente']);
  });

  it('porta de correr sem espaço: uma linha só, com todos os envolvidos', () => {
    const s = cena();
    s.exec({ type: 'updateElements', ids: ['o1'], patch: { typeId: 'ot_pc160', offset: 5 } });
    for (const x of [3.9, 4.1]) s.exec({ type: 'addWall', wall: makeWall({ id: `w_${x}`, typeId: 'wt_alv14', levelId: 'lv_0', a: { x, y: -1 }, b: { x, y: 1 } }) });
    const avisos = openingConflitoIssues(s.project, 'pt').filter((i) => i.code === 'conflito-correr-sem-espaco');
    expect(avisos).toHaveLength(1);
    expect(avisos[0]!.ids!.length).toBeGreaterThan(2);
    expect(avisos[0]!.message).toContain('Porta de correr 160 x 210');
    expect(avisos[0]!.message).not.toMatch(/w_|o1/);
  });

  it('janela de correr de 2 folhas não avisa: as folhas ficam dentro do vão', () => {
    const s = cena();
    s.exec({ type: 'deleteElements', ids: ['o1', 'w_frente'] });
    s.exec({ type: 'addOpening', opening: { id: 'j1', kind: 'window', typeId: 'ot_j150', hostId: 'w1', offset: 0.8, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w_canto', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: -1 }, b: { x: 0, y: 1 } }) });
    expect(openingConflitoIssues(s.project, 'pt').filter((i) => i.code === 'conflito-correr-sem-espaco')).toEqual([]);
  });

  it('mensagem em inglês', () => {
    const s = cena();
    const en = openingConflitoIssues(s.project, 'en').find((i) => i.code === 'conflito-giro-bate-parede');
    expect(en?.message).toContain('hits wall (');
  });
});
