import { boxOf, boxesOverlap, dist, dot, intersectSegments, len, sub, type Vec2 } from '@hestia/geom';
import { detailLineSegments, areaPlanOf, angularDimensionGeometry, dimensionGeometry, dimensionLeaderPath, dimensionStyleFor, dimensionText, dimensionFormatStyle, unitsOf, DIM_TEXT_MM, type DimensionGeometry, dimensionPoints, levelDimensions, levelTexts, planAnnotationsOf, planGraphicsOf, planViewById, resolveViewProfile, wallsOfPlan, type DetailLine, type DetailRegion, type Dimension, type DimensionRef, type ElementTag, type Id, type Project, type RevisionCloud, type RoomTag, type SpotAnnotation, type SymbolAnnotation, type TextNote } from '@hestia/model';
import { resolveAngularDimension } from '@hestia/engine';

/** Tolerância (m) para dizer que um ponto é a extremidade de uma parede. */
const END_TOL = 1e-4;

/** Raio (px de tela) da alça de afastamento da cota (o quadrado no meio da linha de cota). */
export const DIM_GRIP_PX = 9;
/** Raio (px de tela) da alça de texto da cota (o losango no texto). */
export const DIM_TEXT_GRIP_PX = 12;

/**
 * Referência a uma extremidade de parede do nível quando o ponto cai nela (a cota passa a acompanhar a parede).
 * Ponto no meio da face ou no vazio: sem referência, a cota fica livre.
 */
export function endRefAt(p: Project, levelId: Id, point: Vec2): DimensionRef | undefined {
  for (const w of wallsOfPlan(p, levelId)) {
    if (dist(w.a, point) <= END_TOL) return { wallId: w.id, end: 'a' };
    if (dist(w.b, point) <= END_TOL) return { wallId: w.id, end: 'b' };
  }
  return undefined;
}

/** Normal esquerda da direção a→b (unitária), ou null se a ou b coincidem. */
export function leftNormal(a: Vec2, b: Vec2): Vec2 | null {
  const d = sub(b, a);
  const l = len(d);
  if (l < 1e-9) return null;
  return { x: -d.y / l, y: d.x / l };
}

/** Distância com sinal do ponto `q` à reta a–b, medida no lado da normal esquerda de a→b. */
export const signedOffset = (a: Vec2, b: Vec2, q: Vec2): number => {
  const n = leftNormal(a, b);
  return n ? dot(sub(q, a), n) : 0;
};

/**
 * Texto que ACOMPANHA o afastamento da cota. Se o usuário puxou o texto (`textAt` presente), ele se desloca pelo mesmo
 * delta do afastamento (`offsetNovo - offsetAntigo`) ao longo da normal esquerda de a→b, a mesma de `dimensionGeometry`
 * (offset positivo leva a linha de cota para o lado da normal). Sem `textAt`, devolve `undefined`: o texto já segue a
 * linha. Delta zero devolve uma cópia do próprio `textAt`. Degenerada (a = b), a normal é (0, 1), como em `dimensionGeometry`.
 */
export function textAtAcompanhando(a: Vec2, b: Vec2, offsetAntigo: number, offsetNovo: number, textAt: Vec2 | undefined): Vec2 | undefined {
  if (!textAt) return undefined;
  const delta = offsetNovo - offsetAntigo;
  if (delta === 0) return { x: textAt.x, y: textAt.y };
  const n = leftNormal(a, b) ?? { x: 0, y: 1 };
  return { x: textAt.x + n.x * delta, y: textAt.y + n.y * delta };
}

/** Distância de `q` ao segmento p–r. */
export function distToSegment(q: Vec2, p: Vec2, r: Vec2): number {
  const d = sub(r, p);
  const l2 = dot(d, d);
  const t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(q, p), d) / l2)) : 0;
  return dist(q, { x: p.x + d.x * t, y: p.y + d.y * t });
}

/** Largura média de um caractere, em múltiplos do corpo da fonte (estimativa para o retângulo do texto). */
const TEXT_CHAR_EM = 0.6;

/**
 * Texto sob o cursor: o retângulo do texto, centrado na âncora e girado com ele, mais a tolerância de 6 px.
 * Corpo (m de modelo) = altura em mm de papel × escala ÷ 1000; largura = caracteres × 0,6 do corpo.
 */
export function textHit(t: TextNote, scale: number, at: Vec2, tol: number): boolean {
  const { w, h } = textBlockSize(t, scale);
  const hw = w / 2 + tol;
  const hh = h / 2 + tol;
  // Coordenadas do cursor no referencial do texto (girado por `rotation` graus, anti-horário, como na planta).
  const r = (t.rotation * Math.PI) / 180;
  const dx = at.x - t.at.x, dy = at.y - t.at.y;
  const u = dx * Math.cos(r) + dy * Math.sin(r);
  const v = -dx * Math.sin(r) + dy * Math.cos(r);
  return Math.abs(u) <= hw && Math.abs(v) <= hh;
}


/**
 * Geometria da cota com as MESMAS opções do desenho (render/plan/dimDraw.ts `baseLayout`): estilo da família da cota +
 * estilo global + campos da própria cota (altura do texto), folga/ultrapassagem das extensões, meia-marca, convenção de
 * leitura e texto centrado, na escala da vista. Não depende do render (tools não importa render). Limite: o deslocamento
 * automático do texto por anti-sobreposição (leader sem `textAt`) depende das outras cotas e só existe no layout do
 * render; o `textAt` manual coincide.
 */
export function dimHitGeometry(p: Project, d: Dimension, a: Vec2, b: Vec2, scale: number): DimensionGeometry {
  const st = dimensionStyleFor(p.settings, d);
  const th = d.textHeight ?? st.textHeight;
  return dimensionGeometry(a, b, d.offset, scale / 1000, th > 0 ? th : DIM_TEXT_MM, d.textAt, {
    extensionGapMm: st.extensionGap,
    extensionOvershootMm: st.extensionOvershoot,
    tickHalfMm: st.tickSize / 2,
    textGapMm: st.textGap,
    centered: st.textPlacement === 'centered',
    readConvention: st.readConvention,
  });
}

/** Distância mínima entre o texto puxado e a posição padrão para existir linha de chamada (a mesma do desenho). */
const CHAMADA_MIN = 0.002;

/**
 * Linha de chamada do valor de uma cota com o texto puxado (`textAt`): o caminho da origem (meio da linha de cota) até o
 * texto, com a MESMA regra do desenho (`dimensionLeaderPath`); o índice 1 é o cotovelo, onde fica a alça. `null` quando
 * não há chamada: cota angular, sem `textAt`, texto na posição padrão ou `leader: false`. Limite: a chamada automática de
 * valor que não cabe (sem `textAt`) só existe no layout do render.
 */
export function dimLeaderPath(p: Project, d: Dimension, a: Vec2, b: Vec2, scale: number): Vec2[] | null {
  if (d.angular || !d.textAt || d.leader === false) return null;
  const base = dimHitGeometry(p, { ...d, textAt: undefined }, a, b, scale);
  if (dist(d.textAt, base.textAt) <= CHAMADA_MIN) return null;
  const g = dimHitGeometry(p, d, a, b, scale);
  const st = dimensionStyleFor(p.settings, d);
  const textMm = (d.textHeight ?? st.textHeight) > 0 ? (d.textHeight ?? st.textHeight) : DIM_TEXT_MM;
  const texto = dimensionText(p, d, unitsOf(p), dimensionFormatStyle(st));
  const mPerMm = scale / 1000;
  const hw = (Math.max(1, texto.length) * textMm * 0.6 * mPerMm) / 2;
  return dimensionLeaderPath({ c: g.textAt, hw, rot: g.textRotation }, mid(g.line[0], g.line[1]), st, mPerMm, d.leaderElbow);
}

/**
 * Alça do cotovelo da linha de chamada da cota selecionada: o ponto de índice 1 do caminho (o cotovelo do usuário ou o
 * automático). Arrastá-la grava `leaderElbow`. Devolve o id da cota, ou null.
 */
export function dimElbowGripAt(p: Project, levelId: Id, sel: Id[], at: Vec2, mpp: number, planId?: Id): Id | null {
  if (sel.length !== 1) return null;
  const va = viewAnnotationsOf(p, levelId, planId);
  const d = va.dimensions.find((x) => x.id === sel[0]);
  if (!d || d.angular || d.locked) return null;
  const pts = dimensionPoints(p, d);
  const caminho = dimLeaderPath(p, d, pts.a, pts.b, va.scale);
  const cotovelo = caminho?.[1];
  return cotovelo && dist(at, cotovelo) <= DIM_TEXT_GRIP_PX * mpp ? d.id : null;
}

/** Anotações que a vista mostra, com a escala dela: as do nível (planta de piso) ou as da planta de área. */
export interface ViewAnnotations {
  /** Escala da vista (1:N), usada no tamanho de papel dos textos e das cotas. */
  scale: number;
  dimensions: Dimension[];
  texts: TextNote[];
  detailLines: DetailLine[];
  detailRegions: DetailRegion[];
  tags: ElementTag[];
  spots: SpotAnnotation[];
  revisionClouds: RevisionCloud[];
  symbols: SymbolAnnotation[];
}

/**
 * Anotações da vista: sem `planId`, as do nível (planta de piso padrão); com `planId`, só as da planta (de área em
 * `plan.annotations`, ou de disciplina em `PlanView.annotations`; ids únicos no projeto) — as do nível não vazam para
 * a planta. Uma planta sem anotações devolve listas vazias. A escala vem de `planGraphicsOf`: planta de disciplina
 * tem a sua; planta de área, a própria (`plan.scale`) ou a do nível.
 */
export function viewAnnotationsOf(p: Project, levelId: Id, planId?: Id): ViewAnnotations {
  const plan = planId ? areaPlanOf(p, planId) : undefined;
  if (plan) {
    // O perfil da vista decide o que aparece: categoria oculta não é alvo de seleção (nem de alça).
    const a = { ...planAnnotationsOf(plan) };
    const ly = resolveViewProfile(plan).layers;
    if (!ly.dimensions) a.dimensions = [];
    if (!ly.texts) a.texts = [];
    if (!ly.detail) { a.detailLines = []; a.detailRegions = []; }
    if (!ly.tags) a.tags = [];
    const scale = Number.isFinite(plan.scale) && plan.scale > 0 ? plan.scale : planGraphicsOf(p, levelId).scale;
    return { scale, ...a, spots: a.spots ?? [], revisionClouds: a.revisionClouds ?? [], symbols: a.symbols ?? [] };
  }
  const pv = planId ? planViewById(p, planId) : undefined;
  if (pv && pv.levelId === levelId) {
    // Planta de disciplina: dona das suas anotações (ausente = vazio) e das suas escalas; sem perfil de camadas (é de piso).
    const a = planAnnotationsOf(pv);
    return { scale: planGraphicsOf(p, levelId, pv.id).scale, ...a, spots: a.spots ?? [], revisionClouds: a.revisionClouds ?? [], symbols: a.symbols ?? [] };
  }
  const level = p.levels.find((l) => l.id === levelId);
  return {
    scale: planGraphicsOf(p, levelId).scale,
    dimensions: levelDimensions(p, levelId),
    texts: levelTexts(p, levelId),
    detailLines: level?.detailLines ?? [],
    detailRegions: level?.detailRegions ?? [],
    tags: level?.tags ?? [],
    spots: level?.spots ?? [],
    revisionClouds: level?.revisionClouds ?? [],
    symbols: level?.symbols ?? [],
  };
}

/** Detalhes desenhados por cima do modelo têm prioridade de seleção quando suas áreas se sobrepõem. */
export function detailItemAt(p: Project, levelId: Id, at: Vec2, mpp: number, planId?: Id): Id | null {
  const a = viewAnnotationsOf(p, levelId, planId);
  for (const region of [...a.detailRegions].reverse()) {
    let inside = false;
    for (let i = 0, j = region.boundary.length - 1; i < region.boundary.length; j = i++) {
      const q = region.boundary[i]!; const r = region.boundary[j]!;
      if ((q.y > at.y) !== (r.y > at.y) && at.x < ((r.x - q.x) * (at.y - q.y)) / (r.y - q.y) + q.x) inside = !inside;
    }
    if (inside) return region.id;
  }
  for (const line of [...a.detailLines].reverse()) if (detailLineSegments(line).some(([p, q]) => distToSegment(at, p, q) <= 6 * mpp)) return line.id;
  return null;
}

/**
 * Etiquetas, cotas de ponto, símbolos e nuvens ficam desenhados POR CIMA do modelo na planta: têm prioridade de clique
 * sobre paredes/portas/piso para que o usuário consiga selecionar, mover e apagar facilmente.
 */
export function overlayAnnotationAt(p: Project, levelId: Id, at: Vec2, mpp: number, planId?: Id): Id | null {
  const a = viewAnnotationsOf(p, levelId, planId);
  for (const tag of [...a.tags].reverse()) {
    if (Math.abs(at.x - tag.at.x) <= 28 * mpp && Math.abs(at.y - tag.at.y) <= 16 * mpp) return tag.id;
  }
  for (const sp of [...a.spots].reverse()) {
    if (dist(at, sp.target) <= 12 * mpp || dist(at, sp.at) <= 22 * mpp) return sp.id;
  }
  for (const sym of [...a.symbols].reverse()) {
    if (dist(at, sym.at) <= 20 * mpp) return sym.id;
  }
  for (const rc of [...a.revisionClouds].reverse()) {
    const pts = rc.points;
    for (let i = 0; i < pts.length; i++) {
      const next = pts[(i + 1) % pts.length]!;
      if ((i + 1 < pts.length || rc.closed) && distToSegment(at, pts[i]!, next) <= 10 * mpp) return rc.id;
    }
  }
  return null;
}

/** Cota, etiqueta, texto ou detalhe sob o cursor (tolerância de 6 px; o texto vale pelo retângulo, não só pela âncora). */
export function annotationAt(p: Project, levelId: Id, at: Vec2, mpp: number, planId?: Id): { id: Id; kind: 'dimension' | 'text' } | null {
  const a = viewAnnotationsOf(p, levelId, planId);
  for (const tag of a.tags) if (Math.abs(at.x - tag.at.x) <= 28 * mpp && Math.abs(at.y - tag.at.y) <= 16 * mpp) return { id: tag.id, kind: 'text' };
  for (const sp of a.spots) {
    if (dist(at, sp.target) <= 12 * mpp || dist(at, sp.at) <= 18 * mpp) return { id: sp.id, kind: 'text' };
  }
  for (const sym of a.symbols) {
    if (dist(at, sym.at) <= 18 * mpp) return { id: sym.id, kind: 'text' };
  }
  for (const rc of a.revisionClouds) {
    const pts = rc.points;
    for (let i = 0; i < pts.length; i++) {
      const next = pts[(i + 1) % pts.length]!;
      if ((i + 1 < pts.length || rc.closed) && distToSegment(at, pts[i]!, next) <= 10 * mpp) return { id: rc.id, kind: 'text' };
    }
  }
  for (const t of a.texts) {
    if (textHit(t, a.scale, at, 6 * mpp)) return { id: t.id, kind: 'text' };
    if (t.leader?.some((q, i) => i > 0 && distToSegment(at, t.leader![i - 1]!, q) <= 6 * mpp)) return { id: t.id, kind: 'text' };
  }
  for (const line of a.detailLines) if (detailLineSegments(line).some(([p, q]) => distToSegment(at, p, q) <= 6 * mpp)) return { id: line.id, kind: 'text' };
  for (const region of a.detailRegions) {
    let inside = false;
    for (let i = 0, j = region.boundary.length - 1; i < region.boundary.length; j = i++) {
      const q = region.boundary[i]!; const r = region.boundary[j]!;
      if ((q.y > at.y) !== (r.y > at.y) && at.x < ((r.x - q.x) * (at.y - q.y)) / (r.y - q.y) + q.x) inside = !inside;
    }
    if (inside) return { id: region.id, kind: 'text' };
  }
  for (const d of a.dimensions) {
    if (d.angular) {
      const g = angularDimensionGeometry(resolveAngularDimension(p, levelId, d));
      if (!g) continue;
      if (dist(at, g.textAt) <= 10 * mpp) return { id: d.id, kind: 'dimension' };
      for (const [s, e] of [...g.arc.slice(0, -1).map((q, i) => [q, g.arc[i + 1]!] as const), ...g.extensions]) if (distToSegment(at, s, e) <= 6 * mpp) return { id: d.id, kind: 'dimension' };
      continue;
    }
    const pts = dimensionPoints(p, d);
    const g = dimHitGeometry(p, d, pts.a, pts.b, a.scale);
    if (dist(at, g.textAt) <= 10 * mpp) return { id: d.id, kind: 'dimension' };
    if (d.textAt && distToSegment(at, mid(g.line[0], g.line[1]), d.textAt) <= 6 * mpp) return { id: d.id, kind: 'dimension' };
    for (const [s, e] of [g.line, ...g.extensions]) if (distToSegment(at, s, e) <= 6 * mpp) return { id: d.id, kind: 'dimension' };
  }
  return null;
}

/** Anotações da vista dentro da janela de seleção (esquerda→direita contém; direita→esquerda cruza). */
export function annotationIdsInBox(p: Project, levelId: Id, a: Vec2, b: Vec2, _mpp: number, planId?: Id): Id[] {
  const a0 = viewAnnotationsOf(p, levelId, planId);
  return annotationIdsInBoxOf(a0, a, b, {
    linear: (d) => { const pts = dimensionPoints(p, d); return dimHitGeometry(p, d, pts.a, pts.b, a0.scale); },
    angular: (d) => angularDimensionGeometry(resolveAngularDimension(p, levelId, d)),
  });
}

/** Como a geometria de cada cota é obtida: a planta resolve `refs` no projeto; o corte usa os pontos gravados. */
export interface DimensionBoxSource {
  linear(d: Dimension): DimensionGeometry;
  angular(d: Dimension): ReturnType<typeof angularDimensionGeometry>;
}

/**
 * Regra única de caixa (janela contém, cruzamento toca) sobre as anotações de qualquer vista: a planta passa as do nível
 * ou da planta de área; o corte passa as dele, em (t,z). Só muda de onde vem a geometria da cota.
 */
export function annotationIdsInBoxOf(a0: Pick<ViewAnnotations, 'scale' | 'dimensions' | 'texts' | 'detailLines' | 'detailRegions' | 'tags'> & { spots?: ViewAnnotations['spots']; revisionClouds?: ViewAnnotations['revisionClouds']; symbols?: ViewAnnotations['symbols'] }, a: Vec2, b: Vec2, src: DimensionBoxSource): Id[] {
  const box = boxOf([a, b]);
  const crossing = b.x < a.x;
  const dentro = (q: Vec2): boolean => q.x >= box.minX && q.x <= box.maxX && q.y >= box.minY && q.y <= box.maxY;
  const segmento = (s: Vec2, e: Vec2): boolean => {
    if (dentro(s) || dentro(e)) return true;
    if (!crossing || !boxesOverlap(boxOf([s, e]), box)) return false;
    const cantos = [
      { x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY },
      { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY },
    ];
    return cantos.some((c, i) => intersectSegments(s, e, c, cantos[(i + 1) % 4]!) !== null);
  };
  const ids: Id[] = [];
  for (const d of a0.dimensions) {
    if (d.angular) {
      const g = src.angular(d);
      if (!g) continue;
      const pontos = [...g.arc, g.textAt];
      if (pontos.every(dentro) || (crossing && boxesOverlap(boxOf(pontos), box))) ids.push(d.id);
      continue;
    }
    const g = src.linear(d);
    const pontos = [g.line[0], g.line[1], ...g.extensions.flat(), ...(d.textAt ? [d.textAt] : [])];
    if (pontos.every(dentro) || [g.line, ...g.extensions].some(([s, e]) => segmento(s!, e!))) ids.push(d.id);
  }
  for (const t of a0.texts) {
    const cantos = textBlockCorners(t, a0.scale);
    if (cantos.every(dentro) || (crossing && boxesOverlap(boxOf(cantos), box))) ids.push(t.id);
  }
  for (const l of a0.detailLines) if (dentro(l.a) && dentro(l.b) || segmento(l.a, l.b)) ids.push(l.id);
  for (const r of a0.detailRegions) {
    const cantos = r.boundary;
    const contida = cantos.length > 0 && cantos.every(dentro);
    const cruza = crossing && (boxesOverlap(boxOf(cantos), box) || cantos.some(dentro));
    if (contida || cruza) ids.push(r.id);
  }
  for (const t of a0.tags) if (dentro(t.at)) ids.push(t.id);
  for (const sp of a0.spots ?? []) if (dentro(sp.target) || dentro(sp.at)) ids.push(sp.id);
  for (const sy of a0.symbols ?? []) if (dentro(sy.at)) ids.push(sy.id);
  for (const rc of a0.revisionClouds ?? []) {
    const cantos = rc.points;
    const contida = cantos.length > 0 && cantos.every(dentro);
    const cruza = crossing && cantos.length > 0 && (boxesOverlap(boxOf(cantos), box) || cantos.some(dentro));
    if (contida || cruza) ids.push(rc.id);
  }
  return ids;
}

/** Alça da cota selecionada: o ponto médio da linha de cota. Arrastá-la muda o deslocamento. */
export function dimGripAt(p: Project, levelId: Id, sel: Id[], at: Vec2, mpp: number, planId?: Id): Id | null {
  if (sel.length !== 1) return null;
  const va = viewAnnotationsOf(p, levelId, planId);
  const d = va.dimensions.find((x) => x.id === sel[0]);
  if (!d || d.angular) return null;
  const pts = dimensionPoints(p, d);
  const g = dimHitGeometry(p, { ...d, textAt: undefined }, pts.a, pts.b, va.scale);
  return dist(at, mid(g.line[0], g.line[1])) <= DIM_GRIP_PX * mpp ? d.id : null;
}

/**
 * Corpo da cota JÁ selecionada (seleção única, linear e não travada): o texto (parte `text`) ou a linha de cota e as
 * extensões (parte `line`). Arrastar o corpo equivale a arrastar a alça da parte: texto move o texto, linha muda o
 * afastamento. Mesma tolerância do `annotationAt` (10 px no texto, 6 px nas linhas).
 */
export function dimBodyAt(p: Project, levelId: Id, sel: Id[], at: Vec2, mpp: number, planId?: Id): { id: Id; part: 'text' | 'line' } | null {
  if (sel.length !== 1) return null;
  const va = viewAnnotationsOf(p, levelId, planId);
  const d = va.dimensions.find((x) => x.id === sel[0]);
  if (!d || d.angular || d.locked) return null;
  const pts = dimensionPoints(p, d);
  const g = dimHitGeometry(p, d, pts.a, pts.b, va.scale);
  if (dist(at, g.textAt) <= 10 * mpp) return { id: d.id, part: 'text' };
  for (const [s, e] of [g.line, ...g.extensions]) if (distToSegment(at, s, e) <= 6 * mpp) return { id: d.id, part: 'line' };
  return null;
}

/** Alça do texto da cota, que pode ser deslocado sem alterar os pontos medidos nem o afastamento da linha. */
export function dimTextGripAt(p: Project, levelId: Id, sel: Id[], at: Vec2, mpp: number, planId?: Id): Id | null {
  if (sel.length !== 1) return null;
  const va = viewAnnotationsOf(p, levelId, planId);
  const d = va.dimensions.find((x) => x.id === sel[0]);
  if (!d) return null;
  if (d.angular) {
    const g = angularDimensionGeometry(resolveAngularDimension(p, levelId, d));
    return g && dist(at, g.textAt) <= DIM_TEXT_GRIP_PX * mpp ? d.id : null;
  }
  const pts = dimensionPoints(p, d);
  const g = dimHitGeometry(p, d, pts.a, pts.b, va.scale);
  return dist(at, g.textAt) <= DIM_TEXT_GRIP_PX * mpp ? d.id : null;
}

/**
 * Canto inferior esquerdo da caixa de seleção do texto, onde o render desenha o quadradinho. A conta acompanha
 * `textBlockModel`/`alcaDoTextoEm` do render (largura por `width`, quebra por `\\n`, entrelinha e folga da seleção).
 */
function textBlockSize(t: Pick<TextNote, 'text' | 'height' | 'width'>, scale: number): { w: number; h: number } {
  const fontMm = t.height > 0 ? t.height : 2.5;
  const paragrafos = t.text.split('\n');
  const linhas: string[] = [];
  if (t.width && t.width > 0) {
    const porLinha = Math.max(1, Math.floor(t.width / (fontMm * TEXT_CHAR_EM)));
    for (const paragrafo of paragrafos) {
      let atual = '';
      for (const palavra of paragrafo.split(' ')) {
        let resto = palavra;
        while (resto.length > porLinha) {
          if (atual) { linhas.push(atual); atual = ''; }
          linhas.push(resto.slice(0, porLinha));
          resto = resto.slice(porLinha);
        }
        const candidata = atual ? `${atual} ${resto}` : resto;
        if (candidata.length <= porLinha) atual = candidata;
        else { linhas.push(atual); atual = resto; }
      }
      linhas.push(atual);
    }
  } else linhas.push(...paragrafos);
  const w = (t.width && t.width > 0 ? t.width : Math.max(1, ...linhas.map((l) => l.length)) * fontMm * TEXT_CHAR_EM) * scale / 1000;
  const h = Math.max(1, linhas.length) * fontMm * 1.25 * scale / 1000;
  return { w, h };
}

export function textHandleAt(t: Pick<TextNote, 'at' | 'text' | 'height' | 'width' | 'rotation'>, scale: number): Vec2 {
  const { w, h } = textBlockSize(t, scale);
  const folga = 1.15 * scale / 1000;
  const hw = w / 2 + folga;
  const hh = h / 2 + folga;
  const r = (t.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: t.at.x + -hw * c - -hh * s, y: t.at.y + -hw * s + -hh * c };
}

/** Os quatro cantos do bloco do texto (sem a folga), no mundo, para a seleção por janela. */
function textBlockCorners(t: Pick<TextNote, 'at' | 'text' | 'height' | 'width' | 'rotation'>, scale: number): Vec2[] {
  const { w, h } = textBlockSize(t, scale);
  const hw = w / 2;
  const hh = h / 2;
  const r = (t.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({
    x: t.at.x + x! * c - y! * s,
    y: t.at.y + x! * s + y! * c,
  }));
}

/**
 * Alça do texto selecionado: o quadradinho no canto inferior esquerdo, fora do texto (o mesmo ponto desenhado pelo
 * render). Arrastá-la move o texto (a posição só é gravada ao soltar). Devolve o id do texto, ou null.
 */
export function textGripAt(p: Project, levelId: Id, sel: Id[], at: Vec2, mpp: number, planId?: Id): Id | null {
  if (sel.length !== 1) return null;
  const a = viewAnnotationsOf(p, levelId, planId);
  const t = a.texts.find((x) => x.id === sel[0]);
  if (!t) return null;
  // O quadradinho fica no canto inferior esquerdo; a âncora também vale (é o centro do texto e o alvo natural do clique).
  return dist(at, textHandleAt(t, a.scale)) <= 8 * mpp || dist(at, t.at) <= 6 * mpp ? t.id : null;
}

/** Alça da etiqueta de elemento selecionada (`ElementTag`): arrastá-la move `tag.at`. */
export function elementTagGripAt(p: Project, levelId: Id, sel: Id[], at: Vec2, mpp: number, planId?: Id): Id | null {
  if (sel.length !== 1) return null;
  const a = viewAnnotationsOf(p, levelId, planId);
  const tag = a.tags.find((x) => x.id === sel[0]);
  if (!tag) return null;
  return dist(at, tag.at) <= 18 * mpp ? tag.id : null;
}

/** Alça de cota de ponto (`SpotAnnotation`): arrastá-la move `spot.textAt`. */
export function spotGripAt(p: Project, levelId: Id, sel: Id[], at: Vec2, mpp: number, planId?: Id): Id | null {
  if (sel.length !== 1) return null;
  const a = viewAnnotationsOf(p, levelId, planId);
  const sp = a.spots.find((x) => x.id === sel[0]);
  if (!sp) return null;
  return dist(at, sp.at) <= 18 * mpp || dist(at, sp.target) <= 12 * mpp ? sp.id : null;
}

/** Alça de símbolo (`SymbolAnnotation`): arrastá-la move `symbol.at`. */
export function symbolGripAt(p: Project, levelId: Id, sel: Id[], at: Vec2, mpp: number, planId?: Id): Id | null {
  if (sel.length !== 1) return null;
  const a = viewAnnotationsOf(p, levelId, planId);
  const sym = a.symbols.find((x) => x.id === sel[0]);
  if (!sym) return null;
  return dist(at, sym.at) <= 18 * mpp ? sym.id : null;
}

/** Ponto médio de um segmento. */
export const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Meia-largura/altura (m) aproximada da etiqueta de ambiente na escala da vista (nome + linha de informação). */
function roomTagHalf(scale: number): { hw: number; hh: number } {
  return { hw: (12 * 2.5 * TEXT_CHAR_EM * scale) / 2000, hh: (2 * 3.2 * scale) / 2000 };
}

/** Etiquetas de ambiente (RoomTag) visíveis da planta de área. */
const visibleRoomTags = (p: Project, planId: Id | undefined): { tags: RoomTag[]; scale: number } => {
  const plan = planId ? areaPlanOf(p, planId) : undefined;
  return plan ? { tags: plan.tags.filter((t) => t.visible), scale: plan.scale > 0 ? plan.scale : 50 } : { tags: [], scale: 50 };
};

/** Etiqueta de ambiente da planta de área sob o cursor (a caixa do texto mais 6 px). Planta de piso: sempre null. */
export function roomTagAt(p: Project, at: Vec2, mpp: number, planId?: Id): Id | null {
  const { tags, scale } = visibleRoomTags(p, planId);
  const { hw, hh } = roomTagHalf(scale);
  for (const t of [...tags].reverse()) {
    if (Math.abs(at.x - t.at.x) <= hw + 6 * mpp && Math.abs(at.y - t.at.y) <= hh + 6 * mpp) return t.id;
  }
  return null;
}

/** Etiquetas de ambiente da planta de área dentro da janela (esq→dir contém; dir→esq cruza). */
export function roomTagIdsInBox(p: Project, a: Vec2, b: Vec2, planId?: Id): Id[] {
  const { tags, scale } = visibleRoomTags(p, planId);
  const { hw, hh } = roomTagHalf(scale);
  const box = boxOf([a, b]);
  const crossing = b.x < a.x;
  return tags.filter((t) => {
    const bx = { minX: t.at.x - hw, maxX: t.at.x + hw, minY: t.at.y - hh, maxY: t.at.y + hh };
    if (crossing) return bx.minX <= box.maxX && bx.maxX >= box.minX && bx.minY <= box.maxY && bx.maxY >= box.minY;
    return bx.minX >= box.minX && bx.maxX <= box.maxX && bx.minY >= box.minY && bx.maxY <= box.maxY;
  }).map((t) => t.id);
}

/** Retângulo (anel) da etiqueta, para o realce de hover/seleção. */
export function roomTagRing(p: Project, id: Id, planId?: Id, at?: Vec2): Vec2[] | null {
  const { tags, scale } = visibleRoomTags(p, planId);
  const t = tags.find((x) => x.id === id);
  if (!t) return null;
  const c = at ?? t.at;
  const { hw, hh } = roomTagHalf(scale);
  return [{ x: c.x - hw, y: c.y - hh }, { x: c.x + hw, y: c.y - hh }, { x: c.x + hw, y: c.y + hh }, { x: c.x - hw, y: c.y + hh }];
}
