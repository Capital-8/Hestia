/**
 * Documentação da casa vitrine 0.2.9, montada por código com as ferramentas do próprio programa (comandos do modelo,
 * ações de documentação da IA, cotas automáticas, elevações automáticas, etiquetas, carimbo e modelo de prancha).
 *
 *   npx vite-node tools/vitrine/documentacao.mts -- [entrada.hestia.json] [saida.hestia.json] [saida.pdf]
 *
 * A entrada é o modelo gerado por `casa-vitrine.mts` (sem pranchas); a saída recebe vistas, anotações e o conjunto de
 * pranchas A1. O PDF é o mesmo do comando "Exportar PDF" das pranchas (`buildSheetDrawList` + `exportSheetsPdf`).
 * Não muda a arquitetura: só acrescenta vistas, anotações, códigos de tipo de esquadria e pranchas.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  ProjectStore,
  markAssignments,
  migrateProject,
  newId,
  serializeProject,
  unitsOf,
  wallThicknessOf,
  validateProject,
  type Command,
  type Dimension,
  type Id,
  type OpeningType,
  type Project,
  type SectionView,
  type Sheet,
  type SheetTemplate,
  type SheetViewport,
  type SheetViewSource,
  type StampTemplate,
  type TitleBlock,
} from '@hestia/model';
import { areaTableAllRows, openingTagPoint, resolveRooms, buildOpeningSchedule, openingScheduleToCsv } from '@hestia/engine';
import { buildSheetDrawList, computeSectionCached, extensaoDaObra, levelBox, sectionBox } from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { pointInPolygon } from '@hestia/geom';
import { sectionLineOf } from '@hestia/model';
import { pdfSheetOf } from '../../apps/web/src/editor/sheetImages.ts';
import { docsActions } from '../../apps/web/src/actions/docs/index.ts';
import { elevationSpecs } from '../../apps/web/src/editor/elevations.ts';

const PASTA = `${process.env.HOME}/Área de trabalho/casa-vitrine-029`;
const args = process.argv.slice(2).filter((a) => a !== '--');
const ENTRADA = args[0] ?? `${PASTA}/casa-vitrine.hestia.json`;
const SAIDA = args[1] ?? `${PASTA}/casa-vitrine-documentado.hestia.json`;
const PDF = args[2] ?? `${PASTA}/casa-vitrine-pranchas.pdf`;
const SO_PRANCHAS = process.env.DOC_SO ?? ''; // depuração: números de prancha a exportar (vírgula)

const base = migrateProject(JSON.parse(readFileSync(ENTRADA, 'utf8')));
if ((base.sheets ?? []).length > 0) throw new Error('A entrada já tem pranchas: gere o modelo de novo com casa-vitrine.mts.');
const store = new ProjectStore(base);
const falhas: string[] = [];
function exec(c: Command | unknown, rotulo = ''): boolean {
  try {
    store.exec(c as Command);
    return true;
  } catch (e) {
    falhas.push(`${(c as { type: string }).type} ${rotulo}: ${(e as Error).message}`);
    return false;
  }
}
const pj = (): Project => store.project;

/** Roda uma ação de documentação do programa (as mesmas da IA) e aplica os comandos devolvidos. */
async function acao(id: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const a = docsActions.find((x) => x.id === id);
  if (!a) throw new Error(`ação inexistente: ${id}`);
  const r = await a.run({ sessionId: 'vitrine', pluginId: null, rev: 0, read: () => pj() as never, newId: (pre) => newId(pre) }, params as never);
  for (const c of r.commands ?? []) exec(c, id);
  return (r.result ?? {}) as Record<string, unknown>;
}

const T = 'lv_0';
const S = 'lv_1';
const C = 'lv_2';

// ================================================================== 1. códigos de tipo de esquadria (P1…, J1…)
// Os tipos vieram do catálogo com códigos repetidos (três tipos "J-71", dois "P-97"): para a etiqueta e o quadro, cada
// tipo usado recebe um código único, em ordem de largura. Só o código muda (nada de geometria).
{
  const usados = new Map<Id, { kind: 'door' | 'window'; n: number }>();
  for (const e of Object.values(pj().elements)) {
    if (e.kind !== 'door' && e.kind !== 'window') continue;
    const u = usados.get(e.typeId) ?? { kind: e.kind, n: 0 };
    u.n++;
    usados.set(e.typeId, u);
  }
  for (const kind of ['door', 'window'] as const) {
    const tipos = [...usados.entries()].filter(([, u]) => u.kind === kind).map(([id]) => pj().openingTypes[id]!).sort((a, b) => a.width - b.width || a.height - b.height || a.name.localeCompare(b.name));
    tipos.forEach((t, i) => exec({ type: 'upsertOpeningType', openingType: { ...t, code: `${kind === 'door' ? 'P' : 'J'}${i + 1}` } as OpeningType }, `código ${t.id}`));
  }
  const marcas = markAssignments(pj(), { onlyEmpty: true });
  if (marcas.length) exec({ type: 'setMarks', assignments: marcas }, 'marcas');
}

// ================================================================== 2. rótulos de ambiente
// O rótulo de duas linhas (nome + área) sai deslocado ~27 cm na prancha/PDF (o desvio em mm de papel é convertido como
// pixel de tela): ver "Documentação" em verificacao.md. Na prancha fica só o nome; as áreas vão no quadro de áreas.
for (const e of Object.values(pj().elements)) {
  if (e.kind !== 'room') continue;
  exec({ type: 'setRoomLabel', id: e.id, position: e.labelPosition ?? null, fields: ['name'] }, e.name);
}

// estilo de cotas do projeto: sem o "m" no valor (cotas em metros, nota no carimbo) e texto de 2 mm
exec({ type: 'setDimensionStyle', patch: { showUnit: false, textHeight: 2 } }, 'estilo de cotas');
// família de etiqueta de esquadria: código do tipo em círculo, 2,2 mm, com fundo (não some sobre a hachura)
const TAG_ESQ = 'tagfam_vitrine_tipo';
exec({ type: 'upsertTagFamily', family: { id: TAG_ESQ, name: 'Tipo de esquadria', format: '{type}', shape: 'circle', textMm: 2.2, fill: true } }, 'família de etiqueta');
// hachura de piso em meio-tom nas plantas (Visibilidade/Gráficos da vista), para as paredes e cotas lerem primeiro
for (const lv of ['lv_0', 'lv_1']) exec({ type: 'setLevelGraphics', levelId: lv, patch: { overrides: { floor: { halftone: true }, ceiling: { visible: false } } } }, `gráficos ${lv}`);
exec({ type: 'setLevelGraphics', levelId: C, patch: { detail: 'coarse' } }, 'gráficos cobertura');

// ================================================================== 3. plantas: cotas, cadeias internas, etiquetas
const ESC_PLANTA = 50;

/** Cotas automáticas do programa (mesmo serviço do diálogo e da ação `cotas.automaticas`). */
async function cotasExternas(levelId: Id, extra: Record<string, unknown> = {}): Promise<void> {
  await acao('cotas.automaticas', { levelId, lados: 'todos', escala: ESC_PLANTA, offsetMm: 12, espacamentoMm: 8, ...extra });
}

/** Etiqueta de tipo em todas as esquadrias do nível (equivale a "Etiquetar tudo" com a família "Tipo em hexágono"). */
function etiquetarEsquadrias(levelId: Id): void {
  for (const e of Object.values(pj().elements)) {
    if (e.kind !== 'door' && e.kind !== 'window') continue;
    const host = pj().elements[e.hostId];
    if (!host || host.kind !== 'wall' || host.levelId !== levelId) continue;
    const at = openingTagPoint(pj(), e.id);
    if (!at) continue;
    exec({ type: 'addTag', levelId, item: { id: newId('tag'), hostId: e.id, at, property: 'type', familyId: TAG_ESQ, orientation: 'horizontal', leader: false } }, `etiqueta ${e.id}`);
  }
}

// no térreo o lado norte cairia sobre a piscina/deck: as cotas ficam nos lados livres (sul, oeste e leste)
for (const lado of ['sul', 'oeste', 'leste'] as const) await cotasExternas(T, { lados: lado, offsetMm: lado === 'sul' ? 12 : 16, espacamentoMm: lado === 'sul' ? 8 : 10 });
for (const lado of ['sul', 'norte', 'oeste', 'leste'] as const) await cotasExternas(S, { lados: lado, offsetMm: lado === 'oeste' || lado === 'leste' ? 16 : 12, espacamentoMm: lado === 'oeste' || lado === 'leste' ? 10 : 8 });
// cobertura: as cotas automáticas trabalham com paredes; a laje de cobertura é cotada pelos vértices (cota alinhada)
{
  const d = (a: { x: number; y: number }, b: { x: number; y: number }, offset: number, mode: Dimension['mode']): void => {
    exec({ type: 'addDimension', levelId: C, dimension: { id: newId('dim'), a, b, offset, mode } }, 'cota cobertura');
  };
  d({ x: 0.6, y: 3.9 }, { x: 19.4, y: 3.9 }, -1.2, 'horizontal');
  d({ x: 0.6, y: 3.9 }, { x: 0.6, y: 26.6 }, 1.2, 'vertical');
  d({ x: 0.6, y: 26.6 }, { x: 10.8, y: 26.6 }, 0.9, 'horizontal');
  d({ x: 10.8, y: 23.6 }, { x: 19.6, y: 23.6 }, 3.9, 'horizontal');
  d({ x: 19.4, y: 3.9 }, { x: 19.4, y: 16.4 }, -1.4, 'vertical');
  d({ x: 19.6, y: 16.4 }, { x: 19.6, y: 23.6 }, -1.2, 'vertical');
  d({ x: 10.85, y: 7.4 }, { x: 11.95, y: 7.4 }, -0.8, 'horizontal');
  d({ x: 10.85, y: 7.4 }, { x: 10.85, y: 11.9 }, 0.8, 'vertical');
  d({ x: 8.8, y: 10.3 }, { x: 10.2, y: 10.3 }, -0.8, 'horizontal');
  const nivelCob = (x: number, y: number, z: number): void => {
    exec({ type: 'addSpot', levelId: C, item: { id: newId('spot'), kind: 'elevation', target: { x, y }, at: { x: x + 1.5, y: y + 1 }, showLeader: true, z } }, 'nível cobertura');
  };
  nivelCob(5, 20, 6.35);
  nivelCob(15, 20, 7.25);
  nivelCob(5, 6, 6.35);
}
etiquetarEsquadrias(T);
etiquetarEsquadrias(S);

// planta do térreo e superior sem o lote e o terreno (ficam na implantação)
for (const lv of [T, S, C]) exec({ type: 'setViewHidden', target: { kind: 'plan', levelId: lv }, hidden: { categories: ['lot', 'site'] } }, `ocultar lote/terreno ${lv}`);

// ================================================================== 4. implantação (planta adicional do térreo)
const PV_IMPL = 'pv_implantacao';
exec({ type: 'addPlanView', plan: { id: PV_IMPL, levelId: T, discipline: 'arquitetura', name: 'Implantação e locação', hidden: { categories: ['component', 'room', 'stair'] } } }, 'implantação');
{
  // lote 20 × 40 e recuos (frente 5,0; laterais 1,5; fundo 3,0) cotados do alinhamento às faces da casa
  // faces externas das paredes do térreo (a casa, sem o muro e a área externa)
  const faces = { x0: 1e9, y0: 1e9, x1: -1e9 };
  for (const e of Object.values(pj().elements)) {
    if (e.kind !== 'wall' || e.levelId !== T || e.baseOffset < 0) continue;
    const t = wallThicknessOf(pj().wallTypes[e.typeId]!) / 2;
    faces.x0 = Math.min(faces.x0, e.a.x - t, e.b.x - t);
    faces.x1 = Math.max(faces.x1, e.a.x + t, e.b.x + t);
    faces.y0 = Math.min(faces.y0, e.a.y - t, e.b.y - t);
  }
  const add = (a: { x: number; y: number }, b: { x: number; y: number }, offset: number, mode: Dimension['mode']): void => {
    exec({ type: 'addDimension', levelId: T, planId: PV_IMPL, dimension: { id: newId('dim'), a, b, offset, mode } }, 'cota implantação');
  };
  add({ x: 0, y: 0 }, { x: 20, y: 0 }, -2.2, 'horizontal');
  add({ x: 0, y: 0 }, { x: 0, y: 40 }, 2.2, 'vertical');
  add({ x: 20, y: 40 }, { x: 0, y: 40 }, -1.4, 'horizontal');
  add({ x: 0.75, y: 0 }, { x: 0.75, y: faces.y0 }, 0, 'vertical');
  add({ x: 0, y: 10 }, { x: faces.x0, y: 10 }, 0, 'horizontal');
  add({ x: faces.x1, y: 10 }, { x: 20, y: 10 }, 0, 'horizontal');
  add({ x: faces.x0, y: 3.2 }, { x: faces.x1, y: 3.2 }, 0, 'horizontal');
  // cotas de nível (cota de ponto do programa): rua, acesso, casa, solário e jardim inferior
  const nivel = (x: number, y: number, z: number): void => {
    exec({ type: 'addSpot', levelId: T, planId: PV_IMPL, item: { id: newId('spot'), kind: 'elevation', target: { x, y }, at: { x: x + 1.2, y: y + 0.8 }, showLeader: true, z } }, 'cota de nível');
  };
  nivel(10, 0.6, 0.45);
  nivel(14, 22, 0);
  nivel(4, 33, -0.45);
  nivel(10, 37.5, -1.1);
  exec({ type: 'addSymbol', levelId: T, planId: PV_IMPL, item: { id: newId('sym'), kind: 'northArrow', at: { x: 23.5, y: 37 }, rotation: 0 } }, 'norte implantação');
}
exec({ type: 'addSymbol', levelId: T, item: { id: newId('sym'), kind: 'northArrow', at: { x: 21.5, y: 25 }, rotation: 0 } }, 'norte térreo');

// ================================================================== 5. cortes e fachadas
// corte existente (piscina e terreno) ganha número e título; dois cortes novos: escada + pé-direito duplo (segmentado)
// e transversal pelo estar.
exec({ type: 'updateView', id: 'V-AA', patch: { number: 'C', title: 'Corte CC — piscina e terreno', name: 'Corte CC — piscina e terreno' } }, 'corte piscina');
const rA = await acao('secao.criar', { name: 'Corte AA — escada e pé-direito duplo', kind: 'section', a: { x: 11.35, y: 2 }, b: { x: 14.5, y: 40.5 }, depth: 7, number: 'A', title: 'Corte AA — escada e pé-direito duplo', levelId: T });
const V_A = rA.id as Id;
exec({ type: 'updateView', id: V_A, patch: { a: { x: 11.35, y: 2 }, vertices: [{ x: 11.35, y: 13.2 }, { x: 14.5, y: 13.2 }], b: { x: 14.5, y: 40.5 } } }, 'corte A segmentado');
const rB = await acao('secao.criar', { name: 'Corte BB — transversal pelo estar', kind: 'section', a: { x: -1.5, y: 18.6 }, b: { x: 21.5, y: 18.6 }, depth: 9, number: 'B', title: 'Corte BB — transversal pelo estar', levelId: T });
const V_B = rB.id as Id;
for (const id of ['V-AA', V_A, V_B]) exec({ type: 'setViewHidden', target: { kind: 'section', viewId: id }, hidden: { categories: ['component', 'plumbingFixture', 'electricalFixture', 'mechanicalEquipment', 'lot'] } }, `ocultar símbolos ${id}`);
{
  const caixa = extensaoDaObra(pj());
  if (!caixa) throw new Error('obra sem extensão');
  for (const spec of elevationSpecs(caixa, 4, 'pt')) {
    exec({ type: 'addView', view: { id: newId('v'), name: `Fachada ${spec.name.replace(/^Elevação\s*/i, '')}`, kind: 'elevation', a: spec.a, b: spec.b, depth: spec.depth, role: spec.role, auto: true, hidden: { categories: ['component', 'plumbingFixture', 'electricalFixture', 'mechanicalEquipment', 'lot', 'site'] } } as SectionView }, `fachada ${spec.role}`);
  }
}
// nas fachadas leste/oeste o guarda-corpo da escada não aparece através da parede opaca
for (const role of ['east', 'west']) {
  const v = pj().views.find((x) => x.kind === 'elevation' && x.role === role);
  if (v) exec({ type: 'setViewHidden', target: { kind: 'section', viewId: v.id }, hidden: { categories: ['component', 'plumbingFixture', 'electricalFixture', 'mechanicalEquipment', 'lot', 'site', 'railing'] } }, `ocultar guarda-corpo ${role}`);
}
const fachada = (role: string): Id => pj().views.find((v) => v.kind === 'elevation' && v.role === role)!.id;

/** Nomes dos ambientes cortados pela linha do corte/elevação (no plano (t,z), corpo 2,4 mm). */
function nomesNaSecao(viewId: Id, levelId: Id): void {
  const view = pj().views.find((v) => v.id === viewId)!;
  const pts = [view.a, ...(view.vertices ?? []), view.b];
  const rooms = resolveRooms(pj(), levelId).filter((r) => r.polygon && r.name && r.name.trim() !== '');
  const spans = new Map<Id, { room: (typeof rooms)[number]; t0: number; t1: number; last: number }>();
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-6) continue;
    for (let s = 0; s <= L + 1e-6; s += 0.2) {
      const t = acc + Math.min(s, L);
      const q = { x: a.x + ((b.x - a.x) * Math.min(s, L)) / L, y: a.y + ((b.y - a.y) * Math.min(s, L)) / L };
      for (const r of rooms) {
        if (!pointInPolygon(q, r.polygon!)) continue;
        const cur = spans.get(r.roomId);
        if (!cur) spans.set(r.roomId, { room: r, t0: t, t1: t, last: t });
        else {
          if (t - cur.last > 0.45) {
            if (t - cur.last > cur.t1 - cur.t0) cur.t0 = t;
            cur.last = t;
          }
          cur.t1 = Math.max(cur.t1, t);
          if (cur.t0 > cur.t1) [cur.t0, cur.t1] = [cur.t1, cur.t0];
          cur.last = t;
        }
      }
    }
    acc += L;
  }
  for (const { room, t0, t1 } of spans.values()) {
    if (t1 - t0 < 1.2) continue;
    const z = Math.min(1.6, Math.max(0.9, room.ceilingHeight - 0.6));
    exec({ type: 'addText', levelId, sectionId: viewId, text: { id: newId('txt'), at: { x: (t0 + t1) / 2, y: z }, text: room.name, height: 2.4, rotation: 0 } }, `nome ${room.name} ${viewId}`);
  }
}
// cotas verticais e nomes dos ambientes nos cortes da A-05
for (const id of [V_A, V_B]) {
  await acao('cotas.secao', { sectionId: id, levelId: T, escala: 50, lado: 'direita', offsetMm: 8, espacamentoMm: 6 });
  nomesNaSecao(id, T);
}

// ================================================================== 6. plantas de área (quadro de áreas)
for (const lv of [T, S]) await acao('plantaarea.criar', { levelId: lv, name: `Áreas — ${pj().levels.find((l) => l.id === lv)!.name}` });

// ================================================================== 7. carimbo e modelo de prancha
const STAMP_ID = 'stamp_casa_vitrine';
const W = 72;
const H = 574; // altura útil da A1 em paisagem (o carimbo acompanha a altura: stretch 'height')
const ln = (id: string, x1: number, y1: number, x2: number, y2: number, widthMm = 0.25) => ({ id, kind: 'line' as const, x1, y1, x2, y2, widthMm });
const tx = (id: string, x: number, y: number, w: number, h: number, text: string, sizeMm: number, extra: Record<string, unknown> = {}) => ({ id, kind: 'text' as const, x, y, w, h, text, sizeMm, ...extra });
const fd = (id: string, field: StampTemplate['elements'][number] extends infer E ? (E extends { kind: 'field'; field: infer F } ? F : never) : never, x: number, y: number, w: number, h: number, sizeMm: number, extra: Record<string, unknown> = {}) => ({ id, kind: 'field' as const, field, x, y, w, h, sizeMm, label: '', fit: true, ...extra });
const carimbo: StampTemplate = {
  id: STAMP_ID,
  name: 'Casa Vitrine — lateral A1',
  w: W,
  h: H,
  frameMm: 0.5,
  fill: true,
  stretch: 'height',
  revisions: { rowMm: 8, sizeMm: 2, cols: [2, 14, 34], byCol: 58, header: true, area: { x: 0, y: 356, w: W, h: 28 } },
  elements: [
    // cabeçalho (logotipo + marca)
    { id: 'faixa', kind: 'rect', x: 0, y: H - 24, w: W, h: 24, widthMm: 0, fill: '#e4e7eb' },
    ln('h0', 0, H - 24, W, H - 24, 0.35),
    { id: 'logo', kind: 'logo', x: 3, y: H - 21, w: 22, h: 17, fallback: true },
    tx('marca', 28, H - 12, W - 31, 8, 'HESTIA', 5.5, { dy: 2 }),
    tx('marca2', 28, H - 21, W - 31, 6, 'projeto exemplo', 2.2, { dy: 1.5 }),
    ln('v-marca', 25, H - 24, 25, H, 0.25),
    // projeto, cliente e endereço
    tx('t-proj', 4, H - 31, W - 8, 5, 'PROJETO', 2.2, { textKey: 'project' }),
    fd('proj', 'project', 4, H - 45, W - 8, 12, 3.2, { dy: 3 }),
    ln('h1', 0, H - 47, W, H - 47),
    tx('t-cli', 4, H - 54, W - 8, 5, 'CLIENTE', 2.2, { textKey: 'client' }),
    fd('cli', 'client', 4, H - 66, W - 8, 10, 2.8, { dy: 2.5 }),
    ln('h2', 0, H - 68, W, H - 68),
    tx('t-end', 4, H - 75, W - 8, 5, 'ENDEREÇO', 2.2, { textKey: 'address' }),
    fd('end', 'address', 4, H - 88, W - 8, 11, 2.4, { dy: 2, wrap: true }),
    ln('h3', 0, H - 90, W, H - 90),
    // autoria, disciplina e situação
    tx('t-aut', 4, H - 97, W - 8, 5, 'AUTORIA', 2.2, { textKey: 'author' }),
    fd('aut', 'author', 4, H - 109, W - 8, 10, 2.7, { dy: 2.5 }),
    ln('h4', 0, H - 111, W, H - 111),
    tx('t-disc', 4, H - 118, 29, 5, 'DISCIPLINA', 2.1, { textKey: 'discipline' }),
    fd('disc', 'discipline', 4, H - 128, 29, 9, 2.5, { dy: 2 }),
    tx('t-st', 38, H - 118, 30, 5, 'SITUAÇÃO', 2.1, { textKey: 'status' }),
    fd('st', 'status', 38, H - 128, 30, 9, 2.5, { dy: 2 }),
    ln('v-ds', 36, H - 128, 36, H - 111),
    ln('h5', 0, H - 130, W, H - 130),
    // responsável técnico, registro e assinatura
    tx('t-resp', 4, H - 137, W - 8, 5, 'RESPONSÁVEL TÉCNICO', 2.2, { textKey: 'responsible' }),
    fd('resp', 'responsible', 4, H - 148, W - 8, 9, 2.7, { dy: 2 }),
    fd('resp-reg', 'responsibleRegistration', 4, H - 158, W - 8, 7, 2.3, { dy: 1.5, textKey: undefined }),
    ln('sig-resp', 5, H - 162, W - 5, H - 162, 0.18),
    ln('h6', 0, H - 165, W, H - 165),
    // notas gerais
    tx('t-notas', 4, 330, W - 8, 5, 'NOTAS', 2.2, { textKey: 'free' }),
    tx('n1', 4, 321, W - 8, 5, 'Cotas em metros; níveis em metros.', 2.1),
    tx('n2', 4, 314, W - 8, 5, 'Conferir medidas na obra.', 2.1),
    tx('n3', 4, 307, W - 8, 5, 'Modelo e pranchas gerados no Hestia.', 2.1),
    ln('h7', 0, 298, W, 298),
    // conteúdo da prancha
    tx('t-conteudo', 4, 289, W - 8, 5, 'CONTEÚDO', 2.2, { textKey: 'sheetName' }),
    fd('folha', 'sheetName', 4, 252, W - 8, 34, 4.2, { dy: 4, wrap: true }),
    ln('h8', 0, 244, W, 244),
    // escala e data
    tx('t-esc', 4, 235, 30, 5, 'ESCALA', 2.1, { textKey: 'scale' }),
    fd('esc', 'scale', 4, 214, 30, 18, 3, { dy: 3 }),
    tx('t-data', 38, 235, 30, 5, 'DATA', 2.1, { textKey: 'date' }),
    fd('data', 'date', 38, 214, 30, 18, 3, { dy: 3 }),
    ln('v-ed', 36, 235, 36, 210),
    ln('h9', 0, 206, W, 206),
    // revisão e número
    tx('t-rev', 4, 197, 30, 5, 'REVISÃO', 2.1, { textKey: 'revision' }),
    fd('rev', 'revision', 4, 176, 30, 18, 3, { dy: 3 }),
    tx('t-prancha', 38, 197, 30, 5, 'PRANCHA', 2.1, { textKey: 'sheetNumber' }),
    fd('num', 'sheetNumber', 38, 176, 30, 18, 4.5, { dy: 3, align: 'center' }),
    ln('h10', 0, 170, W, 170),
    // número grande da folha e "n/N"
    tx('t-num', 4, 162, W - 8, 5, 'FOLHA', 2.2, { textKey: 'sheetOf' }),
    fd('num2', 'sheetNumber', 4, 114, W - 8, 45, 16, { dy: 10, align: 'center' }),
    ln('h11', 0, 108, W, 108),
    fd('folha-n', 'sheetOf', 4, 82, W - 8, 24, 6, { dy: 4, align: 'center' }),
    ln('h12', 0, 78, W, 78),
    // observações
    tx('t-obs', 4, 69, W - 8, 5, 'OBSERVAÇÕES', 2.2, { textKey: 'free' }),
    fd('free', 'free', 4, 8, W - 8, 58, 2.6, { dy: 3, align: 'center', wrap: true }),
  ] as StampTemplate['elements'],
};
exec({ type: 'upsertStampTemplate', template: carimbo }, 'carimbo');
const TPL_ID = 'shtpl_casa_vitrine_a1';
const modelo: SheetTemplate = { id: TPL_ID, name: 'Casa Vitrine — A1 paisagem', size: 'A1', orientation: 'landscape', margin: 10, margins: { left: 25, right: 10, top: 10, bottom: 10 }, stampId: STAMP_ID, anchor: 'bottom-right' };
exec({ type: 'upsertSheetTemplate', template: modelo }, 'modelo de prancha');

// ================================================================== 8. pranchas
const DATA = '15/12/2026';
const titulo = (scaleNote: string): TitleBlock => ({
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
  scaleNote,
  free: 'Documento de exemplo, sem valor legal',
});

/** Prancha nova pelo modelo de prancha (como "Nova prancha do modelo"), com número, nome e carimbo preenchido. */
function prancha(number: string, name: string, scaleNote: string): Id {
  const id = newId('sht');
  const s: Sheet = {
    id,
    number,
    name,
    size: modelo.size,
    orientation: modelo.orientation,
    margin: modelo.margin,
    margins: modelo.margins,
    titleBlock: titulo(scaleNote),
    viewports: [],
    discipline: 'Arquitetura',
    viewLabel: { scalePosition: 'below', nameSizeMm: 4, scaleSizeMm: 3, numberSizeMm: 4, showNumber: false, showScale: true, rule: true },
    stamp: { templateId: STAMP_ID, anchor: 'bottom-right' },
    revisions: [{ tag: 'R00', date: DATA, description: 'Emissão inicial (exemplo)', by: 'Hestia' }],
  };
  exec({ type: 'addSheet', sheet: s }, `prancha ${number}`);
  return id;
}

/** Centro do desenho que o programa usa para cada fonte (a âncora da vista recebe esse centro). */
function centroDaFonte(view: SheetViewSource): { x: number; y: number } {
  if (view.kind === 'plan') {
    const b = levelBox(pj(), view.levelId)!;
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }
  if (view.kind === 'section') {
    const sv = pj().views.find((v) => v.id === view.sectionId)!;
    const b = sectionBox(computeSectionCached(pj(), sectionLineOf(pj(), sv)))!;
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }
  return { x: 0, y: 0 };
}

/** Caixa do conteúdo (m) de uma fonte de corte: para recortar a vista justa. */
function caixaDoCorte(sectionId: Id): { minX: number; minY: number; maxX: number; maxY: number } {
  const sv = pj().views.find((v) => v.id === sectionId)!;
  return sectionBox(computeSectionCached(pj(), sectionLineOf(pj(), sv)))!;
}

/**
 * Coloca uma vista: `mundo` é o retângulo do modelo (m) que deve aparecer; `papel` é o canto inferior esquerdo da caixa
 * (mm). A âncora faz o ponto `mundo.min` cair em `papel` + folga.
 */
function vista(sheetId: Id, view: SheetViewSource, scale: number, papel: { x: number; y: number }, mundo: { x0: number; y0: number; x1: number; y1: number }, title: string, folga = 6, extra: Partial<SheetViewport> = {}): Id {
  const k = 1000 / scale;
  const c = centroDaFonte(view);
  const size = { w: (mundo.x1 - mundo.x0) * k + 2 * folga, h: (mundo.y1 - mundo.y0) * k + 2 * folga };
  const anchor = { x: papel.x + folga + (c.x - mundo.x0) * k, y: papel.y + folga + (c.y - mundo.y0) * k };
  const id = newId('vpt');
  exec({ type: 'addViewport', sheetId, viewport: { id, view, at: papel, size, scale, title, anchor, frame: false, ...extra } }, `vista ${title}`);
  return id;
}

function texto(sheetId: Id, at: { x: number; y: number }, size: { w: number; h: number }, text: string, sizeMm: number, align: 'left' | 'center' | 'right' = 'left'): void {
  exec({ type: 'addViewport', sheetId, viewport: { id: newId('vpt'), view: { kind: 'freeText', text, sizeMm, align }, at, size, scale: 1, frame: false, label: { show: false } } }, 'texto livre');
}

function vista3d(sheetId: Id, at: { x: number; y: number }, size: { w: number; h: number }, title: string, cam: { az: number; el: number; dist: number; alvo: { x: number; y: number; z: number }; ortho?: boolean }, label = true): void {
  const rad = Math.PI / 180;
  exec({
    type: 'addViewport',
    sheetId,
    viewport: {
      id: newId('vpt'), at, size, scale: 100, title, frame: false,
      view: { kind: '3d', camera: { azimuth: cam.az * rad, elevation: cam.el * rad, distance: cam.dist, target: cam.alvo, ortho: cam.ortho ?? false } },
      label: label ? { showScale: false } : { show: false },
    },
  }, `3d ${title}`);
}

// caixa útil: x 10…759 (o carimbo ocupa 759…831), y 10…584
const X0 = 10;
const X1 = 755;
const Y0 = 10;
const Y1 = 584;

const pranchas: Array<{ id: Id; number: string; name: string }> = [];
const nova = (number: string, name: string, scaleNote: string): Id => {
  const id = prancha(number, name, scaleNote);
  pranchas.push({ id, number, name });
  return id;
};
// A-00 capa (a lista de desenhos é preenchida no fim, quando todas as pranchas existem)
const capa = nova('A-00', 'Capa e lista de desenhos', 'Sem escala');
vista3d(capa, { x: X0 + 25, y: 140 }, { w: 500, h: 440 }, 'Perspectiva da rua (sudoeste)', { az: 238, el: 20, dist: 44, alvo: { x: 10, y: 16, z: 3 } });
vista3d(capa, { x: 540, y: 330 }, { w: 215, h: 250 }, 'Perspectiva dos fundos (nordeste)', { az: 60, el: 18, dist: 48, alvo: { x: 10, y: 20, z: 2.5 } });

// A-01 implantação e locação 1:100 + corte CC (piscina e terreno) 1:50
const impl = nova('A-01', 'Implantação, corte CC e quadro de áreas', 'Indicadas');
vista(impl, { kind: 'plan', levelId: T, planId: PV_IMPL }, 100, { x: X0 + 25, y: Y0 + 25 }, { x0: -4.528, y0: -4.99, x1: 24.728, y1: 42.1 }, 'Implantação e locação');
corteNaPrancha(impl, 'V-AA', 75, { x: 350, y: 300 }, 'Corte CC — piscina e terreno', { t0: 3, t1: 18 }, { x0: -0.05, y0: -1.55, x1: 24.95, y1: 7.35 });
for (const lv of pj().levels) exec({ type: 'setSectionLevelExtent', sectionId: 'V-AA', levelId: lv.id, extent: { a: -0.2, b: 21.9 } }, 'nível V-AA');

// A-02 térreo, A-03 superior, A-04 cobertura (1:50), todas com a mesma janela do modelo (vistas alinhadas entre pranchas)
const CAIXA = { x0: -1.6, y0: 1.4, x1: 21.6, y1: 28.4 };
const CAIXA_TERREO = { x0: -1.075, y0: -1.85, x1: 21.675, y1: 31.65 };
const pt = nova('A-02', 'Planta baixa — térreo', '1:50');
vista(pt, { kind: 'plan', levelId: T }, 75, { x: X0 + 224, y: Y0 + 25 }, CAIXA_TERREO, 'Planta baixa — térreo', 6, { showSectionMarks: false });
const ps = nova('A-03', 'Planta baixa — pavimento superior', '1:50');
vista(ps, { kind: 'plan', levelId: S }, 50, { x: X0 + 160, y: Y0 + 14 }, { x0: -1.025, y0: 1.1, x1: 20.9, y1: 27.925 }, 'Planta baixa — pavimento superior', 6, { showSectionMarks: false });
const pc = nova('A-04', 'Planta de cobertura', '1:50');
vista(pc, { kind: 'plan', levelId: C }, 50, { x: X0 + 159, y: Y0 + 25 }, { x0: -0.825, y0: 2.6, x1: 20.9, y1: 27.725 }, 'Planta de cobertura', 6, { showSectionMarks: false });

// Linhas de nível de cortes e fachadas encurtadas na obra (ferramenta "extensão da linha de nível" da vista), para a
// vista poder ser recortada justa sem cortar a cabeça do nível.
function faixaDaObra(id: Id): { t0: number; t1: number; L: number } {
  const sv = pj().views.find((v) => v.id === id)!;
  const box = extensaoDaObra(pj())!;
  const L = Math.hypot(sv.b.x - sv.a.x, sv.b.y - sv.a.y);
  const d = { x: (sv.b.x - sv.a.x) / L, y: (sv.b.y - sv.a.y) / L };
  const ts = [[box.minX, box.minY], [box.maxX, box.minY], [box.maxX, box.maxY], [box.minX, box.maxY]].map(([x, y]) => (x! - sv.a.x) * d.x + (y! - sv.a.y) * d.y);
  return { t0: Math.max(0, Math.min(...ts)), t1: Math.min(L, Math.max(...ts)), L };
}
function encurtarNiveis(id: Id, t0: number, t1: number): void {
  for (const lv of pj().levels) exec({ type: 'setSectionLevelExtent', sectionId: id, levelId: lv.id, extent: { a: t0, b: t1 } }, `nível ${id}`);
}
/** Corte/fachada na prancha: janela de t0−1,5 m até t1 + 1 m + cabeça do nível; altura pela caixa do desenho. */
function corteNaPrancha(sheet: Id, id: Id, scale: number, at: { x: number; y: number }, nome: string, faixa?: { t0: number; t1: number }, janela?: { x0: number; y0: number; x1: number; y1: number }): void {
  const f = faixa ?? faixaDaObra(id);
  encurtarNiveis(id, f.t0 - 1, f.t1 + 1);
  const b = caixaDoCorte(id);
  console.log('corte', nome, 'caixa', b.minX.toFixed(2), b.maxX.toFixed(2), b.minY.toFixed(2), b.maxY.toFixed(2), 'faixa', f.t0.toFixed(2), f.t1.toFixed(2));
  vista(sheet, { kind: 'section', sectionId: id }, scale, at, janela ?? { x0: f.t0 - 1.2, y0: b.minY - 0.3, x1: f.t1 + 3.2, y1: b.maxY + 0.3 }, nome);
}

// A-05 cortes AA e BB (1:50); o AA é recortado na casa (o trecho da piscina está no corte CC)
const pcortes = nova('A-05', 'Cortes AA e BB', '1:50');
corteNaPrancha(pcortes, V_A, 50, { x: X0 + 20, y: 320 }, 'Corte AA — escada e pé-direito duplo', { t0: 0.6, t1: 25.2 }, { x0: -0.2, y0: -1.9, x1: 35.2, y1: 7.5 });
corteNaPrancha(pcortes, V_B, 50, { x: X0 + 25, y: Y0 + 110 }, 'Corte BB — transversal pelo estar', undefined, { x0: 1, y0: -0.9, x1: 26.45, y1: 7.5 });

// A-06 fachadas sul e norte, A-07 leste e oeste (1:50)
const pf1 = nova('A-06', 'Fachadas sul e norte', '1:50');
corteNaPrancha(pf1, fachada('south'), 50, { x: X0 + 25, y: 330 }, 'Fachada sul (rua)', undefined, { x0: -0.2, y0: -0.9, x1: 26.1, y1: 7.5 });
corteNaPrancha(pf1, fachada('north'), 50, { x: X0 + 25, y: Y0 + 30 }, 'Fachada norte (piscina)', undefined, { x0: 2.9, y0: -0.9, x1: 28.5, y1: 7.5 });
const pf2 = nova('A-07', 'Fachadas leste e oeste', '1:50');
corteNaPrancha(pf2, fachada('east'), 50, { x: X0 + 20, y: 320 }, 'Fachada leste');
corteNaPrancha(pf2, fachada('west'), 50, { x: X0 + 20, y: Y0 + 30 }, 'Fachada oeste');

// quadro de áreas na prancha da implantação, sob o corte CC
{
  const n = areaTableAllRows(pj(), 'pt').length;
  const h = (n + 1) * 4.6 + 20;
  exec({ type: 'addViewport', sheetId: impl, viewport: { id: newId('vpt'), view: { kind: 'areaTable' }, at: { x: 350, y: Y0 + 30 }, size: { w: 185, h }, scale: 100, title: 'Quadro de áreas', frame: false, label: { showScale: false } } }, 'quadro de áreas');
  const q = buildOpeningSchedule(pj(), 'pt');
  const hq = (q.rows.length + 3) * 4.6 + 12;
  exec({ type: 'addViewport', sheetId: impl, viewport: { id: newId('vpt'), view: { kind: 'scheduleTable', table: 'openings' }, at: { x: 545, y: Y0 + 30 }, size: { w: 210, h: hq }, scale: 100, title: 'Quadro de esquadrias', frame: false, label: { showScale: false } } }, 'quadro de esquadrias');
}
// A-08 perspectivas
const pq = nova('A-08', 'Perspectivas', 'Sem escala');
vista3d(pq, { x: X0 + 25, y: 340 }, { w: 355, h: 235 }, 'Vista aérea (sudeste)', { az: 300, el: 34, dist: 44, alvo: { x: 10, y: 18, z: 1 } });
vista3d(pq, { x: 385, y: 390 }, { w: 365, h: 185 }, 'Piscina e varanda gourmet (noroeste)', { az: 128, el: 14, dist: 32, alvo: { x: 11, y: 20, z: 2.5 } });

// lista de desenhos na capa (texto livre gerado da própria lista de pranchas)
{
  const linhas = pranchas.map((p) => `${p.number}   ${p.name}`).join('\n');
  texto(capa, { x: 540, y: 140 }, { w: 215, h: 170 }, `LISTA DE DESENHOS\n\n${linhas}`, 4);
  texto(capa, { x: X0 + 25, y: Y0 + 15 }, { w: 500, h: 110 }, 'CASA VITRINE\nResidência unifamiliar de alto padrão\n2 pavimentos · cerca de 467 m² de área útil · lote 20 × 40 m\nProjeto exemplo do Hestia', 8);
}
void X1;

// ================================================================== 9. saída
const p = pj();
const val = validateProject(p);
console.log('validação:', val.filter((v) => v.severity === 'error').length, 'erros,', val.filter((v) => v.severity !== 'error').length, 'avisos');
for (const v of val.slice(0, 20)) console.log('  ', v.severity, v.message);
writeFileSync(SAIDA, serializeProject(p));
console.log('modelo:', SAIDA);
const so = SO_PRANCHAS ? new Set(SO_PRANCHAS.split(',')) : null;
const listas = (p.sheets ?? []).filter((s) => !so || so.has(s.number)).map((s) => {
  const t0 = Date.now();
  const l = buildSheetDrawList(p, s.id, 'pt')!;
  console.log('prancha', s.number, `${Date.now() - t0} ms`);
  return l;
});
writeFileSync(PDF, exportSheetsPdf(listas.map(pdfSheetOf), p.name));
console.log('pdf:', PDF);
// quadro de esquadrias: o programa não põe a tabela de esquadrias na prancha; exporta o CSV do próprio quadro
{
  const q = buildOpeningSchedule(p, 'pt');
  writeFileSync(`${PASTA}/casa-vitrine-esquadrias.csv`, openingScheduleToCsv(q.rows, q.totals, unitsOf(p), 'pt'));
}
void resolveRooms;
if (falhas.length) {
  console.log(`FALHAS (${falhas.length}):`);
  for (const f of falhas) console.log('  ', f);
}
