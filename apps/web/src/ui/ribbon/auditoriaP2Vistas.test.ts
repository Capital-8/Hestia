import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makePlanView, type Project } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useI18n } from '../../editor/i18n.ts';
import { tabOf } from '../../editor/viewTabActions.ts';
import { prioridadeDoPainel } from './panelPriority.ts';
import { plantaDeIncendioAtiva } from './plantaDaDisciplina.ts';

/*
 * Auditoria P2-2 (grupo Incêndio visível), P2-7 (cobertura só na planta de incêndio) e P2-8 (título da aba sem
 * "· undefined" depois de "Preparar projeto de incêndio").
 */

const PREV = 'pv_prev';
const HID = 'pv_hid';

function projeto(): Project {
  const p = createEmptyProject('p2-vistas');
  p.disciplines = [{ id: 'preventivo', name: 'Preventivo de incêndio' }];
  p.planViews = [
    makePlanView({ id: PREV, levelId: 'lv_0', name: 'Térreo - Preventivo de incêndio', discipline: 'preventivo' }),
    makePlanView({ id: HID, levelId: 'lv_0', name: 'Térreo - Hidrossanitário', discipline: 'hidrossanitario' }),
  ];
  return p;
}

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
});

describe('aba da planta de disciplina (P2-8)', () => {
  it('usa o nome declarado da disciplina do projeto; a aba do Preventivo não mostra "undefined"', () => {
    editor.load(projeto(), 'p2-vistas.hestia.json');
    const aba = tabOf(editor.project, { kind: 'plan', levelId: 'lv_0', planViewId: PREV });
    expect(aba).toEqual({ icon: 'plan', label: 'Térreo - Preventivo de incêndio · Preventivo de incêndio' });
    expect(aba?.label).not.toContain('undefined');
  });
});

describe('cobertura do preventivo só na planta de incêndio (P2-7)', () => {
  it('vale na planta do Preventivo e não nas de Arquitetura e Hidrossanitário', () => {
    const p = projeto();
    expect(plantaDeIncendioAtiva(p, { view: 'plan', planKind: 'floor', levelId: 'lv_0', planViewId: PREV })).toBe(true);
    expect(plantaDeIncendioAtiva(p, { view: 'plan', planKind: 'floor', levelId: 'lv_0', planViewId: HID })).toBe(false);
    expect(plantaDeIncendioAtiva(p, { view: 'plan', planKind: 'floor', levelId: 'lv_0', planViewId: null })).toBe(false);
    expect(plantaDeIncendioAtiva(p, { view: 'section', levelId: 'lv_0', planViewId: null })).toBe(false);
  });

  it('reconhece também a planta antiga "<Pavimento> - Incêndio" (caminho anterior à disciplina configurada)', () => {
    const p = createEmptyProject('p2-vistas-antigo');
    p.planViews = [makePlanView({ id: 'pv_inc', levelId: 'lv_0', name: 'Térreo - Incêndio', discipline: 'hidrossanitario' })];
    expect(plantaDeIncendioAtiva(p, { view: 'plan', planKind: 'floor', levelId: 'lv_0', planViewId: 'pv_inc' })).toBe(true);
  });
});

describe('grupo Incêndio visível na aba Sistemas (P2-2)', () => {
  it('o painel Incêndio tem prioridade de recolhimento maior que os demais painéis MEP', () => {
    // premissa atualizada: liberado pelo dono 12/12 (Hidráulica e Elétrico recolhem por último, depois do Incêndio)
    expect(prioridadeDoPainel('sis-hidraulica')).toBeGreaterThan(prioridadeDoPainel('sis-incendio'));
    expect(prioridadeDoPainel('sis-eletrico')).toBeGreaterThan(prioridadeDoPainel('sis-incendio'));
    expect(prioridadeDoPainel('sis-incendio')).toBeGreaterThan(prioridadeDoPainel('sis-hvac'));
    expect(prioridadeDoPainel('sis-incendio')).toBeGreaterThan(prioridadeDoPainel('sis-mecanico'));
  });
});
