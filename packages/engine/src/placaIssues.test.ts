import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  makeCeiling,
  makeWall,
  ProjectStore,
  type Component,
  type Familia,
} from '@hestia/model';
import { placaIssues } from './placaIssues.ts';
import { projectIssues } from './projectIssues.ts';

const familia = (id: string): Familia => structuredClone(familiaDaBiblioteca(id) as Familia);

function loja(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('avisos-placa'));
  s.exec({ type: 'upsertFamily', family: familia('fam_inc_placa_saida') });
  s.exec({ type: 'upsertFamily', family: familia('fam_inc_extintor_pqs') });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 12, y: 0 }, height: 2.8 }) });
  return s;
}

function placa(store: ProjectStore, id: string, x: number, values: Component['values'] = {}): Component {
  const c: Omit<Component, 'order'> = {
    id, kind: 'component', familyId: 'fam_inc_placa_saida', typeId: null, levelId: 'lv_0',
    x, y: 0.095, z: 0, rotation: Math.PI, mirrored: false, mark: '',
    values: { hInst: 1800, montagem: 'parede', ...(values ?? {}) },
  };
  store.exec({ type: 'addComponent', component: c });
  return store.project.elements[id] as Component;
}

describe('avisos das placas (lista de problemas, sem bloquear)', () => {
  it('placa sobre janela avisa no idioma pedido e não bloqueia', () => {
    const s = loja();
    s.exec({ type: 'addOpening', opening: { id: 'jan', kind: 'window', typeId: 'ot_j120', hostId: 'w1', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    placa(s, 'p1', 2.15);
    const avisos = placaIssues(s.project, 'pt').filter((a) => a.code === 'placa-sobre-janela');
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ severity: 'warning', elementId: 'p1', ids: ['p1', 'jan'] });
    expect(avisos[0]!.message).toContain('janela');
    const en = placaIssues(s.project, 'en').find((a) => a.code === 'placa-sobre-janela')!;
    expect(en.message).toContain('window');
    expect(projectIssues(s.project).some((a) => a.code === 'placa-sobre-janela')).toBe(true);
  });

  it('placa sobre folha de porta avisa', () => {
    const s = loja();
    s.exec({ type: 'addOpening', opening: { id: 'porta', kind: 'door', typeId: 'ot_p90', hostId: 'w1', offset: 5, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    placa(s, 'p1', 5.15);
    expect(placaIssues(s.project).some((a) => a.code === 'placa-sobre-folha-porta' && a.elementId === 'p1')).toBe(true);
  });

  it('placa sobre outro equipamento e sobre outra placa avisam', () => {
    const s = loja();
    s.exec({
      type: 'addComponent',
      component: { id: 'ext', kind: 'component', familyId: 'fam_inc_extintor_pqs', typeId: null, levelId: 'lv_0', x: 7.9, y: 0.08, z: 0, rotation: 0, mirrored: false, mark: '' },
    });
    placa(s, 'p1', 8.15, { hInst: 300 });
    const equip = placaIssues(s.project).filter((a) => a.code === 'placa-sobre-equipamento');
    expect(equip.some((a) => a.elementId === 'p1' && a.ids?.includes('ext'))).toBe(true);
    placa(s, 'p2', 9.15);
    placa(s, 'p3', 9.15);
    const duas = placaIssues(s.project).filter((a) => a.code === 'placa-sobre-outra-placa');
    expect(duas.length).toBeGreaterThanOrEqual(2);
  });

  it('placa acima do teto e base abaixo do mínimo avisam', () => {
    const s = loja();
    s.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 4 }, { x: 0, y: 4 }], heightOffset: 1.8 }) });
    placa(s, 'pAlta', 1.15);
    const s2 = loja();
    placa(s2, 'pBaixa', 1.15, { hInst: 100 });
    const alta = placaIssues(s.project).filter((a) => a.code === 'placa-acima-do-teto');
    expect(alta.some((a) => a.elementId === 'pAlta')).toBe(true);
    expect(alta[0]!.message).toContain('1950');
    const baixa = placaIssues(s2.project).filter((a) => a.code === 'placa-base-abaixo-do-minimo');
    expect(baixa).toHaveLength(1);
    expect(baixa[0]).toMatchObject({ elementId: 'pBaixa', severity: 'warning' });
    expect(baixa[0]!.message).toContain('100');
    expect(baixa[0]!.message).toContain('150');
  });

  it('placa suspensa ganha aviso informativo de que há quem não permita', () => {
    const s = loja();
    placa(s, 'pSus', 3, { montagem: 'suspensa', hInst: 2000 });
    const aviso = placaIssues(s.project).find((a) => a.code === 'placa-suspensa');
    expect(aviso).toMatchObject({ elementId: 'pSus', severity: 'warning' });
    expect(aviso!.message.toLowerCase()).toContain('suspensa');
  });
});
