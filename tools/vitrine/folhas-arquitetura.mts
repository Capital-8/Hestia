/**
 * Folhas de arquitetura A-00 a A-08 da casa vitrine. É a MESMA função para o modelo só de arquitetura e para o
 * estrutural: as vistas são medidas depois do modelo completo, com `anchorModel` preso à âncora, e a ocultação de
 * fundação/vigas nas folhas de arquitetura é aplicada por vista (sem mudar o padrão do programa).
 */
import { newId, projectSheets, sectionLineOf, type Command, type GraphicsCategory, type Id, type Project, type Sheet, type SheetViewport, type SheetViewSource, type TitleBlock } from '@hestia/model';
import {
  extensaoDaObra,
  levelBox,
  planPartsOf,
  sectionPartsOf,
  vista3dParts,
  viewportModelPointOfView,
  type ViewportParts,
} from '@hestia/render';
import type { ProjectStore } from '@hestia/model';

export const NUMEROS_FOLHAS_A = ['A-00', 'A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08'] as const;
export const PV_IMPL = 'pv_implantacao';
const STAMP_ID = 'stamp_casa_vitrine';
const DATA = '15/12/2026';
const MARGINS = { left: 25, right: 10, top: 10, bottom: 10 };
const ESCALA = 50;
const T = 'lv_0';
const S = 'lv_1';
const C = 'lv_2';

type Pt = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };

/** Texto aproximado como o da prancheta (mm de papel). */
function textBox(t: { at: Pt; text: string; sizeMm: number; rotation?: number; center?: boolean }): Box {
  const lines = t.text.split('\n');
  const w = Math.max(1, ...lines.map((l) => l.length)) * t.sizeMm * 0.62;
  const h = lines.length * t.sizeMm;
  const rot = Math.round((((t.rotation ?? 0) % 360) + 360) % 360);
  const half = t.center ? w / 2 : 0;
  if (rot === 90) return { x0: t.at.x - h, x1: t.at.x, y0: t.at.y - half, y1: t.at.y - half + w };
  if (rot === 270) return { x0: t.at.x, x1: t.at.x + h, y0: t.at.y - half, y1: t.at.y - half + w };
  if (rot === 180) return { x0: t.at.x - (t.center ? w / 2 : w), x1: t.at.x + (t.center ? w / 2 : 0), y0: t.at.y - h, y1: t.at.y };
  return { x0: t.at.x - half, x1: t.at.x - half + w, y0: t.at.y, y1: t.at.y + h };
}

function juntar(b: Box, q: Box): Box {
  return { x0: Math.min(b.x0, q.x0), y0: Math.min(b.y0, q.y0), x1: Math.max(b.x1, q.x1), y1: Math.max(b.y1, q.y1) };
}

function caixaDePartes(parts: ViewportParts): Box | null {
  let b: Box | null = null;
  const add = (q: Pt): void => {
    const r = { x0: q.x, y0: q.y, x1: q.x, y1: q.y };
    b = b ? juntar(b, r) : r;
  };
  for (const p of parts.paths) for (const q of p.pts) add(q);
  for (const f of parts.fills) for (const poly of f.polygons) for (const ring of poly) for (const q of ring) add(q);
  for (const t of parts.texts) {
    const r = textBox(t);
    b = b ? juntar(b, r) : r;
  }
  return b;
}

/** Projeto de medida: sem pilares/vigas/fundação, para as duas pranchas medirem exatamente o mesmo quadro. */
function projetoDeMedida(p: Project): Project {
  const elementos = Object.fromEntries(Object.entries(p.elements).filter(([, e]) => !['footing', 'pile', 'column', 'beam'].includes(e.kind)));
  return { ...p, elements: elementos };
}

function ocultar(store: ProjectStore, target: { kind: string; levelId?: Id; planId?: Id; viewId?: Id }, categories: readonly GraphicsCategory[]): void {
  try {
    store.exec({ type: 'setViewHidden', target, hidden: { categories: [...categories] } } as Command);
  } catch {
    // Vista opcional ausente: não quebra a geração.
  }
}

/**
 * Visibilidade por vista das folhas de arquitetura: fundação, estacas, blocos e vigas ficam fora das plantas e
 * fachadas (pilares ficam); nos cortes a fundação pode ficar. O terreno continua visível nas fachadas para a linha
 * do solo; o lote segue oculto nelas.
 */
export function aplicarOcultacaoArquitetura(store: ProjectStore): void {
  const p = store.project;
  if ((p.planViews ?? []).some((x) => x.id === PV_IMPL)) {
    ocultar(store, { kind: 'planView', planId: PV_IMPL }, ['component', 'room', 'footing', 'beam']);
  }
  for (const levelId of [T, S, C]) ocultar(store, { kind: 'plan', levelId }, ['lot', 'site', 'footing', 'beam']);
  for (const v of p.views) {
    if (v.kind !== 'elevation') continue;
    const cats: GraphicsCategory[] = ['component', 'plumbingFixture', 'electricalFixture', 'mechanicalEquipment', 'lot', 'footing', 'beam'];
    if (v.role === 'east' || v.role === 'west') cats.push('railing');
    ocultar(store, { kind: 'section', viewId: v.id }, cats);
  }
  // Cortes: a fundação pode ficar (só os símbolos e o lote ficam fora).
  for (const v of p.views) {
    if (v.kind !== 'section') continue;
    ocultar(store, { kind: 'section', viewId: v.id }, ['component', 'plumbingFixture', 'electricalFixture', 'mechanicalEquipment', 'lot']);
  }
}

/** Caixa do conteúdo em coordenadas do modelo (planta: x,y; corte: t,z), medida no projeto de referência. */
function medirCaixaMundo(p: Project, view: SheetViewSource, scale: number, extra: Partial<Pick<SheetViewport, 'showSectionMarks'>> = {}): Box {
  const c = viewportModelPointOfView(p, view, scale);
  const corporal: SheetViewport = {
    id: 'medicao',
    view,
    at: { x: 0, y: 0 },
    size: { w: 900, h: 700 },
    scale,
    anchor: { x: 450, y: 350 },
    anchorModel: c,
    ...extra,
  };
  let parts: ViewportParts;
  if (view.kind === 'plan') parts = planPartsOf(p, view.levelId, corporal, 'pt', view.planId);
  else if (view.kind === 'section') {
    // O terreno é desenhado além dos extremos da linha do corte/elevação; a janela mede a obra e as anotações,
    // e a faixa do solo entra pelo limite inferior fixo (abaixo).
    const semSitio: Project = { ...p, elements: Object.fromEntries(Object.entries(p.elements).filter(([, e]) => !['terrain', 'terrainRegion', 'lot'].includes(e.kind))) };
    parts = sectionPartsOf(semSitio, view.sectionId, corporal, 'pt');
  } else parts = vista3dParts(p, corporal);
  const bb = caixaDePartes(parts) ?? { x0: 440, y0: 340, x1: 460, y1: 360 };
  const k = 1000 / scale;
  return {
    x0: c.x + (bb.x0 - 450) / k,
    y0: c.y + (bb.y0 - 350) / k,
    x1: c.x + (bb.x1 - 450) / k,
    y1: c.y + (bb.y1 - 350) / k,
  };
}

/** Proporção física (largura/altura) do desenho 3D em um quadro quadrado: independe da caixa final. */
function aspecto3d(pRef: Project, view: SheetViewSource): number {
  const vp: SheetViewport = {
    id: 'medicao3d',
    view,
    at: { x: 0, y: 0 },
    size: { w: 300, h: 300 },
    scale: 100,
    frame: false,
    label: { show: false },
  };
  const bb = caixaDePartes(vista3dParts(pRef, vp));
  if (!bb) return 1.5;
  return Math.max(0.7, Math.min(4, (bb.x1 - bb.x0) / Math.max(0.1, bb.y1 - bb.y0)));
}

function titulo(): TitleBlock {
  return {
    project: 'Casa Vitrine — residência unifamiliar',
    client: 'Cliente exemplo',
    address: 'Rua Exemplo, 100 — Lote 12, Quadra B — Cidade exemplo',
    author: 'Hestia — projeto exemplo',
    responsible: 'Hestia',
    responsibleRegistration: 'Registro profissional de exemplo',
    officeName: 'Hestia — projeto exemplo',
    status: 'Estudo',
    date: DATA,
    revision: 'R00',
    free: 'Documento de exemplo, sem valor legal',
  };
}

function prancha(store: ProjectStore, number: string, name: string): Id {
  const id = newId('sht');
  const s: Sheet = {
    id,
    number,
    name,
    size: 'A1',
    orientation: 'landscape',
    margin: 10,
    margins: MARGINS,
    titleBlock: titulo(),
    viewports: [],
    discipline: 'Arquitetura',
    viewLabel: { scalePosition: 'below', nameSizeMm: 4, scaleSizeMm: 3, numberSizeMm: 4, showNumber: false, showScale: true, rule: true },
    stamp: { templateId: STAMP_ID, anchor: 'bottom-right' },
    revisions: [{ tag: 'R00', date: DATA, description: 'Emissão inicial (exemplo)', by: 'Hestia' }],
  };
  store.exec({ type: 'addSheet', sheet: s });
  return id;
}

function addViewport(store: ProjectStore, sheetId: Id, vp: Omit<SheetViewport, 'id'>): Id {
  const id = newId('vpt');
  store.exec({ type: 'addViewport', sheetId, viewport: { ...vp, id } });
  return id;
}

/** Vista de planta/corte escalada e enquadrada numa área da folha, com o ponto do modelo gravado na âncora. */
function vistaMedida(
  store: ProjectStore,
  pRef: Project,
  sheetId: Id,
  view: SheetViewSource,
  scale: number,
  slot: Box,
  title: string,
  extra: Partial<SheetViewport> = {},
  pad = 6,
): Id {
  const m = medirCaixaMundo(pRef, view, scale, extra);
  const sv = pRef.views.find((v) => view.kind === 'section' && v.id === view.sectionId);
  if (view.kind === 'section') m.y0 = Math.min(m.y0, sv?.kind === 'section' ? -1.75 : -1.55); // solo/deck abaixo da obra
  const k = 1000 / scale;
  const w = (m.x1 - m.x0) * k + 2 * pad;
  const h = (m.y1 - m.y0) * k + 2 * pad;
  const at = { x: slot.x0 + (slot.x1 - slot.x0 - w) / 2, y: slot.y0 + (slot.y1 - slot.y0 - h) / 2 };
  const anchorModel = { x: (m.x0 + m.x1) / 2, y: (m.y0 + m.y1) / 2 };
  const anchor = { x: at.x + w / 2, y: at.y + h / 2 };
  if (w > slot.x1 - slot.x0 + 1e-6 || h > slot.y1 - slot.y0 + 1e-6) {
    console.warn('vista não cabe na área planejada', title, w.toFixed(1), h.toFixed(1), 'slot', (slot.x1 - slot.x0).toFixed(1), (slot.y1 - slot.y0).toFixed(1));
  }
  return addViewport(store, sheetId, { view, at, size: { w, h }, scale, title, anchor, anchorModel, frame: false, ...extra });
}

function vista3d(
  store: ProjectStore,
  sheetId: Id,
  view: SheetViewSource,
  at: Pt,
  size: { w: number; h: number },
  title: string,
  label = true,
): void {
  addViewport(store, sheetId, {
    view,
    at,
    size,
    scale: 100,
    title,
    anchorModel: { x: 0, y: 0 },
    frame: false,
    ...(label ? { label: { showScale: false } } : { label: { show: false } }),
  });
}

function texto(store: ProjectStore, sheetId: Id, at: Pt, size: { w: number; h: number }, text: string, sizeMm: number, align: 'left' | 'center' | 'right' = 'left'): Id {
  return addViewport(store, sheetId, { view: { kind: 'freeText', text, sizeMm, align }, at, size, scale: 1, frame: false, label: { show: false } });
}

function cortarNiveis(store: ProjectStore, viewId: Id, t0: number, t1: number): void {
  for (const lv of store.project.levels) store.exec({ type: 'setSectionLevelExtent', sectionId: viewId, levelId: lv.id, extent: { a: t0, b: t1 } } as Command);
}

function faixaDaObra(p: Project, id: Id): { t0: number; t1: number } {
  const sv = p.views.find((v) => v.id === id)!;
  const box = extensaoDaObra(p)!;
  const L = Math.hypot(sv.b.x - sv.a.x, sv.b.y - sv.a.y);
  const dx = (sv.b.x - sv.a.x) / L;
  const dy = (sv.b.y - sv.a.y) / L;
  const ts = [[box.minX, box.minY], [box.maxX, box.minY], [box.maxX, box.maxY], [box.minX, box.maxY]].map(([x, y]) => (x! - sv.a.x) * dx + (y! - sv.a.y) * dy);
  return { t0: Math.max(0, Math.min(...ts)), t1: Math.min(L, Math.max(...ts)) };
}

function encurtarNiveis(store: ProjectStore, id: Id, p: Project): void {
  const f = faixaDaObra(p, id);
  cortarNiveis(store, id, Math.max(0, f.t0 - 1), f.t1 + 1);
}

/**
 * Regera a lista de desenhos da capa A-00 a partir das pranchas do próprio projeto (não é digitada): uma linha por
 * prancha; acima da capacidade de uma coluna, continua na coluna ao lado.
 */
export function atualizarListaDesenhos(store: ProjectStore): void {
  const capa = projectSheets(store.project).find((s) => s.number === 'A-00');
  if (!capa) return;
  const vp = capa.viewports.find((v) => v.view.kind === 'freeText' && v.view.text.startsWith('LISTA DE DESENHOS'));
  if (!vp || vp.view.kind !== 'freeText') return;
  const linhas = projectSheets(store.project).map((s) => `${s.number}   ${s.name}`);
  const header = 'LISTA DE DESENHOS';
  const sizeMm = 4;
  const alturaMm = 210;
  const maxLinhas = Math.max(1, Math.floor(alturaMm / sizeMm) - 3);
  const blocos: string[][] = [];
  let bloco: string[] = [header, ''];
  for (const linha of linhas) {
    if (bloco.length >= maxLinhas) {
      blocos.push(bloco);
      bloco = [];
    }
    bloco.push(linha);
  }
  blocos.push(bloco);
  const larguraTotal = 220;
  const larguraCol = blocos.length > 1 ? (larguraTotal - (blocos.length - 1) * 4) / blocos.length : larguraTotal;
  store.exec({ type: 'updateViewport', sheetId: capa.id, id: vp.id, patch: { size: { w: larguraCol, h: alturaMm }, view: { ...vp.view, text: blocos[0]!.join('\n') } } }, 'lista de desenhos');
  for (const extra of [...capa.viewports].filter((v) => v.view.kind === 'freeText' && v.title === 'lista de desenhos')) {
    if (extra.id === vp.id) continue;
    store.exec({ type: 'removeViewport', sheetId: capa.id, id: extra.id }, 'lista de desenhos');
  }
  for (let i = 1; i < blocos.length; i++) {
    addViewport(store, capa.id, {
      view: { kind: 'freeText', text: blocos[i]!.join('\n'), sizeMm, align: 'left' },
      at: { x: 520 + i * (larguraCol + 4), y: 26 },
      size: { w: larguraCol, h: alturaMm },
      scale: 1,
      title: 'lista de desenhos',
      frame: false,
      label: { show: false },
    });
  }
}

/** Pranchas A-00 a A-08 (as mesmas para os dois modelos). */
export function gerarFolhasArquitetura(store: ProjectStore, opts: { estrutura?: boolean } = {}): void {
  const p0 = store.project;
  for (const s of projectSheets(p0)) if ((NUMEROS_FOLHAS_A as readonly string[]).includes(s.number)) store.exec({ type: 'removeSheet', id: s.id });
  aplicarOcultacaoArquitetura(store);
  const p = store.project;
  const pRef = (): Project => projetoDeMedida(store.project);
  const AREA: Box = { x0: 32, y0: 22, x1: 750, y1: 578 };
  const vista3dBase = (az: number, el: number, dist: number, alvo: Pt & { z: number }): SheetViewSource => ({
    kind: '3d',
    camera: { azimuth: az * (Math.PI / 180), elevation: el * (Math.PI / 180), distance: dist, target: { ...alvo }, ortho: false },
    hidden: { categories: ['footing'] },
  });

  // A-00 — capa
  const capa = prancha(store, 'A-00', 'Capa e lista de desenhos');
  const camA = vista3dBase(238, 20, 44, { x: 10, y: 16, z: 3 });
  const camB = vista3dBase(60, 26, 48, { x: 10, y: 18, z: 2.5 });
  const aspA = aspecto3d(pRef(), camA);
  const aspB = aspecto3d(pRef(), camB);
  const capaArea: Box = { x0: AREA.x0, y0: 252, x1: AREA.x1, y1: AREA.y1 };
  const hCapa = Math.min(capaArea.y1 - capaArea.y0, (capaArea.x1 - capaArea.x0) / (aspA + aspB));
  const wA = aspA * hCapa;
  const wB = aspB * hCapa;
  const xBase = capaArea.x0 + (capaArea.x1 - capaArea.x0 - (wA + wB)) / 2;
  const yCapa = capaArea.y1 - hCapa - 4;
  vista3d(store, capa, camA, { x: xBase, y: yCapa }, { w: wA, h: hCapa }, 'Perspectiva da rua (sudoeste)');
  vista3d(store, capa, camB, { x: xBase + wA, y: yCapa }, { w: wB, h: hCapa }, 'Perspectiva dos fundos (nordeste)');
  texto(store, capa, { x: 35, y: 26 }, { w: 470, h: 140 }, 'CASA VITRINE\nResidência unifamiliar de alto padrão\n2 pavimentos · cerca de 467 m² de área útil · lote 20 × 40 m\nProjeto exemplo do Hestia', 8);
  // O texto da lista é preenchido no fim, lido das pranchas que existirem no modelo.
  texto(store, capa, { x: 520, y: 26 }, { w: 220, h: 210 }, 'LISTA DE DESENHOS', 4);

  // A-01 — implantação, corte CC e quadros
  const impl = prancha(store, 'A-01', 'Implantação, corte CC e quadro de áreas');
  cortarNiveis(store, 'V-AA', -0.2, 21.9);
  vistaMedida(store, pRef(), impl, { kind: 'plan', levelId: T, planId: PV_IMPL }, 100, { x0: 32, y0: 22, x1: 340, y1: 578 }, 'Implantação e locação', {}, 6);
  vistaMedida(store, pRef(), impl, { kind: 'section', sectionId: 'V-AA' }, 75, { x0: 350, y0: 240, x1: 750, y1: 578 }, 'Corte CC — piscina e terreno', {}, 5);
  const n = 24; // placeholder only for dimensions of tables (same as original)
  void n;
  addViewport(store, impl, {
    view: { kind: 'areaTable' },
    at: { x: 350, y: 34 },
    size: { w: 185, h: 167.2 },
    scale: 100,
    title: 'Quadro de áreas',
    anchorModel: { x: 0, y: 0 },
    frame: false,
    label: { showScale: false },
  });
  addViewport(store, impl, {
    view: { kind: 'scheduleTable', table: 'openings' },
    at: { x: 545, y: 34 },
    size: { w: 210, h: 104 },
    scale: 100,
    title: 'Quadro de esquadrias',
    anchorModel: { x: 0, y: 0 },
    frame: false,
    label: { showScale: false },
  });

  // A-02 — térreo (mantém a diagramação e a janela já aprovadas; só ganha anchorModel e a escala sai das vistas)
  const pt = prancha(store, 'A-02', 'Planta baixa — térreo');
  {
    const view: SheetViewSource = { kind: 'plan', levelId: T };
    const scale = 75;
    const c = viewportModelPointOfView(p, view, scale);
    const at = { x: 234, y: 35 };
    const mundo = { x0: -1.075, y0: -1.85, x1: 21.675, y1: 31.65 };
    const k = 1000 / scale;
    const size = { w: (mundo.x1 - mundo.x0) * k + 12, h: (mundo.y1 - mundo.y0) * k + 12 };
    const anchor = { x: at.x + 6 + (c.x - mundo.x0) * k, y: at.y + 6 + (c.y - mundo.y0) * k };
    addViewport(store, pt, { view, at, size, scale, anchor, anchorModel: c, title: 'Planta baixa — térreo', frame: false, showSectionMarks: false });
  }

  // A-03 — pavimento superior
  const ps = prancha(store, 'A-03', 'Planta baixa — pavimento superior');
  vistaMedida(store, pRef(), ps, { kind: 'plan', levelId: S }, ESCALA, { x0: 70, y0: 22, x1: 712, y1: 578 }, 'Planta baixa — pavimento superior', { showSectionMarks: false }, 6);

  // A-04 — cobertura
  const pc = prancha(store, 'A-04', 'Planta de cobertura');
  vistaMedida(store, pRef(), pc, { kind: 'plan', levelId: C }, ESCALA, { x0: 70, y0: 22, x1: 712, y1: 578 }, 'Planta de cobertura', { showSectionMarks: false }, 6);

  // A-05 — cortes AA e BB
  const pcortes = prancha(store, 'A-05', 'Cortes AA e BB');
  const vAA = p.views.find((v) => v.name.startsWith('Corte AA'))?.id;
  const vBB = p.views.find((v) => v.name.startsWith('Corte BB'))?.id;
  if (vAA) {
    encurtarNiveis(store, vAA, p);
    vistaMedida(store, pRef(), pcortes, { kind: 'section', sectionId: vAA }, ESCALA, { x0: AREA.x0, y0: 300, x1: AREA.x1, y1: AREA.y1 }, 'Corte AA — escada e pé-direito duplo', {}, 6);
  }
  if (vBB) {
    encurtarNiveis(store, vBB, p);
    vistaMedida(store, pRef(), pcortes, { kind: 'section', sectionId: vBB }, ESCALA, { x0: AREA.x0, y0: 22, x1: AREA.x1, y1: 285 }, 'Corte BB — transversal pelo estar', {}, 6);
  }

  // A-06 — fachadas sul e norte
  const pf1 = prancha(store, 'A-06', 'Fachadas sul e norte');
  const vSul = p.views.find((v) => v.kind === 'elevation' && v.role === 'south')?.id;
  const vNorte = p.views.find((v) => v.kind === 'elevation' && v.role === 'north')?.id;
  if (vSul) {
    encurtarNiveis(store, vSul, p);
    vistaMedida(store, pRef(), pf1, { kind: 'section', sectionId: vSul }, ESCALA, { x0: AREA.x0, y0: 300, x1: AREA.x1, y1: AREA.y1 }, 'Fachada sul (rua)', {}, 6);
  }
  if (vNorte) {
    encurtarNiveis(store, vNorte, p);
    vistaMedida(store, pRef(), pf1, { kind: 'section', sectionId: vNorte }, ESCALA, { x0: AREA.x0, y0: 22, x1: AREA.x1, y1: 285 }, 'Fachada norte (piscina)', {}, 6);
  }

  // A-07 — fachadas leste e oeste
  const pf2 = prancha(store, 'A-07', 'Fachadas leste e oeste');
  const vLeste = p.views.find((v) => v.kind === 'elevation' && v.role === 'east')?.id;
  const vOeste = p.views.find((v) => v.kind === 'elevation' && v.role === 'west')?.id;
  if (vLeste) {
    encurtarNiveis(store, vLeste, p);
    vistaMedida(store, pRef(), pf2, { kind: 'section', sectionId: vLeste }, ESCALA, { x0: AREA.x0, y0: 300, x1: AREA.x1, y1: AREA.y1 }, 'Fachada leste', {}, 4);
  }
  if (vOeste) {
    encurtarNiveis(store, vOeste, p);
    vistaMedida(store, pRef(), pf2, { kind: 'section', sectionId: vOeste }, ESCALA, { x0: AREA.x0, y0: 22, x1: AREA.x1, y1: 285 }, 'Fachada oeste', {}, 4);
  }

  // A-08 — perspectivas (duas janelas empilhadas, alinhadas, preenchendo a folha)
  const pq = prancha(store, 'A-08', 'Perspectivas');
  const cam1 = vista3dBase(300, 34, 44, { x: 10, y: 18, z: 1 });
  const cam2 = vista3dBase(128, 14, 32, { x: 11, y: 20, z: 2.5 });
  const asp1 = aspecto3d(pRef(), cam1);
  const asp2 = aspecto3d(pRef(), cam2);
  const gap = 12;
  const W = Math.min(AREA.x1 - AREA.x0, (AREA.y1 - AREA.y0 - gap) / (1 / asp1 + 1 / asp2));
  const h1 = W / asp1;
  const h2 = W / asp2;
  const x8 = AREA.x0 + (AREA.x1 - AREA.x0 - W) / 2;
  const y2 = AREA.y0;
  vista3d(store, pq, cam1, { x: x8, y: y2 + h2 + gap }, { w: W, h: h1 }, 'Vista aérea (sudeste)');
  vista3d(store, pq, cam2, { x: x8, y: y2 }, { w: W, h: h2 }, 'Piscina e varanda gourmet (noroeste)');

  // Mantém as folhas A na frente das demais (E-*) e na ordem A-00..A-08.
  const todas = projectSheets(store.project);
  const ids = [...NUMEROS_FOLHAS_A.map((num) => todas.find((s) => s.number === num)?.id).filter((x): x is Id => !!x), ...todas.filter((s) => !(NUMEROS_FOLHAS_A as readonly string[]).includes(s.number)).map((s) => s.id)];
  store.exec({ type: 'setSheetOrder', ids });

  // Linhas de interrupção nos cortes do modelo estrutural (a estaca longa não passa do limite desenhado).
  if (opts.estrutura) {
    for (const sheet of projectSheets(store.project).filter((s) => /^A-0[15]$/.test(s.number))) {
      for (const vp of sheet.viewports) {
        const view = vp.view;
        if (view.kind !== 'section') continue;
        const sectionId = view.sectionId;
        const sv = store.project.views.find((v) => v.id === sectionId);
        if (!sv || sv.kind !== 'section') continue;
        const box = { x: vp.at.x, y: vp.at.y, w: vp.size.w, h: vp.size.h };
        const yBreak = box.y + 5;
        const x0 = box.x + 4;
        const x1 = box.x + box.w - 4;
        const step = (x1 - x0) / 8;
        const pts = [x0, x0 + step, x0 + step * 2, x0 + step * 3, x0 + step * 4, x0 + step * 5, x0 + step * 6, x0 + step * 7, x1];
        // anotações do corte estão em (t,z), não em papel; usa z no modelo correspondente à margem inferior da vista
        const am = vp.anchorModel;
        if (!am) continue;
        const k = 1000 / vp.scale;
        const t0 = am.x + (box.x - vp.anchor!.x) / k;
        const t1 = am.x + (box.x + box.w - vp.anchor!.x) / k;
        const zBreak = am.y + (yBreak - vp.anchor!.y) / k;
        const linhas = [];
        for (let i = 0; i + 1 < pts.length; i += 2) {
          linhas.push({ id: newId('dl'), a: { x: t0 + ((t1 - t0) * i) / 8, y: zBreak + (i % 4 === 2 ? 0.12 : 0) }, b: { x: t0 + ((t1 - t0) * (i + 2)) / 8, y: zBreak - (i % 4 === 0 ? 0.12 : -0.12) } });
        }
        for (const l of linhas) {
          try { store.exec({ type: 'addDetailLine', levelId: T, sectionId: sv.id, item: l }); } catch { /* opcional */ }
        }
      }
    }
  }
  atualizarListaDesenhos(store);
  void levelBox;
  void sectionLineOf;
}
