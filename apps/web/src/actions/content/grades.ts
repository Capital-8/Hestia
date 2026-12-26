/**
 * Ações de grades de eixos (docs/ia/PLANO.md §5, frente a3).
 *
 * `grade.criar` devolve `addGridType` (quando um tipo novo é pedido) e `addGrid`, nessa ordem. Os dois comandos vão no
 * mesmo lote atômico do host; a validação reusa `gridIssue`/`gridTypeIssue` do modelo.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue } from '@hestia/action-api';
import {
  DEFAULT_GRID_TYPES,
  DEFAULT_GRID_TYPE_ID,
  gridIssue,
  gridTypeIssue,
  nextGridName,
  projectGrids,
  projectGridTypes,
  type Grid,
  type GridType,
} from '@hestia/model';
import {
  booleano,
  escolha,
  lerProjeto,
  numeroOpcional,
  objeto,
  pontos,
  texto,
  textoOpcional,
} from './common.ts';

const SEGMENTOS = ['continuous', 'none', 'custom'] as const;
const TRACOS = ['solid', 'dash', 'dashdot'] as const;
const COR = /^#[0-9a-fA-F]{6}$/;

function corDe(valor: JsonValue | undefined, campo: string, padrao: string | null): string | null {
  if (valor === undefined) return padrao;
  const cor = texto(valor, campo);
  if (!COR.test(cor)) throw new ActionError('invalid_params', `"${campo}" deve ser uma cor #rrggbb`);
  return cor;
}

function tipoDeGrade(valor: JsonValue | undefined, id: string, nomePadrao: string): GridType {
  const entrada = objeto(valor, 'gridType');
  const base = DEFAULT_GRID_TYPES[0]!;
  const name = (textoOpcional(entrada.name, 'gridType.name') ?? nomePadrao).trim();
  if (!name) throw new ActionError('invalid_params', '"gridType.name" não pode ser vazio');
  const tipo: GridType = {
    ...base,
    id,
    name,
    centerSegment:
      entrada.centerSegment === undefined
        ? base.centerSegment
        : escolha(entrada.centerSegment, 'gridType.centerSegment', SEGMENTOS),
    endLengthMm: numeroOpcional(entrada.endLengthMm, 'gridType.endLengthMm') ?? base.endLengthMm,
    weightMm: numeroOpcional(entrada.weightMm, 'gridType.weightMm') ?? base.weightMm,
    color: corDe(entrada.color, 'gridType.color', base.color),
    pattern:
      entrada.pattern === undefined ? base.pattern : escolha(entrada.pattern, 'gridType.pattern', TRACOS),
    centerWeightMm: numeroOpcional(entrada.centerWeightMm, 'gridType.centerWeightMm') ?? base.centerWeightMm,
    centerColor: corDe(entrada.centerColor, 'gridType.centerColor', base.centerColor),
    centerPattern:
      entrada.centerPattern === undefined
        ? base.centerPattern
        : escolha(entrada.centerPattern, 'gridType.centerPattern', TRACOS),
    bubbleDiameterMm:
      numeroOpcional(entrada.bubbleDiameterMm, 'gridType.bubbleDiameterMm') ?? base.bubbleDiameterMm,
    bubbleTextMm: numeroOpcional(entrada.bubbleTextMm, 'gridType.bubbleTextMm') ?? base.bubbleTextMm,
  };
  const problema = gridTypeIssue(tipo);
  if (problema) throw new ActionError('invalid_params', `tipo de grade inválido: ${problema}`);
  return tipo;
}

const COR_SCHEMA = { type: 'string', minLength: 7, maxLength: 7 } as const;

export const gradeActions: readonly ActionDef[] = [
  {
    id: 'grade.criar',
    group: 'content',
    title: { pt: 'Criar grade', en: 'Create grid' },
    description: {
      pt: 'Cria uma grade de eixos por pontos; pode criar um tipo de grade novo no mesmo lote.',
      en: 'Creates an axis grid from points; can create a new grid type in the same batch.',
    },
    params: {
      type: 'object',
      properties: {
        points: {
          type: 'array',
          minItems: 2,
          maxItems: 200,
          items: {
            type: 'object',
            properties: { x: { type: 'number' }, y: { type: 'number' } },
            required: ['x', 'y'],
            additionalProperties: false,
          },
        },
        name: { type: 'string', minLength: 1, maxLength: 40 },
        typeId: { type: 'string', minLength: 1 },
        gridType: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 80 },
            centerSegment: { type: 'string', enum: [...SEGMENTOS] },
            endLengthMm: { type: 'number', minimum: 0, maximum: 1000 },
            weightMm: { type: 'number', minimum: 0.01, maximum: 10 },
            color: COR_SCHEMA,
            pattern: { type: 'string', enum: [...TRACOS] },
            centerWeightMm: { type: 'number', minimum: 0.01, maximum: 10 },
            centerColor: COR_SCHEMA,
            centerPattern: { type: 'string', enum: [...TRACOS] },
            bubbleDiameterMm: { type: 'number', minimum: 0.1, maximum: 100 },
            bubbleTextMm: { type: 'number', minimum: 0.1, maximum: 100 },
          },
          required: ['name'],
          additionalProperties: false,
        },
        sag: { type: 'number', minimum: -1000, maximum: 1000 },
        bubbleStart: { type: 'boolean' },
        bubbleEnd: { type: 'boolean' },
      },
      required: ['points'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const p = lerProjeto(ctx);
      const commands: unknown[] = [];
      let typeId: string;
      if (params.gridType !== undefined) {
        typeId = textoOpcional(params.typeId, 'typeId') ?? (ctx.pluginId ? `${ctx.pluginId}:${ctx.newId('gt')}` : ctx.newId('gt'));
        if (projectGridTypes(p).some((t) => t.id === typeId)) {
          throw new ActionError('invalid_params', `já existe um tipo de grade com o id "${typeId}"`, { typeId });
        }
        commands.push({ type: 'addGridType', gridType: tipoDeGrade(params.gridType, typeId, 'Grade') });
      } else {
        typeId = textoOpcional(params.typeId, 'typeId') ?? DEFAULT_GRID_TYPE_ID;
        if (!projectGridTypes(p).some((t) => t.id === typeId)) {
          throw new ActionError('not_found', `tipo de grade inexistente: "${typeId}"`, { typeId });
        }
      }

      const name = (textoOpcional(params.name, 'name') ?? nextGridName(p)).trim();
      if (!name) throw new ActionError('invalid_params', '"name" não pode ser vazio');
      if (projectGrids(p).some((g) => g.name === name)) {
        throw new ActionError('invalid_params', `já existe uma grade com o nome "${name}"`, { name });
      }

      const grid: Omit<Grid, 'order'> = {
        id: ctx.newId('grid'),
        name,
        typeId,
        points: pontos(params.points, 'points', 2),
        sag: numeroOpcional(params.sag, 'sag') ?? 0,
        bubbleStart: booleano(params.bubbleStart, 'bubbleStart', true),
        bubbleEnd: booleano(params.bubbleEnd, 'bubbleEnd', true),
      };
      const problema = gridIssue(grid);
      if (problema) throw new ActionError('invalid_params', `grade inválida: ${problema}`);
      commands.push({ type: 'addGrid', grid });
      return { commands, result: { id: grid.id, typeId, name, pointCount: grid.points.length } };
    },
  },
];
