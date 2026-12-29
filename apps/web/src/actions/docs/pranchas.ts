/**
 * Pranchas e vistas na prancha (docs/ia/PLANO.md §5, frente a2).
 *
 * `prancha.criar` devolve `addSheet`; `viewport.adicionar` devolve `addViewport` com a fonte existente (`plan`,
 * `areaPlan`, `section`, `3d`) e a caixa validada pela folha. `prancha.listar` é leitura pura.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue } from '@hestia/action-api';
import {
  SHEET_DEFAULT_MARGIN,
  SHEET_BINDING_MARGINS, selosDeFolhaNova,
  SHEET_ORIENTATIONS,
  SHEET_SIZES,
  projectSheets,
  view3DPointOf,
  viewSourceIssue,
  viewportIssue,
  sheetIssue,
  type Project,
  type Sheet,
  type SheetOrientation,
  type SheetSize,
  type SheetViewSource,
  type SheetViewport,
  type TitleBlock,
} from '@hestia/model';
import { viewportModelPoint } from '@hestia/render';
import {
  escolha,
  hojeIso,
  lerProjeto,
  nivelDe,
  numeroOpcional,
  objeto,
  planoDe,
  ponto,
  pranchaDe,
  secaoDe,
  tamanho,
  texto,
  textoOpcional,
  TAMANHO_SCHEMA,
  PONTO_SCHEMA,
} from './common.ts';
import { encaixarNaFolha, pontoLivre, proximoNumeroPrancha, tamanhoPadraoVista } from './layout.ts';

const TAMANHOS = SHEET_SIZES;
const ORIENTACOES = SHEET_ORIENTATIONS;
const FONTES = ['plan', 'areaPlan', 'section', '3d'] as const;

function carimbo(p: Project): TitleBlock {
  return {
    project: p.name,
    client: '',
    author: '',
    date: hojeIso(),
    revision: '0',
  };
}

function lerCarimbo(base: TitleBlock, entrada: Readonly<Record<string, JsonValue>>): TitleBlock {
  const saida: TitleBlock = { ...base };
  const campos = [
    'project',
    'client',
    'author',
    'date',
    'revision',
    'scaleNote',
    'address',
    'responsible',
    'status',
    'free',
    'preventiveTitle',
    'analysisStatus',
    'responsibleRegistration',
    'responsible2',
    'responsible2Registration',
  ] as const;
  for (const campo of campos) {
    const bruto = entrada[campo];
    if (bruto === undefined) continue;
    const valor = textoOpcional(bruto, `titleBlock.${campo}`) ?? '';
    if (campo === 'scaleNote') saida.scaleNote = valor;
    else saida[campo] = valor;
  }
  return saida;
}

function listarPranchas(sheet: Sheet): Record<string, unknown> {
  return {
    id: sheet.id,
    number: sheet.number,
    name: sheet.name,
    size: sheet.size,
    orientation: sheet.orientation,
    margin: sheet.margin,
    discipline: sheet.discipline ?? null,
    viewLabel: sheet.viewLabel ?? null,
    titleBlock: sheet.titleBlock,
    viewports: sheet.viewports.map((v) => ({
      id: v.id,
      view: v.view,
      at: v.at,
      size: v.size,
      scale: v.scale,
      ...(v.title === undefined ? {} : { title: v.title }),
    })),
  };
}

export const pranchaActions: readonly ActionDef[] = [
  {
    id: 'prancha.criar',
    group: 'docs',
    title: { pt: 'Criar prancha', en: 'Create sheet' },
    description: {
      pt: 'Cria uma folha ISO (A0–A4, retrato ou paisagem) com carimbo; o número segue a série existente.',
      en: 'Creates an ISO sheet (A0–A4, portrait or landscape) with a title block; the number follows the existing series.',
    },
    params: {
      type: 'object',
      properties: {
        number: { type: 'string', minLength: 1, maxLength: 40 },
        name: { type: 'string', minLength: 1, maxLength: 200 },
        size: { type: 'string', enum: [...SHEET_SIZES] },
        orientation: { type: 'string', enum: [...SHEET_ORIENTATIONS] },
        margin: { type: 'number', minimum: 0, maximum: 100 },
        discipline: { type: 'string', maxLength: 80 },
        titleBlock: {
          type: 'object',
          properties: {
            project: { type: 'string', maxLength: 200 },
            client: { type: 'string', maxLength: 200 },
            author: { type: 'string', maxLength: 200 },
            date: { type: 'string', maxLength: 40 },
            revision: { type: 'string', maxLength: 40 },
            scaleNote: { type: 'string', maxLength: 200 },
            address: { type: 'string', maxLength: 300 },
            responsible: { type: 'string', maxLength: 200 },
            status: { type: 'string', maxLength: 100 },
            free: { type: 'string', maxLength: 500 },
            preventiveTitle: { type: 'string', maxLength: 200 },
            analysisStatus: { type: 'string', maxLength: 200 },
            responsibleRegistration: { type: 'string', maxLength: 100 },
            responsible2: { type: 'string', maxLength: 200 },
            responsible2Registration: { type: 'string', maxLength: 100 },
          },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const p = lerProjeto(ctx);
      const number = (textoOpcional(params.number, 'number') ?? proximoNumeroPrancha(p)).trim();
      if (!number) throw new ActionError('invalid_params', '"number" não pode ser vazio');
      if (projectSheets(p).some((s) => s.number === number)) {
        throw new ActionError('invalid_params', `já existe uma prancha com o número "${number}"`, { number });
      }
      const size = params.size === undefined ? 'A3' : escolha<SheetSize>(params.size, 'size', TAMANHOS);
      const orientation =
        params.orientation === undefined
          ? 'landscape'
          : escolha<SheetOrientation>(params.orientation, 'orientation', ORIENTACOES);
      const margin = numeroOpcional(params.margin, 'margin') ?? SHEET_DEFAULT_MARGIN;
      const name = (textoOpcional(params.name, 'name') ?? `Prancha ${number}`).trim();
      if (!name) throw new ActionError('invalid_params', '"name" não pode ser vazio');
      const base = carimbo(p);
      const titleBlock =
        params.titleBlock === undefined ? base : lerCarimbo(base, objeto(params.titleBlock, 'titleBlock'));
      const sheet: Sheet = {
        id: ctx.newId('sht'),
        number,
        name,
        size,
        orientation,
        margin,
        ...(params.margin === undefined ? { margins: { ...SHEET_BINDING_MARGINS } } : {}),
        stamp: { templateId: selosDeFolhaNova({ size, orientation, margin, ...(params.margin === undefined ? { margins: SHEET_BINDING_MARGINS } : {}) }) },
        titleBlock,
        viewports: [],
        ...(p.sheetViewLabel ? { viewLabel: { ...p.sheetViewLabel } } : {}),
        ...(params.discipline === undefined
          ? {}
          : { discipline: textoOpcional(params.discipline, 'discipline') }),
      };
      const issue = sheetIssue(sheet);
      if (issue) throw new ActionError('invalid_params', issue, { number });
      return {
        commands: [{ type: 'addSheet', sheet }],
        result: { id: sheet.id, number, name, size, orientation },
      };
    },
  },
  {
    id: 'prancha.listar',
    group: 'query',
    title: { pt: 'Listar pranchas', en: 'List sheets' },
    description: {
      pt: 'Pranchas do projeto com carimbo e vistas; com "sheetId", devolve uma só.',
      en: 'Project sheets with title block and views; with "sheetId", returns just one.',
    },
    params: {
      type: 'object',
      properties: { sheetId: { type: 'string', minLength: 1 } },
      additionalProperties: false,
    },
    headless: true,
    mutates: false,
    run(ctx, params): ActionResult {
      const p = lerProjeto(ctx);
      if (params.sheetId !== undefined) {
        return { result: { sheet: listarPranchas(pranchaDe(p, params.sheetId)) } as unknown as JsonValue };
      }
      return {
        result: { sheets: projectSheets(p).map(listarPranchas) } as unknown as JsonValue,
      };
    },
  },
  {
    id: 'viewport.adicionar',
    group: 'docs',
    title: { pt: 'Adicionar vista à prancha', en: 'Add view to sheet' },
    description: {
      pt: 'Coloca planta, planta de área, corte/elevação ou 3D numa prancha, na escala e no lugar livre da folha.',
      en: 'Places a plan, area plan, section/elevation or 3D on a sheet, at the chosen scale and free spot.',
    },
    params: {
      type: 'object',
      properties: {
        sheetId: { type: 'string', minLength: 1 },
        kind: { type: 'string', enum: [...FONTES] },
        levelId: { type: 'string', minLength: 1 },
        planId: { type: 'string', minLength: 1 },
        sectionId: { type: 'string', minLength: 1 },
        pointId: { type: 'string', minLength: 1 },
        scale: { type: 'number', minimum: 1, maximum: 100000 },
        at: PONTO_SCHEMA,
        size: TAMANHO_SCHEMA,
        title: { type: 'string', maxLength: 200 },
      },
      required: ['sheetId', 'kind'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const p = lerProjeto(ctx);
      const sheet = pranchaDe(p, params.sheetId);
      const kind = escolha(params.kind, 'kind', FONTES);
      const view = fonteDeVista(p, kind, params);
      const scale = numeroOpcional(params.scale, 'scale') ?? 100;
      if (!(Number.isFinite(scale) && scale > 0)) {
        throw new ActionError('invalid_params', '"scale" deve ser positiva');
      }
      const size = params.size === undefined ? tamanhoPadraoVista(sheet, kind) : tamanho(params.size, 'size');
      const at = params.at === undefined ? pontoLivre(sheet, size, p) : encaixarNaFolha(sheet, size, ponto(params.at, 'at'));
      const viewport: SheetViewport = {
        id: ctx.newId('vpt'),
        view,
        at,
        size,
        scale,
        anchorModel: viewportModelPoint(p, { view, scale }),
        ...(params.title === undefined ? {} : { title: texto(params.title, 'title') }),
      };
      const issue = viewportIssue(sheet, viewport) ?? viewSourceIssue(p, viewport.view);
      if (issue) throw new ActionError('invalid_params', issue, { sheetId: sheet.id, viewportId: viewport.id });
      return {
        commands: [{ type: 'addViewport', sheetId: sheet.id, viewport }],
        result: { id: viewport.id, sheetId: sheet.id, at, size, scale },
      };
    },
  },
];

function fonteDeVista(
  p: Project,
  kind: (typeof FONTES)[number],
  params: Readonly<Record<string, JsonValue>>,
): SheetViewSource {
  if (kind === 'plan') return { kind, levelId: nivelDe(p, params.levelId).id };
  if (kind === 'areaPlan') return { kind, planId: planoDe(p, params.planId).id };
  if (kind === 'section') return { kind, sectionId: secaoDe(p, params.sectionId).id };
  if (params.pointId === undefined) return { kind: '3d' };
  const pointId = texto(params.pointId, 'pointId');
  if (!view3DPointOf(p, pointId)) {
    throw new ActionError('not_found', `ponto de vista 3D inexistente: "${pointId}"`, { pointId });
  }
  return { kind: '3d', pointId };
}
