/**
 * Ações de famílias e componentes (docs/ia/PLANO.md §5, frente a3).
 *
 * `familia.carregar` grava (ou troca) uma família já validada; `componente.criar` pode trazer a família inline e cria a
 * primeira instância no mesmo lote (`upsertFamily` + `addComponent`). A geometria sai da resolução da família, nunca é
 * gravada na instância.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue } from '@hestia/action-api';
import {
  familyIssue,
  type Component,
  type Familia,
} from '@hestia/model';
import {
  booleano,
  lerProjeto,
  nivelDe,
  numero,
  numeroOpcional,
  objeto,
  textoOpcional,
} from './common.ts';

type ValorDeParametro = number | string | boolean;

function familiaDe(valor: JsonValue | undefined, campo: string): { family: Familia; id: string } {
  const bruto = objeto(valor, campo);
  const family = bruto as unknown as Familia;
  const problema =
    !Array.isArray(family.parametros) || !Array.isArray(family.planos) || !Array.isArray(family.pecas) || !Array.isArray(family.tipos)
      ? 'faltam listas obrigatórias (parametros, planos, pecas e tipos do formato completo)'
      : familyIssue(family);
  if (problema) {
    throw new ActionError('invalid_params', `família inválida: ${problema}`, {
      familyId: typeof bruto.id === 'string' ? bruto.id : null,
    });
  }
  return { family, id: family.id };
}

function valoresDe(valor: JsonValue | undefined, campo: string): Record<string, ValorDeParametro> | undefined {
  if (valor === undefined) return undefined;
  const entrada = objeto(valor, campo);
  const saida: Record<string, ValorDeParametro> = {};
  for (const [chave, item] of Object.entries(entrada)) {
    if (typeof item === 'number' || typeof item === 'string' || typeof item === 'boolean') {
      saida[chave] = item;
    } else {
      throw new ActionError('invalid_params', `"${campo}.${chave}" deve ser número, texto ou booleano`);
    }
  }
  return Object.keys(saida).length > 0 ? saida : undefined;
}

export const familiaActions: readonly ActionDef[] = [
  {
    id: 'familia.carregar',
    group: 'content',
    title: { pt: 'Carregar família', en: 'Load family' },
    description: {
      pt: 'Grava ou substitui uma família de componentes no projeto, depois de validá-la.',
      en: 'Stores or replaces a component family in the project after validating it.',
    },
    params: {
      type: 'object',
      properties: {
        family: {
          type: 'object',
          description: {
            pt: 'Objeto completo da família (formato hestia-familia, medidas em mm).',
            en: 'Complete family object (hestia-familia format, measurements in mm).',
          },
        },
      },
      required: ['family'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(_ctx, params): ActionResult {
      const { family, id } = familiaDe(params.family, 'family');
      return { commands: [{ type: 'upsertFamily', family }], result: { id } };
    },
  },
  {
    id: 'componente.criar',
    group: 'content',
    title: { pt: 'Criar componente', en: 'Create component' },
    description: {
      pt: 'Cria um componente de uma família existente ou traz a família inline e cria a primeira instância.',
      en: 'Creates a component from an existing family or brings the family inline and creates the first instance.',
    },
    params: {
      type: 'object',
      properties: {
        familyId: { type: 'string', minLength: 1 },
        family: {
          type: 'object',
          description: {
            pt: 'Família nova, inline; recusada se já existir no projeto (use familia.carregar para trocar).',
            en: 'New inline family; refused if it already exists (use familia.carregar to replace it).',
          },
        },
        levelId: { type: 'string', minLength: 1 },
        typeId: { type: 'string', minLength: 1 },
        x: { type: 'number', minimum: -100000, maximum: 100000 },
        y: { type: 'number', minimum: -100000, maximum: 100000 },
        z: { type: 'number', minimum: -1000, maximum: 1000 },
        rotation: { type: 'number', minimum: -Math.PI * 2, maximum: Math.PI * 2 },
        mirrored: { type: 'boolean' },
        mark: { type: 'string', maxLength: 40 },
        values: { type: 'object' },
      },
      required: ['levelId', 'x', 'y'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const p = lerProjeto(ctx);
      const nivel = nivelDe(p, params.levelId);
      const inline = params.family === undefined ? undefined : familiaDe(params.family, 'family');
      const familyIdInformado = textoOpcional(params.familyId, 'familyId');
      if (inline && familyIdInformado !== undefined && familyIdInformado !== inline.id) {
        throw new ActionError('invalid_params', '"familyId" não bate com o id da família inline', {
          familyId: familyIdInformado,
          familyIdInline: inline.id,
        });
      }
      const familyId = inline?.id ?? familyIdInformado;
      if (familyId === undefined) throw new ActionError('invalid_params', 'informe "familyId" ou "family"');
      const existente = p.componentFamilies?.[familyId];
      if (!inline && !existente) {
        throw new ActionError('not_found', `família inexistente: "${familyId}"`, { familyId });
      }
      if (inline && existente) {
        throw new ActionError(
          'invalid_params',
          `a família "${familyId}" já existe; use familia.carregar para substituí-la`,
          { familyId },
        );
      }
      const family = inline?.family ?? existente!;
      const typeIdInformado = textoOpcional(params.typeId, 'typeId');
      const typeId = typeIdInformado ?? family.tipoPadrao ?? family.tipos[0]?.id ?? null;
      if (typeId !== null && !family.tipos.some((t) => t.id === typeId)) {
        throw new ActionError('not_found', `tipo de componente inexistente: "${typeId}"`, { familyId, typeId });
      }
      const id = ctx.newId('cm');
      const component: Omit<Component, 'order'> = {
        id,
        kind: 'component',
        familyId,
        typeId,
        levelId: nivel.id,
        x: numero(params.x, 'x'),
        y: numero(params.y, 'y'),
        z: numeroOpcional(params.z, 'z') ?? 0,
        rotation: numeroOpcional(params.rotation, 'rotation') ?? 0,
        mirrored: booleano(params.mirrored, 'mirrored', false),
        mark: textoOpcional(params.mark, 'mark') ?? '',
      };
      const values = valoresDe(params.values, 'values');
      if (values !== undefined) component.values = values;
      const commands: unknown[] = [];
      if (inline) commands.push({ type: 'upsertFamily', family: inline.family });
      commands.push({ type: 'addComponent', component });
      return { commands, result: { id, familyId, typeId, levelId: nivel.id } };
    },
  },
];

