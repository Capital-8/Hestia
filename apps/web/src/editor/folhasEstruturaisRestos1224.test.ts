import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  elementTagText,
  elementTagValues,
  footingLocalToWorld,
  makeBeam,
  makeColumn,
  makeLevel,
  makePile,
  makeSlab,
  migrateProject,
  projectSheets,
  sheetInnerBox,
  type Beam,
  type BeamType,
  type Element,
  type Footing,
  type Project,
} from '@hestia/model';
import {
  LIGHT,
  buildSheetDrawList,
  detalharBloco,
  detalharPilar,
  detalharViga,
  distribuirVistas,
  gruposDePecasIguais,
  marcasIguaisDoElemento,
  partsOf,
  textoDetalhamento as tx,
  type DesenhoDetalhe,
  type VistaDistribuivel,
} from '@hestia/render';
import { exportSheetsPdf, notesDxfOf } from '@hestia/io';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const LANGS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto) as Project;
const pdfLatin1 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
};
const textos = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);

describe('folhas estruturais: restos de 24/12', () => {
  it('item 1: marca de laje pequena quebra em duas linhas e o PDF/DXF não geram "?"', () => {
    const loja = new ProjectStore(createEmptyProject('Marca de laje'));
    loja.exec({ type: 'upsertTagFamily', family: { id: 'tf_laje', name: 'Laje', format: '{mark} h={height}\n{level}', shape: 'rect', textMm: 2.4, fill: true } } as never);
    loja.exec({ type: 'addPlanView', plan: { id: 'pv', levelId: 'lv_0', name: 'Formas', discipline: 'estrutura' } } as never);
    loja.exec({ type: 'addSlab', slab: makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], marca: 'LJ1' }) });
    loja.exec({ type: 'addTag', levelId: 'lv_0', planId: 'pv', item: { id: 'tg1', hostId: 's1', at: { x: 2, y: 1.5 }, property: 'mark', familyId: 'tf_laje' } } as never);
    const tag = { id: 'tg1', hostId: 's1', at: { x: 2, y: 1.5 }, property: 'mark' as const, familyId: 'tf_laje' };
    expect(elementTagText(loja.project, tag)).toBe('LJ1 h=12,0\nTérreo');
  });

  it('item 1: texto com quebra de linha sai em duas linhas no PDF, sem caractere "?"', () => {
    const pdf = pdfLatin1(exportSheetsPdf([{
      widthMm: 100,
      heightMm: 80,
      groups: [{ clip: null, fills: [], paths: [], texts: [{ at: { x: 10, y: 10 }, text: 'LJ1 h=14,5\nPavimento superior', sizeMm: 2.4, rotation: 0, center: true, color: '#000000' }] }],
    }]));
    expect(pdf).not.toContain('?');
    expect(pdf).toContain('(LJ1 h=14,5) Tj');
    expect(pdf).toContain('(Pavimento superior) Tj');
  });

  it('item 1: no modelo, nenhum texto de prancha traz "?" e a marca da LJ1 fica fora da viga V18', () => {
    for (const n of ['E-101', 'E-102', 'E-103']) {
      const s = projectSheets(vitrine).find((x) => x.number === n)!;
      const dl = buildSheetDrawList(vitrine, s.id, 'pt')!;
      for (const g of dl.groups) for (const t of g.texts) expect(t.text, `${n} ${t.text}`).not.toContain('?');
    }
    const pv = (vitrine.planViews ?? []).find((x) => x.id === 'pv_est_sup')!;
    const tag = pv.annotations!.tags.find((t) => t.hostId === 'L-SUP')!;
    const v18 = vitrine.elements['V-S09'] as Beam;
    const dx = v18.b.x - v18.a.x;
    const dy = v18.b.y - v18.a.y;
    const l2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((tag.at.x - v18.a.x) * dx + (tag.at.y - v18.a.y) * dy) / l2));
    expect(Math.hypot(tag.at.x - (v18.a.x + dx * t), tag.at.y - (v18.a.y + dy * t))).toBeGreaterThan(0.6);
  });

  it('item 2: marca em caixa fica centralizada na vertical e B4/B5 não ficam sobre a estaca', () => {
    const parts = partsOf({
      background: '#ffffff',
      fills: [],
      strokes: [],
      labels: [{ at: { x: 0, y: 0 }, text: 'P1', center: true, badge: { shape: 'rect', fill: true }, papel: { escala: 50, fontMm: 3 } }],
    }, (q) => q, LIGHT);
    const ys = parts.paths[0]!.pts.map((q) => q.y);
    expect(Math.max(...ys) + Math.min(...ys)).toBeCloseTo(0, 6);
    const t = parts.texts[0]!;
    // Caixa aproximada do glifo: da linha de base até 0,8 do corpo; deve ficar centrada na caixa.
    expect((t.at.y + (t.at.y + 0.8 * t.sizeMm)) / 2).toBeCloseTo(0, 6);

    for (const id of ['F-C16', 'F-C19']) {
      const f = vitrine.elements[id] as Footing;
      const ft = vitrine.footingTypes![f.typeId]!;
      const tag = (vitrine.planViews ?? []).find((pv) => pv.id === 'pv_est_fund')!.annotations!.tags.find((x) => x.hostId === id)!;
      for (const pl of ft.piles ?? []) {
        const centro = footingLocalToWorld(f, pl.x, pl.y);
        const raio = vitrine.pileTypes![pl.pileTypeId]!.radiusM;
        expect(Math.hypot(tag.at.x - centro.x, tag.at.y - centro.y), id).toBeGreaterThan(raio);
      }
    }
  });

  it('item 1/2/6: marca de laje com duas linhas cabe na caixa, centrada, e DXF separa as linhas', () => {
    const parts = partsOf({
      background: '#ffffff',
      fills: [],
      strokes: [],
      labels: [{ at: { x: 0, y: 0 }, text: 'LJ1 h=14,5\nPavimento superior', center: true, badge: { shape: 'rect', fill: true }, papel: { escala: 50, fontMm: 2.4 } }],
    }, (q) => q, LIGHT);
    expect(parts.texts.map((t) => t.text)).toEqual(['LJ1 h=14,5', 'Pavimento superior']);
    const ys = parts.paths[0]!.pts.map((q) => q.y);
    for (const t of parts.texts) {
      const lo = t.at.y;
      const hi = t.at.y + 0.8 * t.sizeMm;
      expect(lo).toBeGreaterThanOrEqual(Math.min(...ys) - 1e-6);
      expect(hi).toBeLessThanOrEqual(Math.max(...ys) + 1e-6);
    }
    const notas = notesDxfOf(vitrine, 'lv_2', 50, 'pv_est_cob');
    const tags = notas.texts.filter((t) => t.layer === 'ETIQUETAS');
    expect(tags.map((t) => t.text)).toEqual(expect.arrayContaining(['LJ14 h=28,0', 'Cobertura']));
    expect(tags.every((t) => !t.text.includes('\n'))).toBe(true);

    for (const lang of LANGS) {
      const b = Object.values(vitrine.elements).find((e) => !!e && e.kind === 'footing' && (e as Footing).marca === 'B3')!;
      const d = detalharBloco(vitrine, b.id, { lang, perfil: 'cor', marcasIguais: marcasIguaisDoElemento(vitrine, b.id) });
      const plano = d.desenhos.find((x) => x.id === 'planta')!;
      const nome = { pt: 'Arranque', en: 'Starter bars', es: 'Arranque', de: 'Anschlusseisen', fr: 'Attente', it: 'Ripresa', pl: 'Wypusty' }[lang];
      const titulo = `${tx(lang, 'planta').toUpperCase()} - ${nome}`;
      const l = plano.lista.labels.find((x) => x.text === titulo);
      expect(l, `${lang} ${titulo}`).toBeDefined();
      expect(l!.papel?.fontMm).toBe(4.6);
    }
  });

  it('item 3: seção de viga em planta trima zeros inúteis e mantém a casa decimal quando existe', () => {
    const p = createEmptyProject('Seção da viga');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    p.beamTypes!['bt_a'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_a', width: 0.3, depth: 0.44 } as BeamType;
    p.beamTypes!['bt_b'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_b', width: 0.135, depth: 0.45 } as BeamType;
    p.elements['va'] = { ...makeBeam({ id: 'va', typeId: 'bt_a', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, marca: 'V1' }), order: 1 };
    p.elements['vb'] = { ...makeBeam({ id: 'vb', typeId: 'bt_b', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 4, y: 2 }, marca: 'V2' }), order: 2 };
    expect(elementTagValues(p, 'va')).toMatchObject({ width: '30', height: '44' });
    expect(elementTagValues(p, 'vb')).toMatchObject({ width: '13,5', height: '45' });
    const pv = (vitrine.planViews ?? []).find((x) => x.id === 'pv_est_sup')!;
    const tag = pv.annotations!.tags.find((t) => t.hostId === 'V-S01')!;
    expect(elementTagText(vitrine, tag)).toBe('V10 30×44');
  });

  it('item 4: pilar sobre estaca e sobre viga sem arranque mostram a nota curta nos 7 idiomas', () => {
    const montar = (apoio: 'estaca' | 'viga'): Project => {
      const p = createEmptyProject('Apoio sem espera');
      p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
      p.columnTypes!['ct_c'] = { ...p.columnTypes!['ct_conc_20x40']!, id: 'ct_c', width: 0.2, depth: 0.4, armadura: [
        { papel: 'longitudinal', bitolaMm: 10, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
      ] } as never;
      const c = makeColumn({ id: 'c1', typeId: 'ct_c', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' });
      p.elements['c1'] = { ...c, order: 1 } as Element;
      if (apoio === 'estaca') {
        p.pileTypes = { ...(p.pileTypes ?? {}), pt_t: { id: 'pt_t', name: 'Estaca', code: 'E', description: '', radiusM: 0.2, materialId: 'mat_concreto', cost: 0, secaoArmadura: 'circular', recobrimentoMm: 30, armadura: [{ papel: 'longitudinal', bitolaMm: 10, quantidade: 4 }] } as never };
        p.elements['e1'] = { ...makePile({ id: 'e1', typeId: 'pt_t', levelId: 'lv_0', at: { x: 0, y: 0 }, length: 4, topOffset: 0, marca: 'E1' }), order: 2 } as Element;
      } else {
        p.beamTypes!['bt_c'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_c', width: 0.3, depth: 0.4 } as BeamType;
        p.elements['v1'] = { ...makeBeam({ id: 'v1', typeId: 'bt_c', levelId: 'lv_0', a: { x: -2, y: 0 }, b: { x: 2, y: 0 }, zOffset: 0, marca: 'V1' }), order: 2 } as Element;
      }
      return p;
    };
    for (const apoio of ['estaca', 'viga'] as const) {
      const p = montar(apoio);
      for (const lang of LANGS) {
        const d = detalharPilar(p, 'c1', { lang, perfil: 'cor', marcasIguais: ['P1'] });
        expect(d.avisos, `${apoio} ${lang}`).toContain('sem-arranque');
        const lances = d.desenhos.find((x) => x.id === 'lances')!;
        expect(textos(lances), `${apoio} ${lang}`).toContain(tx(lang, 'semArranque'));
      }
    }
  });

  it('item 5: grupos de pilares cabem numa folha em linhas alinhadas à esquerda, sem escadinha', () => {
    const vista = (id: string, elemento: string, w: number, h: number, tipo: VistaDistribuivel['tipo'] = 'elevacao'): VistaDistribuivel => ({ id, tipo, elemento, w, h, escala: 50, escalavel: false });
    const vistas: VistaDistribuivel[] = [];
    for (const [k, dims] of [['A', [150, 200, 100, 130, 80, 60]], ['B', [145, 205, 95, 135, 80, 60]], ['C', [130, 120, 90, 120, 70, 50]]] as const) {
      const [lw, lh, vw, vh, fw, fh] = dims;
      vistas.push(vista(`${k}-l`, k, lw, lh), vista(`${k}-h`, k, vw, vh, 'corte'), vista(`${k}-b`, k, vw, vh, 'corte'), vista(`${k}-f`, k, fw, fh, 'forma'));
    }
    const r = distribuirVistas(vistas, { formato: 'A1', orientacao: 'landscape', margem: 10, margens: { left: 25, right: 10, top: 10, bottom: 10 }, selo: { x: 831 - 120, y: 10, w: 120, h: 44 } }, { blocosCompactos: true, porCantos: true });
    expect(r.folhas).toHaveLength(1);
    const grupos = ['A', 'B', 'C'].map((el) => {
      const vs = r.vistas.filter((v) => v.elemento === el);
      const x0 = Math.min(...vs.map((v) => v.x));
      const yT = Math.max(...vs.map((v) => v.y + v.h));
      const x1 = Math.max(...vs.map((v) => v.x + v.w));
      return { el, x0, yT, x1 };
    }).sort((a, b) => b.yT - a.yT || a.x0 - b.x0);
    let topoLinha = Infinity;
    for (const g of grupos) {
      if (Math.abs(g.yT - topoLinha) > 0.2) {
        topoLinha = g.yT;
        expect(g.x0, g.el).toBeCloseTo(25, 6);
      }
    }
    const sup = projectSheets(vitrine).filter((s) => s.name === 'Pilares – Pavimento superior');
    expect(sup).toHaveLength(1);
    const ids = new Set(sup[0]!.viewports.filter((v) => v.view.kind === 'armaduraDetail').map((v) => (v.view as { elementId?: string }).elementId));
    expect([...ids]).toEqual(expect.arrayContaining(['P-C01-S', 'P-C03-S', 'P-U01-S']));
    const inner = sheetInnerBox(sup[0]!);
    for (const id of ['P-C01-S', 'P-C03-S', 'P-U01-S']) {
      const vs = sup[0]!.viewports.filter((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === id);
      const x0 = Math.min(...vs.map((v) => v.at.x));
      expect(x0 === inner.x0 || x0 > inner.x0 + 1, id).toBe(true);
    }
  });

  it('item 7: chamadas verticais não encostam na linha da própria cota', () => {
    const p = createEmptyProject('Cota vertical');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    p.columnTypes!['ct_c'] = { ...p.columnTypes!['ct_conc_20x40']!, id: 'ct_c', width: 0.2, depth: 0.4, armadura: [
      { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 8 },
      { papel: 'estribo', bitolaMm: 6.3, espacamentoCm: 15 },
    ] } as never;
    p.elements['c1'] = { ...makeColumn({ id: 'c1', typeId: 'ct_c', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }), order: 1 } as Element;
    const d = detalharPilar(p, 'c1', { lang: 'pt', perfil: 'cor', marcasIguais: ['P1'] });
    const lances = d.desenhos.find((x) => x.id === 'lances')!;
    const verticais = lances.lista.labels.filter((l) => Math.abs((l.rotation ?? 0) - 90) < 1e-6);
    expect(verticais.length).toBeGreaterThan(0);
    for (const l of verticais.filter((x) => /^\d+ N\d+ c\/\d+/.test(x.text))) {
      const f = l.papel?.fontMm ?? 3.4;
      const esc = l.papel?.escala ?? lances.escala;
      const meio = (f * 0.5) * (esc / 1000);
      const linhas = lances.lista.strokes.filter((s) => s.role === 'cota' && s.pts.length === 2 && Math.abs(s.pts[0]!.x - s.pts[1]!.x) < 1e-6 && Math.min(s.pts[0]!.y, s.pts[1]!.y) <= l.at.y && Math.max(s.pts[0]!.y, s.pts[1]!.y) >= l.at.y);
      expect(linhas.length, l.text).toBeGreaterThan(0);
      const xLinha = linhas.map((s) => s.pts[0]!.x).sort((a, b) => Math.abs(a - l.at.x) - Math.abs(b - l.at.x))[0]!;
      const folgaMm = (Math.abs(l.at.x - xLinha) - meio) / (esc / 1000);
      expect(folgaMm, l.text).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('base: V23=V25 lista os vizinhos V17, V19 e o nome não encosta na marca de corte A', () => {
    const g = gruposDePecasIguais(vitrine);
    const v23 = Object.values(vitrine.elements).find((e) => !!e && e.kind === 'beam' && (e as Beam).marca === 'V23')!;
    expect(g.porId.get(v23.id)?.marcas).toEqual(['V23', 'V25']);
    const elev = detalharViga(vitrine, v23.id, PT).desenhos.find((d) => d.id === 'elevacao')!;
    expect(textos(elev)).toContain('V17, V19');
    const nome = elev.lista.labels.find((l) => l.text === 'V17, V19')!;
    const letras = elev.lista.labels.filter((l) => l.text === 'A');
    const caixa = (l: typeof nome) => {
      const f = l.papel?.fontMm ?? 3.4;
      const esc = l.papel?.escala ?? elev.escala;
      const k = esc / 1000;
      const w = f * 0.56 * l.text.length * k;
      const h = f * 0.8 * k;
      const x0 = l.center ? l.at.x - w / 2 : l.at.x;
      return { x0, x1: x0 + w, y0: l.at.y, y1: l.at.y + h };
    };
    for (const a of letras) {
      const c1 = caixa(nome);
      const c2 = caixa(a);
      expect(c1.x0 < c2.x1 && c2.x0 < c1.x1 && c1.y0 < c2.y1 && c2.y0 < c1.y1).toBe(false);
    }
  });
});
