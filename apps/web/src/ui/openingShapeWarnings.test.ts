import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, ProjectStore, type Id, type Opening, type OpeningShape, type Project } from '@hestia/model';
import { avisosDaForma } from './openingShapeWarnings.ts';

/** Janela com forma (ou sem) numa parede de alvenaria, com a inclinação pedida (rad). */
function projeto(shape: OpeningShape | undefined, tilt = 0): { p: Project; id: Id } {
  const base = createEmptyProject();
  base.openingTypes.ot_forma = { ...base.openingTypes.ot_p90!, id: 'ot_forma', kind: 'window', ...(shape ? { shape } : {}) };
  const s = new ProjectStore(base);
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, tilt }) });
  const o: Opening = { id: 'o1', kind: 'window', typeId: 'ot_forma', hostId: 'w1', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
  s.exec({ type: 'addOpening', opening: o });
  return { p: s.project, id: 'o1' };
}

const circular: OpeningShape = { kind: 'circle', width: 1, height: 1 };

describe('avisosDaForma', () => {
  it('parede inclinada: forma-vao-ignorada-na-parede em pt e en, com o texto da parede inclinada', () => {
    const { p, id } = projeto(circular, 10);
    const pt = avisosDaForma(p, id, 'pt').find((a) => a.code === 'forma-vao-ignorada-na-parede');
    expect(pt).toBeDefined();
    expect(pt!.message).toContain('inclinada');
    expect(pt!.message).not.toContain('curva');
    const en = avisosDaForma(p, id, 'en').find((a) => a.code === 'forma-vao-ignorada-na-parede');
    expect(en).toBeDefined();
    expect(en!.message).toContain('tilted');
  });

  it('parede vertical reta: nenhum aviso de forma ignorada na parede', () => {
    const { p, id } = projeto(circular, 0);
    expect(avisosDaForma(p, id, 'pt').map((a) => a.code)).not.toContain('forma-vao-ignorada-na-parede');
  });

  it('tipo sem forma: lista vazia', () => {
    const { p, id } = projeto(undefined);
    expect(avisosDaForma(p, id, 'pt')).toEqual([]);
  });

  it('abertura inexistente: lista vazia', () => {
    const { p } = projeto(circular, 0);
    expect(avisosDaForma(p, 'o_nao_existe', 'pt')).toEqual([]);
  });

  it('esquadria sem forma em parede curva e inclinada (projeto antigo): aviso de não suportada em pt e en', () => {
    const base = createEmptyProject();
    const s = new ProjectStore(base);
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, sag: 0.8, tilt: 8 }) });
    s.exec({ type: 'addOpening', legado: true, opening: { id: 'o1', kind: 'window', typeId: 'ot_j120', hostId: 'w1', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    expect(avisosDaForma(s.project, 'o1', 'pt').map((a) => a.code)).toEqual(['esquadria-em-parede-curva-inclinada']);
    expect(avisosDaForma(s.project, 'o1', 'pt')[0]!.message).toContain('não suportada nesta versão');
    expect(avisosDaForma(s.project, 'o1', 'en')[0]!.message).toContain('not supported in this version');
  });
});
