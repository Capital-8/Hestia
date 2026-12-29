import { beforeEach, describe, expect, it } from 'vitest';
import { openingTagPoint, resolveLevel } from '@hestia/engine';
import { createEmptyProject, makeWall, migrateProject, ProjectStore, serializeProject, type Command, type Project } from '@hestia/model';
import { buildPlanDrawList, LIGHT } from '@hestia/render';
import { editor } from './controller.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';
import { tagAllNotTagged } from './tagActions.ts';

/*
 * A regra de posição das etiquetas de esquadria vale ao criar a etiqueta e ao pedir as que faltam. Projeto salvo abre
 * com cada etiqueta onde o usuário a deixou, mesmo em cima de uma cota.
 */

/** Onde o usuário arrastou a etiqueta de j1: em cima da linha de cota, posição que a regra automática recusaria. */
const DO_USUARIO = { x: 1.2, y: 0.6 };

function salvo(): string {
  const store = new ProjectStore(createEmptyProject('etiquetas-salvas'));
  const janela = (id: string, offset: number) => ({ type: 'addOpening', opening: { kind: 'window', id, hostId: 'w1', typeId: 'ot_j120', offset, sillHeight: 1, flipHand: false, flipFacing: false, mark: id.toUpperCase() } }) as unknown as Command;
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3 }) });
  store.exec(janela('j1', 1.2));
  store.exec(janela('j2', 4.5));
  store.exec({ type: 'addDimension', levelId: 'lv_0', dimension: { id: 'dim_t', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, offset: DO_USUARIO.y, mode: 'horizontal' } } as Command);
  store.exec({ type: 'addTag', levelId: 'lv_0', item: { id: 'tag_j1', hostId: 'j1', at: DO_USUARIO, property: 'mark', leader: false } } as unknown as Command);
  return serializeProject(store.project);
}

function abrir(): Project {
  const p = migrateProject(JSON.parse(salvo())) as Project;
  editor.load(p, 'salvo.hestia.json');
  useUi.setState({ view: 'plan', levelId: 'lv_0', sectionId: null, selection: [], hover: null, options: DEFAULT_OPTIONS, planKind: 'floor', areaPlanId: null, planViewId: null });
  return editor.project;
}

const etiquetas = () => editor.project.levels[0]!.tags ?? [];

describe('etiquetas de um projeto salvo', () => {
  beforeEach(() => { useUi.setState({ options: DEFAULT_OPTIONS }); });

  it('abrir e desenhar não move a etiqueta que o usuário posicionou', () => {
    const p = abrir();
    expect(etiquetas()[0]!.at).toEqual(DO_USUARIO);
    // A regra, se aplicada a j1, escolheria outro lugar: a posição guardada prevalece.
    expect(openingTagPoint(p, 'j1')).not.toEqual(DO_USUARIO);
    const lista = buildPlanDrawList({
      project: p, resolved: resolveLevel(p, 'lv_0'), levelId: 'lv_0', viewport: { cx: 3, cy: 0, zoom: 100, width: 1200, height: 800 }, theme: LIGHT, showGrid: false, selection: [], hover: null, preview: [], inference: null, below: null, dark: false, lang: 'pt',
    });
    expect(lista.labels.some((l) => Math.hypot(l.at.x - DO_USUARIO.x, l.at.y - DO_USUARIO.y) < 1e-9)).toBe(true);
    expect(etiquetas()[0]!.at).toEqual(DO_USUARIO);
  });

  it('pedir as etiquetas que faltam não toca na do usuário e cria só a que falta', () => {
    const antes = structuredClone(abrir().levels[0]!.tags![0]);
    expect(tagAllNotTagged({ categories: new Set(['window']) })).toBe(1);
    expect(etiquetas()).toHaveLength(2);
    expect(etiquetas().find((t) => t.id === 'tag_j1')).toEqual(antes);
    const nova = etiquetas().find((t) => t.hostId === 'j2')!;
    // A regra manda a nova para o lado externo da parede, fora da linha de cota; o espalhamento do "etiquetar todos"
    // ainda pode afastá-la de lado.
    expect(Math.abs(nova.at.y - DO_USUARIO.y)).toBeGreaterThan(0.1);
  });
});
