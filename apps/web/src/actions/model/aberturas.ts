/**
 * Ações de abertura (docs/ia/PLANO.md §5, frente a4): porta e janela hospedadas numa parede.
 *
 * A geometria é derivada da parede hospedeira: `offset` é a distância do CENTRO da abertura ao início (`a`) do eixo.
 * A ação recusa hospedeira que não é parede, tipo inexistente e vão que não cabe no comprimento da parede.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import {
  formatQuantity,
  isWall,
  openingTypeById,
  unitsOf,
  wallLength,
  type Opening,
  type Project,
} from '@hestia/model';
import {
  booleano,
  lerProjeto,
  numeroOpcional,
  texto,
  textoOpcional,
} from './common.ts';

const PONTO: ParamSchema = {
  type: 'object',
  properties: { x: { type: 'number', minimum: -1e6, maximum: 1e6 }, y: { type: 'number', minimum: -1e6, maximum: 1e6 } },
  required: ['x', 'y'],
  additionalProperties: false,
};

const PARAMS: ParamSchema = {
  type: 'object',
  properties: {
    hostId: { type: 'string', minLength: 1, description: { pt: 'Parede que hospeda a abertura.', en: 'Wall hosting the opening.' } },
    hostWall: {
      type: 'object',
      description: {
        pt: 'Parede do MESMO lote (ainda não aplicada): id, a e b. Use quando a parede acabou de ser criada por outra ação.',
        en: 'Wall from the SAME batch (not applied yet): id, a and b. Use when the wall was just created by another action.',
      },
      properties: { id: { type: 'string', minLength: 1 }, a: PONTO, b: PONTO },
      required: ['id', 'a', 'b'],
      additionalProperties: true,
    },
    typeId: { type: 'string', minLength: 1, description: { pt: 'Tipo de porta ou janela.', en: 'Door or window type.' } },
    offset: {
      type: 'number',
      minimum: 0,
      description: {
        pt: 'Distância do centro ao início (a) da parede; ausente = centro da parede.',
        en: 'Distance from the opening center to the wall start (a); absent = wall center.',
      },
    },
    flipHand: { type: 'boolean', description: { pt: 'Inverte o lado da dobradiça.', en: 'Flips the hinge side.' } },
    flipFacing: { type: 'boolean', description: { pt: 'Inverte o sentido de abertura.', en: 'Flips the opening direction.' } },
    mark: { type: 'string', maxLength: 200 },
  },
  required: ['typeId'],
  additionalProperties: false,
};

function paredeDoLote(valor: unknown): { id: string; comprimento: number } {
  const o = valor as { id?: unknown; a?: { x?: unknown; y?: unknown }; b?: { x?: unknown; y?: unknown } } | null;
  const id = typeof o?.id === 'string' && o.id !== '' ? o.id : null;
  const a = o?.a;
  const b = o?.b;
  if (
    !id ||
    typeof a?.x !== 'number' || typeof a.y !== 'number' || !Number.isFinite(a.x) || !Number.isFinite(a.y) ||
    typeof b?.x !== 'number' || typeof b.y !== 'number' || !Number.isFinite(b.x) || !Number.isFinite(b.y)
  ) {
    throw new ActionError('invalid_params', '"hostWall" precisa de id, a e b finitos');
  }
  const comprimento = Math.hypot(b.x - a.x, b.y - a.y);
  if (comprimento <= 0) throw new ActionError('invalid_params', '"hostWall" tem comprimento zero');
  return { id, comprimento };
}

function abertura(ctx: Parameters<ActionDef['run']>[0], params: Readonly<Record<string, JsonValue>>): ActionResult {
  const p: Project = lerProjeto(ctx);
  const doLote = params.hostWall === undefined ? null : paredeDoLote(params.hostWall);
  const hostId = doLote?.id ?? texto(params.hostId, 'hostId');
  let comprimento = doLote?.comprimento;
  if (comprimento === undefined) {
    const host = p.elements[hostId];
    if (!isWall(host)) {
      throw new ActionError('not_found', `parede hospedeira inexistente: "${hostId}"`, { hostId });
    }
    comprimento = wallLength(host);
  }
  const typeId = texto(params.typeId, 'typeId');
  const tipo = openingTypeById(p, typeId);
  if (!tipo) throw new ActionError('not_found', `tipo de abertura inexistente: "${typeId}"`, { typeId });

  const meio = tipo.width / 2;
  const offset = numeroOpcional(params.offset, 'offset') ?? comprimento / 2;
  if (!(comprimento >= tipo.width)) {
    throw new ActionError(
      'invalid_params',
      `a abertura (${formatQuantity(unitsOf(p), 'length', tipo.width)}) não cabe na parede "${hostId}" (${formatQuantity(unitsOf(p), 'length', comprimento, { decimals: 3 })})`,
      { hostId, width: tipo.width, wallLength: comprimento },
    );
  }
  if (offset - meio < -1e-9 || offset + meio > comprimento + 1e-9) {
    throw new ActionError(
      'invalid_params',
      `offset ${offset} fora da parede: o vão fica de ${offset - meio} a ${offset + meio} numa parede de ${comprimento}`,
      { hostId, offset, min: meio, max: comprimento - meio },
    );
  }

  const opening: Opening = {
    id: ctx.newId('o'),
    kind: tipo.kind,
    typeId,
    hostId,
    offset,
    flipHand: booleano(params.flipHand, 'flipHand', false),
    flipFacing: booleano(params.flipFacing, 'flipFacing', false),
    sillOverride: null,
    mark: textoOpcional(params.mark, 'mark') ?? '',
  };
  return {
    commands: [{ type: 'addOpening', opening }],
    result: { id: opening.id, hostId, offset },
  };
}

/** Ações de abertura registradas no host. */
export const openingActions: readonly ActionDef[] = [
  {
    id: 'abertura.criar',
    group: 'model',
    title: { pt: 'Criar abertura', en: 'Create opening' },
    description: {
      pt: 'Cria uma porta ou janela na parede hospedeira, com o vão centrado no offset pedido.',
      en: 'Creates a door or window in the host wall, with the opening centered at the requested offset.',
    },
    params: PARAMS,
    headless: true,
    mutates: true,
    run: abertura,
  },
];
