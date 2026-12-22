import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeBeam, makeSlab, validateProject, type DirecaoArmaduraLaje } from './index.ts';

const RET = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 3 }, { x: 0, y: 3 }];

function projeto(direcaoArmadura?: unknown, comViga = true): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  if (comViga) s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 } }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 's', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET, ...(direcaoArmadura === undefined ? {} : { direcaoArmadura: direcaoArmadura as DirecaoArmaduraLaje }) }) });
  return s;
}

const errosDeDirecao = (s: ProjectStore) => validateProject(s.project).filter((i) => i.code === 'slab-armadura-direcao-invalid');

describe('validação da direção da armadura da laje', () => {
  it('campo ausente e os quatro modos válidos não geram aviso', () => {
    expect(errosDeDirecao(projeto())).toEqual([]);
    expect(errosDeDirecao(projeto({ modo: 'automatica' }))).toEqual([]);
    expect(errosDeDirecao(projeto({ modo: 'borda', borda: 0 }))).toEqual([]);
    expect(errosDeDirecao(projeto({ modo: 'viga', vigaId: 'v' }))).toEqual([]);
    expect(errosDeDirecao(projeto({ modo: 'angulo', graus: 30 }))).toEqual([]);
  });

  it('acusa modo, ângulo, borda e viga inválidos', () => {
    expect(errosDeDirecao(projeto({ modo: 'inventado' }))).toHaveLength(1);
    expect(errosDeDirecao(projeto({ modo: 'angulo' }))).toHaveLength(1);
    expect(errosDeDirecao(projeto({ modo: 'angulo', graus: Number.NaN }))).toHaveLength(1);
    expect(errosDeDirecao(projeto({ modo: 'borda', borda: 9 }))).toHaveLength(1);
    expect(errosDeDirecao(projeto({ modo: 'viga', vigaId: 'nao-existe' }))).toHaveLength(1);
    expect(errosDeDirecao(projeto({ modo: 'viga', vigaId: 'v' }, false))).toHaveLength(1);
    expect(errosDeDirecao(projeto({ modo: 'automatica', perpendicular: 'sim' }))).toHaveLength(1);
  });
});
