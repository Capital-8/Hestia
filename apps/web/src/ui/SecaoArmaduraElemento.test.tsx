import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makeSlab,
  makeWall,
  type ArmaduraDef,
  type Column,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { SecaoExcecaoElemento, geometriaPreviaDoElemento, opcoesOrigemArmadura, regrasEfetivasDoElemento, regrasDoTipoDoElemento, type ElementoArmadura } from './SecaoArmaduraElemento.tsx';

vi.mock('../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.project };
});

const aqui = dirname(fileURLToPath(import.meta.url));
const regra: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 };

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [regra] } });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, marca: 'P2', armadura: [{ papel: 'longitudinal', bitolaMm: 16, quantidade: 2 }] }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, armadura: [] }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 3, y: 1 }, marca: 'V1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 2 }, marca: 'S1' }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 3 }, b: { x: 3, y: 3 }, marca: 'PA1' }) });
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'fl1', typeId: 'ft_ceram', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }], marca: 'PI1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }], marca: 'LJ1' }) });
  return s;
}

describe('SecaoArmaduraElemento: helpers e render nos seis tipos', () => {
  it('regras efetivas usam a própria, a do tipo ou a vazia conforme o campo da instância', () => {
    const s = projeto();
    const p = s.project;
    const c1 = p.elements.c1 as Column;
    const c2 = p.elements.c2 as Column;
    const c3 = p.elements.c3 as Column;
    expect(regrasDoTipoDoElemento(p, c1)).toEqual([regra]);
    expect(regrasEfetivasDoElemento(p, c1)).toEqual([regra]);
    expect(regrasEfetivasDoElemento(p, c2)).toEqual([{ papel: 'longitudinal', bitolaMm: 16, quantidade: 2 }]);
    expect(regrasEfetivasDoElemento(p, c3)).toEqual([]);
  });

  it('opções de origem listam outros elementos do mesmo tipo com marca e excluem os selecionados', () => {
    const s = projeto();
    const opcoes = opcoesOrigemArmadura(s.project, ['c1']);
    expect(opcoes.map((o) => o.rotulo)).toEqual(['P2']);
    expect(opcoes.every((o) => o.origem.kind === 'column')).toBe(true);
    expect(opcoes.some((o) => o.valor === 'c1')).toBe(false);
    expect(opcoes.some((o) => o.valor === 'c3')).toBe(false);
    expect(opcoesOrigemArmadura(s.project, ['b1'])).toEqual([]);
    expect(opcoesOrigemArmadura(s.project, ['sl1'])).toEqual([]);
  });

  it('geometria da prévia usa as dimensões reais do tipo do elemento', () => {
    const s = projeto();
    const c1 = s.project.elements.c1 as Column;
    expect(geometriaPreviaDoElemento(s.project, c1)).toMatchObject({ shape: 'rect', widthM: 0.2, depthM: 0.4 });
    expect(geometriaPreviaDoElemento(s.project, s.project.elements.f1 as never)).toMatchObject({ widthM: 1, lengthM: 1, thicknessM: 0.4 });
  });

  it('renderiza a exceção no diálogo com alternância tipo/própria, cópias e prévia nos tipos', () => {
    const s = projeto();
    editor.load(s.project, 'armadura-elemento.hestia.json');
    const elementos = ['c1', 'c2', 'b1', 'f1', 'w1', 'fl1', 'sl1'].map((id) => s.project.elements[id] as ElementoArmadura);
    const html = renderToStaticMarkup(createElement(SecaoExcecaoElemento, { elemento: elementos[0]! }));
    expect(html).toContain('Exceção neste elemento');
    expect(html).not.toContain('Marca estrutural');
    expect(html).not.toContain('Numerar marcas');
    expect(html).toContain('Usar a do tipo');
    expect(html).toContain('Armadura própria deste elemento');
    expect(html).toContain('Copiar do tipo');
    expect(html).toContain('Aplicar a todos os elementos com o mesmo tipo');
    expect(html).toContain('Copiar de outro elemento');
    expect(html).toContain('P2');

    // Elemento com armadura própria: o editor aparece habilitado, com prévia e recobrimento próprio.
    const htmlPropria = renderToStaticMarkup(createElement(SecaoExcecaoElemento, { elemento: s.project.elements.c2 as ElementoArmadura }));
    expect(htmlPropria).toContain('Recobrimento padrão (mm)');
    expect(htmlPropria).toContain('Armadura própria deste elemento');
    expect(htmlPropria).toContain('Ø16');
    expect(htmlPropria).toContain('arm-previa');
    // Elemento com armadura própria vazia: o editor mostra o estado vazio, não as regras do tipo.
    const htmlVazia = renderToStaticMarkup(createElement(SecaoExcecaoElemento, { elemento: s.project.elements.c3 as ElementoArmadura }));
    expect(htmlVazia).toContain('Nenhuma armadura definida');

    // Os tipos renderizam a seção de exceção sem erro.
    for (const el of elementos) {
      const out = renderToStaticMarkup(createElement(SecaoExcecaoElemento, { elemento: el as never }));
      expect(out, el.kind).toContain('Exceção neste elemento');
    }
  });

  it('os sete painéis de propriedades não têm bloco de armadura e os sete diálogos de tipo abrem a exceção pelo elemento', () => {
    for (const arquivo of ['ColumnProperties.tsx', 'BeamProperties.tsx', 'FootingProperties.tsx', 'PileProperties.tsx', 'FloorProperties.tsx', 'SlabProperties.tsx', 'Properties.tsx']) {
      const fonte = readFileSync(join(aqui, arquivo), 'utf8');
      expect(fonte, arquivo).not.toContain('<SecaoArmaduraElemento');
      expect(fonte, arquivo).not.toContain("from './SecaoArmadura.tsx'");
      expect(fonte, arquivo).not.toContain('ArmaduraResumoLinha');
      expect(fonte, arquivo).toContain('IndicadorArmaduraPropria');
    }
    for (const arquivo of ['ColumnTypeDialog.tsx', 'BeamTypeDialog.tsx', 'FootingTypeDialog.tsx', 'PileTypeDialog.tsx', 'FloorTypeDialog.tsx', 'SlabTypeDialog.tsx', 'WallTypeDialog.tsx']) {
      const fonte = readFileSync(join(aqui, 'dialogs', arquivo), 'utf8');
      expect(fonte, arquivo).toContain('ExcecaoDoElementoDialogo');
    }
  });
});

describe('SecaoArmaduraElemento: fluidez em projeto grande (240 elementos)', () => {
  it('renderizar a seção de um elemento não muta o projeto nem recalcula os outros; fica no teto de tempo', () => {
    const s = new ProjectStore(createEmptyProject());
    const boundary = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    for (let i = 0; i < 40; i++) {
      s.exec({ type: 'addColumn', column: makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: i, y: 0 }, marca: `P${i + 1}`, armadura: [regra] }) });
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `b${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i, y: 1 }, b: { x: i + 1, y: 1 }, marca: `V${i + 1}` }) });
      s.exec({ type: 'addFooting', footing: makeFooting({ id: `f${i}`, typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: i, y: 2 }, marca: `S${i + 1}` }) });
      s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: i, y: 3 }, b: { x: i + 1, y: 3 }, marca: `PA${i + 1}` }) });
      s.exec({ type: 'addFloor', floor: makeFloor({ id: `fl${i}`, typeId: 'ft_ceram', levelId: 'lv_0', boundary, marca: `PI${i + 1}` }) });
      s.exec({ type: 'addSlab', slab: makeSlab({ id: `sl${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary, marca: `LJ${i + 1}` }) });
    }
    editor.load(s.project, 'armadura-grande.hestia.json');
    const antes = editor.project;
    const t0 = performance.now();
    const html = renderToStaticMarkup(createElement(SecaoExcecaoElemento, { elemento: antes.elements.c0 as ElementoArmadura }));
    const dt = performance.now() - t0;
    expect(html).toContain('P1');
    expect(editor.project).toBe(antes);
    expect(Object.values(editor.project.elements).every((e) => e === antes.elements[e.id])).toBe(true);
    expect(dt).toBeLessThan(1500);
    console.log(`[fluidez] UI SecaoExcecaoElemento (240 elementos): render ${dt.toFixed(1)} ms`);
  });
});
