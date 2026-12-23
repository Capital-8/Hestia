import { readFileSync, writeFileSync } from 'node:fs';
import { pointInPolygon } from '@hestia/geom';
import { cotasVerticaisSecao, resolveRooms } from '@hestia/engine';
import type { Project, StampTemplate, StampFieldKey, SheetViewport, TextNote } from '@hestia/model';

const file = 'modelos/casa-vitrine.hestia.json';
const p = JSON.parse(readFileSync(file, 'utf8')) as Project;

// 1) remover cadeias internas de cotas (offset 0, mode explícito) e aproximar as automáticas do elemento
const mapOff: Record<string, number> = { '0.6': 0.4, '1': 0.7, '1.4': 1.0, '1.8': 1.3, '0.8': 0.55, '1.3': 0.85, '2.3': 1.5 };
for (const lv of p.levels) {
  lv.dimensions = (lv.dimensions ?? []).filter((d) => !(d.offset === 0 && (d.mode === 'horizontal' || d.mode === 'vertical')));
  for (const d of lv.dimensions) {
    const mag = Math.abs(d.offset);
    const key = String(Math.round(mag * 10) / 10);
    const nv = mapOff[key];
    if (nv !== undefined && d.mode === undefined) d.offset = Math.sign(d.offset) * nv;
  }
}

// 2) cobertura: detalhe grosseiro (sem o pontilhado de concreto que cobre níveis e cotas)
const lv2 = p.levels.find((l) => l.id === 'lv_2')!;
lv2.graphics = { ...(lv2.graphics ?? {} as any), detail: 'coarse' } as any;

// 3) A-01: quadro de áreas mais estreito e quadro de esquadrias na prancha
const sheetBy = (n: string) => p.sheets!.find((s) => s.number === n)!;
const a01 = sheetBy('A-01');
const areaT = a01.viewports.find((v) => v.view.kind === 'areaTable')!;
areaT.size.w = 185;
if (!a01.viewports.some((v) => v.view.kind === 'scheduleTable' && v.view.table === 'openings')) {
  a01.viewports.push({
    id: 'vpt_esquadrias_vitrine', view: { kind: 'scheduleTable', table: 'openings' },
    at: { x: 545, y: 40 }, size: { w: 210, h: 214.4 }, scale: 100, title: 'Quadro de esquadrias', frame: false, label: { showScale: false },
  } as SheetViewport);
}

// 4) carimbo novo com logotipo, responsável/registro/assinatura, revisões e folha n/N
const W = 72, H = 574;
const ln = (id: string, x1: number, y1: number, x2: number, y2: number, widthMm = 0.25) => ({ id, kind: 'line' as const, x1, y1, x2, y2, widthMm });
const tx = (id: string, x: number, y: number, w: number, h: number, text: string, sizeMm: number, extra: Record<string, unknown> = {}) => ({ id, kind: 'text' as const, x, y, w, h, text, sizeMm, ...extra });
const fd = (id: string, field: StampFieldKey, x: number, y: number, w: number, h: number, sizeMm: number, extra: Record<string, unknown> = {}) => ({ id, kind: 'field' as const, field, x, y, w, h, sizeMm, label: '', fit: true, ...extra });
const tpl: StampTemplate = {
  id: 'stamp_casa_vitrine', name: 'Casa Vitrine — lateral A1', w: W, h: H, frameMm: 0.5, fill: true, stretch: 'height',
  revisions: { rowMm: 8, sizeMm: 2, cols: [2, 14, 34], byCol: 58, header: true, area: { x: 0, y: 356, w: W, h: 28 } },
  elements: [
    { id: 'faixa', kind: 'rect', x: 0, y: H - 24, w: W, h: 24, widthMm: 0, fill: '#e4e7eb' },
    ln('h0', 0, H - 24, W, H - 24, 0.35),
    { id: 'logo', kind: 'logo', x: 3, y: H - 21, w: 22, h: 17, fallback: true },
    tx('marca', 28, H - 12, W - 31, 8, 'HESTIA', 5.5, { dy: 2 }),
    tx('marca2', 28, H - 21, W - 31, 6, 'projeto exemplo — 0.3.0', 2.2, { dy: 1.5 }),
    ln('v-marca', 25, H - 24, 25, H, 0.25),
    tx('t-proj', 4, H - 31, W - 8, 5, 'PROJETO', 2.2, { textKey: 'project' }),
    fd('proj', 'project', 4, H - 45, W - 8, 12, 3.2, { dy: 3 }),
    ln('h1', 0, H - 47, W, H - 47),
    tx('t-cli', 4, H - 54, W - 8, 5, 'CLIENTE', 2.2, { textKey: 'client' }),
    fd('cli', 'client', 4, H - 66, W - 8, 10, 2.8, { dy: 2.5 }),
    ln('h2', 0, H - 68, W, H - 68),
    tx('t-end', 4, H - 75, W - 8, 5, 'ENDEREÇO', 2.2, { textKey: 'address' }),
    fd('end', 'address', 4, H - 88, W - 8, 11, 2.4, { dy: 2, wrap: true }),
    ln('h3', 0, H - 90, W, H - 90),
    tx('t-aut', 4, H - 97, W - 8, 5, 'AUTORIA', 2.2, { textKey: 'author' }),
    fd('aut', 'author', 4, H - 109, W - 8, 10, 2.7, { dy: 2.5 }),
    ln('h4', 0, H - 111, W, H - 111),
    tx('t-disc', 4, H - 118, 29, 5, 'DISCIPLINA', 2.1, { textKey: 'discipline' }),
    fd('disc', 'discipline', 4, H - 128, 29, 9, 2.5, { dy: 2 }),
    tx('t-st', 38, H - 118, 30, 5, 'SITUAÇÃO', 2.1, { textKey: 'status' }),
    fd('st', 'status', 38, H - 128, 30, 9, 2.5, { dy: 2 }),
    ln('v-ds', 36, H - 128, 36, H - 111),
    ln('h5', 0, H - 130, W, H - 130),
    tx('t-resp', 4, H - 137, W - 8, 5, 'RESPONSÁVEL TÉCNICO', 2.2, { textKey: 'responsible' }),
    fd('resp', 'responsible', 4, H - 148, W - 8, 9, 2.7, { dy: 2 }),
    fd('resp-reg', 'responsibleRegistration', 4, H - 158, W - 8, 7, 2.3, { dy: 1.5 }),
    ln('sig-resp', 5, H - 162, W - 5, H - 162, 0.18),
    ln('h6', 0, H - 165, W, H - 165),
    tx('t-notas', 4, 330, W - 8, 5, 'NOTAS', 2.2, { textKey: 'free' }),
    tx('n1', 4, 321, W - 8, 5, 'Cotas em metros; níveis em metros.', 2.1),
    tx('n2', 4, 314, W - 8, 5, 'Conferir medidas na obra.', 2.1),
    tx('n3', 4, 307, W - 8, 5, 'Modelo e pranchas gerados no Hestia.', 2.1),
    ln('h7', 0, 298, W, 298),
    tx('t-conteudo', 4, 289, W - 8, 5, 'CONTEÚDO', 2.2, { textKey: 'sheetName' }),
    fd('folha', 'sheetName', 4, 252, W - 8, 34, 4.2, { dy: 4, wrap: true }),
    ln('h8', 0, 244, W, 244),
    tx('t-esc', 4, 235, 30, 5, 'ESCALA', 2.1, { textKey: 'scale' }),
    fd('esc', 'scale', 4, 214, 30, 18, 3, { dy: 3 }),
    tx('t-data', 38, 235, 30, 5, 'DATA', 2.1, { textKey: 'date' }),
    fd('data', 'date', 38, 214, 30, 18, 3, { dy: 3 }),
    ln('v-ed', 36, 235, 36, 210),
    ln('h9', 0, 206, W, 206),
    tx('t-rev', 4, 197, 30, 5, 'REVISÃO', 2.1, { textKey: 'revision' }),
    fd('rev', 'revision', 4, 176, 30, 18, 3, { dy: 3 }),
    tx('t-prancha', 38, 197, 30, 5, 'PRANCHA', 2.1, { textKey: 'sheetNumber' }),
    fd('num', 'sheetNumber', 38, 176, 30, 18, 4.5, { dy: 3, align: 'center' }),
    ln('h10', 0, 170, W, 170),
    tx('t-num', 4, 162, W - 8, 5, 'FOLHA', 2.2, { textKey: 'sheetOf' }),
    fd('num2', 'sheetNumber', 4, 114, W - 8, 45, 16, { dy: 10, align: 'center' }),
    ln('h11', 0, 108, W, 108),
    fd('folha-n', 'sheetOf', 4, 82, W - 8, 24, 6, { dy: 4, align: 'center', label: 'FOLHA' }),
    ln('h12', 0, 78, W, 78),
    tx('t-obs', 4, 69, W - 8, 5, 'OBSERVAÇÕES', 2.2, { textKey: 'free' }),
    fd('free', 'free', 4, 8, W - 8, 58, 2.6, { dy: 3, align: 'center', wrap: true }),
  ] as StampTemplate['elements'],
};
p.stampTemplates = [tpl];
for (const s of p.sheets ?? []) {
  s.titleBlock = { ...s.titleBlock, responsibleRegistration: s.titleBlock.responsibleRegistration ?? 'Registro profissional de exemplo', officeName: s.titleBlock.officeName ?? 'Hestia — projeto exemplo' };
  for (const vp of s.viewports) if (vp.view.kind === 'freeText') vp.view = { ...vp.view, text: vp.view.text.replace(/0\.2\.9/g, '0.3.0') };
}

// 5) A-05: subir o corte BB (menos faixa vazia), cotas verticais e nomes de ambiente
const a05 = sheetBy('A-05');
const vpB = a05.viewports[1]!;
vpB.at = { x: vpB.at.x, y: 120 };
for (const viewId of ['v_443b16ec38', 'v_f2eb719139']) {
  const view = p.views.find((v) => v.id === viewId)!;
  const dims = cotasVerticaisSecao(p, view, { escala: 50, lado: 'direita', offsetMm: 8, espacamentoMm: 6 });
  const rooms = resolveRooms(p, 'lv_0').filter((r) => r.polygon && r.name && r.name.trim() !== '');
  const pts = [view.a, ...(view.vertices ?? []), view.b];
  const samples = new Map<string, Array<{ room: (typeof rooms)[number]; t: number }>>();
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-6) continue;
    for (let s = 0; s <= L + 1e-6; s += 0.2) {
      const d = Math.min(s, L);
      const q = { x: a.x + (b.x - a.x) * d / L, y: a.y + (b.y - a.y) * d / L };
      for (const r of rooms) if (pointInPolygon(q, r.polygon!)) {
        const arr = samples.get(r.roomId) ?? [];
        arr.push({ room: r, t: acc + d });
        samples.set(r.roomId, arr);
      }
    }
    acc += L;
  }
  const texts: TextNote[] = [];
  for (const arr of samples.values()) {
    // maior sequência contínua
    let best: { t0: number; t1: number } | null = null;
    let cur: { t0: number; t1: number } | null = null;
    for (const x of arr) {
      if (!cur || x.t - cur.t1 > 0.45) { cur = { t0: x.t, t1: x.t }; } else cur.t1 = x.t;
      if (!best || cur.t1 - cur.t0 > best.t1 - best.t0) best = { ...cur };
    }
    if (!best || best.t1 - best.t0 < 1.2) continue;
    const room = arr[0]!.room;
    const z = Math.min(1.6, Math.max(0.9, room.ceilingHeight - 0.6));
    texts.push({ id: `txt_sec_${viewId}_${room.roomId}`, at: { x: (best.t0 + best.t1) / 2, y: z }, text: room.name, height: 2.4, rotation: 0, align: 'center' });
  }
  const base = view.annotations ?? { dimensions: [], texts: [], detailLines: [], detailRegions: [], tags: [] };
  view.annotations = { ...base, dimensions: dims, texts };
}

// 6) A-07: ocultar guarda-corpo nas fachadas leste/oeste
for (const role of ['east', 'west']) {
  const v = p.views.find((x) => x.kind === 'elevation' && x.role === role)!;
  const h = v.hidden ?? { categories: [] };
  const cats = [...(h.categories ?? [])];
  if (!cats.includes('railing')) cats.push('railing');
  v.hidden = { ...h, categories: cats };
}

// 7) A-08: caixas mais justas ao desenho, títulos próximos
const a08 = sheetBy('A-08');
a08.viewports[0]!.at = { x: 35, y: 340 };
a08.viewports[0]!.size = { w: 355, h: 235 };
(a08.viewports[0]!.view as any).camera = { azimuth: 300 * Math.PI / 180, elevation: 34 * Math.PI / 180, distance: 44, target: { x: 10, y: 18, z: 1 }, ortho: false };
a08.viewports[1]!.at = { x: 385, y: 390 };
a08.viewports[1]!.size = { w: 365, h: 185 };
(a08.viewports[1]!.view as any).camera = { azimuth: 128 * Math.PI / 180, elevation: 14 * Math.PI / 180, distance: 32, target: { x: 11, y: 20, z: 2.5 }, ortho: false };

writeFileSync(file, JSON.stringify(p));
console.log('patched', { dims0: p.levels[0]!.dimensions?.length, dims1: p.levels[1]!.dimensions?.length, a01: a01.viewports.length, viewA: p.views.find(v=>v.id==='v_443b16ec38')?.annotations?.texts?.length, dimsA: p.views.find(v=>v.id==='v_443b16ec38')?.annotations?.dimensions?.length });
