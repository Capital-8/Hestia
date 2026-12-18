import { createEmptyProject } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/index.ts';
import type { IfcGeometry } from './ifcTypes.ts';

/* 0.3.0: especificações, notas gerais e cobertura por vista do preventivo viajam no IFC (Hestia_Project e PlanViewsJSON). */

const VAZIA: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };
const TS = '2026-01-01T00:00:00';

describe('IFC: especificações e notas gerais do preventivo', () => {
  it('ida e volta preserva os campos editados e as notas gerais', () => {
    const p = createEmptyProject('prev');
    p.preventivoEspecificacoes = { central: { modelo: 'Central do projeto', tensao: '24 V' }, detector: { autonomia: '—' } };
    p.preventivoNotasGerais = ['Nota 1', 'Nota 2'];
    const texto = exportIfc(p, VAZIA, { timestamp: TS });
    expect(texto).toContain("'PreventivoEspecificacoesJSON'");
    expect(texto).toContain("'PreventivoNotasGeraisJSON'");
    const { project } = importIfc(texto);
    expect(project.preventivoEspecificacoes).toEqual(p.preventivoEspecificacoes);
    expect(project.preventivoNotasGerais).toEqual(p.preventivoNotasGerais);
    expect(exportIfc(project, VAZIA, { timestamp: TS })).toBe(texto);
  });

  it('projeto sem esses dados não ganha as propriedades', () => {
    const p = createEmptyProject('sem');
    const texto = exportIfc(p, VAZIA, { timestamp: TS });
    expect(texto).not.toContain('PreventivoEspecificacoesJSON');
    expect(texto).not.toContain('PreventivoNotasGeraisJSON');
  });

  it('cobertura por vista viaja junto das plantas de disciplina e do nível', () => {
    const p = createEmptyProject('prev');
    p.levels = p.levels.map((l) => (l.id === 'lv_0' ? { ...l, coberturaPreventiva: { extintores: true } } : l));
    p.planViews = [{ id: 'pv_prev', levelId: 'lv_0', discipline: 'preventivo', name: 'Preventivo', coberturaPreventiva: { detectores: true } }] as typeof p.planViews;
    const { project } = importIfc(exportIfc(p, VAZIA, { timestamp: TS }));
    expect(project.levels[0]!.coberturaPreventiva).toEqual({ extintores: true });
    expect(project.planViews?.[0]?.coberturaPreventiva).toEqual({ detectores: true });
  });
});
