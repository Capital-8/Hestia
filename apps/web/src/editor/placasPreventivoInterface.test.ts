import { beforeEach, describe, expect, it } from 'vitest';
import {
  BOTAO_INCENDIO,
  ProjectStore,
  comandosPresetParaPeca,
  createEmptyProject,
  disciplineOfElement,
  familiaDaBiblioteca,
  makeWall,
  numeroChamadaPlaca,
  planejarPlantaPreventivo,
  planViewsOf,
  projectSheets,
  rotuloLegendaPlaca,
  type Component,
  type Project,
} from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, iniciarInsercaoBloco, moverInsercaoBloco } from '../ui/viewport/inserirBloco.ts';
import { ACTIONS } from '../ui/ribbon/actions.ts';
import { inserirLegendaDePlacas, niveisComPlacas } from './legendaPlacas.ts';
import { useUi } from './state.ts';
import { visibilityOf } from './viewVisibility.ts';

/*
 * Placa de sinalização pela interface: (3) a legenda numerada vai para a prancha (mesmo número da chamada) e (4) a placa nasce na
 * disciplina Preventivo, nunca em Hidrossanitário, e fica editável na planta do preventivo.
 */

const familia = (id: string) => structuredClone(familiaDaBiblioteca(id)!);

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('placas-ui'));
  s.exec({ type: 'upsertFamily', family: familia('fam_inc_placa_saida') });
  s.exec({ type: 'upsertFamily', family: familia('fam_inc_placa_seta') });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
  useUi.setState({ levelId: 'lv_0', selection: [], view: 'plan', planViewId: null, sheetId: null });
  return s;
}

const placa = (id: string, familyId: string, x: number): Component =>
  ({ id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x, y: 2.1, z: 0, rotation: Math.PI, mirrored: false, mark: '', values: { hInst: 1800 } }) as unknown as Component;

describe('legenda numerada das placas pela interface', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('só o pavimento com placas oferece a legenda', () => {
    const s = cena();
    expect(niveisComPlacas(s.project)).toEqual([]);
    expect(inserirLegendaDePlacas(s, 'lv_0')).toBeNull();
    s.exec({ type: 'addComponent', component: placa('p1', 'fam_inc_placa_saida', 1) });
    expect(niveisComPlacas(s.project).map((n) => n.levelId)).toEqual(['lv_0']);
  });

  it('coloca a legenda numa prancha (cria uma se não há), num passo de desfazer, sem duplicar, com o mesmo número da chamada', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: placa('p1', 'fam_inc_placa_saida', 1) });
    s.exec({ type: 'addComponent', component: placa('p2', 'fam_inc_placa_seta', 3) });
    expect(projectSheets(s.project)).toHaveLength(0);
    const r = inserirLegendaDePlacas(s, 'lv_0')!;
    expect(r.jaExistia).toBe(false);
    const prancha = projectSheets(s.project)[0]!;
    expect(prancha.viewports.map((v) => v.view.kind)).toEqual(['mepLegend']);
    // Repetir não duplica.
    expect(inserirLegendaDePlacas(s, 'lv_0')).toMatchObject({ jaExistia: true, sheetId: r.sheetId });
    expect(projectSheets(s.project)[0]!.viewports).toHaveLength(1);
    // A legenda lista cada placa com o número da chamada da planta.
    const lista = buildSheetDrawList(s.project, prancha.id, 'pt')!;
    const textos = lista.groups.flatMap((g) => g.texts.map((t) => t.text));
    expect(textos).toContain('Legenda de sinalização');
    for (const id of ['p1', 'p2']) {
      const n = numeroChamadaPlaca(s.project, id, { levelId: 'lv_0' })!;
      expect(n).toBeGreaterThan(0);
      const comb = (s.project.elements[id] as Component).familyId;
      expect(comb).toBeTruthy();
      expect(textos).toContain(String(n));
    }
    expect(textos.some((t) => t.startsWith(rotuloLegendaPlaca({ conteudo: 'saida_direita', tecnologia: 'fotoluminescente', face: 'simples', seta: '', larguraMm: 300, alturaMm: 150 } as never, 'pt').slice(0, 5)))).toBe(true);
    // Um único passo de desfazer remove a legenda.
    s.undo();
    expect(projectSheets(s.project)[0]?.viewports ?? []).toHaveLength(0);
  });

  it('a ação "Legenda de placas" existe no painel Incêndio', () => {
    expect(ACTIONS.incLegendaPlacas).toBeDefined();
  });
});

describe('placa de sinalização nasce no Preventivo, nunca em Hidrossanitário', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('sem a disciplina: a peça de incêndio pede a configuração; peça de outra família não pede', () => {
    const p = createEmptyProject('t');
    expect(comandosPresetParaPeca(p, 'fam_inc_placa_saida', 'lv_0').length).toBeGreaterThan(0);
    expect(comandosPresetParaPeca(p, 'fam_inc_extintor_pqs', 'lv_0').length).toBeGreaterThan(0);
    expect(comandosPresetParaPeca(p, 'fam_lavatorio_x', 'lv_0')).toEqual([]);
  });

  it('colocar a placa pela biblioteca configura o Preventivo na mesma transação e a placa pertence a ele (um Ctrl+Z desfaz tudo)', () => {
    const s = cena();
    const antes = disciplineOfElement(placa('x', 'fam_inc_placa_saida', 1) as never, s.project);
    expect(antes).toBe('hidrossanitario');
    iniciarInsercaoBloco('fam_inc_placa_saida', 'clique', s, {});
    moverInsercaoBloco({ x: 2, y: 2.5 }, { semEncaixe: false, cameraPos: { x: 2, y: 3.5 } });
    const id = confirmarInsercaoBloco(false, s)!;
    expect(id).not.toBeNull();
    const c = s.project.elements[id] as Component;
    expect(disciplineOfElement(c as never, s.project)).toBe('preventivo');
    s.undo();
    expect(s.project.elements[id]).toBeUndefined();
    expect((s.project.disciplines ?? []).some((d) => d.id === 'preventivo')).toBe(false);
  });

  it('na planta do Preventivo a placa é editável (não bloqueada); na de Arquitetura ela pertence ao Preventivo', () => {
    const s = cena();
    s.exec({ type: 'addComponent', component: placa('p1', 'fam_inc_placa_saida', 1) });
    const plano = planejarPlantaPreventivo(s.project, 'lv_0', 'pt')!;
    for (const c of plano.antes ?? []) s.exec(c);
    for (const plan of plano.novas) s.exec({ type: 'addPlanView', plan });
    const planta = planViewsOf(s.project).find((v) => v.id === plano.plantaId)!;
    expect(planta.discipline).toBe('preventivo');
    const naPlanta = visibilityOf(s.project, { ...useUi.getState(), view: 'plan', planKind: 'floor', levelId: 'lv_0', planViewId: planta.id });
    expect(naPlanta.bloqueados.has('p1')).toBe(false);
    const naArquitetura = visibilityOf(s.project, { ...useUi.getState(), view: 'plan', planKind: 'floor', levelId: 'lv_0', planViewId: null });
    expect(naArquitetura.bloqueados.has('p1')).toBe(true);
    expect(BOTAO_INCENDIO).toBe('incendio');
  });
});
