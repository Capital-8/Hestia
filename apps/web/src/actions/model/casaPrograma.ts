/**
 * Ação `casa.criar`: gera uma casa completa a partir de um programa de necessidades (quartos, suítes, banheiros,
 * cozinha integrada/separada, lavanderia e telhado opcional). Toda a geometria — paredes externas e internas sem
 * sobreposição, ambientes fechados, laje pelo perímetro externo, pisos sobre a laje pela face interna, forros,
 * portas por regra e janelas sem conflito — é resolvida pelo programa usando o motor do Hestia.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { type Command, type Project, type RoofShape } from '@hestia/model';
import {
  PONTO_SCHEMA,
  afirmarSemErrosNovos,
  booleano,
  lerProjeto,
  nivelDe,
  numeroOpcional,
  ponto,
  texto,
  tipoDe,
} from './common.ts';
import { planejarCasa } from './layoutCasa.ts';
import { anexarTelhado, materializarPavimento, tipoParedeSegura } from './plantaMaterializar.ts';

const FORMAS_TELHADO: readonly RoofShape[] = ['gable', 'hip', 'shed'];

const PARAMS: ParamSchema = {
  type: 'object',
  properties: {
    levelId: { type: 'string', minLength: 1 },
    origem: { ...PONTO_SCHEMA, description: { pt: 'Canto inferior esquerdo da casa (m); padrão {x:0, y:0}.', en: 'House origin (m).' } },
    quartos: { type: 'number', minimum: 0, maximum: 4, description: { pt: 'Total de quartos (0 permitido para térreo social; padrão 2).', en: 'Total bedrooms (0 allowed for social floor; default 2).' } },
    suites: { type: 'number', minimum: 0, maximum: 4, description: { pt: 'Quantidade de suítes; padrão 0.', en: 'Suites count (default 0).' } },
    banheiros: { type: 'number', minimum: 0, maximum: 4, description: { pt: 'Total de banheiros/lavabo; padrão 1.', en: 'Total bathrooms (default 1).' } },
    cozinhaIntegrada: { type: 'boolean', description: { pt: 'Integrar sala e cozinha; padrão false.', en: 'Open-plan living/kitchen (default false).' } },
    lavanderia: { type: 'boolean', description: { pt: 'Incluir área de serviço; padrão false.', en: 'Include laundry (default false).' } },
    largura: { type: 'number', minimum: 3, maximum: 200, description: { pt: 'Largura total externa por eixo (m); ausente = automático.', en: 'Total width (m).' } },
    profundidade: { type: 'number', minimum: 5, maximum: 200, description: { pt: 'Profundidade total por eixo (m); ausente = automático.', en: 'Total depth (m).' } },
    altura: { type: 'number', minimum: 1.5, maximum: 20, description: { pt: 'Altura das paredes (m); ausente = padrão do projeto.', en: 'Wall height (m).' } },
    paredeExternaTipoId: { type: 'string', minLength: 1 },
    paredeInternaTipoId: { type: 'string', minLength: 1 },
    lajeTipoId: { type: 'string', minLength: 1 },
    pisoTipoId: { type: 'string', minLength: 1 },
    comForro: { type: 'boolean', description: { pt: 'Criar forros nos ambientes (padrão true).', en: 'Create ceilings (default true).' } },
    forroTipoId: { type: 'string', minLength: 1 },
    telhado: { type: 'boolean', description: { pt: 'Incluir cobertura e anexar topo das paredes (padrão false).', en: 'Add roof and attach walls (default false).' } },
    telhadoForma: { type: 'string', enum: [...FORMAS_TELHADO], description: { pt: 'Forma do telhado: gable, hip ou shed.', en: 'Roof shape.' } },
    telhadoTipoId: { type: 'string', minLength: 1 },
  },
  required: ['levelId'],
  additionalProperties: false,
};

function criarCasa(ctx: Parameters<ActionDef['run']>[0], params: Readonly<Record<string, JsonValue>>): ActionResult {
  const p: Project = lerProjeto(ctx);
  const nivel = nivelDe(p, params.levelId);
  const origem = params.origem === undefined ? { x: 0, y: 0 } : ponto(params.origem, 'origem');
  const quartos = numeroOpcional(params.quartos, 'quartos') ?? 2;
  const suites = numeroOpcional(params.suites, 'suites') ?? 0;
  const banheiros = numeroOpcional(params.banheiros, 'banheiros') ?? (quartos === 0 ? 1 : Math.max(1, suites));
  const cozinhaIntegrada = booleano(params.cozinhaIntegrada, 'cozinhaIntegrada', false);
  const lavanderia = booleano(params.lavanderia, 'lavanderia', false);
  const comForro = booleano(params.comForro, 'comForro', true);
  const comTelhado = booleano(params.telhado, 'telhado', false);
  const largura = numeroOpcional(params.largura, 'largura');
  const profundidade = numeroOpcional(params.profundidade, 'profundidade');
  const altura = numeroOpcional(params.altura, 'altura') ?? p.defaults.wallHeight;

  const planta = planejarCasa({ origem, quartos, suites, banheiros, cozinhaIntegrada, lavanderia, largura, profundidade, lang: p.lang });

  const extWallTypeId = tipoParedeSegura(p, params.paredeExternaTipoId, p.defaults.wallTypeId, 'paredeExternaTipoId');
  const intWallTypeId = tipoParedeSegura(p, params.paredeInternaTipoId, 'wt_alv9', 'paredeInternaTipoId');
  const lajeTipoId = tipoDe(p.slabTypes, params.lajeTipoId ?? (p.slabTypes.ls_mac12 ? 'ls_mac12' : undefined), 'lajeTipoId', 'tipo de laje');
  const pisoTipoId = tipoDe(p.floorTypes, params.pisoTipoId ?? (p.floorTypes.ft_acab ? 'ft_acab' : undefined), 'pisoTipoId', 'tipo de piso');
  const forroTipoId = comForro ? tipoDe(p.ceilingTypes, params.forroTipoId, 'forroTipoId', 'tipo de forro') : null;

  let telhadoForma: RoofShape = 'gable';
  if (params.telhadoForma !== undefined) {
    const f = texto(params.telhadoForma, 'telhadoForma');
    if (!(FORMAS_TELHADO as readonly string[]).includes(f)) {
      throw new ActionError('invalid_params', `"telhadoForma" inválido: "${f}"`);
    }
    telhadoForma = f as RoofShape;
  }
  const telhadoTipoId = comTelhado ? tipoDe(p.roofTypes, params.telhadoTipoId, 'telhadoTipoId', 'tipo de telhado') : null;

  const sim = structuredClone(p);
  const commands: Command[] = [];
  const mat = materializarPavimento(
    ctx,
    sim,
    commands,
    nivel.id,
    altura,
    planta,
    { extWallTypeId, intWallTypeId, lajeTipoId, pisoTipoId, forroTipoId, comForro },
    'a casa gerada',
  );

  const paredeIds = [...mat.paredePorChave.values()].map((w) => w.id);
  const telhadoId =
    comTelhado && telhadoTipoId
      ? anexarTelhado(ctx, sim, commands, nivel, altura, mat.contornoLaje, paredeIds, telhadoTipoId, telhadoForma)
      : null;

  afirmarSemErrosNovos(p, sim, 'a casa gerada');

  return {
    commands,
    result: {
      largura: planta.largura,
      profundidade: planta.profundidade,
      paredes: paredeIds,
      ambientes: [...mat.ambientes],
      lajeId: mat.lajeId,
      pisos: [...mat.pisos],
      forros: [...mat.forros],
      portas: [...mat.portas],
      janelas: [...mat.janelas],
      ...(telhadoId ? { telhadoId } : {}),
    },
  };
}

/** Ação de alto nível para criar uma casa completa a partir de um programa arquitetônico. */
export const houseActions: readonly ActionDef[] = [
  {
    id: 'casa.criar',
    group: 'model',
    title: { pt: 'Criar casa a partir de programa', en: 'Create house from program' },
    description: {
      pt: 'Gera uma residência térrea completa a partir de parâmetros do programa (quartos, suítes, banheiros, cozinha integrada, lavanderia, telhado): paredes externas/internas fechadas, ambientes, laje no perímetro externo, pisos sobre a laje, forros, portas posicionadas por regra e janelas.',
      en: 'Generates a complete single-story house from a room program with closed walls, rooms, outer-perimeter slab, inner-face floors/ceilings, rule-placed doors and windows.',
    },
    params: PARAMS,
    headless: true,
    mutates: true,
    run: criarCasa,
  },
];
