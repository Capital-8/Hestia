import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, migrateProject, type Opening } from '@hestia/model';
import { openingHostIssues } from './openingHostIssues.ts';

const abertura = (id: string, hostId: string, kind: 'door' | 'window' = 'window'): Opening => ({ id, kind, typeId: kind === 'door' ? 'ot_p80' : 'ot_j120', hostId, offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' });

/** Projeto "antigo": a esquadria já estava na parede curva e inclinada (entra por `legado`, como numa cópia). */
function projetoAntigo(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  const base = { typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 } };
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_ci', ...base, sag: 0.8, tilt: 8 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_curva', ...base, sag: 0.8 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_incl', ...base, tilt: 8 }) });
  s.exec({ type: 'addOpening', opening: abertura('d1', 'w_ci', 'door'), legado: true });
  s.exec({ type: 'addOpening', opening: abertura('j1', 'w_ci'), legado: true });
  s.exec({ type: 'addOpening', opening: abertura('j2', 'w_curva') });
  s.exec({ type: 'addOpening', opening: abertura('j3', 'w_incl') });
  return s;
}

describe('openingHostIssues: esquadria já existente em parede curva e inclinada', () => {
  it('lista a porta e a janela da parede curva e inclinada como não suportadas; as outras paredes não avisam', () => {
    const issues = openingHostIssues(projetoAntigo().project);
    expect(issues.map((i) => [i.code, i.elementId, i.severity])).toEqual([
      ['esquadria-em-parede-curva-inclinada', 'd1', 'warning'],
      ['esquadria-em-parede-curva-inclinada', 'j1', 'warning'],
    ]);
    expect(issues[0]!.ids).toEqual(['d1', 'w_ci']);
    expect(issues[0]!.message).toContain('não suportada nesta versão');
  });

  it('a esquadria não é apagada: continua no projeto depois do aviso, e o aviso sai nos sete idiomas', () => {
    const p = projetoAntigo().project;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const [i] = openingHostIssues(p, lang);
      expect(i!.message, lang).toContain('d1');
    }
    expect(p.elements.d1).toBeDefined();
    expect(p.elements.j1).toBeDefined();
  });

  it('o projeto salvo e reaberto (migração) mantém as esquadrias e o aviso', () => {
    const reaberto = migrateProject(JSON.parse(JSON.stringify(projetoAntigo().project)));
    expect(reaberto.elements.d1).toBeDefined();
    expect(openingHostIssues(reaberto).map((i) => i.elementId)).toEqual(['d1', 'j1']);
  });

  it('projeto sem esquadria em parede curva e inclinada: sem aviso', () => {
    expect(openingHostIssues(createEmptyProject())).toEqual([]);
  });
});
