import type { Vec2 } from '@hestia/geom';
import type { Id, Project } from './types.ts';
import { t as translate, type Lang } from './i18n.ts';
import { sheetMargins, type SheetMargins } from './sheetMargins.ts';
import { paperMmValid, type SheetStampRef } from './stamp.ts';
import type { EquipamentoEspecificacao } from './preventivoEspecificacoes.ts';
import type { EstiloDetalhamentoConfig } from './estiloDetalhamento.ts';
import type { DetalhePreventivoId } from './detalhesPreventivo.ts';

/**
 * Pranchas (decisão 0022): folha de papel com moldura, carimbo e vistas (planta, corte ou 3D) em escala. Tudo em mm de
 * papel; as vistas usam o mundo em metros e a escala 1:`scale`. Campos opcionais em `Project.sheets`: sem eles, não há
 * pranchas e o arquivo antigo continua valendo (sem migração).
 */
export type SheetSize = 'A0' | 'A1' | 'A2' | 'A3' | 'A4';
export type SheetOrientation = 'landscape' | 'portrait';
export const SHEET_SIZES: readonly SheetSize[] = ['A0', 'A1', 'A2', 'A3', 'A4'];
export const SHEET_ORIENTATIONS: readonly SheetOrientation[] = ['landscape', 'portrait'];

/** Dimensões da folha em mm, na orientação de retrato (largura × altura). */
export const SHEET_PAPER_MM: Record<SheetSize, { w: number; h: number }> = {
  A0: { w: 841, h: 1189 },
  A1: { w: 594, h: 841 },
  A2: { w: 420, h: 594 },
  A3: { w: 297, h: 420 },
  A4: { w: 210, h: 297 },
};

/** Margem padrão da folha (mm de papel). */
export const SHEET_DEFAULT_MARGIN = 10;

/** Dados do carimbo (cabeçalho do bloco de título). */
export interface TitleBlock {
  project: string;
  client: string;
  author: string;
  date: string;
  revision: string;
  /** Texto livre da escala; sem ele, o carimbo mostra as escalas das vistas. */
  scaleNote?: string;
  /** Campos extras do carimbo personalizável (ausentes em arquivo antigo = vazios). */
  address?: string;
  responsible?: string;
  status?: string;
  free?: string;
  /** Título do projeto preventivo no carimbo próprio; ausente = usa `project`. */
  preventiveTitle?: string;
  /** Situação da análise no carimbo do preventivo; ausente = usa `status`. */
  analysisStatus?: string;
  /** Registro profissional do responsável técnico. */
  responsibleRegistration?: string;
  /** Segundo responsável técnico e seu registro profissional. */
  responsible2?: string;
  responsible2Registration?: string;
  /** Escritório (nome e contato) e área construída, mostrados pelos selos; ausentes = vazios. */
  officeName?: string;
  officeContact?: string;
  builtArea?: string;
}

/** Campos da obra e do escritório que o projeto guarda uma vez e todas as pranchas herdam. */
export const PROJECT_TITLE_KEYS = [
  'project', 'client', 'address', 'builtArea', 'status', 'author', 'responsible', 'responsibleRegistration',
  'responsible2', 'responsible2Registration', 'officeName', 'officeContact',
] as const;
export type ProjectTitleKey = (typeof PROJECT_TITLE_KEYS)[number];

/** Dados da obra e do escritório do projeto (opcional em `Project.titleData`); `logo` é uma data URL PNG/JPEG. */
export type ProjectTitleData = Partial<Record<ProjectTitleKey, string>> & { logo?: string };

/**
 * Carimbo que a prancha mostra: o campo preenchido na própria prancha vence; vazio herda o do projeto. O nome da obra
 * igual ao nome do arquivo foi preenchido sozinho na criação da prancha, então também herda. Sem `titleData` (projeto
 * antigo) nada muda.
 */
export function effectiveTitleBlock(p: { name?: string; titleData?: ProjectTitleData }, s: { titleBlock: TitleBlock }): TitleBlock {
  const data = p.titleData;
  if (!data) return s.titleBlock;
  const tb: TitleBlock = { ...s.titleBlock };
  for (const k of PROJECT_TITLE_KEYS) {
    const inherited = data[k]?.trim();
    const own = tb[k]?.trim();
    if (inherited && (!own || (k === 'project' && own === p.name?.trim()))) tb[k] = data[k]!;
  }
  return tb;
}

/**
 * Câmera da vista 3D na prancha: retrato do `OrbitCamera` da tela (decisão 0040). É o que permite a prancha mostrar
 * exatamente o enquadramento escolhido na aba 3D, sem depender do estado vivo da tela. Ausente = enquadramento padrão
 * (axonométrica que cobre o modelo).
 */
export interface SheetView3DCamera {
  /** Ângulo da órbita em radianos (0 = leste, anti-horário). */
  azimuth: number;
  /** Elevação da câmera em radianos (acima do horizonte). */
  elevation: number;
  /** Distância da câmera ao alvo, em metros. */
  distance: number;
  /** Ponto para onde a câmera olha, em metros. */
  target: { x: number; y: number; z: number };
  /** Projeção ortogonal (true) ou em perspectiva (false). */
  ortho: boolean;
}

/** Tabela/quadro do programa que pode ir para a prancha (quantitativos e materiais). */
export type SheetScheduleTable = 'openings' | 'rooms' | 'walls' | 'materials' | 'floors' | 'slabs' | 'ceilings' | 'roofs' | 'stairs' | 'ramps' | 'railings' | 'columns' | 'beams' | 'footings' | 'ferros' | 'resumoAco' | 'tabelaPesos';

/** Faixa de linhas (índices do quadro completo, fim exclusivo) de um bloco lado a lado da tabela na prancha. */
export interface SheetTableBlock {
  linhaInicio: number;
  linhaFim: number;
}

/** Tipo de elemento com detalhe de armadura na prancha (sapata inclui bloco sob estaca). */
export type ArmaduraDetailKind = 'column' | 'beam' | 'footing' | 'pile';

/** Parte desenhada do detalhe de armadura (elevação, corte/seção ou planta). */
export type ArmaduraDetailPart = 'elevation' | 'section' | 'plan';

/** O que a vista mostra: planta de um nível, planta de área, tabela de áreas, diagrama unifilar, corte/elevação ou o 3D vetorial. */
export type SheetViewSource =
  /** `planId` ausente = planta padrão do nível (prancha antiga); presente e válido = planta adicional (decisão 0060 §6). */
  | { kind: 'plan'; levelId: Id; planId?: Id }
  | { kind: 'areaPlan'; planId: Id }
  /**
   * Quadro de áreas. Sem `scope` (ou `'rooms'`) é o quadro geral das plantas de área; `scope: 'levels'` é o quadro de
   * áreas por pavimento (área fechada, externas computadas e área construída, com total), filtrado por `levelId` quando presente.
   */
  | { kind: 'areaTable'; scope?: 'rooms' | 'levels'; levelId?: Id }
  /**
   * Tabela/quadro do programa (esquadrias, ambientes, paredes, materiais, pisos, lajes, forros, telhados, escadas,
   * rampas, guarda-corpos, ferros, resumo de aço e tabela dos pesos). Em `ferros`/`resumoAco`/`tabelaPesos`, `elementId`,
   * `marca`+`elementKind` ou `elementoIds` restringem a tabela aos elementos escolhidos; ausentes = projeto inteiro.
   * `blocos` (opcional, aditivo) quebra a tabela em blocos lado a lado na mesma folha, repetindo título/cabeçalho em
   * cada bloco; `perdaPct` (opcional) é o acréscimo percentual do peso.
   */
  | { kind: 'scheduleTable'; table: SheetScheduleTable; elementId?: Id; marca?: string; elementKind?: ArmaduraDetailKind; elementoIds?: Id[]; blocos?: SheetTableBlock[]; perdaPct?: number }
  /**
   * Detalhe de armadura (apresentação, sem cálculo): desenho de um elemento estrutural (por id) ou de uma marca
   * (`marca` + `elementKind`), com as barras que o usuário montou. `part` escolhe a vista (elevação/corte/planta);
   * ausente = todas as partes do tipo, com as escalas de convenção (`PARTES_DETALHE_ARMADURA`).
   */
  | {
      kind: 'armaduraDetail';
      elementId?: Id;
      marca?: string;
      elementKind?: ArmaduraDetailKind;
      part?: ArmaduraDetailPart;
      /** Aditivo: desenho(s) da composição do detalhamento de `elementId` (ids juntados com "+"), em tamanho de papel fixo. */
      desenho?: string;
    }
  /** Lista automática das pranchas do projeto (número, título e revisão), desenhada em mm de papel. */
  | { kind: 'sheetList' }
  /**
   * Legenda elétrica automática das famílias usadas na planta do nível (`levelId`); ausente = projeto inteiro.
   * `part` ausente = legenda completa; `'electrical'` só a parte elétrica; `'fire'` só incêndio e sinalização
   * (usado quando a legenda completa não cabe da prancha e é dividida em duas vistas).
   */
  | { kind: 'mepLegend'; levelId?: Id; planId?: Id; part?: 'electrical' | 'fire' | 'hydraulic' }
  /** Quadro de cargas de um quadro; `quadroId` ausente ou null = quadro virtual "Sem quadro". */
  | { kind: 'loadSchedule'; quadroId?: Id | null }
  /** Tabela MEP: quantitativos elétricos, hidráulicos ou de sinalização (placas por combinação). */
  /** `fiacao`: a "Legenda de fiação" (números no círculo) da planta elétrica do nível. */
  | { kind: 'mepTable'; table: 'eletrico' | 'hidraulico' | 'placas' | 'incendio' | 'fiacao'; levelId?: Id; planId?: Id }
  /** Quadro de especificação de um equipamento do preventivo (0.3.0), com campos editáveis no projeto. */
  | { kind: 'preventivoTable'; equipamento: EquipamentoEspecificacao }
  /** Quadro de notas gerais do preventivo (0.3.0), editável no projeto. */
  | { kind: 'preventivoNotes' }
  /** Tabela do dimensionamento hidráulico simplificado (frente c-dimens), em mm de papel; não depende de escala. */
  | { kind: 'tabelaDimensionamentoHidraulico' }
  /** Diagrama unifilar do quadro de cargas; `quadroId` ausente = quadro virtual "Sem quadro". */
  | { kind: 'unifilar'; quadroId?: Id }
  /** Esquema de montagem de um quadro (vista de frente com a fiação e os números dos circuitos). */
  | { kind: 'esquemaQuadro'; quadroId: Id }
  | { kind: 'section'; sectionId: Id }
  /** Detalhe de uma instância de família (D6b): `detailId` é o id do detalhe do tipo da instância. A escala vem do viewport. */
  | { kind: 'familyDetail'; componentId: Id; detailId: string }
  | { kind: '3d'; pointId?: Id; camera?: SheetView3DCamera; hidden?: import('./graphics.ts').ViewHidden; viewId?: Id }
  /** Detalhe construtivo do preventivo (altura de placas, extintor, abrigo de mangueira, recalque, gás, acionador): desenho próprio na escala da vista; `valores` (mm) trocam os valores típicos. */
  | { kind: 'detalhePreventivo'; detalhe: DetalhePreventivoId; valores?: Record<string, number> }
  /** Plano de emergência de um nível: a planta com "você está aqui", ponto de encontro, rotas de saída tracejadas, equipamentos e legenda própria. `planId` = planta de disciplina; `aquiId` = o "você está aqui" (componente) a mostrar, ausente = todos do nível. */
  | { kind: 'planoEmergencia'; levelId: Id; planId?: Id; aquiId?: Id }
  /** Texto livre na prancha (layout livre): o texto quebra nas linhas da caixa; a escala não se aplica. */
  | { kind: 'freeText'; text: string; sizeMm: number; align?: 'left' | 'center' | 'right' }
  /** Imagem livre na prancha (data URL PNG/JPEG), ajustada à caixa sem deformar. */
  | { kind: 'freeImage'; src: string };

/** Motivo de recusa de uma câmera 3D, ou null. */
export function sheetView3DCameraIssue(c: SheetView3DCamera): string | null {
  const finitos = [c.azimuth, c.elevation, c.distance, c.target.x, c.target.y, c.target.z].every((n) => Number.isFinite(n));
  if (!finitos) return 'Câmera da vista 3D inválida';
  if (!(c.distance > 0)) return 'A distância da câmera 3D deve ser maior que zero.';
  return null;
}

/** Posição da escala no rótulo da vista: abaixo do nome ou ao lado, na mesma linha. */
export type ViewLabelScalePosition = 'below' | 'beside';

/** Configuração do rótulo das vistas de uma prancha (ou padrão do projeto para pranchas novas). */
export interface SheetViewLabelConfig {
  /** Onde fica a escala em relação ao nome. */
  scalePosition?: ViewLabelScalePosition;
  /** Altura do nome em mm de papel. */
  nameSizeMm?: number;
  /** Altura da escala em mm de papel. */
  scaleSizeMm?: number;
  /** Altura do número da vista em mm de papel. */
  numberSizeMm?: number;
  /** Mostra o número da vista antes do nome. */
  showNumber?: boolean;
  /** Mostra a escala (texto e barra). */
  showScale?: boolean;
  /** Linha sob o nome. */
  rule?: boolean;
  /** Folga (mm de papel) além da largura do texto quando a linha segue o texto; ausente = metade da caixa (padrão). */
  ruleSlackMm?: number;
}

/**
 * Legenda da vista na prancha (Revit: *View Title*, ArchiCAD: *Drawing Title*). Ausente = legenda padrão abaixo da
 * caixa, com o nome e a escala.
 */
export interface SheetViewportLabel extends SheetViewLabelConfig {
  /** `false` esconde a legenda (a moldura continua). Ausente = mostra. */
  show?: boolean;
  /** Altura do nome em mm de papel (nome antigo de `nameSizeMm`). Ausente = 2,5 mm. */
  sizeMm?: number;
  /** Barra de escala gráfica ao lado do texto (arquiCAD/Revit). Ausente = não. */
  scaleBar?: boolean;
  /** Número exibido antes do nome quando `showNumber`. Ausente = sequência da vista na prancha (ou número do corte). */
  number?: string;
}

/**
 * Vista colocada numa prancha. `at` é o canto inferior esquerdo e `size` a caixa, ambos em mm de papel. `size` é a
 * região de recorte (Revit: *Crop Region*): redimensionar a caixa recorta o desenho, sem mudar a escala.
 */
export interface SheetViewport {
  id: Id;
  view: SheetViewSource;
  at: Vec2;
  size: { w: number; h: number };
  /** Denominador da escala: 100 = 1:100. */
  scale: number;
  title?: string;
  /**
   * Deslocamento do conteúdo dentro da caixa (pan), em mm de papel. Ausente = conteúdo centrado. Serve para escolher
   * que parte do modelo aparece no recorte, sem abrir a vista.
   */
  offset?: Vec2;
  /** Recorta o desenho à caixa. `false` deixa o desenho transbordar (útil para detalhes). Ausente = recorta. */
  clip?: boolean;
  /** Desenha marcas de corte/elevação na planta desta vista. `false` esconde só as marcas; ausente = mostra. */
  showSectionMarks?: boolean;
  /** Desenha a moldura fina da vista. Ausente = desenha. */
  frame?: boolean;
  /** Como a legenda aparece. Ausente = legenda padrão. */
  label?: SheetViewportLabel;
  /** Número próprio do rótulo da vista; ausente = sequência da vista na prancha (ou número do corte). */
  number?: string;
  /** Vista travada: não se move nem se redimensiona na prancha (Revit: *Pin*). */
  locked?: boolean;
  /**
   * Âncora do conteúdo no papel (mm): o ponto onde cai o centro do desenho. Ausente = centro da caixa + `offset`
   * (comportamento antigo, recentralizado). Com âncora, redimensionar a caixa recorta o desenho sem movê-lo — como no
   * Revit — e mover a vista desloca a âncora junto.
   */
  anchor?: Vec2;
  /**
   * Ponto do modelo (m) preso à âncora do papel: é ele que cai em `viewportAnchor`. Gravado ao criar/mover/reenquadrar
   * a vista; ausente (arquivo antigo) = o centro do conteúdo recalculado a cada desenho, como antes.
   */
  anchorModel?: Vec2;
  /** Perfil "Estilo de detalhamento" desta vista na prancha (aditivo, opcional; vence o da prancha). */
  estiloDetalhamento?: EstiloDetalhamentoConfig;
}

/** Linha da tabela de revisões do carimbo (Revit: *Sheet Issues/Revisions*, ArchiCAD: *Revision History*). */
export interface SheetRevision {
  /** Identificador curto da revisão: "0", "A", "R1". */
  tag: string;
  date: string;
  description: string;
  /** Autor da revisão. */
  by?: string;
}

export interface Sheet {
  id: Id;
  number: string;
  name: string;
  size: SheetSize;
  orientation: SheetOrientation;
  /** Margem entre a borda da folha e a moldura (mm). */
  margin: number;
  /** Margem por lado (mm); ausente = `margin` nos quatro. */
  margins?: SheetMargins;
  titleBlock: TitleBlock;
  viewports: SheetViewport[];
  /** Histórico de revisões mostrado no carimbo; ausente = nenhuma revisão listada. */
  revisions?: SheetRevision[];
  /** Assinatura do carimbo (logo em data URL, PNG). Ausente = carimbo só com texto. */
  logo?: string;
  /** Disciplina da prancha ("Arquitetura", "Estrutura"), usada na lista e na numeração. Ausente = sem disciplina. */
  discipline?: string;
  /** Rótulo das vistas desta prancha; ausente = padrão do projeto (ou legado em arquivo antigo). */
  viewLabel?: SheetViewLabelConfig;
  /** Papel personalizado (largura × altura em retrato, mm); ausente = folha ISO de `size`. */
  paperMm?: { w: number; h: number };
  /** Carimbo escolhido (modelo e posição); ausente = o carimbo clássico das versões anteriores. */
  stamp?: SheetStampRef;
  /** Guias de alinhamento da prancha (mm de papel): `x` = linha vertical, `y` = horizontal. */
  guides?: SheetGuide[];
  /** Perfil "Estilo de detalhamento" da prancha (aditivo, opcional; usado nas vistas de armadura). */
  estiloDetalhamento?: EstiloDetalhamentoConfig;
}

/** Guia de alinhamento: linha que atrai as vistas ao mover e redimensionar. Não sai no PDF nem no DXF. */
export interface SheetGuide {
  id: Id;
  axis: 'x' | 'y';
  at: number;
}

/** Largura e altura da folha em mm, conforme a orientação. */
export function sheetDimsMm(s: Pick<Sheet, 'size' | 'orientation'> & Partial<Pick<Sheet, 'paperMm'>>): { w: number; h: number } {
  const { w, h } = s.paperMm ?? SHEET_PAPER_MM[s.size];
  return s.orientation === 'landscape' ? { w: h, h: w } : { w, h };
}

/** Área de desenho de uma vista: a folha menos a margem. Vistas precisam caber nela. */
export function sheetInnerBox(s: Pick<Sheet, 'size' | 'orientation' | 'margin'> & Partial<Pick<Sheet, 'paperMm' | 'margins'>>): { x0: number; y0: number; x1: number; y1: number } {
  const d = sheetDimsMm(s);
  const m = sheetMargins(s);
  return { x0: m.left, y0: m.bottom, x1: d.w - m.right, y1: d.h - m.top };
}

export const emptyTitleBlock = (): TitleBlock => ({ project: '', client: '', author: '', date: '', revision: '' });

const finite = (v: Vec2): boolean => Number.isFinite(v.x) && Number.isFinite(v.y);

const validLabelSize = (n: number | undefined): boolean => n === undefined || (Number.isFinite(n) && n > 0);
const validScalePosition = (p: ViewLabelScalePosition | undefined): boolean => p === undefined || p === 'below' || p === 'beside';

/** Motivo de recusa de uma configuração de rótulo de vista, ou null. */
export function sheetViewLabelIssue(cfg: SheetViewLabelConfig | undefined, lang: Lang = 'pt'): string | null {
  if (!cfg) return null;
  if (!validScalePosition(cfg.scalePosition)) return translate(lang, 'md_cmd_viewport_label_position');
  if (!validLabelSize(cfg.nameSizeMm) || !validLabelSize(cfg.scaleSizeMm) || !validLabelSize(cfg.numberSizeMm)) {
    return translate(lang, 'md_cmd_viewport_label_size');
  }
  if (cfg.ruleSlackMm !== undefined && !(Number.isFinite(cfg.ruleSlackMm) && cfg.ruleSlackMm >= 0)) {
    return translate(lang, 'md_cmd_viewport_label_size');
  }
  return null;
}

/** Motivo de recusa de uma prancha (tamanho, orientação, margem), ou null. */
export function sheetIssue(s: Sheet, lang: Lang = 'pt'): string | null {
  if (!SHEET_SIZES.includes(s.size)) return translate(lang, 'md_cmd_sheet_size_unknown');
  if (!SHEET_ORIENTATIONS.includes(s.orientation)) return translate(lang, 'md_cmd_sheet_orientation_unknown');
  if (s.paperMm !== undefined && !paperMmValid(s.paperMm)) return translate(lang, 'md_cmd_sheet_size_unknown');
  const d = sheetDimsMm(s);
  if (!(Number.isFinite(s.margin) && s.margin >= 0 && s.margin * 2 < Math.min(d.w, d.h))) return translate(lang, 'md_cmd_sheet_margin_invalid');
  if (s.margins) {
    const m = s.margins;
    const ok = [m.left, m.right, m.top, m.bottom].every((n) => Number.isFinite(n) && n >= 0) && m.left + m.right < d.w && m.top + m.bottom < d.h;
    if (!ok) return translate(lang, 'md_cmd_sheet_margin_invalid');
  }
  if (s.guides?.some((g) => !Number.isFinite(g.at) || (g.axis !== 'x' && g.axis !== 'y'))) return translate(lang, 'md_cmd_sheet_margin_invalid');
  const labelIssue = sheetViewLabelIssue(s.viewLabel, lang);
  if (labelIssue) return labelIssue;
  return null;
}

/** Motivo de recusa de uma vista na prancha, ou null. Vista fora da área de desenho da folha é recusada. */
export function viewportIssue(s: Pick<Sheet, 'size' | 'orientation' | 'margin'> & Partial<Pick<Sheet, 'paperMm' | 'margins'>>, v: SheetViewport, lang: Lang = 'pt'): string | null {
  if (!finite(v.at)) return translate(lang, 'md_cmd_viewport_position');
  if (!(Number.isFinite(v.size.w) && Number.isFinite(v.size.h) && v.size.w > 0 && v.size.h > 0)) return translate(lang, 'md_cmd_viewport_size');
  if (!(Number.isFinite(v.scale) && v.scale > 0)) return translate(lang, 'md_cmd_viewport_scale');
  if (v.offset !== undefined && !finite(v.offset)) return translate(lang, 'md_cmd_viewport_offset');
  if (v.anchor !== undefined && !finite(v.anchor)) return translate(lang, 'md_cmd_viewport_anchor');
  if (v.anchorModel !== undefined && !finite(v.anchorModel)) return translate(lang, 'md_cmd_viewport_anchor');
  if (
    !validLabelSize(v.label?.sizeMm) ||
    !validLabelSize(v.label?.nameSizeMm) ||
    !validLabelSize(v.label?.scaleSizeMm) ||
    !validLabelSize(v.label?.numberSizeMm)
  ) return translate(lang, 'md_cmd_viewport_label_size');
  if (!validScalePosition(v.label?.scalePosition)) return translate(lang, 'md_cmd_viewport_label_position');
  const box = sheetInnerBox(s);
  const eps = 1e-6;
  if (v.at.x < box.x0 - eps || v.at.y < box.y0 - eps || v.at.x + v.size.w > box.x1 + eps || v.at.y + v.size.h > box.y1 + eps) return translate(lang, 'md_cmd_viewport_outside');
  return null;
}

/** Retângulo de uma vista na folha (mm de papel, y para cima). */
export interface SheetBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const viewportBox = (v: Pick<SheetViewport, 'at' | 'size'>): SheetBox => ({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h });

/** Deslocamento do conteúdo da vista (mm de papel); ausente = centrado. */
export const viewportOffset = (v: Pick<SheetViewport, 'offset'>): Vec2 => v.offset ?? { x: 0, y: 0 };

/**
 * Âncora do conteúdo no papel (mm, y para cima): onde cai o centro do desenho. A âncora existe para redimensionar a
 * caixa sem mover o desenho; sem ela, vale o centro da caixa mais o `offset` (arquivos antigos).
 */
export function viewportAnchor(v: Pick<SheetViewport, 'at' | 'size'> & Partial<Pick<SheetViewport, 'offset' | 'anchor'>>): Vec2 {
  if (v.anchor) return v.anchor;
  const o = v.offset ?? { x: 0, y: 0 };
  return { x: v.at.x + v.size.w / 2 + o.x, y: v.at.y + v.size.h / 2 + o.y };
}

/** A vista recorta o desenho à caixa? (ausente = sim, como no Revit). */
export const viewportClipped = (v: Pick<SheetViewport, 'clip'>): boolean => v.clip !== false;

/** A moldura fina da vista aparece? (ausente = sim). */
export const viewportFrameVisible = (v: Pick<SheetViewport, 'frame'>): boolean => v.frame !== false;

/** Legenda normalizada da vista: tamanho em mm, linha e barra de escala. */
export interface ResolvedViewportLabel {
  show: boolean;
  sizeMm: number;
  scaleBar: boolean;
  rule: boolean;
}

export const LABEL_DEFAULT_MM = 2.5;

export function viewportLabel(v: Pick<SheetViewport, 'label'>): ResolvedViewportLabel {
  return {
    show: v.label?.show !== false,
    sizeMm: v.label?.sizeMm !== undefined && v.label.sizeMm > 0 ? v.label.sizeMm : LABEL_DEFAULT_MM,
    scaleBar: v.label?.scaleBar === true,
    rule: v.label?.rule !== false,
  };
}

/** Rótulo resolvido com posição, números e os três tamanhos (nome, escala e número). */
export interface ResolvedViewportLabelStyle {
  show: boolean;
  nameSizeMm: number;
  scaleSizeMm: number;
  numberSizeMm: number;
  scalePosition: ViewLabelScalePosition;
  showScale: boolean;
  showNumber: boolean;
  number: string;
  scaleBar: boolean;
  rule: boolean;
  /** Folga da linha sob o texto; ausente = regra antiga (metade da caixa). */
  ruleSlackMm?: number;
}

/** Proporção padrão da escala em relação ao nome em projetos novos. */
export const LABEL_SCALE_RATIO = 0.8;

/** Aparência anterior (arquivo sem configuração): escala ao lado do nome, no mesmo tamanho, sem número. */
export const LEGACY_SHEET_VIEW_LABEL: Readonly<SheetViewLabelConfig> = {
  scalePosition: 'beside',
  nameSizeMm: LABEL_DEFAULT_MM,
  scaleSizeMm: LABEL_DEFAULT_MM,
  numberSizeMm: LABEL_DEFAULT_MM,
  showNumber: false,
  showScale: true,
  rule: true,
};

/** Padrão de projetos novos: escala abaixo do nome, menor que o nome, sem número. */
export const DEFAULT_SHEET_VIEW_LABEL: Readonly<SheetViewLabelConfig> = {
  scalePosition: 'below',
  nameSizeMm: LABEL_DEFAULT_MM,
  scaleSizeMm: LABEL_DEFAULT_MM * LABEL_SCALE_RATIO,
  numberSizeMm: LABEL_DEFAULT_MM,
  showNumber: false,
  showScale: true,
  rule: true,
};

const positiveOrUndefined = (n: number | undefined): number | undefined => (n !== undefined && Number.isFinite(n) && n > 0 ? n : undefined);

/**
 * Resolve o rótulo de uma vista combinando vista → prancha → padrão do projeto. Projeto antigo (sem
 * `Project.sheetViewLabel`) mantém a aparência anterior (escala ao lado, mesmo tamanho).
 */
export function resolveViewportLabel(
  v: Pick<SheetViewport, 'label'> & Partial<Pick<SheetViewport, 'number'>>,
  sheet?: Pick<Sheet, 'viewLabel'> | null,
  project?: Pick<Project, 'sheetViewLabel'> | null,
  numberText?: string,
): ResolvedViewportLabelStyle {
  const legacy = project?.sheetViewLabel === undefined && sheet?.viewLabel === undefined;
  const vp = v.label;
  const sh = sheet?.viewLabel;
  const pr = project?.sheetViewLabel;
  const nameSizeMm = positiveOrUndefined(vp?.nameSizeMm) ?? positiveOrUndefined(vp?.sizeMm) ?? positiveOrUndefined(sh?.nameSizeMm) ?? positiveOrUndefined(pr?.nameSizeMm) ?? LABEL_DEFAULT_MM;
  const vpScaleSize = positiveOrUndefined(vp?.scaleSizeMm);
  const explicitNameOnVp = positiveOrUndefined(vp?.nameSizeMm) !== undefined || positiveOrUndefined(vp?.sizeMm) !== undefined;
  const scaleSizeMm = vpScaleSize
    ?? (explicitNameOnVp
      ? (legacy ? nameSizeMm : nameSizeMm * LABEL_SCALE_RATIO)
      : positiveOrUndefined(sh?.scaleSizeMm) ?? positiveOrUndefined(pr?.scaleSizeMm) ?? (legacy ? nameSizeMm : nameSizeMm * LABEL_SCALE_RATIO));
  const numberSizeMm = positiveOrUndefined(vp?.numberSizeMm) ?? positiveOrUndefined(sh?.numberSizeMm) ?? positiveOrUndefined(pr?.numberSizeMm) ?? nameSizeMm;
  const scalePosition = vp?.scalePosition ?? sh?.scalePosition ?? pr?.scalePosition ?? (legacy ? 'beside' : 'below');
  return {
    show: v.label?.show !== false,
    nameSizeMm,
    scaleSizeMm,
    numberSizeMm,
    scalePosition,
    showScale: vp?.showScale ?? sh?.showScale ?? pr?.showScale ?? true,
    showNumber: vp?.showNumber ?? sh?.showNumber ?? pr?.showNumber ?? false,
    number: vp?.number?.trim() || v.number?.trim() || numberText || '',
    scaleBar: vp?.scaleBar === true,
    rule: vp?.rule ?? sh?.rule ?? pr?.rule ?? true,
    ...((vp?.ruleSlackMm ?? sh?.ruleSlackMm ?? pr?.ruleSlackMm) !== undefined ? { ruleSlackMm: vp?.ruleSlackMm ?? sh?.ruleSlackMm ?? pr?.ruleSlackMm } : {}),
  };
}

/** Número exibido no rótulo da vista: próprio, do corte ou a sequência na prancha (1, 2, …). */
export function viewportNumberText(p: Pick<Project, 'views'>, vp: SheetViewport, index: number): string {
  if (vp.number?.trim()) return vp.number.trim();
  if (vp.label?.number?.trim()) return vp.label.number.trim();
  if (vp.view.kind === 'section') {
    const sectionId = vp.view.sectionId;
    const section = p.views.find((x) => x.id === sectionId);
    if (section?.number?.trim()) return section.number.trim();
  }
  return String(index + 1);
}

/** Configuração do rótulo da prancha com valores explícitos (para gravar na primeira edição ou duplicar). */
export function normalizedSheetViewLabel(cfg: SheetViewLabelConfig | undefined): SheetViewLabelConfig {
  const base = cfg ?? {};
  return {
    scalePosition: base.scalePosition ?? 'below',
    nameSizeMm: positiveOrUndefined(base.nameSizeMm) ?? LABEL_DEFAULT_MM,
    scaleSizeMm: positiveOrUndefined(base.scaleSizeMm) ?? LABEL_DEFAULT_MM * LABEL_SCALE_RATIO,
    numberSizeMm: positiveOrUndefined(base.numberSizeMm) ?? LABEL_DEFAULT_MM,
    showNumber: base.showNumber === true,
    showScale: base.showScale !== false,
    rule: base.rule !== false,
    ...(base.ruleSlackMm !== undefined ? { ruleSlackMm: base.ruleSlackMm } : {}),
  };
}

/** Pranchas do projeto (ausente = nenhuma). */
export const projectSheets = (p: Pick<Project, 'sheets'>): Sheet[] => p.sheets ?? [];

export function sheetOf(p: Pick<Project, 'sheets'>, id: Id): Sheet | undefined {
  return projectSheets(p).find((s) => s.id === id);
}

/**
 * Número da prancha que mostra a vista de corte/elevação `viewId` (primeiro viewport achado), ou `undefined` se a
 * vista ainda não está em nenhuma prancha. Usado na marca de corte em planta (número do corte sobre número da prancha).
 */
export function sectionSheetNumberOf(p: Pick<Project, 'sheets'>, viewId: Id): string | undefined {
  for (const sheet of projectSheets(p)) {
    for (const vp of sheet.viewports) {
      if (vp.view.kind === 'section' && vp.view.sectionId === viewId) return sheet.number;
    }
  }
  return undefined;
}
