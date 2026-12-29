import { describe, expect, it } from 'vitest';
import {
  aplicarPresetPreventivo,
  definicaoDoDetalhePreventivo,
  familiaDaBiblioteca,
  makeLevel,
  makePlanView,
  makeWall,
  type Component,
  type Familia,
  type Lang,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { createEmptyProject } from '@hestia/model';
import { buildSheetDrawList } from '../build.ts';
import { planPartsOf } from '../viewports.ts';
import { legendaPreventivoPartsOf, legendaPreventivoSizeMm } from './legendaPreventivo.ts';
import { desenhoDoDetalhe } from './detalhes.ts';
import { larguraTexto, PAPEL } from './desenho.ts';
import { tp, type ChaveTextoPreventivo } from './textos.ts';
import { linhasQuantitativoPreventivo, itensLegendaPreventivo } from '@hestia/model';

const LANGS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

function projetoDoisPavimentos(): Project {
  const p = createEmptyProject('revisao');
  p.levels = [p.levels[0]!, makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })];
  const ids = [
    'fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_detector_fumaca',
    'fam_inc_detector_temperatura', 'fam_inc_bloco_emergencia', 'fam_inc_placa_saida',
  ] as const;
  const familias: Record<string, Familia> = {};
  for (const id of ids) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  aplicarPresetPreventivo(p, 'pt');
  p.planViews = [
    makePlanView({ id: 'pv_prev_0', levelId: 'lv_0', name: 'Preventivo térreo', discipline: 'preventivo' }),
    makePlanView({ id: 'pv_prev_1', levelId: 'lv_1', name: 'Preventivo superior', discipline: 'preventivo' }),
  ];
  for (const lv of ['lv_0', 'lv_1']) {
    const anel = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }];
    anel.forEach((a, i) => {
      const b = anel[(i + 1) % anel.length]!;
      p.elements[`w_${lv}_${i}`] = { ...makeWall({ id: `w_${lv}_${i}`, typeId: 'wt_alv14', levelId: lv, a, b, locationLine: 'finishInterior' }), order: i + 1 };
    });
  }
  let order = 0;
  const add = (id: string, familyId: string, levelId: string, typeId: string | null, extra: Partial<Component> = {}): void => {
    p.elements[id] = {
      id, kind: 'component', familyId, typeId, levelId, order: ++order,
      x: 2, y: 3, z: 0, rotation: 0, mirrored: false, mark: id,
      ...(familyId === 'fam_inc_placa_saida' ? { values: { conteudo: 'saida_direita' } } : {}),
      ...extra,
    } as Component;
  };
  add('t_pqs6', 'fam_inc_extintor_pqs', 'lv_0', 'pqs6', { x: 2, y: 2 });
  add('t_pqs12', 'fam_inc_extintor_pqs', 'lv_0', 'pqs12', { x: 4, y: 2 });
  add('t_co2', 'fam_inc_extintor_co2', 'lv_0', 'co2_6', { x: 6, y: 2 });
  add('t_fum', 'fam_inc_detector_fumaca', 'lv_0', null, { x: 2, y: 5 });
  add('t_temp', 'fam_inc_detector_temperatura', 'lv_0', null, { x: 4, y: 5 });
  add('t_bloco', 'fam_inc_bloco_emergencia', 'lv_0', null, { x: 6, y: 5 });
  add('t_placa', 'fam_inc_placa_saida', 'lv_0', 'p300', { x: 8, y: 5 });
  add('s_pqs6', 'fam_inc_extintor_pqs', 'lv_1', 'pqs6', { x: 2, y: 3 });
  add('s_fum', 'fam_inc_detector_fumaca', 'lv_1', null, { x: 4, y: 3 });
  add('s_bloco', 'fam_inc_bloco_emergencia', 'lv_1', null, { x: 6, y: 3 });
  add('s_placa', 'fam_inc_placa_saida', 'lv_1', 'p300', { x: 8, y: 3 });
  return p;
}

function vpDePlanta(levelId: string): SheetViewport {
  return { id: 'vp', view: { kind: 'plan', levelId, planId: levelId === 'lv_0' ? 'pv_prev_0' : 'pv_prev_1' }, at: { x: 20, y: 20 }, size: { w: 300, h: 220 }, scale: 50 };
}

describe('A-108/A-109/A-110: numeração única no projeto inteiro', () => {
  it('planta x legenda x quantitativo do pavimento superior usam os mesmos números globais', () => {
    const p = projetoDoisPavimentos();
    const numerosDaPlanta = planPartsOf(p, 'lv_1', vpDePlanta('lv_1'), 'pt', 'pv_prev_1')
      .texts.filter((t) => /^\d+$/.test(t.text)).map((t) => t.text).sort((a, b) => Number(a) - Number(b));
    expect(numerosDaPlanta).toEqual(['1', '4', '6', '7']);
    const view = { kind: 'mepLegend' as const, part: 'fire' as const, levelId: 'lv_1' };
    const vpLeg = { id: 'vpLeg', view, at: { x: 20, y: 20 }, size: legendaPreventivoSizeMm(p, view, 'pt'), scale: 100 };
    const numerosDaLegenda = legendaPreventivoPartsOf(p, vpLeg, view, 'pt')
      .texts.filter((t) => /^\d+$/.test(t.text)).map((t) => t.text).sort((a, b) => Number(a) - Number(b));
    expect(numerosDaLegenda).toEqual(['1', '4', '6', '7']);
    const quant = linhasQuantitativoPreventivo(p, 'pt', { levelId: 'lv_1' });
    expect(quant.map((l) => l.numero)).toEqual([1, 4, 6, 7]);
    // A legenda do pavimento tem menos itens que a legenda do projeto.
    expect(itensLegendaPreventivo(p, { levelId: 'lv_1' }).length).toBe(4);
    expect(itensLegendaPreventivo(p).length).toBe(7);
  });
});

describe('A-110: subtítulo de sinalização com uma linha de espaço', () => {
  it('o subtítulo não encosta no item anterior', () => {
    const p = projetoDoisPavimentos();
    const view = { kind: 'mepLegend' as const, part: 'fire' as const };
    const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size: legendaPreventivoSizeMm(p, view, 'pt'), scale: 100 };
    const parts = legendaPreventivoPartsOf(p, vp, view, 'pt');
    const sub = parts.texts.find((t) => t.text === 'Legenda de sinalização')!;
    expect(sub).toBeDefined();
    const anteriores = parts.texts.filter((t) => t.at.y > sub.at.y && !/^\d+$/.test(t.text));
    const anterior = anteriores.sort((a, b) => a.at.y - b.at.y)[0]!;
    expect(anterior).toBeDefined();
    // Uma linha inteira de espaço: pelo menos 6 mm entre as linhas de base (antes ~4,45 mm).
    expect(anterior.at.y - sub.at.y).toBeGreaterThan(9);
  });
});

describe('A-111: chamadas dos detalhes em área livre', () => {
  const ALVOS: Array<[Parameters<typeof desenhoDoDetalhe>[0]['detalhe'], ChaveTextoPreventivo[]]> = [
    ['abrigo-mangueira', ['da_porta', 'da_ventilacao', 'da_chave', 'da_caixa']],
    ['registro-recalque', ['dr_niple', 'dr_adaptador', 'dr_registro']],
  ];
  type Caixa = { x0: number; y0: number; x1: number; y1: number; texto: string };
  type Pt = { x: number; y: number };
  const caixas = (d: ReturnType<typeof desenhoDoDetalhe>): Caixa[] => d.out.texts.map((t) => {
    const w = larguraTexto(t.text, t.sizeMm);
    const rad = ((t.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const xIni = t.center ? -w / 2 : 0;
    const xFim = t.center ? w / 2 : w;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [lx, ly] of [[xIni, 0], [xFim, 0], [xIni, t.sizeMm], [xFim, t.sizeMm]] as const) {
      xs.push(t.at.x + lx * cos - ly * sin);
      ys.push(t.at.y + lx * sin + ly * cos);
    }
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), texto: t.text };
  });
  const segToca = (a: Pt, b: Pt, c: Caixa): boolean => {
    for (let i = 0; i <= 400; i++) {
      const u = i / 400;
      const x = a.x + (b.x - a.x) * u;
      const y = a.y + (b.y - a.y) * u;
      if (x >= c.x0 - 0.3 && x <= c.x1 + 0.3 && y >= c.y0 - 0.3 && y <= c.y1 + 0.3) return true;
    }
    return false;
  };
  for (const lang of LANGS) {
    it(`sem linha ou cota sobre as chamadas pedidas (${lang})`, () => {
      for (const [id, keys] of ALVOS) {
        const d = desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: id }, definicaoDoDetalhePreventivo(id).escala, lang, ',');
        const bs = caixas(d);
        const textos = keys.flatMap((k) => (k === 'da_caixa' ? tp(lang, k, { l: 60, a: 90, p: 17 }) : tp(lang, k)).split('\n'));
        for (const alvo of textos) {
          const c = bs.find((b) => b.texto === alvo);
          expect(c, `${id}: ${alvo}`).toBeDefined();
          const toca = d.out.paths.some((s) => {
            const n = s.pts.length;
            return s.pts.some((p, i) => {
              if (i + 1 < n) return segToca(p, s.pts[i + 1]!, c!);
              return s.closed && n > 2 ? segToca(p, s.pts[0]!, c!) : false;
            });
          });
          expect(toca, `${id}: "${alvo}" cruza linha/cota`).toBe(false);
          // Também há fundo branco por trás do texto.
          const meio = { x: (c!.x0 + c!.x1) / 2, y: (c!.y0 + c!.y1) / 2 };
          const comFundo = d.out.fills.some((f) => f.color === PAPEL && f.polygons.some((poly) => poly.some((ring) => {
            let dentro = false;
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
              const a = ring[i]!;
              const b = ring[j]!;
              if ((a.y > meio.y) !== (b.y > meio.y) && meio.x < ((b.x - a.x) * (meio.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
            }
            return dentro;
          })));
          expect(comFundo, `${id}: "${alvo}" sem fundo`).toBe(true);
        }
        // As próprias chamadas pedidas não se sobrepõem a outro texto.
        for (const alvo of textos) {
          const c = bs.find((b) => b.texto === alvo)!;
          for (const o of bs) {
            if (o === c) continue;
            const sobre = o.x0 < c.x1 - 1e-6 && c.x0 < o.x1 - 1e-6 && o.y0 < c.y1 - 1e-6 && c.y0 < o.y1 - 1e-6;
            expect(sobre, `${id}: "${alvo}" sobre "${o.texto}"`).toBe(false);
          }
        }
      }
    });
  }
});

describe('A-115: tabelas do preventivo', () => {
  const FAM = ['fam_inc_extintor_pqs', 'fam_inc_bloco_emergencia', 'fam_inc_detector_fumaca', 'fam_inc_acionador_manual', 'fam_inc_placa_saida'] as const;
  function cenaTabela(): Project {
    const p = createEmptyProject('tabelas');
    const fams: Record<string, Familia> = {};
    for (const id of FAM) fams[id] = structuredClone(familiaDaBiblioteca(id)!);
    p.componentFamilies = fams;
    let order = 0;
    const add = (id: string, familyId: string, typeId: string | null, extra: Partial<Component> = {}): void => {
      p.elements[id] = {
        id, kind: 'component', familyId, typeId, levelId: 'lv_0', order: ++order,
        x: order, y: 2, z: 0, rotation: 0, mirrored: false, mark: id,
        ...(familyId === 'fam_inc_placa_saida' ? { values: { conteudo: 'saida_direita' } } : {}),
        ...extra,
      } as Component;
    };
    add('ext', 'fam_inc_extintor_pqs', 'pqs6');
    add('bloco', 'fam_inc_bloco_emergencia', 'dn20');
    add('det', 'fam_inc_detector_fumaca', 'dn20');
    add('acion', 'fam_inc_acionador_manual', 'dn20');
    add('placa', 'fam_inc_placa_saida', 'p300');
    return p;
  }
  function prancha(comSinalizacao: boolean): { p: Project; sheet: Sheet } {
    const p = cenaTabela();
    const views: Sheet['viewports'] = [
      { id: 'vf', view: { kind: 'mepTable', table: 'incendio' }, at: { x: 20, y: 20 }, size: { w: 200, h: 140 }, scale: 100 },
    ];
    if (comSinalizacao) views.push({ id: 'vp', view: { kind: 'mepTable', table: 'placas' }, at: { x: 230, y: 20 }, size: { w: 200, h: 80 }, scale: 100 });
    p.sheets = [{
      id: 'sh', number: 'A-115', name: 'Especificações', size: 'A1', orientation: 'landscape', margin: 10,
      titleBlock: { project: 'Casa', client: '', author: '', date: '', revision: '0' },
      viewports: views,
    }];
    return { p, sheet: p.sheets[0]! };
  }
  it('(a) com as duas tabelas as placas saem só na de sinalização; só a geral lista tudo', () => {
    const a = prancha(true);
    const listaA = buildSheetDrawList(a.p, a.sheet.id, 'pt')!;
    const geral = listaA.groups[0]!.texts.map((t) => t.text);
    const sinal = listaA.groups[1]!.texts.map((t) => t.text);
    expect(geral).not.toContain('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
    expect(sinal).toContain('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
    const soGeral = prancha(false);
    const listaB = buildSheetDrawList(soGeral.p, soGeral.sheet.id, 'pt')!;
    const geralSo = listaB.groups[0]!.texts.map((t) => t.text);
    expect(geralSo).toContain('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
  });
  it('(b) o tipo dos equipamentos não traz DN e (c) a coluna Tipo tem um corpo só, sem reticências', () => {
    const { p, sheet } = prancha(true);
    const grupo = buildSheetDrawList(p, sheet.id, 'pt')!.groups[0]!;
    const textos = grupo.texts;
    const tipos = ['Bloco de iluminação de emergência', 'Detector de fumaça', 'Acionador manual'];
    for (const alvo of tipos) {
      const iguais = textos.filter((t) => t.text === alvo);
      expect(iguais.length, alvo).toBeGreaterThan(0);
      expect(iguais.every((t) => t.sizeMm === 2.5)).toBe(true);
    }
    // Em idiomas com nome longo, a coluna Tipo quebra a linha mantendo o mesmo corpo em toda a coluna.
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const tabela = buildSheetDrawList(p, sheet.id, lang)!.groups[0]!;
      const corpo = tabela.texts.filter((t) => t.sizeMm === 2.5);
      expect(new Set(corpo.map((t) => t.sizeMm)).size, lang).toBe(1);
      expect(tabela.texts.some((t) => t.text.includes('…')), lang).toBe(false);
    }
    const todos = textos.map((t) => t.text);
    expect(todos.some((t) => / DN\s*20/.test(t))).toBe(false);
    expect(todos.some((t) => t.endsWith('…'))).toBe(false);
  });
  it('(d) cabeçalho QUANT. alinhado à direita com os números', () => {
    const { p, sheet } = prancha(true);
    const grupo = buildSheetDrawList(p, sheet.id, 'pt')!.groups[0]!;
    const head = grupo.texts.find((t) => t.text === 'QUANT.')!;
    expect(head).toBeDefined();
    const rightHead = head.at.x + larguraTexto('QUANT.', head.sizeMm);
    const x1 = 20 + 200 - 4;
    expect(rightHead).toBeCloseTo(x1 - 2, 5);
    // A célula de quantidade da primeira linha também termina na mesma borda direita.
    const quant = grupo.texts.find((t) => t.sizeMm === 2.5 && t.at.y < head.at.y && t.at.x > 150 && /^\d+$/.test(t.text))!;
    expect(quant).toBeDefined();
    const rightQ = quant.at.x + larguraTexto(quant.text, quant.sizeMm);
    expect(rightQ).toBeCloseTo(rightHead, 5);
  });
});
