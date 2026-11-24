import { ModelScene } from '@hestia/render';
import { resolveLevel } from '@hestia/engine';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, migrateProject, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { buildSceneContent } from '../../plugins/sceneExport.ts';
import { carregarNoProjeto } from './carregarNoProjeto.ts';
import { dadosAuxiliarLuz, luzDaFamilia } from './familiaLuz.ts';

/*
 * Ficha L5: o auxiliar 3D (cone/forma/raio) é só do editor. Este teste monta o projeto pelo caminho do app, calcula o
 * auxiliar e confere que `buildSceneContent` não muda (e que a família também não é alterada).
 */

function projeto(): Project {
  const store = new ProjectStore(createEmptyProject('luz-auxiliar'));
  const familia = familiaDaBiblioteca('fam_luz_spot_embutir');
  expect(familia).toBeDefined();
  expect(carregarNoProjeto(store, familia!).ok).toBe(true);
  store.exec({
    type: 'addComponent',
    component: {
      id: 'c1',
      kind: 'component',
      familyId: 'fam_luz_spot_embutir',
      typeId: null,
      levelId: 'lv_0',
      x: 2,
      y: 1,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: 'c1',
    },
  });
  return migrateProject(JSON.parse(JSON.stringify(store.project)));
}

function cenaDe(p: Project): ModelScene {
  const cena = new ModelScene({ instanciar: true });
  cena.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: false, dark: false });
  return cena;
}

describe('auxiliar da fonte de luz fora da exportação de cena', () => {
  it('calcular o auxiliar não muda o projeto nem o buildSceneContent', () => {
    const p = projeto();
    const familia = p.componentFamilies?.['fam_luz_spot_embutir'];
    expect(familia).toBeDefined();
    const antesProjeto = JSON.stringify(familia);
    const antes = JSON.stringify(buildSceneContent(p, cenaDe(p).scene));

    const dados = dadosAuxiliarLuz(luzDaFamilia(familia!), {}, 2);
    expect(dados).not.toBeNull();

    const depoisProjeto = JSON.stringify(p.componentFamilies?.['fam_luz_spot_embutir']);
    const depois = JSON.stringify(buildSceneContent(p, cenaDe(p).scene));
    expect(depoisProjeto).toBe(antesProjeto);
    expect(depois).toBe(antes);
  });
});
