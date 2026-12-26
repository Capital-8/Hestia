import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  itensLegendaPreventivo,
  linhasQuantitativoPreventivo,
  makePlanView,
  makeWall,
  migrateProject,
  numeroChamadaPreventivo,
  projectSheets,
  rotuloLegendaPlaca,
  type Component,
  type Project,
  type Sheet,
} from '@hestia/model';
import { buildSheetDrawList, idsVisiveisNaPlanta, type SheetDrawList } from '@hestia/render';
import { linhasQuantitativoPreventivoCompleto } from '@hestia/engine';
import { regerarFolhasDeInstalacoes, contentSizeMm } from './sheetInsert.ts';

const HOME = process.env.HOME ?? '';
const MODELO_ELET = join(HOME, 'hestia-tools/julg-eletrica-031/ferr2/com-folhas.hestia.json');
const MODELO_HIDRO = join(HOME, 'hestia-tools/julg-hidro-031/s2/modelo-hidro.hestia.json');
const TEM = existsSync(MODELO_ELET) && existsSync(MODELO_HIDRO);
const carregar = (a: string): Project => migrateProject(JSON.parse(readFileSync(a, 'utf8'))) as Project;
const gerar = (a: string): Project => regerarFolhasDeInstalacoes({ ...carregar(a), sheets: [] }, { lang: 'pt' });

type SheetDrawGroup = SheetDrawList['groups'][number];

function numerosDeTexto(g: SheetDrawGroup): number[] {
  return [...new Set(g.texts.map((t) => t.text).filter((s) => /^\d+$/.test(s)).map(Number))].sort((a, b) => a - b);
}

function caixaDeCircular(path: SheetDrawGroup['paths'][number]): { x0: number; y0: number; x1: number; y1: number } | null {
  if (!path.closed || path.pts.length < 20) return null;
  const xs = path.pts.map((q) => q.x);
  const ys = path.pts.map((q) => q.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = x1 - x0, h = y1 - y0;
  // Os balões das chamadas têm raio 2,5 mm de papel (5 mm de diâmetro).
  return Math.abs(w - h) < 0.25 && Math.abs(w - 5) < 0.4 ? { x0, y0, x1, y1 } : null;
}

function culpaNOSDoPlano(sheet: Sheet, list: SheetDrawList): number[] {
  const out: number[] = [];
  for (let i = 0; i < sheet.viewports.length; i++) {
    const vp = sheet.viewports[i]!;
    const g = list.groups[i]!;
    for (const path of g.paths) {
      const c = caixaDeCircular(path);
      if (!c) continue;
      if (c.x0 < vp.at.x - 1e-6 || c.x1 > vp.at.x + vp.size.w + 1e-6 || c.y0 < vp.at.y - 1e-6 || c.y1 > vp.at.y + vp.size.h + 1e-6) {
        out.push(i);
        break;
      }
    }
  }
  return [...new Set(out)];
}

describe('item 1: numeração única do preventivo na planta, legenda, quantitativo e quadros', () => {
  it.skipIf(!TEM)('cada número da planta da mesma folha está na legenda com a mesma família/placa nos dois pavimentos e na rota de fuga', () => {
    const p = gerar(MODELO_ELET);
    const global = itensLegendaPreventivo(p, { lang: 'pt' });
    const porNumero = new Map(global.map((i) => [i.numero, i]));
    const esperadoDaPlanta = new Map<string, number[]>();
    for (const lv of ['lv_0', 'lv_1']) {
      const visiveis = idsVisiveisNaPlanta(p, lv, lv === 'lv_0' ? 'pv_d908c9695' : 'pv_4004ba107');
      const doNivel = itensLegendaPreventivo(p, { levelId: lv, lang: 'pt' })
        .filter((i) => i.componentes.some((id) => visiveis.has(id)));
      const nums = doNivel.map((i) => i.numero).sort((a, b) => a - b);
      esperadoDaPlanta.set(lv, nums);
      // O mesmo equipamento/família/placa tem o mesmo número do projeto inteiro em todos os pavimentos.
      for (const item of doNivel) {
        const g = porNumero.get(item.numero)!;
        expect(g).toBeDefined();
        expect(g.familiaId, `${lv} nº ${item.numero}`).toBe(item.familiaId);
        expect(g.placa?.chave ?? null).toBe(item.placa?.chave ?? null);
        for (const id of item.componentes) {
          expect(numeroChamadaPreventivo(p, id, { levelId: lv, lang: 'pt' }), `${lv} ${id}`).toBe(item.numero);
        }
      }
      // Quantitativo por pavimento usa a mesma lista numérica.
      const quant = linhasQuantitativoPreventivo(p, 'pt', { levelId: lv });
      for (const l of quant) {
        if (l.numero === undefined) continue;
        const g = porNumero.get(l.numero);
        expect(g, `${lv} quant nº ${l.numero}`).toBeDefined();
        expect(g!.familiaId).toBe(l.familiaId);
      }
    }
    // Quantitativo completo (quadros/rota de fuga) usa os mesmos números e famílias do projeto inteiro.
    const completo = linhasQuantitativoPreventivoCompleto(p, 'pt');
    const numerados = completo.filter((l) => l.numero !== undefined);
    for (const l of numerados) {
      const g = porNumero.get(l.numero!)!;
      expect(g).toBeDefined();
      expect(g.familiaId).toBe(l.familiaId);
    }
    const numerosDasPlacas = new Set(global.filter((i) => i.placa !== undefined).map((i) => i.numero));
    for (const n of numerosDasPlacas) expect(numerados.some((l) => l.numero === n), `placa nº ${n}`).toBe(true);

    for (const s of projectSheets(p).filter((x) => x.number === 'A-105' || x.number === 'A-106')) {
      const lista = buildSheetDrawList(p, s.id, 'pt')!;
      const idxPlanta = s.viewports.findIndex((v) => v.view.kind === 'plan');
      const idxLegenda = s.viewports.findIndex((v) => v.view.kind === 'mepLegend');
      expect(idxPlanta, s.number).toBeGreaterThanOrEqual(0);
      expect(idxLegenda, s.number).toBeGreaterThanOrEqual(0);
      const planta = lista.groups[idxPlanta]!;
      const legenda = lista.groups[idxLegenda]!;
      const vpPlanta = s.viewports[idxPlanta]!;
      const lv = vpPlanta.view.kind === 'plan' ? vpPlanta.view.levelId : '';
      const esperados = esperadoDaPlanta.get(lv)!;
      const numsPlanta = numerosDeTexto(planta);
      const numsLegenda = numerosDeTexto(legenda);
      expect(numsPlanta, `${s.number}: números da planta`).toEqual(esperados);
      expect(numsLegenda, `${s.number}: legenda lista só o que aparece na planta`).toEqual(numsPlanta);
      const itens = itensLegendaPreventivo(p, { levelId: lv, lang: 'pt' });
      for (const n of numsPlanta) {
        const item = itens.find((i) => i.numero === n)!;
        expect(item, `${s.number} nº ${n}`).toBeDefined();
        const rotulo = item.placa ? rotuloLegendaPlaca(item.placa, 'pt') : item.rotulo;
        expect(legenda.texts.some((t) => t.text === rotulo), `${s.number} nº ${n}: ${rotulo}`).toBe(true);
        const g = porNumero.get(n)!;
        expect(g.familiaId).toBe(item.familiaId);
        expect(g.placa?.chave ?? null).toBe(item.placa?.chave ?? null);
      }
    }
  }, 180_000);
});

describe('item 2: vista 3D da hidráulica impressa com tubo em cada rede', () => {
  it.skipIf(!TEM)('A-102 tem traço colorido de água fria e esgoto na vista 3D', () => {
    const p = gerar(MODELO_HIDRO);
    const folha = projectSheets(p).find((s) => s.number === 'A-102')!;
    expect(folha).toBeDefined();
    const idx3d = folha.viewports.findIndex((v) => v.view.kind === '3d');
    expect(idx3d).toBeGreaterThanOrEqual(0);
    const lista = buildSheetDrawList(p, folha.id, 'pt')!;
    const g = lista.groups[idx3d]!;
    for (const cor of ['#1e88e5', '#6d4c41']) {
      const tracos = g.paths.filter((q) => q.color === cor && !q.closed && q.pts.length === 2 && Math.hypot(q.pts[1]!.x - q.pts[0]!.x, q.pts[1]!.y - q.pts[0]!.y) > 0.5);
      expect(tracos.length, `rede ${cor} sem traço de tubo na 3D`).toBeGreaterThan(0);
      expect(tracos.every((q) => Math.abs(q.widthMm - 0.5) < 1e-9), `traço de rede ${cor}`).toBe(true);
    }
  }, 180_000);
});

describe('item 3: círculo de chamada do preventivo nunca sai cortado pela borda da vista', () => {
  it('a caixa da vista cresce para incluir uma chamada posicionada fora da obra', () => {
    const familia = structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs')!);
    const p = createEmptyProject('chamada-borda');
    p.componentFamilies = { [familia.id]: familia };
    const lv = p.levels[0]!.id;
    const cantos = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    cantos.forEach((a, i) => {
      const b = cantos[(i + 1) % cantos.length]!;
      p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: lv, a, b }), order: i + 1 };
    });
    p.planViews = [makePlanView({ id: 'pv_prev', levelId: lv, name: 'Preventivo', discipline: 'preventivo' })];
    const ext: Component = {
      id: 'ext', kind: 'component', familyId: familia.id, typeId: 'pqs4', levelId: lv, order: 10,
      x: 3.5, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'E1', chamadaPlaca: { x: 6.4, y: 2 },
    };
    p.elements.ext = ext;
    const view = { kind: 'plan' as const, levelId: lv, planId: 'pv_prev' };
    const size = contentSizeMm(p, view, 100);
    const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size, scale: 100 };
    const sheet: Sheet = {
      id: 'sh', number: 'A-1', name: 'Teste', size: 'A2', orientation: 'landscape', margin: 10,
      titleBlock: { project: '', client: '', author: '', date: '', revision: '' }, viewports: [vp],
    };
    const g = buildSheetDrawList({ ...p, sheets: [sheet] }, sheet.id, 'pt')!.groups[0]!;
    const circulos = g.paths.map(caixaDeCircular).filter((c): c is NonNullable<typeof c> => c !== null);
    expect(circulos.length).toBeGreaterThan(0);
    const comTexto = g.texts.find((t) => t.text === '1');
    expect(comTexto).toBeDefined();
    expected: {
      const alvo = circulos.find((c) => Math.abs((c.x0 + c.x1) / 2 - comTexto!.at.x) < 1 && Math.abs((c.y0 + c.y1) / 2 - comTexto!.at.y) < 1);
      expect(alvo).toBeDefined();
      expect(alvo!.x0, 'círculo cortado à esquerda').toBeGreaterThanOrEqual(vp.at.x - 1e-6);
      expect(alvo!.x1, 'círculo cortado à direita').toBeLessThanOrEqual(vp.at.x + vp.size.w + 1e-6);
      expect(alvo!.y0, 'círculo cortado embaixo').toBeGreaterThanOrEqual(vp.at.y - 1e-6);
      expect(alvo!.y1, 'círculo cortado em cima').toBeLessThanOrEqual(vp.at.y + vp.size.h + 1e-6);
      break expected;
    }
  });

  it.skipIf(!TEM)('nas folhas A-105 e A-106 nenhum círculo de chamada cruza a borda da vista', () => {
    const p = gerar(MODELO_ELET);
    const folhas = projectSheets(p).filter((s) => s.number === 'A-105' || s.number === 'A-106');
    expect(folhas).toHaveLength(2);
    for (const s of folhas) {
      const lista = buildSheetDrawList(p, s.id, 'pt')!;
      expect(culpaNOSDoPlano(s, lista), `${s.number}: círculo cortado na borda`).toEqual([]);
    }
  }, 180_000);
});
