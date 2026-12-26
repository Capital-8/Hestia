import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  itensLegendaPreventivo,
  linhasQuantitativoPreventivo,
  makePlanView,
  migrateProject,
  projectSheets,
  type Component,
  type Familia,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList, idsOcultosNaPlanta, idsVisiveisNaPlanta, planPartsOf } from '@hestia/render';
import { regerarFolhasDeInstalacoes } from './sheetInsert.ts';

const HOME = process.env.HOME ?? '';
const MODELO = join(HOME, 'hestia-tools/julg-eletrica-031/ferr2/com-folhas.hestia.json');
const TEM_MODELO = existsSync(MODELO);
const ABRIGO_ID = 'cm_f12b41be465';

type SheetDrawGroup = NonNullable<ReturnType<typeof buildSheetDrawList>>['groups'][number];

function numerosDeTexto(g: SheetDrawGroup): number[] {
  return [...new Set(g.texts.map((t) => t.text).filter((s) => /^\d+$/.test(s)).map(Number))].sort((a, b) => a - b);
}

function carregarModelo(): Project {
  const p = migrateProject(JSON.parse(readFileSync(MODELO, 'utf8'))) as Project;
  return regerarFolhasDeInstalacoes({ ...p, sheets: [] }, { lang: 'pt' });
}

function folhaDaPlanta(p: Project, levelId: string, planId: string): { sheet: Sheet; idxPlano: number; idxLegenda: number } {
  for (const sheet of projectSheets(p)) {
    const idxPlano = sheet.viewports.findIndex((v) => v.view.kind === 'plan' && v.view.levelId === levelId && v.view.planId === planId);
    if (idxPlano < 0) continue;
    const idxLegenda = sheet.viewports.findIndex((v) => v.view.kind === 'mepLegend' && v.view.part === 'fire' && v.view.levelId === levelId && v.view.planId === planId);
    return { sheet, idxPlano, idxLegenda };
  }
  throw new Error(`folha da planta ${levelId}/${planId} não encontrada`);
}

let memo: Project | null = null;
const modelo = (): Project => (memo ??= carregarModelo());

function comp(id: string, familyId: string, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 10,
    x: 2, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

function sintetico(): Project {
  const p = createEmptyProject('gas');
  const familias: Familia[] = ['fam_inc_abrigo_gas', 'fam_tubo_gas'].map((id) => structuredClone(familiaDaBiblioteca(id)!));
  p.componentFamilies = Object.fromEntries(familias.map((f) => [f.id, f]));
  p.elements.abrigo = comp('abrigo', 'fam_inc_abrigo_gas', { typeId: 'gas2', x: 2, y: 2 });
  p.elements.tubo = comp('tubo', 'fam_tubo_gas', { typeId: 'dn20', x: 6, y: 2 });
  p.planViews = [
    makePlanView({ id: 'pv_prev', levelId: 'lv_0', name: 'Preventivo', discipline: 'preventivo' }),
    makePlanView({ id: 'pv_elet', levelId: 'lv_0', name: 'Elétrico', discipline: 'eletrico' }),
    makePlanView({ id: 'pv_hidro', levelId: 'lv_0', name: 'Hidrossanitário', discipline: 'hidrossanitario' }),
  ];
  for (const pv of p.planViews!) pv.sistemas = { 'dominio:gas': { oculto: true } };
  return p;
}

function viewport(planId: string): SheetViewport {
  return { id: 'vp', view: { kind: 'plan', levelId: 'lv_0', planId }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 50 };
}

describe('abrigo de gás na planta do preventivo', () => {
  beforeAll(() => {
    if (TEM_MODELO) modelo();
  }, 180_000);

  it('(a) na planta do preventivo do térreo o abrigo aparece com o número 10 e a legenda da mesma folha o lista', () => {
    if (!TEM_MODELO) return;
    const p = modelo();
    const planId = p.planViews!.find((v) => v.levelId === 'lv_0' && v.discipline === 'preventivo')!.id;
    expect(idsVisiveisNaPlanta(p, 'lv_0', planId).has(ABRIGO_ID)).toBe(true);
    const { sheet, idxPlano, idxLegenda } = folhaDaPlanta(p, 'lv_0', planId);
    expect(idxLegenda).toBeGreaterThanOrEqual(0);
    const lista = buildSheetDrawList(p, sheet.id, 'pt')!;
    expect(numerosDeTexto(lista.groups[idxPlano]!)).toContain(10);
    const legenda = lista.groups[idxLegenda]!;
    expect(numerosDeTexto(legenda)).toContain(10);
    expect(legenda.texts.some((t) => t.text === 'Abrigo de gás')).toBe(true);
  }, 180_000);

  it('(b) todo item com quantidade maior que zero no quantitativo do preventivo aparece em alguma planta do preventivo', () => {
    if (!TEM_MODELO) return;
    const p = modelo();
    const planos = p.planViews!.filter((v) => v.discipline === 'preventivo');
    const visiveis = new Set<string>();
    for (const pv of planos) for (const id of idsVisiveisNaPlanta(p, pv.levelId, pv.id)) visiveis.add(id);
    const itens = itensLegendaPreventivo(p, { lang: 'pt' });
    const porNumero = new Map(itens.map((i) => [i.numero, i]));
    const linhas = linhasQuantitativoPreventivo(p, 'pt').filter((l) => l.quantidade > 0);
    expect(linhas.length).toBeGreaterThan(0);
    for (const linha of linhas) {
      if (linha.numero !== undefined) {
        const item = porNumero.get(linha.numero);
        expect(item, `linha sem item de legenda: ${linha.rotulo}`).toBeDefined();
        expect(item!.componentes.some((id) => visiveis.has(id)), `${linha.numero}. ${linha.rotulo}`).toBe(true);
      } else {
        const ids = Object.values(p.elements)
          .filter((e): e is Component => e.kind === 'component' && e.familyId === linha.familiaId)
          .map((e) => e.id);
        expect(ids.some((id) => visiveis.has(id)), linha.rotulo).toBe(true);
      }
    }
  }, 180_000);

  it('(c) o tubo de gás continua escondido na planta do preventivo', () => {
    const p = sintetico();
    expect(idsOcultosNaPlanta(p, 'lv_0', 'pv_prev').has('abrigo')).toBe(false);
    expect(idsOcultosNaPlanta(p, 'lv_0', 'pv_prev').has('tubo')).toBe(true);
    const comTubo = planPartsOf(p, 'lv_0', viewport('pv_prev'), 'pt', 'pv_prev');
    const semTubo = planPartsOf(
      { ...p, elements: { abrigo: p.elements.abrigo! } },
      'lv_0', viewport('pv_prev'), 'pt', 'pv_prev',
    );
    expect(comTubo.paths.length).toBe(semTubo.paths.length);
    expect(comTubo.fills.length).toBe(semTubo.fills.length);
  });

  it('(d) elemento ocultado à mão continua oculto na planta e na legenda', () => {
    if (!TEM_MODELO) return;
    const p = modelo();
    const planId = p.planViews!.find((v) => v.levelId === 'lv_0' && v.discipline === 'preventivo')!.id;
    const q: Project = {
      ...p,
      planViews: p.planViews!.map((v) => (v.id === planId ? { ...v, hidden: { elements: [ABRIGO_ID] } } : v)),
    };
    expect(idsOcultosNaPlanta(q, 'lv_0', planId).has(ABRIGO_ID)).toBe(true);
    expect(idsVisiveisNaPlanta(q, 'lv_0', planId).has(ABRIGO_ID)).toBe(false);
    const { sheet, idxPlano, idxLegenda } = folhaDaPlanta(q, 'lv_0', planId);
    const lista = buildSheetDrawList(q, sheet.id, 'pt')!;
    expect(numerosDeTexto(lista.groups[idxPlano]!)).not.toContain(10);
    expect(numerosDeTexto(lista.groups[idxLegenda]!)).not.toContain(10);
  }, 180_000);

  it('(e) plantas de arquitetura, elétrica e hidráulica não mudam com a regra do preventivo', () => {
    const p = sintetico();
    // Arquitetura (planta padrão do nível, sem filtro): o abrigo e o tubo continuam como antes.
    expect(idsOcultosNaPlanta(p, 'lv_0').has('abrigo')).toBe(false);
    expect(idsOcultosNaPlanta(p, 'lv_0').has('tubo')).toBe(false);
    // Elétrica e hidráulica com o mesmo filtro de domínio: o abrigo continua escondido, como antes.
    for (const planId of ['pv_elet', 'pv_hidro']) {
      const ocultos = idsOcultosNaPlanta(p, 'lv_0', planId);
      expect(ocultos.has('abrigo'), planId).toBe(true);
      expect(ocultos.has('tubo'), planId).toBe(true);
    }
  });
});
