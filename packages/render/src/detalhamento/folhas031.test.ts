import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  elementTagText,
  faixaEstrutural,
  footingElevationSpan,
  isBeam,
  isColumn,
  isFooting,
  isPile,
  isSlab,
  isStair,
  makeBeam,
  makeColumn,
  makeLevel,
  migrateProject,
  projectSheets,
  sheetInnerBox,
  ProjectStore,
  type ArmaduraDef,
  type Element,
  type Project,
  type SheetViewport,
} from '@hestia/model';
import {
  detalharBloco,
  detalharElemento,
  detalharPilar,
  detalharSapata,
  gruposDePecasIguais,
  larguraTextoMm,
  marcasIguaisDoElemento,
  textoDetalhamento as tx,
  type DesenhoDetalhe,
} from './index.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCotaMm } from './estilo.ts';
import { buildSheetDrawList } from '../sheet/build.ts';
import { LIGHT } from '../plan/types.ts';
import { planStyleOf } from '../plan/style.ts';
import { structuralPlanParts } from '../plan/structural.ts';
import { larguraTextoMm as larguraTextoPapelMm } from '../sheet/paperTable.ts';
import { scheduleTableContent, scheduleTablePartsOf, scheduleTableSizeMm } from '../sheet/scheduleTables.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const LANGS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto) as Project;

const texto = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);
const marca = (e: unknown): string => String((e as { marca?: string; mark?: string }).marca ?? (e as { mark?: string }).mark ?? '');
const elementoPorMarca = (m: string): Element => Object.values(vitrine.elements).find((e) => e && marca(e) === m)!;
const desenho = (d: { desenhos: DesenhoDetalhe[] }, id: string): DesenhoDetalhe => d.desenhos.find((x) => x.id === id)!;

interface Caixa { x0: number; y0: number; x1: number; y1: number }
const caixaDoLabel = (d: DesenhoDetalhe, l: DesenhoDetalhe['lista']['labels'][number]): Caixa => {
  const fontMm = l.papel?.fontMm ?? 2.5;
  const escala = l.papel?.escala ?? d.escala ?? 50;
  const k = escala / 1000;
  const lw = larguraTextoMm(l.text, fontMm) * k;
  const lh = fontMm * 0.8 * k * Math.max(1, l.text.split('\n').length);
  if (Math.abs((l.rotation ?? 0) - 90) < 1e-6) return { x0: l.at.x - lh / 2, x1: l.at.x + lh / 2, y0: l.at.y - lw / 2, y1: l.at.y + lw / 2 };
  const x0 = l.center ? l.at.x - lw / 2 : l.at.x;
  return { x0, x1: x0 + lw, y0: l.at.y, y1: l.at.y + lh };
};
const cruza = (a: Caixa, b: Caixa, folga = 0): boolean => a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;
const segCruzaCaixa = (a: { x: number; y: number }, b: { x: number; y: number }, c: Caixa, folga = 0): boolean => {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [pp, qq] of [[-dx, a.x - (c.x0 - folga)], [dx, c.x1 + folga - a.x], [-dy, a.y - (c.y0 - folga)], [dy, c.y1 + folga - a.y]] as const) {
    if (Math.abs(pp) < 1e-12) {
      if (qq < 0) return false;
      continue;
    }
    const t = qq / pp;
    if (pp < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
};
const dentroDaCaixa = (d: DesenhoDetalhe): string[] => {
  const out: string[] = [];
  for (const l of d.lista.labels) {
    const c = caixaDoLabel(d, l);
    if (c.x0 < d.caixa.minX - 1e-6 || c.x1 > d.caixa.maxX + 1e-6 || c.y0 < d.caixa.minY - 1e-6 || c.y1 > d.caixa.maxY + 1e-6) out.push(`${d.id}:${l.text}`);
  }
  return out;
};

describe('folhas estruturais 031: item 1 (texto dentro da caixa do desenho) e itens 7/8/9/10/11', () => {
  // Uma parte por tipo de peça, para cada uma caber folgada no limite de tempo; juntas são as 132 peças detalháveis.
  const TIPOS_DE_PECA = [
    ['pilar', isColumn], ['viga', isBeam], ['sapata e bloco', isFooting], ['estaca', isPile], ['laje', isSlab], ['escada', isStair],
  ] as const;
  const doTipo = (e: unknown): boolean => TIPOS_DE_PECA.some(([, eh]) => eh(e as never));
  const conferidas = new Set<string>();
  for (const [nome, eh] of TIPOS_DE_PECA) {
    it(`nenhum texto passa da caixa do próprio desenho: ${nome}`, () => {
      for (const e of Object.values(vitrine.elements)) {
        if (!e || !eh(e as never)) continue;
        const d = detalharElemento(vitrine, e.id, PT);
        if (!d) continue;
        conferidas.add(e.id);
        for (const des of d.desenhos) expect(dentroDaCaixa(des), `${e.id} ${des.id}`).toEqual([]);
      }
    });
  }
  it('as partes por tipo conferiram as 132 peças detalháveis, sem faltar nenhuma', () => {
    expect(conferidas.size).toBe(132);
    for (const id of conferidas) expect(doTipo(vitrine.elements[id]), id).toBe(true);
  });

  it('B1 corte B, B4 corte A e B5 corte B mantêm as chamadas completas e as cotas de nível com sinal', () => {
    for (const [m, id] of [['B1', 'corte-B'], ['B4', 'corte-A'], ['B5', 'corte-B']] as const) {
      const f = elementoPorMarca(m);
      const d = detalharBloco(vitrine, f.id, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, f.id) });
      const ts = texto(desenho(d, id));
      expect(ts.some((t) => /^N\d+$/.test(t)), `${m} ${id} chamadas`).toBe(true);
      expect(ts.some((t) => /^-\d+$/.test(t)), `${m} ${id} níveis negativos`).toBe(true);
      expect(dentroDaCaixa(desenho(d, id))).toEqual([]);
    }
  });

  it('S2=S5=S12 e S10=S11 entram no mesmo grupo e geram o mesmo desenho', () => {
    const g = gruposDePecasIguais(vitrine);
    const idS2 = elementoPorMarca('S2').id;
    const idS10 = elementoPorMarca('S10').id;
    const grupo = g.porId.get(idS2)!;
    expect(grupo).toBe(g.porId.get(idS10));
    for (const m of ['S5', 'S12', 'S10', 'S11']) expect(grupo.marcas, m).toContain(m);
    const d2 = detalharSapata(vitrine, idS2, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, idS2) });
    const d10 = detalharSapata(vitrine, idS10, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, idS10) });
    expect(d2.desenhos.map((x) => x.id)).toEqual(d10.desenhos.map((x) => x.id));
    for (let i = 0; i < d2.desenhos.length; i++) expect(texto(d2.desenhos[i]!), d2.desenhos[i]!.id).toEqual(texto(d10.desenhos[i]!));
  });

  it('topo da fundação (-0,60) tem rótulo próprio nos 7 idiomas, e não o nome do nível Térreo', () => {
    const c = elementoPorMarca('P12');
    for (const lang of LANGS) {
      const d = detalharPilar(vitrine, c.id, { lang, perfil: 'cor', marcasIguais: marcasIguaisDoElemento(vitrine, c.id) });
      const ts = texto(desenho(d, 'lances'));
      expect(ts, lang).toContain(tx(lang, 'topoFundacao'));
      expect(ts, lang).not.toContain('Térreo');
    }
  });

  it('P17=P18 e P33=P34 mostram o apoio real e avisam a falta de arranque', () => {
    for (const m of ['P17', 'P18']) {
      const c = elementoPorMarca(m);
      const d = detalharPilar(vitrine, c.id, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, c.id) });
      expect(d.avisos, m).toContain('sem-arranque');
      expect(texto(desenho(d, 'lances')), m).toContain(m === 'P17' ? 'E1' : 'E2');
    }
    for (const m of ['P20', 'P21']) {
      const c = elementoPorMarca(m);
      const d = detalharPilar(vitrine, c.id, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, c.id) });
      expect(d.avisos, m).not.toContain('sem-arranque');
      // P20 recuado para y=5,1: o centro fica na face da V14 e sobre o eixo da viga transversal (V13), que dá o nome.
      const suporte = m === 'P20' ? 'V13' : 'V12';
      expect(texto(desenho(d, 'lances')), m).toContain(suporte);
      expect(texto(desenho(d, 'lances')), m).toContain(tx('pt', 'famArranque'));
      expect(texto(desenho(d, 'lances')), m).not.toContain(tx('pt', 'topoFundacao'));
    }
  });

  it('o título do resumo de aço com escopo cabe na largura do quadro em todos os idiomas', () => {
    const resumos = projectSheets(vitrine).flatMap((s) => s.viewports).filter((v) => v.view.kind === 'scheduleTable' && v.view.table === 'resumoAco' && (v.view.elementoIds?.length ?? 0) > 1);
    const view = resumos.find((v) => v.view.kind === 'scheduleTable' && v.view.elementoIds?.length === 15)?.view ?? resumos[0]!.view;
    if (view.kind !== 'scheduleTable') throw new Error('resumo esperado');
    for (const lang of LANGS) {
      const content = scheduleTableContent(vitrine, view, lang);
      const size = scheduleTableSizeMm(vitrine, view, lang);
      expect(content.title, lang).toContain('(');
      const fonte = ESTILO_DESENHO_DETALHAMENTO.texto.tituloMm * 0.8;
      expect(content.widthMm, lang).toBeGreaterThanOrEqual(3 + Math.max(larguraTextoMm(content.title, fonte), larguraTextoPapelMm(content.title, fonte)) + 1.6 - 1e-6);
      const vp: SheetViewport = { id: 'v', view, at: { x: 20, y: 20 }, size, scale: 100 };
      const texts = scheduleTablePartsOf(vitrine, vp, view, lang).texts;
      const title = texts.find((t) => t.text === content.title)!;
      expect(title, lang).toBeDefined();
      expect(title.at.x + larguraTextoPapelMm(title.text, title.sizeMm), lang).toBeLessThanOrEqual(vp.at.x + vp.size.w - 1.6 + 1e-6);
    }
  });

  it('a ordem das vistas do pilar é sempre H antes de B e as seções de viga são A, B, C', () => {
    const p19 = elementoPorMarca('P19');
    const nivelP19 = (p19 as { levelId?: string }).levelId;
    for (const c of [p19, ...Object.values(vitrine.elements).filter((e): e is Element => !!e && isColumn(e) && e.levelId !== nivelP19).slice(0, 2)]) {
      const ids = detalharPilar(vitrine, c.id, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, c.id) }).desenhos.map((d) => d.id);
      if (ids.includes('vista-H') && ids.includes('vista-B')) expect(ids.indexOf('vista-H'), c.id).toBeLessThan(ids.indexOf('vista-B'));
    }
    const vigas = Object.values(vitrine.elements).filter((e): e is Element => !!e && isBeam(e));
    const vistas = vigas.map((v) => detalharElemento(vitrine, v.id, PT)!.desenhos.filter((d) => /^corte-[A-Z]/.test(d.id)).map((d) => d.id));
    for (const ids of vistas.filter((x) => x.length > 1)) expect(ids).toEqual([...ids].sort());
    const v01 = elementoPorMarca('V1');
    expect(detalharElemento(vitrine, v01.id, PT)!.desenhos.filter((d) => /^corte-[A-Z]/.test(d.id)).map((d) => d.id)).toEqual(['corte-A', 'corte-B', 'corte-C']);
  });
});

describe('folhas estruturais 031: plantas de formas (itens 2, 4, 5, 6 e 3)', () => {
  function plantasFormas(p: Project, levelId: string) {
    const style = planStyleOf(p, levelId, 50);
    return structuralPlanParts(p, levelId, LIGHT, false, 'medium', undefined, style.paint.column, 50, true, style.paint.beam, style.paint.footing);
  }

  it('viga tem contorno cheio com peso da própria categoria e pilar cortado destacado', () => {
    const p = createEmptyProject('Formas');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    const armadura: ArmaduraDef[] = [{ papel: 'longitudinal', bitolaMm: 10, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' }, { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' }];
    const store = new ProjectStore(p);
    store.exec({ type: 'upsertColumnType', columnType: { ...store.project.columnTypes!['ct_conc_20x40']!, armadura } });
    store.exec({ type: 'upsertBeamType', beamType: { ...store.project.beamTypes!['bt_conc_15x40']!, armadura } });
    store.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
    store.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: -2, y: 0 }, b: { x: 2, y: 0 }, zOffset: 0, marca: 'V1' }) });
    const parts = plantasFormas(store.project, 'lv_0');
    const contorno = parts.beams.strokes.find((s) => s.closed && s.pts.length === 4);
    expect(contorno).toBeDefined();
    expect(contorno!.dash).toBeUndefined();
    expect(contorno!.papel?.mm).toBeGreaterThan(0.25);
    expect(contorno!.color).not.toBe(LIGHT.inkSoft);
    expect(parts.columns.fills).toHaveLength(1);
    expect(parts.columns.strokes.some((s) => s.closed && s.pts.length === 4 && s.papel?.mm === 0.5)).toBe(true);
    const hex = (c: string): number => parseInt(c.slice(1), 16);
    const lum = (c: string): number => { const n = hex(c); return (((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255)) / 3; };
    expect(lum(parts.columns.fills[0]!.color)).toBeLessThan(lum(LIGHT.inkSoft) * 0.8);
  });

  it('E-101 mostra as estacas dentro dos blocos e as cotas de topo e fundo de sapatas e blocos', () => {
    const form = plantasFormas(vitrine, 'lv_0');
    const blocos = Object.values(vitrine.elements).filter((e): e is Element => !!e && isFooting(e) && String((e as { typeId: string }).typeId).includes('bloco'));
    expect(blocos.length).toBeGreaterThan(0);
    const circles = form.footings.strokes.filter((s) => s.closed && s.pts.length === 20);
    const esperadas = blocos.reduce((n, b) => n + (vitrine.footingTypes![(b as { typeId: string }).typeId]!.piles?.length ?? 0), 0);
    expect(circles.length).toBeGreaterThanOrEqual(esperadas);
    for (const f of Object.values(vitrine.elements).filter((e): e is Element => !!e && isFooting(e))) {
      const t = vitrine.footingTypes![(f as { typeId: string }).typeId]!;
      const elev = footingElevationSpan(vitrine, f as never, t);
      const labels = form.footings.labels.map((l) => l.text);
      const nv = (z: number): string => String(Math.round(z * 100));
      expect(labels.some((x) => x.startsWith(`${nv(elev.z1)} / ${nv(elev.z0)}`)), f.id).toBe(true);
    }
  });

  it('E-101/E-102/E-103 centralizam a planta com folga, sem moldura de vista', () => {
    for (const n of ['E-101', 'E-102', 'E-103']) {
      const s = projectSheets(vitrine).find((x) => x.number === n)!;
      expect(s.viewports, n).toHaveLength(1);
      const vp = s.viewports[0]!;
      expect(vp.frame, n).toBe(false);
      const inner = sheetInnerBox(s);
      expect(vp.at.x - inner.x0, n).toBeGreaterThan(20);
      expect(inner.x1 - (vp.at.x + vp.size.w), n).toBeGreaterThan(20);
      expect(vp.at.y - inner.y0, n).toBeGreaterThan(20);
      expect(inner.y1 - (vp.at.y + vp.size.h), n).toBeGreaterThan(20);
      expect(Math.abs((vp.at.x - inner.x0) - (inner.x1 - (vp.at.x + vp.size.w))), n).toBeLessThan(0.01);
      const dl = buildSheetDrawList(vitrine, s.id, 'pt')!;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const add = (x: number, y: number): void => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
      for (const pa of dl.groups[0]!.paths) for (const q of pa.pts) add(q.x, q.y);
      for (const f of dl.groups[0]!.fills) for (const poly of f.polygons) for (const ring of poly) for (const q of ring) add(q.x, q.y);
      for (const t of dl.groups[0]!.texts) {
        const w = larguraTextoMm(t.text, t.sizeMm);
        const h = t.sizeMm;
        if (Math.abs(t.rotation - 90) < 1e-6) { add(t.at.x - h * 0.5, t.at.y - w / 2); add(t.at.x + h * 0.5, t.at.y + w / 2); }
        else { const ax = t.center ? t.at.x - w / 2 : t.at.x; add(ax, t.at.y); add(ax + w, t.at.y + h); }
      }
      expect(x0, n).toBeGreaterThanOrEqual(vp.at.x - 1e-3);
      expect(x1, n).toBeLessThanOrEqual(vp.at.x + vp.size.w + 1e-3);
      expect(y0, n).toBeGreaterThanOrEqual(vp.at.y - 1e-3);
      expect(y1, n).toBeLessThanOrEqual(vp.at.y + vp.size.h + 1e-3);
    }
  });

  it('a marca da laje nas plantas de formas mostra espessura e nível', () => {
    const tags = (vitrine.planViews ?? []).flatMap((pv) => (pv.annotations?.tags ?? []).map((t) => ({ pv, t })));
    const lajes = tags.filter(({ t }) => t.familyId === 'tagfam_est_laje');
    expect(lajes.length).toBeGreaterThan(0);
    for (const { pv, t } of lajes) {
      const e = vitrine.elements[t.hostId];
      if (!e || !isSlab(e)) continue;
      const txt = elementTagText(vitrine, t);
      const mk = marca(e);
      const nivel = vitrine.levels.find((l) => l.id === e.levelId)?.name ?? '';
      expect(txt, pv.id).toContain(mk);
      expect(txt, pv.id).toContain(' h=');
      expect(txt, pv.id).toContain(nivel);
      expect(txt.split('\n').length, pv.id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('folhas estruturais 031: bloco, continuidade e folhas do modelo', () => {
  it('as três plantas do bloco identificam a camada na mesma linha e no mesmo corpo do título', () => {
    const b = Object.values(vitrine.elements).find((e) => !!e && isFooting(e) && marca(e) === 'B3')!;
    const nomes: Record<string, Record<string, string>> = {
      pt: { arranque: 'Arranque', tirante: 'Tirante', estribo: 'Estribo' },
      en: { arranque: 'Starter bars', tirante: 'Tie', estribo: 'Stirrup' },
      es: { arranque: 'Arranque', tirante: 'Tirante', estribo: 'Estribo' },
      de: { arranque: 'Anschlusseisen', tirante: 'Zugband', estribo: 'Bügel' },
      fr: { arranque: 'Attente', tirante: 'Tirant', estribo: 'Cadre' },
      it: { arranque: 'Ripresa', tirante: 'Tirante', estribo: 'Staffa' },
      pl: { arranque: 'Wypusty', tirante: 'Ściąg', estribo: 'Strzemię' },
    };
    for (const lang of LANGS) {
      const d = detalharBloco(vitrine, b.id, { lang, perfil: 'cor', marcasIguais: marcasIguaisDoElemento(vitrine, b.id) });
      for (const [id, camada] of [['planta', 'arranque'], ['planta-tirante', 'tirante'], ['planta-estribo', 'estribo']] as const) {
        const des = desenho(d, id);
        const nome = nomes[lang]![camada]!;
        expect(des.titulo, `${lang} ${id}`).toContain(nome);
        const titulo = `${tx(lang, 'planta').toUpperCase()} - ${nome}`;
        const tit = des.lista.labels.find((l) => l.text === titulo)!;
        expect(tit, `${lang} ${id}`).toBeDefined();
        expect(tit.papel?.fontMm).toBe(ESTILO_DESENHO_DETALHAMENTO.texto.subtituloMm);
        const sublinhado = des.lista.strokes.find((x) => x.role === 'titulo')!;
        expect(sublinhado, `${lang} ${id}`).toBeDefined();
        const larguraLinha = (sublinhado.pts[1]!.x - sublinhado.pts[0]!.x) * (1000 / des.escala);
        expect(larguraLinha, `${lang} ${id}`).toBeCloseTo(larguraTextoMm(titulo, ESTILO_DESENHO_DETALHAMENTO.texto.subtituloMm), 5);
      }
    }
  });

  it('continuidade da laje: espessura igual à planta e ao corte, textos separados de barras e linhas', () => {
    for (const m of ['LJ1', 'LJ5']) {
      const slab = elementoPorMarca(m);
      const d = detalharElemento(vitrine, slab.id, PT)!;
      const cont = desenho(d, 'continuidade');
      const planta = d.desenhos.find((x) => x.id.startsWith('planta-positiva'))!;
      const corte = desenho(d, 'corte-A');
      const espPlanta = texto(planta).find((t) => /^h=/.test(t));
      expect(espPlanta, m).toBe(`h=${textoCotaMm(faixaEspessura(vitrine, slab), 'pt')}`);
      expect(texto(corte), m).toContain(textoCotaMm(faixaEspessura(vitrine, slab), 'pt'));
      expect(texto(cont), m).toContain(textoCotaMm(faixaEspessura(vitrine, slab), 'pt'));
      const boxes = cont.lista.labels.map((l) => ({ l, c: caixaDoLabel(cont, l) }));
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        expect(cruza(boxes[i]!.c, boxes[j]!.c, 1e-4), `${m} ${boxes[i]!.l.text} × ${boxes[j]!.l.text}`).toBe(false);
      }
      for (const { l, c } of boxes) {
        for (const s of cont.lista.strokes) {
          if (s.role === 'lider' && s.pts.length === 2 && (Math.hypot(s.pts[0]!.x - c.x0, s.pts[0]!.y - c.y0) < 0.01 || Math.hypot(s.pts[0]!.x - c.x1, s.pts[0]!.y - c.y1) < 0.01)) continue;
          for (let i = 0; i + 1 < s.pts.length; i++) {
            expect(segCruzaCaixa(s.pts[i]!, s.pts[i + 1]!, c), `${m} ${l.text} × ${s.role}`).toBe(false);
          }
        }
      }
    }
  });

  it('em toda folha do modelo nenhum desenho de detalhamento passa da caixa da vista', () => {
    for (const s of projectSheets(vitrine)) {
      const dl = buildSheetDrawList(vitrine, s.id, 'pt')!;
      for (let i = 0; i < s.viewports.length; i++) {
        const vp = s.viewports[i]!;
        if (vp.view.kind !== 'armaduraDetail') continue;
        const g = dl.groups[i]!;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        const add = (x: number, y: number): void => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
        for (const p of g.paths) for (const q of p.pts) add(q.x, q.y);
        for (const f of g.fills) for (const poly of f.polygons) for (const ring of poly) for (const q of ring) add(q.x, q.y);
        for (const t of g.texts) {
          const w = larguraTextoMm(t.text, t.sizeMm);
          const h = t.sizeMm * 0.8 * Math.max(1, t.text.split('\n').length);
          if (Math.abs((t.rotation ?? 0) - 90) < 1e-6) { add(t.at.x - h / 2, t.at.y - w / 2); add(t.at.x + h / 2, t.at.y + w / 2); }
          else { const ax = t.center ? t.at.x - w / 2 : t.at.x; add(ax, t.at.y); add(ax + w, t.at.y + h); }
        }
        expect(x0, `${s.number} ${vp.id}`).toBeGreaterThanOrEqual(vp.at.x - 0.05);
        expect(x1, `${s.number} ${vp.id}`).toBeLessThanOrEqual(vp.at.x + vp.size.w + 0.05);
        expect(y0, `${s.number} ${vp.id}`).toBeGreaterThanOrEqual(vp.at.y - 0.05);
        expect(y1, `${s.number} ${vp.id}`).toBeLessThanOrEqual(vp.at.y + vp.size.h + 0.05);
      }
    }
  }, 120_000);

  it('as folhas automáticas não repetem formas de barra reta (só uma linha com o comprimento)', () => {
    let formas = 0;
    for (const s of projectSheets(vitrine).filter((x) => x.number.startsWith('E-2'))) {
      for (const vp of s.viewports) {
        if (vp.view.kind !== 'armaduraDetail') continue;
        const view = vp.view;
        if (!view.elementId || !view.desenho?.startsWith('forma-')) continue;
        const ds = detalharElemento(vitrine, view.elementId, PT)?.desenhos.filter((d) => d.id === view.desenho) ?? [];
        for (const d of ds) {
          expect(d.formaReta, `${s.number} ${view.elementId}:${view.desenho}`).not.toBe(true);
          formas++;
        }
      }
    }
    expect(formas).toBeGreaterThan(0);
  });
});

function faixaEspessura(p: Project, slab: Element): number {
  const tipo = p.slabTypes[(slab as { typeId: string }).typeId]!;
  return faixaEstrutural(tipo).espessura * 1000;
}
