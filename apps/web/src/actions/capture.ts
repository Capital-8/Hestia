/**
 * Captura PNG do host (D5, docs/ia/PLANO.md §5.2): planta, corte e 3D, sempre por um caminho determinístico.
 *
 * - Planta: o MESMO quadro do `ViewportCanvas` (PlanFrame + `planFrameUpdateOf` + `drawPlanOnCanvas`), desenhado num
 *   canvas 2D fora da tela. O nível, o tema, o tamanho e o enquadramento são explícitos.
 * - Corte: `computeSection` do motor + o MESMO `SectionFrame` que o `SectionCanvas` usa, no caminho CPU.
 * - 3D: a cena e a câmera VIVAS que o `ViewportCanvas` registra, desenhadas num `WebGLRenderer` descartável (a mesma
 *   ideia de `miniatura.ts`), sem trocar a aba do usuário.
 * - Prancha: a MESMA lista de desenho do PDF/DXF (`buildSheetDrawList`, em mm de papel) rasterizada num canvas 2D. O
 *   desenho de cada vista (planta, área, corte, tabela e 3D vetorial), a moldura, as legendas e o carimbo saem do
 *   `@hestia/render` só a partir do projeto: nada depende da tela montada.
 *
 * A renderização em si (geometria, hachura, espessuras) é a do `@hestia/render`/`@hestia/engine`; aqui só se emenda a
 * lista de desenho ao canvas e se codifica o PNG. Sem React e sem dependência nova.
 */

import { conferirEnquadramento } from './capturaEnquadramento.ts';
import {
  ActionError, normalizeCapture,
  type CaptureBBox, type CaptureCamera, type CaptureKind, type CapturePort,
  type CaptureRequest, type CaptureResult, type NormalizedCapture,
} from '@hestia/action-api';
import { ALTURA_LETRA_EM, DEFAULT_DISCIPLINE, hiddenElementIdsOf, planHiddenOf, sectionAnnotationsOf, sectionLineOf, sheetOf, type Id, type Project, type SectionAnnotations, type Sheet } from '@hestia/model';
import {
  LIGHT, PlanFrame, SectionFrame, apresentacoesDaDisciplinaNoDesenho, buildSheetDrawList,
  drawPlanCpu, extensaoDoModelo, fitBox, planFrameUpdateOf, sectionBox, worldToScreen,
  type CaixaPlano, type LabelOp, type PlanDrawList, type SheetDrawList, type SheetGroup,
  type SheetImage, type Viewport,
} from '@hestia/render';
import { computeSection } from '@hestia/engine';
import * as THREE from 'three';
import { capturarMovel } from './criador/capturaMovel.ts';

/** Canvas mínimo que a captura usa (o `HTMLCanvasElement` do DOM satisfaz). */
export interface CaptureCanvas {
  width: number;
  height: number;
  getContext(tipo: '2d', opcoes?: { willReadFrequently?: boolean }): CanvasRenderingContext2D | null;
  toDataURL(tipo?: string): string;
}

/** Cena/câmera vivas da vista 3D (o `ViewportCanvas` registra em `vista3dAoVivo`). */
export interface LiveScene3D {
  scene: THREE.Object3D;
  camera: THREE.Camera;
}

/** Portas do host para a captura. Sem `scene3d`, a captura 3D devolve erro explícito. */
export interface CaptureDeps {
  /** Projeto do host (cópia de leitura). */
  read(): Project;
  /** Versão do projeto, só para a chave do quadro. */
  version?(): number;
  /** Prepara/monta a cena 3D antes de ler (opcional; ver `prepararCena3D`). */
  prepare3d?(): boolean;
  /** Cena 3D viva, ou null quando a vista 3D nunca montou. */
  scene3d?(): LiveScene3D | null;
  /** Canvas fora da tela; nos testes pode ser injetado. */
  createCanvas?(): CaptureCanvas;
}

const KINDS: readonly CaptureKind[] = ['plan', '3d', 'section', 'sheet', 'movel'];
const THEME = LIGHT;
const MARGEM_PX = 40;

function canvasPadrao(): CaptureCanvas {
  if (typeof document === 'undefined') {
    throw new ActionError('internal', 'captura exige um canvas (DOM indisponível)');
  }
  return document.createElement('canvas');
}

function pngBase64(canvas: CaptureCanvas): string {
  const url = canvas.toDataURL('image/png');
  const corte = url.indexOf(',');
  if (!url.startsWith('data:image/png') || corte < 0) {
    throw new ActionError('internal', 'o canvas não devolveu um PNG');
  }
  return url.slice(corte + 1);
}

/** Fundo neutro quando a cena 3D não tem um (o PNG aceita transparência, mas o recorte ficaria ilegível). */
const FUNDO_3D = '#dfe7ee';

/** Rótulos já resolvidos para o zoom (mesmas posições da camada HTML da tela), desenhados no canvas. */
function desenharRotulos(
  ctx: CanvasRenderingContext2D,
  labels: readonly LabelOp[],
  v: Viewport,
): void {
  ctx.save();
  for (const label of labels) {
    if (!label.text) continue;
    const p = worldToScreen(v, label.at);
    const fontPx = label.fontPx ?? 12;
    const estilo = `${label.italic ? 'italic ' : ''}${label.bold ? 'bold ' : ''}${fontPx}px ${label.fontFamily ?? 'sans-serif'}`;
    ctx.font = estilo;
    ctx.fillStyle = label.color ?? THEME.ink;
    ctx.textAlign = label.center || label.align === 'center' ? 'center' : label.align === 'right' ? 'right' : 'left';
    ctx.save();
    ctx.translate(p.x + (label.dx ?? 0), p.y + (label.dy ?? 0));
    // Papel e tela giram no mesmo sentido visual: `rotation` é anti-horário no modelo (y para cima), e o canvas gira
    // positivo no sentido horário (y para baixo), então o sinal é o oposto — igual ao CSS da tela e à prancha.
    if (label.rotation) ctx.rotate((-label.rotation * Math.PI) / 180);
    // Mesma altura de letra da prancha/PDF: a linha de base desce meia altura da maiúscula.
    ctx.textBaseline = label.centroVertical === true ? 'alphabetic' : 'middle';
    ctx.fillText(label.text, 0, label.centroVertical === true ? (fontPx * ALTURA_LETRA_EM) / 2 : 0);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Contexto 2D da captura sempre em leitura na CPU (`willReadFrequently`): o canvas fora da tela é desenhado e lido no
 * mesmo quadro, e um canvas 2D acelerado pela GPU pode devolver o PNG vazio/transparente na leitura imediata.
 */
function contexto2d(canvas: CaptureCanvas): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new ActionError('internal', 'canvas 2D indisponível para a captura');
  return ctx;
}

function desenharLista(canvas: CaptureCanvas, dl: PlanDrawList, v: Viewport): string {
  canvas.width = v.width;
  canvas.height = v.height;
  const ctx = contexto2d(canvas);
  // Canvas reaproveitado (ou dublê de teste) pode vir com transformação/traço sujos: a captura sempre parte do zero.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  drawPlanCpu(ctx, dl, v, 1);
  desenharRotulos(ctx, dl.labels, v);
  return pngBase64(canvas);
}

function viewportDe(width: number, height: number): Viewport { return { cx: 5, cy: 3.5, zoom: 60, width, height }; }

type Caixa = { minX: number; minY: number; maxX: number; maxY: number };
function viewportComCaixa(caixa: Caixa | null, width: number, height: number): Viewport {
  const v = viewportDe(width, height);
  return caixa ? fitBox(v, caixa, MARGEM_PX) : v;
}

/** Converte o `bbox` do contrato (cantos) para a caixa plana do desenho (min/max por eixo). */
function caixaDoBBox(bbox: CaptureBBox): CaixaPlano { return { minX: bbox.min.x, minY: bbox.min.y, maxX: bbox.max.x, maxY: bbox.max.y }; }

/** Enquadramento da planta: o `bbox` pedido manda; sem ele, a extensão do nível (comportamento de sempre). */
export function viewportDaPlanta(
  p: Project,
  levelId: Id,
  bbox: CaptureBBox | undefined,
  width: number,
  height: number,
): Viewport {
  return viewportComCaixa(bbox ? caixaDoBBox(bbox) : extensaoDoModelo(p, levelId), width, height);
}

function capturarPlanta(deps: CaptureDeps, n: NormalizedCapture): CaptureResult {
  const p = deps.read();
  const levelId = n.levelId as Id;
  if (!p.levels.some((l) => l.id === levelId)) {
    throw new ActionError('not_found', `nível inexistente: "${levelId}"`, { levelId });
  }
  const v = viewportDaPlanta(p, levelId, n.bbox, n.width, n.height);
  const frame = new PlanFrame({ setSlot: () => undefined, setBackground: () => undefined });
  const hidden = hiddenElementIdsOf(p, planHiddenOf(p, levelId));
  const update = planFrameUpdateOf({
    project: p,
    version: deps.version?.() ?? 0,
    levelId,
    v,
    theme: THEME,
    dark: false,
    gpu: false,
    showGrid: false,
    showUnderlay: false,
    underlayLevel: null,
    showRoofProjection: true,
    thinLines: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    hidden: new Set<Id>(hidden),
    revealed: new Set<Id>(),
    resolve: (id) => ({ levelId: id, walls: {}, clusters: [] }),
    lang: 'pt',
  });
  frame.update(update);
  const base64 = desenharLista((deps.createCanvas ?? canvasPadrao)(), frame.drawList(THEME), v);
  return { kind: 'plan', mime: 'image/png', base64, width: n.width, height: n.height };
}

/** Ids de todas as anotações de uma vista de corte/elevação (a categoria `annotation` os alcança no Hide in View). */
function idsDasAnotacoesDaSecao(a: SectionAnnotations): Id[] {
  return [
    ...a.dimensions,
    ...a.texts,
    ...a.detailLines,
    ...a.detailRegions,
    ...a.tags,
    ...(a.spots ?? []),
    ...(a.revisionClouds ?? []),
    ...(a.symbols ?? []),
  ].map((x) => x.id);
}

/** Anotações da vista sem as ocultas (Hide in View por elemento ou pela categoria `annotation`), como na tela. */
function semAnotacoesOcultasDaSecao(a: SectionAnnotations, hidden: ReadonlySet<Id>): SectionAnnotations {
  if (hidden.size === 0) return a;
  const keep = <T extends { id: Id }>(xs: T[] | undefined): T[] => (xs ?? []).filter((x) => !hidden.has(x.id));
  return {
    dimensions: keep(a.dimensions),
    texts: keep(a.texts),
    detailLines: keep(a.detailLines),
    detailRegions: keep(a.detailRegions),
    tags: keep(a.tags),
    ...(a.spots ? { spots: keep(a.spots) } : {}),
    ...(a.revisionClouds ? { revisionClouds: keep(a.revisionClouds) } : {}),
    ...(a.symbols ? { symbols: keep(a.symbols) } : {}),
  };
}

function capturarCorte(deps: CaptureDeps, n: NormalizedCapture): CaptureResult {
  const p = deps.read();
  const sectionId = n.sectionId as Id;
  const view = p.views.find((x) => x.id === sectionId);
  if (!view) throw new ActionError('not_found', `corte/elevação inexistente: "${sectionId}"`, { sectionId });
  const section = computeSection(p, sectionLineOf(p, view));
  const v = viewportComCaixa(sectionBox(section), n.width, n.height);
  const frame = new SectionFrame();
  const annotations = sectionAnnotationsOf(view);
  const hiddenIds = hiddenElementIdsOf(p, view.hidden);
  if (view.hidden?.categories?.includes('annotation')) hiddenIds.push(...idsDasAnotacoesDaSecao(annotations));
  const hidden = new Set<Id>(hiddenIds);
  const dl = frame.drawList(
    {
      project: p,
      version: deps.version?.() ?? 0,
      sectionId,
      section,
      theme: THEME,
      dark: false,
      showGrid: false,
      hidden,
      annotations: semAnotacoesOcultasDaSecao(annotations, hidden),
      levelExtents: view.levelExtents,
      levelHeads: view.levelHeads,
      apresentacoes: apresentacoesDaDisciplinaNoDesenho(p, view.discipline ?? DEFAULT_DISCIPLINE),
      thinLines: false,
    },
    v,
    false,
  );
  const base64 = desenharLista((deps.createCanvas ?? canvasPadrao)(), dl, v);
  return { kind: 'section', mime: 'image/png', base64, width: n.width, height: n.height };
}

/**
 * Câmera da captura 3D: clona a viva (preserva tipo, planos de recorte e eixo para cima) e, quando o contrato traz uma
 * câmera explícita, aplica posição/alvo/up/fov antes de desenhar. O `aspect` acompanha o tamanho pedido. A câmera viva
 * não é tocada.
 */
export function cameraDaCaptura(
  base: THREE.Camera,
  camera: CaptureCamera | undefined,
  width: number,
  height: number,
): THREE.Camera {
  const cam = base.clone();
  if (camera) {
    cam.position.set(camera.eye.x, camera.eye.y, camera.eye.z);
    if (camera.up) cam.up.set(camera.up.x, camera.up.y, camera.up.z);
    cam.lookAt(camera.target.x, camera.target.y, camera.target.z);
    if (camera.fov !== undefined && cam instanceof THREE.PerspectiveCamera) cam.fov = camera.fov;
    cam.updateMatrixWorld();
  }
  if (cam instanceof THREE.PerspectiveCamera) {
    cam.aspect = width / height;
    cam.updateProjectionMatrix();
  }
  return cam;
}

/**
 * Oculta da cena os aparatos de edição que não fazem parte do desenho capturado: eixos da origem, gizmo do componente,
 * prévias/fantasmas, realces e demais camadas marcadas para não sair na captura. Devolve a restauração das visibilidades.
 */
export function ocultarAjudasDaCaptura3D(raiz: THREE.Object3D): () => void {
  const alterados: Array<{ obj: THREE.Object3D; visivel: boolean }> = [];
  raiz.traverse((o) => {
    const u = o.userData as Record<string, unknown>;
    const ajuda = u.eixosOrigem === true || u.eixoOrigem !== undefined || u.gizmoComponente === true || u.ghost === true || u.naoCapturar === true;
    if (!ajuda || !o.visible) return;
    alterados.push({ obj: o, visivel: o.visible });
    o.visible = false;
  });
  return () => {
    for (const { obj, visivel } of alterados) obj.visible = visivel;
  };
}

function capturar3d(deps: CaptureDeps, n: NormalizedCapture): CaptureResult {
  // Sem preparo (primeira montagem) a cena pode existir vazia; o host decide se tenta de novo.
  deps.prepare3d?.();
  const viva = deps.scene3d?.();
  if (!viva) {
    throw new ActionError('internal', 'captura 3D exige a vista 3D montada (cena/câmera vivas)');
  }
  if (!(viva.scene instanceof THREE.Scene)) {
    throw new ActionError('internal', 'a cena 3D viva não é uma cena Three.js');
  }
  conferirEnquadramento(deps.read(), n.camera ? cameraDaCaptura(viva.camera, n.camera, n.width, n.height) : null);
  const canvas = (deps.createCanvas ?? canvasPadrao)();
  const renderizador = new THREE.WebGLRenderer({
    canvas: canvas as unknown as HTMLCanvasElement,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  const fundoAnterior = viva.scene.background;
  const restaurarAjudas = ocultarAjudasDaCaptura3D(viva.scene);
  try {
    renderizador.setPixelRatio(1);
    renderizador.setSize(n.width, n.height, false);
    const camera = cameraDaCaptura(viva.camera, n.camera, n.width, n.height);
    if (!viva.scene.background) viva.scene.background = new THREE.Color(FUNDO_3D);
    renderizador.render(viva.scene, camera);
    const base64 = pngBase64(canvas);
    return { kind: '3d', mime: 'image/png', base64, width: n.width, height: n.height };
  } catch (e) {
    if (e instanceof ActionError) throw e;
    throw new ActionError('internal', `falha ao renderizar o 3D: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    restaurarAjudas();
    viva.scene.background = fundoAnterior;
    try {
      renderizador.dispose();
      renderizador.forceContextLoss();
    } catch {
      // Contexto descartado junto com o canvas.
    }
  }
}

/**
 * Posição da folha (mm, origem no canto inferior esquerdo, y para cima) no canvas (px, y para baixo): escala e bordas.
 * A margem externa é 2% do lado menor, no mínimo 8 px, para a moldura não encostar na borda do PNG. Ela é independente
 * da margem da própria prancha (já desenhada na lista).
 */
export interface SheetPlacement {
  readonly scale: number;
  readonly left: number;
  /** Distância do canto inferior da folha ao canto inferior do canvas, em px. */
  readonly bottom: number;
}

export function sheetPlacement(widthMm: number, heightMm: number, width: number, height: number): SheetPlacement {
  if (!(widthMm > 0) || !(heightMm > 0)) {
    throw new ActionError('internal', 'a prancha não tem dimensões de papel válidas');
  }
  const pad = Math.max(8, Math.round(Math.min(width, height) * 0.02));
  const scale = Math.min((width - pad * 2) / widthMm, (height - pad * 2) / heightMm);
  return { scale, left: (width - widthMm * scale) / 2, bottom: (height + heightMm * scale) / 2 };
}

const papelX = (p: SheetPlacement, mm: number): number => p.left + mm * p.scale;
const papelY = (p: SheetPlacement, mm: number): number => p.bottom - mm * p.scale;

const imagens = new Map<string, HTMLImageElement>(); const IMAGENS_MAX = 64;

/** Imagem da prancha (logotipo, imagem livre): desenha se já carregou; a primeira vez só dispara o carregamento. */
function desenharImagem(ctx: CanvasRenderingContext2D, im: SheetImage, p: SheetPlacement): void {
  let el = imagens.get(im.src);
  if (!el && typeof Image !== 'undefined') {
    el = new Image();
    el.src = im.src;
    if (imagens.size >= IMAGENS_MAX) imagens.delete(imagens.keys().next().value!); imagens.set(im.src, el);
  }
  if (!el || !el.complete || el.naturalWidth === 0) return;
  ctx.drawImage(el, papelX(p, im.at.x), papelY(p, im.at.y + im.h), im.w * p.scale, im.h * p.scale);
}

/** Um grupo da prancha: recorte da vista (quando há), preenchimentos, traços e textos — na ordem do PDF. */
function desenharGrupo(ctx: CanvasRenderingContext2D, g: SheetGroup, p: SheetPlacement): void {
  ctx.save();
  if (g.clip) {
    ctx.beginPath();
    ctx.rect(papelX(p, g.clip.x), papelY(p, g.clip.y + g.clip.h), g.clip.w * p.scale, g.clip.h * p.scale);
    ctx.clip();
  }
  const preenche = (f: SheetGroup['fills'][number]): void => {
    ctx.beginPath();
    for (const poly of f.polygons) {
      for (const ring of poly) {
        if (ring.length < 3) continue;
        const [first, ...rest] = ring;
        ctx.moveTo(papelX(p, first!.x), papelY(p, first!.y));
        for (const q of rest) ctx.lineTo(papelX(p, q.x), papelY(p, q.y));
        ctx.closePath();
      }
    }
    ctx.fillStyle = f.color;
    ctx.fill('evenodd');
  };
  const aposHachura = (f: SheetGroup['fills'][number]): boolean => (f.role ?? '').startsWith('armadura:');
  for (const f of g.fills) if (!aposHachura(f)) preenche(f);
  for (const im of g.images ?? []) desenharImagem(ctx, im, p);
  const traca = (s: SheetGroup['paths'][number]): void => {
    if (s.pts.length < 2) return;
    const [first, ...rest] = s.pts;
    ctx.beginPath();
    ctx.moveTo(papelX(p, first!.x), papelY(p, first!.y));
    for (const q of rest) ctx.lineTo(papelX(p, q.x), papelY(p, q.y));
    if (s.closed) ctx.closePath();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(0.5, s.widthMm * p.scale);
    ctx.setLineDash(s.dashMm ? [s.dashMm[0] * p.scale, s.dashMm[1] * p.scale] : []);
    ctx.stroke();
  };
  const hatches = g.paths.filter((s) => s.role === 'hatch');
  for (const s of hatches) traca(s);
  for (const f of g.fills) if (aposHachura(f)) preenche(f);
  for (const s of g.paths) if (s.role !== 'hatch') traca(s);
  ctx.setLineDash([]);
  for (const t of g.texts) {
    if (!t.text) continue;
    ctx.save();
    ctx.translate(papelX(p, t.at.x), papelY(p, t.at.y));
    if (t.rotation) ctx.rotate((-t.rotation * Math.PI) / 180);
    ctx.font = `${t.bold ? 'bold ' : ''}${t.sizeMm * p.scale}px Helvetica, Arial, sans-serif`;
    ctx.fillStyle = t.color;
    ctx.textAlign = t.center ? 'center' : 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(t.text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** Rasteriza a lista da prancha: fundo branco, folha centrada e grupos (vistas, depois moldura/legendas/carimbo). */
export function drawSheetDrawList(ctx: CanvasRenderingContext2D, list: SheetDrawList, width: number, height: number): void {
  ctx.save();
  // Estado inicial determinístico: a folha começa sem transformação, sem transparência e sem tracejado herdados.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const p = sheetPlacement(list.widthMm, list.heightMm, width, height);
  for (const g of list.groups) desenharGrupo(ctx, g, p);
  ctx.restore();
}

/** Vista 3D sem geometria (modelo vazio): o quadro e a legenda ficam, com o aviso no lugar do desenho. */
function comAviso3d(list: SheetDrawList, sheet: Sheet): SheetDrawList {
  const semDesenho = (i: number): boolean => {
    const v = sheet.viewports[i];
    const g = list.groups[i];
    return v !== undefined && g !== undefined && v.view.kind === '3d' && g.fills.length === 0 && g.paths.length === 0;
  };
  if (!list.groups.some((_, i) => semDesenho(i))) return list;
  return {
    ...list,
    groups: list.groups.map((g, i) => {
      const v = sheet.viewports[i];
      if (!semDesenho(i) || !v) return g;
      const aviso = { at: { x: v.at.x + v.size.w / 2, y: v.at.y + v.size.h / 2 }, text: '3D indisponível', sizeMm: 3, rotation: 0, center: true, color: '#7a828c' };
      return { ...g, texts: [...g.texts, aviso] };
    }),
  };
}

function capturarPrancha(deps: CaptureDeps, n: NormalizedCapture): CaptureResult {
  const p = deps.read();
  const sheetId = n.sheetId as Id;
  const sheet = sheetOf(p, sheetId);
  if (!sheet) throw new ActionError('not_found', `prancha inexistente: "${sheetId}"`, { sheetId });
  const lista = buildSheetDrawList(p, sheetId, 'pt');
  if (!lista) throw new ActionError('not_found', `prancha inexistente: "${sheetId}"`, { sheetId });
  const canvas = (deps.createCanvas ?? canvasPadrao)();
  canvas.width = n.width;
  canvas.height = n.height;
  const ctx = contexto2d(canvas);
  drawSheetDrawList(ctx, comAviso3d(lista, sheet), n.width, n.height);
  const base64 = pngBase64(canvas);
  return { kind: 'sheet', mime: 'image/png', base64, width: n.width, height: n.height };
}

function capturar(deps: CaptureDeps, request: CaptureRequest): CaptureResult | Promise<CaptureResult> { // `movel` é assíncrona
  if (!KINDS.includes(request.kind)) {
    throw new ActionError('invalid_params', `tipo de captura inválido: "${String(request.kind)}"`);
  }
  const n = normalizeCapture(request);
  if (n.kind === 'movel') return capturarMovel(deps.read(), n);
  if (n.kind === 'sheet') return capturarPrancha(deps, n);
  if (n.kind === 'plan') return capturarPlanta(deps, n);
  if (n.kind === 'section') return capturarCorte(deps, n);
  return capturar3d(deps, n);
}

/** Porta de captura do host. A promessa só rejeita com `ActionError` do contrato. */
export function createCapturePort(deps: CaptureDeps): CapturePort {
  return {
    async capture(request: CaptureRequest): Promise<CaptureResult> {
      try {
        return await capturar(deps, request);
      } catch (e) {
        throw e instanceof ActionError ? e : new ActionError('internal', `falha na captura: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  };
}
