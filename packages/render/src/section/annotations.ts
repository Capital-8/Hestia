import { cotaExibida, dimensionStyleOf, ESTILO_DETALHAMENTO, estiloDetalhamentoDaVista, formatQuantity, sectionGraphicsOf, tituloDetalhamento, unitsOf, type AreaPlanAnnotations, type Dimension, type DimensionStyle, type Id, type Project, type SectionAnnotations, type SectionView } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { ancoraDaChamadaArmadura } from '../armaduras/chamadas.ts';
import { planosDaSecaoView } from '../armaduras/plano.ts';
import type { CaixaVista, PlanoDeVista } from '../armaduras/tipos.ts';
import { janelaPadraoDaSecao } from './armaduras.ts';
import { t as translate, type Lang } from '../i18n.ts';
import { alcasDaCotaSelecionadaOps, noteOps, type NoteOps } from '../plan/notes.ts';
import { defaultPaint, type PlanPaint } from '../plan/style.ts';
import type { SectionInput } from './build.ts';

/**
 * Anotações da vista de corte/elevação (cotas, textos, linhas/regiões de detalhe e etiquetas).
 *
 * A geometria guardada nas anotações está no plano da vista: `x` é a distância `t` ao longo do corte e `y` é a cota `z`
 * (não são coordenadas `(x,y)` da planta). Por isso as anotações da seção NÃO podem cair no desenho da planta: elas só
 * entram aqui, a partir de `SectionInput.annotations`.
 *
 * Todas as medidas de papel (folga da cota, corpo do texto, marcas) usam a escala da vista quando informada em
 * `SectionAnnotationOptions.scale`; a vista de corte ainda não guarda escala própria, então o padrão continua `100`
 * (desenho estável, independente do zoom/pan). As unidades do valor continuam
 * vindo do projeto (por `noteOps`).
 */
export const SECTION_ANNOTATION_SCALE = 100;

/**
 * Chave de referência inexistente no projeto. As cotas angulares guardam `refA`/`refB` de paredes da planta; no corte
 * essas referências não têm sentido (o espaço é `(t,z)`) e não podem ser reencontradas. Trocar por esta chave mantém a
 * geometria angular já gravada, sem que `resolveAngularDimension` tente resolvê-la em planta.
 */
const SECTION_ANGULAR_REF = 'section:annotation';

/** Ops de um símbolo/corpo de detalhamento (preenchimentos, traços e rótulos). */
export interface OpsDetalhamentoSimbolo {
  fills: NoteOps['fills'];
  strokes: NoteOps['strokes'];
  labels: NoteOps['labels'];
}

const vazioSimbolo = (): OpsDetalhamentoSimbolo => ({ fills: [], strokes: [], labels: [] });
const corSimbolo = (cor: string | undefined): string => cor ?? ESTILO_DETALHAMENTO.cores.monocromatico;

/** Título de detalhamento: `NOME` sublinhado (1,6× o corpo) + `ESC 1:n` na escala informada. */
export function tituloDetalhamentoOps(a: {
  nome: string;
  escala: number;
  at: Vec2;
  cor?: string;
  align?: 'left' | 'center';
}): OpsDetalhamentoSimbolo {
  const out = vazioSimbolo();
  const titulo = tituloDetalhamento(a.nome, a.escala);
  if (!titulo.nome) return out;
  const escala = Number.isFinite(a.escala) && a.escala > 0 ? a.escala : 1;
  const mPerMm = escala / 1000;
  const fontMm = ESTILO_DETALHAMENTO.texto.tituloMm;
  const cor = corSimbolo(a.cor);
  const align = a.align ?? 'left';
  out.labels.push({
    at: { ...a.at },
    text: titulo.nome,
    align,
    underline: ESTILO_DETALHAMENTO.titulo.sublinhado,
    bold: true,
    color: cor,
    papel: { escala, fontMm, desvio: { mm: 0.15, uy: 1 } },
  });
  out.labels.push({
    at: { x: a.at.x, y: a.at.y - fontMm * 1.35 * mPerMm },
    text: titulo.escala,
    align,
    color: cor,
    papel: { escala, fontMm, desvio: { mm: 0.15, uy: 1 } },
  });
  return out;
}

/** Marca de corte no estilo de detalhamento: seta (triângulo) + letra. */
export function marcaCorteDetalhamentoOps(a: {
  letra: string;
  at: Vec2;
  escala: number;
  cor?: string;
  direcao?: 1 | -1;
  tamanhoMm?: number;
}): OpsDetalhamentoSimbolo {
  const out = vazioSimbolo();
  const escala = Number.isFinite(a.escala) && a.escala > 0 ? a.escala : 1;
  const mPerMm = escala / 1000;
  const cor = corSimbolo(a.cor);
  const tam = (a.tamanhoMm ?? 2.4) * mPerMm;
  const dir = a.direcao === -1 ? -1 : 1;
  const base = { x: a.at.x, y: a.at.y };
  const ponta = { x: base.x - dir * tam, y: base.y };
  const largura = tam * 0.28;
  const triangulo = [base, ponta, { x: base.x, y: base.y + largura }];
  out.strokes.push({
    pts: [...triangulo, triangulo[0]!],
    closed: false,
    widthPx: 1,
    papel: { mm: ESTILO_DETALHAMENTO.linhas.estriboMm, escala },
    color: cor,
    alpha: 1,
  });
  out.strokes.push({
    pts: [{ x: base.x + dir * tam * 2.2, y: base.y }, base],
    closed: false,
    widthPx: 1,
    papel: { mm: ESTILO_DETALHAMENTO.linhas.cotaEixoMm, escala },
    color: cor,
    alpha: 1,
  });
  out.labels.push({
    at: { x: base.x + dir * tam * 2.8, y: base.y + tam * 0.35 },
    text: a.letra,
    align: dir > 0 ? 'left' : 'right',
    bold: true,
    color: cor,
    papel: { escala, fontMm: ESTILO_DETALHAMENTO.texto.corpoMm },
  });
  return out;
}

/** Indicação de nível no estilo de detalhamento: triângulo + valor. */
export function indicacaoNivelDetalhamentoOps(a: {
  valor: string;
  at: Vec2;
  escala: number;
  cor?: string;
  lado?: 'topo' | 'base';
}): OpsDetalhamentoSimbolo {
  const out = vazioSimbolo();
  const escala = Number.isFinite(a.escala) && a.escala > 0 ? a.escala : 1;
  const mPerMm = escala / 1000;
  const cor = corSimbolo(a.cor);
  const h = 1.9 * mPerMm;
  const w = 1.5 * mPerMm;
  const sinal = a.lado === 'base' ? 1 : -1;
  const ponta = { x: a.at.x, y: a.at.y };
  const tri = [
    ponta,
    { x: ponta.x - w / 2, y: ponta.y - sinal * h },
    { x: ponta.x + w / 2, y: ponta.y - sinal * h },
  ];
  out.strokes.push({
    pts: [...tri, tri[0]!],
    closed: false,
    widthPx: 1,
    papel: { mm: ESTILO_DETALHAMENTO.linhas.estriboMm, escala },
    color: cor,
    alpha: 1,
  });
  out.labels.push({
    at: { x: ponta.x + w / 2 + 1.1 * mPerMm, y: ponta.y - sinal * h * 0.45 },
    text: a.valor,
    align: 'left',
    color: cor,
    papel: { escala, fontMm: ESTILO_DETALHAMENTO.texto.corpoMm },
  });
  return out;
}

/** Símbolo de ruptura (zigzag curto) para barras/elementos cortados fora do trecho. */
export function simboloRupturaOps(a: {
  at: Vec2;
  escala: number;
  cor?: string;
  direcao?: 'horizontal' | 'vertical';
  tamanhoMm?: number;
}): OpsDetalhamentoSimbolo {
  const out = vazioSimbolo();
  const escala = Number.isFinite(a.escala) && a.escala > 0 ? a.escala : 1;
  const mPerMm = escala / 1000;
  const cor = corSimbolo(a.cor);
  const t = (a.tamanhoMm ?? 3.2) * mPerMm;
  const vert = a.direcao === 'vertical';
  const pontos = 5;
  const pts: Vec2[] = [];
  for (let i = 0; i < pontos; i++) {
    const u = (i / (pontos - 1) - 0.5) * t;
    const v = (i === 0 || i === pontos - 1 ? 0 : (i % 2 === 0 ? -1 : 1) * t * 0.28);
    pts.push(vert ? { x: a.at.x + v, y: a.at.y + u } : { x: a.at.x + u, y: a.at.y + v });
  }
  out.strokes.push({
    pts,
    closed: false,
    widthPx: 1,
    papel: { mm: ESTILO_DETALHAMENTO.linhas.cotaEixoMm, escala },
    color: cor,
    alpha: 1,
  });
  return out;
}

const listOf = <T>(list: readonly T[] | undefined): readonly T[] => list ?? [];

/** A vista tem alguma anotação para desenhar? Sem nenhuma, o desenho do corte fica exatamente o de antes. */
export function hasSectionAnnotations(a: SectionAnnotations | undefined): boolean {
  if (!a) return false;
  return (
    listOf(a.dimensions).length > 0 ||
    listOf(a.texts).length > 0 ||
    listOf(a.detailLines).length > 0 ||
    listOf(a.detailRegions).length > 0 ||
    listOf(a.tags).length > 0 ||
    listOf(a.spots).length > 0 ||
    listOf(a.revisionClouds).length > 0 ||
    listOf(a.symbols).length > 0
  );
}

/**
 * Nível de referência da vista: o mais próximo da primeira cota (pela cota `z` do meio dela) ou, sem cotas, o primeiro
 * nível do projeto. Serve só para o `noteOps` (etiquetas e resolução angular); a geometria desenhada continua sendo a da
 * anotação, no plano `(t,z)`.
 */
function referenceLevel(p: Project, annotations: SectionAnnotations): Id | null {
  const levels = p.levels;
  if (levels.length === 0) return null;
  const first = listOf(annotations.dimensions)[0];
  if (!first) return levels[0]!.id;
  const z = (first.a.y + first.b.y) / 2;
  let best = levels[0]!;
  for (const level of levels) {
    if (Math.abs(level.elevation - z) < Math.abs(best.elevation - z)) best = level;
  }
  return best.id;
}

/**
 * Cotas da seção sem as referências de parede da planta (`refs`) e com as referências angulares neutralizadas. Sem isso,
 * `dimensionPoints`/`resolveAngularDimension` puxariam as pontas para paredes em `(x,y)` e a cota sairia fora do plano
 * `(t,z)`. O resto da cota (pontos, deslocamento, texto, estilo) é preservado.
 */
function sectionDimensions(list: readonly Dimension[] | undefined): Dimension[] {
  return listOf(list).map((d): Dimension => {
    if (!d.refs && !d.angular) return d;
    const { refs: _refs, ...rest } = d;
    void _refs;
    if (!d.angular) return rest;
    return { ...rest, angular: { ...d.angular, refA: SECTION_ANGULAR_REF, refB: SECTION_ANGULAR_REF } };
  });
}

/**
 * Ops de desenho das anotações da vista de corte/elevação, reaproveitando `noteOps` da planta. O par `(x,y)` das
 * anotações é interpretado como `(t,z)`: distância ao longo do corte e cota. Só usa `input.annotations` — nunca as
 * cotas/textos/etiquetas do nível — e devolve ops vazias quando não há anotação nenhuma.
 */
/** Opções do desenho das anotações do corte/elevação. */
export interface SectionAnnotationOptions {
  /** Escala de impressão (1:n) da vista; ausente usa `SECTION_ANNOTATION_SCALE`. */
  scale?: number;
  /** Estilo de cotas; ausente usa o do projeto (`dimensionStyleOf(settings)`). */
  style?: DimensionStyle;
  /** Aparência da categoria 'anotação' nos gráficos do corte (visibilidade, cor e pesos); ausente usa o padrão. */
  paint?: PlanPaint;
  /** Cota sob o cursor (ausente usa `input.highlight.hover`). */
  hoverId?: Id | null;
  /** Anotações selecionadas (ausente usa `input.highlight.selection`). */
  selectedIds?: readonly Id[];
  /** Cotas cujo texto não sai (campo de valor aberto no canvas ao vivo); linhas e marcas ficam. */
  textoOculto?: ReadonlySet<Id>;
  /** Visibilidade "Chamadas" da vista; ausente usa os gráficos da seção. */
  mostrarArmaduraChamadas?: boolean;
}

/** Planos da vista de corte/elevação para ancorar as chamadas de armadura (reaproveita a mesma convenção das barras). */
function planosParaChamadas(project: Project, view: SectionView | undefined, section: SectionInput['section'], janela: CaixaVista): PlanoDeVista[] {
  if (view) return planosDaSecaoView(project, view, { janela });
  const line = section.plano;
  if (!line) return [];
  const pseudo: SectionView = {
    id: '__secao_chamadas__',
    name: '',
    kind: 'section',
    a: { ...line.a },
    b: { ...line.b },
    depth: line.depth,
    ...(line.vertices && line.vertices.length > 0 ? { vertices: line.vertices.map((q) => ({ ...q })) } : {}),
  };
  return planosDaSecaoView(project, pseudo, { janela });
}

export function sectionAnnotationOps(input: SectionInput, opts: SectionAnnotationOptions = {}): NoteOps {
  const empty: NoteOps = { fills: [], strokes: [], labels: [] };
  const annotations = input.annotations;
  const armaduraAtiva = input.armaduras !== undefined && input.armaduras.modo !== 'off';
  const perfil = estiloDetalhamentoDaVista(input.view, { armadura: armaduraAtiva });
  const detalhamento = perfil.ativo;
  if (!hasSectionAnnotations(annotations) && !detalhamento) return empty;
  // A categoria 'Anotação' oculta nos gráficos da vista esconde cotas, textos, detalhes e etiquetas — a mesma regra da
  // planta (decisão 0019 §2). Antes a seção desenhava sempre, ignorando a visibilidade da vista.
  if (opts.paint && !opts.paint.visible) return empty;
  const a: SectionAnnotations = annotations ?? {
    dimensions: [],
    texts: [],
    detailLines: [],
    detailRegions: [],
    tags: [],
  };
  const levelId = referenceLevel(input.project, a);
  const dimensions = sectionDimensions(a.dimensions);
  // A etiqueta de elemento é associativa: o texto vem do modelo pelo `hostId`. O líder, porém, liga o ponto do elemento
  // em PLANTA (`x,y`) ao texto em `(t,z)`; sem uma projeção do elemento para o plano do corte, o traço sairia errado.
  // A etiqueta continua no lugar certo, só sem líder nesta vista.
  const tags = listOf(a.tags).map((tag) => (tag.leader ? { ...tag, leader: false } : tag));
  const notes: AreaPlanAnnotations = {
    dimensions,
    texts: [...listOf(a.texts)],
    detailLines: [...listOf(a.detailLines)],
    detailRegions: [...listOf(a.detailRegions)],
    tags,
    spots: [...listOf(a.spots)],
    revisionClouds: [...listOf(a.revisionClouds)],
    symbols: [...listOf(a.symbols)],
  };
  // Projeto derivado só para as etiquetas: o `noteOps` lê `level.tags`, então as etiquetas da seção tomam o lugar das do
  // nível de referência (sem somar as da planta). Sem nível, nenhuma etiqueta é desenhada.
  const p: Project = levelId
    ? { ...input.project, levels: input.project.levels.map((level) => (level.id === levelId ? { ...level, tags } : level)) }
    : input.project;
  const corBase = detalhamento && perfil.monocromatico ? ESTILO_DETALHAMENTO.cores.monocromatico : input.theme.ink;
  const paint: PlanPaint = opts.paint
    ? { ...opts.paint, color: opts.paint.color ?? corBase }
    : { ...defaultPaint('annotation', input.viewport.zoom), color: corBase };
  const mostrarArmaduraChamadas = opts.mostrarArmaduraChamadas ?? sectionGraphicsOf(input.project).showArmaduraChamadas !== false;
  const armaduraAnchors = new Map<Id, Vec2>();
  if (mostrarArmaduraChamadas && listOf(a.tags).some((t) => t.armadura)) {
    const janela = janelaPadraoDaSecao(input.section);
    const planos = planosParaChamadas(input.project, input.view, input.section, janela);
    for (const t of listOf(a.tags)) {
      if (!t.armadura) continue;
      const anc = ancoraDaChamadaArmadura(input.project, t, { planos, janela });
      if (anc) armaduraAnchors.set(t.id, anc);
    }
  }
  const baseDimStyle = opts.style ?? dimensionStyleOf(input.project.settings);
  const look = {
    ink: corBase,
    select: input.theme.select,
    hoverColor: input.theme.selectHover,
    paper: input.theme.bg,
    selection: [...(opts.selectedIds ?? input.highlight?.selection ?? [])],
    hover: opts.hoverId === undefined ? (input.highlight?.hover ?? null) : opts.hoverId,
    dimStyle: detalhamento
      ? { ...baseDimStyle, textHeight: ESTILO_DETALHAMENTO.texto.corpoMm, font: ESTILO_DETALHAMENTO.texto.familia }
      : baseDimStyle,
    isSection: true,
    textoOculto: opts.textoOculto,
    mostrarArmaduraChamadas,
    armaduraAnchors,
    cacheKey: annotations ?? input.view ?? input.section,
  };
  // `annotations` sempre definido: além de substituir as do nível, impede as linhas de separação de ambiente (que são da
  // planta) de entrarem no corte. Sem nível de referência (projeto sem níveis), as cotas/textos/detalhes ainda saem;
  // só as etiquetas ficam de fora, porque dependem do nível para serem encontradas.
  const scale = opts.scale && opts.scale > 0 ? opts.scale : SECTION_ANNOTATION_SCALE;
  const ops = noteOps(p, levelId ?? '', paint, look, scale, input.viewport, notes);
  // Alças da cota selecionada (quadrado do afastamento e losango do texto), as mesmas da planta.
  const alcas = alcasDaCotaSelecionadaOps(p, levelId ?? '', scale, look, new Set(look.selection), notes, input.viewport);
  // Região preenchida "atrás do modelo": no corte vai antes do resto das anotações (a vista tem uma camada só).
  const atras = ops.atras;
  const det = vazioSimbolo();
  if (detalhamento) {
    const lang: Lang = input.lang ?? 'pt';
    const cor = perfil.monocromatico ? ESTILO_DETALHAMENTO.cores.monocromatico : input.theme.ink;
    const secao = input.section as unknown as { length?: number; zMin?: number; zMax?: number; levels?: readonly { levelId: Id; z: number }[] };
    const comprimento = typeof secao.length === 'number' && Number.isFinite(secao.length) ? secao.length : 0;
    const zMin = typeof secao.zMin === 'number' && Number.isFinite(secao.zMin) ? secao.zMin : 0;
    const zMax = typeof secao.zMax === 'number' && Number.isFinite(secao.zMax) ? secao.zMax : 0;
    const nome = input.view?.title?.trim() || input.view?.name?.trim() || '';
    if (nome) {
      const tOps = tituloDetalhamentoOps({ nome, escala: scale, at: { x: 0, y: zMax + 0.6 }, cor });
      det.fills.push(...tOps.fills); det.strokes.push(...tOps.strokes); det.labels.push(...tOps.labels);
    }
    det.labels.push({
      at: { x: 0, y: zMin - 0.55 },
      text: translate(lang, ESTILO_DETALHAMENTO.texto.notaCotasChave),
      align: 'left',
      color: cor,
      papel: { escala: scale, fontMm: ESTILO_DETALHAMENTO.texto.corpoMm },
    });
    if (input.view) {
      const letra = input.view.number?.trim() || input.view.label?.trim() || input.view.name.trim().charAt(0) || 'A';
      for (const [at, direcao] of [
        [{ x: 0, y: zMax + 0.2 }, 1],
        [{ x: comprimento, y: zMax + 0.2 }, -1],
      ] as const) {
        const mOps = marcaCorteDetalhamentoOps({ letra, at, escala: scale, cor, direcao });
        det.fills.push(...mOps.fills); det.strokes.push(...mOps.strokes); det.labels.push(...mOps.labels);
      }
    }
    for (const nivel of secao.levels ?? []) {
      const valor = formatQuantity(unitsOf(input.project), 'length', cotaExibida(input.project, nivel.z), { withUnit: false });
      const nOps = indicacaoNivelDetalhamentoOps({ valor, at: { x: 0.05, y: nivel.z }, escala: scale, cor });
      det.fills.push(...nOps.fills); det.strokes.push(...nOps.strokes); det.labels.push(...nOps.labels);
    }
    const rOps = simboloRupturaOps({ at: { x: 1.8, y: zMin - 0.55 }, escala: scale, cor });
    det.fills.push(...rOps.fills); det.strokes.push(...rOps.strokes); det.labels.push(...rOps.labels);
  }
  return {
    fills: [...(atras?.fills ?? []), ...ops.fills, ...alcas.fills, ...det.fills],
    strokes: [...(atras?.strokes ?? []), ...ops.strokes, ...alcas.strokes, ...det.strokes],
    labels: [...(atras?.labels ?? []), ...ops.labels, ...det.labels],
  };
}
