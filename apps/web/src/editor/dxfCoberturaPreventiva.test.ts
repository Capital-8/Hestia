import { casaDeTresComodos, comComponentes, componenteDeTeste, familiaHidranteTeste, familiaPlacaTeste } from '@hestia/engine';
import { buildSheetDrawList, mepSheetSizeMm } from '@hestia/render';
import { ProjectStore, emptyTitleBlock, makePlanView, type Project, type Sheet } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { planDxf } from './dxfExport.ts';
import { sheetDxf } from './dxfSheet.ts';
import { gruposDeVistas } from './sheetInsertSources.ts';
import { contentSizeMm } from './sheetInsert.ts';

/*
 * 0.3.0: cobertura por vista no DXF da planta e na prancha/PDF/DXF; quadros de especificação e notas gerais entram
 * na lista de vistas da prancha, no tamanho da caixa e no desenho da folha.
 */

const EXT = 'fam_inc_extintor_pqs';
const DET = 'fam_inc_detector_fumaca';

function cena(): ProjectStore {
  const s = casaDeTresComodos({ familias: [familiaHidranteTeste('fam_inc_hidrante_abrigo'), familiaPlacaTeste(DET), familiaPlacaTeste('fam_inc_central_alarme')] });
  const p = comComponentes(s, [
    componenteDeTeste('e1', EXT, 2.5, 3.5),
    componenteDeTeste('h1', 'fam_inc_hidrante_abrigo', 7.5, 5),
    componenteDeTeste('d1', DET, 1.5, 1.5),
    componenteDeTeste('c1', 'fam_inc_central_alarme', 8, 7),
  ]);
  const base: Project = { ...p, circuitosEletricos: { c1: { id: 'c1', nome: 'C1', tipo: 'alarme', tensao: 24, cor: '#d9480f', pontos: [] } } };
  const out = new ProjectStore(base);
  out.exec({ type: 'addProjectDiscipline', discipline: { id: 'preventivo', name: 'Preventivo de incêndio' } });
  out.exec({ type: 'addPlanView', plan: makePlanView({ id: 'pv_prev', levelId: 'lv_0', name: 'Térreo - Preventivo', discipline: 'preventivo' }) });
  out.exec({ type: 'setCoberturaPreventivaVista', alvo: { tipo: 'planta', id: 'pv_prev' }, cobertura: { extintores: true, hidrantes: true, detectores: true } });
  out.exec({ type: 'setPreventivoEspecificacao', equipamento: 'central', campo: 'modelo', valor: 'Central do projeto' });
  out.exec({ type: 'setPreventivoNotasGerais', linhas: ['Nota própria da prancha'] });
  return out;
}

function folha(views: Sheet['viewports']): Sheet {
  return { id: 'sh1', number: 'A-101', name: 'Prevenção', size: 'A3', orientation: 'landscape', margin: 10, titleBlock: emptyTitleBlock(), viewports: views };
}

describe('cobertura do preventivo no DXF da planta', () => {
  it('liga na vista: HATCH hachurado da área sem cobertura e POLYLINE fechada dos detectores; desligada não sai', () => {
    const s = cena();
    const dxf = planDxf(s.project, 'lv_0', true, undefined, 'pt', 'pv_prev');
    expect(dxf).toContain('HATCH');
    expect(dxf).toContain('HESTIA_DIAGONAL');
    expect(dxf).toContain('DETALHE');
    const sem = planDxf({ ...s.project, planViews: (s.project.planViews ?? []).map((v) => ({ ...v, coberturaPreventiva: undefined })) }, 'lv_0', true, undefined, 'pt', 'pv_prev');
    expect(sem).not.toContain('HESTIA_DIAGONAL');
  });

  it('é por vista: a planta padrão do mesmo nível sem cobertura não recebe as entidades', () => {
    const s = cena();
    const dxf = planDxf(s.project, 'lv_0');
    expect(dxf).not.toContain('HESTIA_DIAGONAL');
  });

  it('a planta na prancha leva a cobertura ligada para o desenho da folha e para o DXF da prancha', () => {
    const s = cena();
    const sheet = folha([{ id: 'v1', view: { kind: 'plan', levelId: 'lv_0', planId: 'pv_prev' }, at: { x: 10, y: 10 }, size: { w: 180, h: 140 }, scale: 100 }]);
    const p: Project = { ...s.project, sheets: [sheet] };
    const com = sheetDxf(p, 'sh1', { units: 'mm', lang: 'pt' });
    const semP: Project = { ...p, planViews: (p.planViews ?? []).map((v) => ({ ...v, coberturaPreventiva: undefined })) };
    const sem = sheetDxf(semP, 'sh1', { units: 'mm', lang: 'pt' });
    expect(com.length).toBeGreaterThan(sem.length + 1000);
    const list = buildSheetDrawList(p, 'sh1', 'pt')!;
    expect(list.groups.some((g) => g.paths.some((x) => x.closed && x.pts.length === 64))).toBe(true);
  });
});

describe('quadros do preventivo na janela Inserir vistas e na prancha', () => {
  it('lista um quadro por equipamento usado e o quadro de notas gerais', () => {
    const s = cena();
    const fontes = gruposDeVistas(s.project, 'pt').flatMap((g) => g.fontes);
    expect(fontes.map((f) => f.key)).toEqual(expect.arrayContaining(['preventivo:central', 'preventivo:detector', 'preventivo:cabo', 'preventivo:notes']));
    expect(fontes.some((f) => f.key === 'preventivo:sirene')).toBe(false);
    expect(fontes.find((f) => f.key === 'preventivo:central')?.label).toBe('Quadro de especificação — Central de alarme');
    expect(contentSizeMm(s.project, { kind: 'preventivoTable', equipamento: 'central' }, 100).w).toBe(200);
  });

  it('a prancha com quadro e notas gera lista de desenho e DXF com os textos e valores editados', () => {
    const s = cena();
    const table = { kind: 'preventivoTable' as const, equipamento: 'central' as const };
    const notes = { kind: 'preventivoNotes' as const };
    const sizeT = mepSheetSizeMm(s.project, table)!;
    const sizeN = mepSheetSizeMm(s.project, notes)!;
    const sheet = folha([
      { id: 'v1', view: table, at: { x: 20, y: 150 }, size: sizeT, scale: 100 },
      { id: 'v2', view: notes, at: { x: 20, y: 40 }, size: sizeN, scale: 100 },
    ]);
    const p: Project = { ...s.project, sheets: [sheet] };
    const list = buildSheetDrawList(p, 'sh1', 'pt')!;
    const textos = list.groups.flatMap((g) => g.texts.map((x) => x.text));
    expect(textos).toContain('Quadro de especificação — Central de alarme');
    expect(textos).toContain('Central do projeto');
    expect(textos).toContain('Nota própria da prancha');
    const dxf = sheetDxf(p, 'sh1', { units: 'mm', lang: 'pt' });
    expect(dxf).toContain('Central do projeto');
    expect(dxf).toContain('Nota pr');
  });
});
