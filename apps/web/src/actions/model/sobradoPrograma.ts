/**
 * Ação `sobrado.criar`: gera um sobrado completo de 2 pavimentos alinhados (térreo social + superior íntimo),
 * escada escolhida pelo espaço ('U', 'L' ou 'reta'), vão aberto automaticamente na laje superior, guarda-corpo
 * na borda do vão e prumadas hidráulicas empilhadas.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { resolveStairOne, riserCountFor, treadFor, treadRuleOf } from '@hestia/engine';
import {
  isStair,
  levelAbove,
  makeGuardaCorpo,
  makeLevel,
  makeStair,
  type Command,
  type HospedeiroManual,
  type Level,
  type Project,
  type RoofShape,
} from '@hestia/model';
import { componentesDe, direcao } from '../circulation/common.ts';
import { gerarPartesEscada } from '../circulation/escadasFormas.ts';
import {
  PONTO_SCHEMA,
  afirmarSemErrosNovos,
  applyCommand,
  booleano,
  lerProjeto,
  nivelDe,
  numeroOpcional,
  ponto,
  texto,
  tipoDe,
} from './common.ts';
import { planejarSobrado, type FormatoEscadaSobrado } from './layoutSobrado.ts';
import { anexarTelhado, materializarPavimento, tipoParedeSegura } from './plantaMaterializar.ts';

const FORMAS_TELHADO: readonly RoofShape[] = ['gable', 'hip', 'shed'];
const FORMATOS_ESCADA: readonly FormatoEscadaSobrado[] = ['auto', 'reta', 'L', 'U'];

const PARAMS: ParamSchema = {
  type: 'object',
  properties: {
    terreoLevelId: { type: 'string', minLength: 1, description: { pt: 'Nível do térreo (ausente = menor cota).', en: 'Ground floor level id.' } },
    superiorLevelId: { type: 'string', minLength: 1, description: { pt: 'Nível superior (ausente = nível acima ou cria Pavimento 2).', en: 'Upper floor level id.' } },
    origem: { ...PONTO_SCHEMA, description: { pt: 'Canto inferior esquerdo (m); padrão {x:0, y:0}.', en: 'Origin (m).' } },
    quartosTerreo: { type: 'number', minimum: 0, maximum: 2, description: { pt: 'Quartos no térreo (0 permitido; padrão 0).', en: 'Ground bedrooms (default 0).' } },
    quartosSuperior: { type: 'number', minimum: 1, maximum: 4, description: { pt: 'Quartos no pavimento superior (inclui suítes; padrão 3).', en: 'Upper bedrooms (default 3).' } },
    suites: { type: 'number', minimum: 0, maximum: 4, description: { pt: 'Quantidade de suítes no superior; padrão 1.', en: 'Upper suites count (default 1).' } },
    banheirosSuperior: { type: 'number', minimum: 1, maximum: 4, description: { pt: 'Total de banheiros no superior; padrão >= 1.', en: 'Upper bathrooms total.' } },
    cozinhaIntegrada: { type: 'boolean', description: { pt: 'Integrar sala e cozinha; padrão false.', en: 'Open-plan living/kitchen.' } },
    lavabo: { type: 'boolean', description: { pt: 'Incluir lavabo no térreo (padrão true).', en: 'Include ground powder room (default true).' } },
    lavanderia: { type: 'boolean', description: { pt: 'Incluir área de serviço no térreo (padrão false).', en: 'Include laundry (default false).' } },
    escadaFormato: { type: 'string', enum: [...FORMATOS_ESCADA], description: { pt: 'Formato da escada: auto, reta, L ou U (padrão auto).', en: 'Stair shape.' } },
    largura: { type: 'number', minimum: 6, maximum: 200, description: { pt: 'Largura externa por eixo (m); ausente = automático.', en: 'Total width (m).' } },
    profundidade: { type: 'number', minimum: 7, maximum: 200, description: { pt: 'Profundidade por eixo (m); ausente = automático.', en: 'Total depth (m).' } },
    altura: { type: 'number', minimum: 2.4, maximum: 10, description: { pt: 'Altura das paredes (m); ausente = padrão do projeto.', en: 'Wall height (m).' } },
    paredeExternaTipoId: { type: 'string', minLength: 1 },
    paredeInternaTipoId: { type: 'string', minLength: 1 },
    lajeTipoId: { type: 'string', minLength: 1 },
    pisoTipoId: { type: 'string', minLength: 1 },
    comForro: { type: 'boolean', description: { pt: 'Criar forros (padrão true).', en: 'Create ceilings (default true).' } },
    forroTipoId: { type: 'string', minLength: 1 },
    escadaTipoId: { type: 'string', minLength: 1 },
    guardaCorpoTipoId: { type: 'string', minLength: 1 },
    telhado: { type: 'boolean', description: { pt: 'Incluir cobertura sobre o pavimento superior (padrão false).', en: 'Add roof above upper floor.' } },
    telhadoForma: { type: 'string', enum: [...FORMAS_TELHADO], description: { pt: 'Forma do telhado: gable, hip ou shed.', en: 'Roof shape.' } },
    telhadoTipoId: { type: 'string', minLength: 1 },
  },
  additionalProperties: false,
};

function nivelTerreo(p: Project, valor: JsonValue | undefined): Level {
  if (valor !== undefined) return nivelDe(p, valor, 'terreoLevelId');
  const ordenado = [...p.levels].sort((a, b) => a.elevation - b.elevation);
  const lv0 = ordenado.find((l) => l.id === 'lv_0') ?? ordenado[0];
  if (!lv0) throw new ActionError('not_found', 'o projeto não possui nenhum pavimento');
  return lv0;
}

function formatoEscadaDe(valor: JsonValue | undefined): FormatoEscadaSobrado {
  if (valor === undefined) return 'auto';
  const s = texto(valor, 'escadaFormato');
  if (!(FORMATOS_ESCADA as readonly string[]).includes(s)) {
    throw new ActionError('invalid_params', `"escadaFormato" inválido: "${s}"`);
  }
  return s as FormatoEscadaSobrado;
}

function criarSobrado(ctx: Parameters<ActionDef['run']>[0], params: Readonly<Record<string, JsonValue>>): ActionResult {
  const p = lerProjeto(ctx);
  const sim = structuredClone(p);
  const commands: Command[] = [];

  const terreo = nivelTerreo(sim, params.terreoLevelId);
  let superior: Level;
  let nivelSuperiorCriado = false;
  if (params.superiorLevelId !== undefined) {
    superior = nivelDe(sim, params.superiorLevelId, 'superiorLevelId');
    if (superior.elevation <= terreo.elevation + 1.5) {
      throw new ActionError('invalid_params', '"superiorLevelId" precisa estar acima do térreo');
    }
  } else {
    const acima = levelAbove(sim, terreo.id);
    if (acima && acima.elevation > terreo.elevation + 1.5) {
      superior = acima;
    } else {
      superior = makeLevel({ id: ctx.newId('lv'), name: 'Pavimento 2', elevation: terreo.elevation + 3 });
      const cmdLv: Command = { type: 'upsertLevel', level: superior };
      applyCommand(sim, cmdLv);
      commands.push(cmdLv);
      nivelSuperiorCriado = true;
    }
  }

  const origem = params.origem === undefined ? { x: 0, y: 0 } : ponto(params.origem, 'origem');
  const quartosTerreo = numeroOpcional(params.quartosTerreo, 'quartosTerreo') ?? 0;
  const quartosSuperior = numeroOpcional(params.quartosSuperior, 'quartosSuperior') ?? 3;
  const suites = numeroOpcional(params.suites, 'suites') ?? Math.min(1, quartosSuperior);
  const banheirosSuperior = numeroOpcional(params.banheirosSuperior, 'banheirosSuperior') ?? Math.max(1, suites);
  const cozinhaIntegrada = booleano(params.cozinhaIntegrada, 'cozinhaIntegrada', false);
  const lavabo = booleano(params.lavabo, 'lavabo', true);
  const lavanderia = booleano(params.lavanderia, 'lavanderia', false);
  const comForro = booleano(params.comForro, 'comForro', true);
  const comTelhado = booleano(params.telhado, 'telhado', false);
  const largura = numeroOpcional(params.largura, 'largura');
  const profundidade = numeroOpcional(params.profundidade, 'profundidade');
  const escadaFormato = formatoEscadaDe(params.escadaFormato);

  const rise = superior.elevation - terreo.elevation;
  const altura = numeroOpcional(params.altura, 'altura') ?? Math.min(p.defaults.wallHeight, rise);

  const escadaTipoId = tipoDe(sim.stairTypes, params.escadaTipoId, 'escadaTipoId', 'tipo de escada');
  const stTipo = sim.stairTypes[escadaTipoId]!;
  const espelhos = riserCountFor(rise, stTipo.maxRiser);
  const piso = treadFor(rise / espelhos, treadRuleOf(stTipo));

  const planta = planejarSobrado({
    origem,
    cozinhaIntegrada,
    lavabo,
    lavanderia,
    quartosTerreo,
    quartosSuperior,
    suites,
    banheirosSuperior,
    escadaFormato,
    espelhos,
    piso,
    largura,
    profundidade,
    lang: p.lang,
  });

  const tipos = {
    extWallTypeId: tipoParedeSegura(sim, params.paredeExternaTipoId, p.defaults.wallTypeId, 'paredeExternaTipoId'),
    intWallTypeId: tipoParedeSegura(sim, params.paredeInternaTipoId, 'wt_alv9', 'paredeInternaTipoId'),
    lajeTipoId: tipoDe(sim.slabTypes, params.lajeTipoId ?? (sim.slabTypes.ls_mac12 ? 'ls_mac12' : undefined), 'lajeTipoId', 'tipo de laje'),
    pisoTipoId: tipoDe(sim.floorTypes, params.pisoTipoId ?? (sim.floorTypes.ft_acab ? 'ft_acab' : undefined), 'pisoTipoId', 'tipo de piso'),
    forroTipoId: comForro ? tipoDe(sim.ceilingTypes, params.forroTipoId, 'forroTipoId', 'tipo de forro') : null,
    comForro,
  };
  const guardaCorpoTipoId = tipoDe(sim.tiposGuardaCorpo ?? {}, params.guardaCorpoTipoId, 'guardaCorpoTipoId', 'tipo de guarda-corpo');

  let telhadoForma: RoofShape = 'gable';
  if (params.telhadoForma !== undefined) {
    const f = texto(params.telhadoForma, 'telhadoForma');
    if (!(FORMAS_TELHADO as readonly string[]).includes(f)) {
      throw new ActionError('invalid_params', `"telhadoForma" inválido: "${f}"`);
    }
    telhadoForma = f as RoofShape;
  }
  const telhadoTipoId = comTelhado ? tipoDe(sim.roofTypes, params.telhadoTipoId, 'telhadoTipoId', 'tipo de telhado') : null;

  const resTer = materializarPavimento(ctx, sim, commands, terreo.id, altura, planta.terreo, tipos, 'o térreo do sobrado');
  const resSup = materializarPavimento(ctx, sim, commands, superior.id, altura, planta.superior, tipos, 'o pavimento superior do sobrado');

  const partes = gerarPartesEscada({
    formato: planta.escada.formato,
    base: planta.escada.base,
    dir: direcao(planta.escada.rotation),
    rotation: planta.escada.rotation,
    width: planta.escada.width,
    espelhos,
    piso,
    turn: planta.escada.turn,
    landingDepth: planta.escada.landingDepth,
    gap: planta.escada.gap,
    risersFirst: planta.escada.risersFirst,
  });

  const stair = makeStair({
    id: ctx.newId('st'),
    typeId: escadaTipoId,
    levelId: terreo.id,
    topLevelId: superior.id,
    height: rise,
    openingMode: 'full',
    openingRect: planta.escada.openingRect,
    openingMargin: planta.escada.openingMargin,
    components: componentesDe(partes, (pref) => ctx.newId(pref)),
  });
  const stCmd: Command = { type: 'addStair', stair };
  applyCommand(sim, stCmd);
  commands.push(stCmd);

  const stSim = sim.elements[stair.id];
  const stRes = isStair(stSim) ? resolveStairOne(sim, stSim) : null;
  const errosCroqui = stRes?.issues.filter((i) => i.severity === 'error') ?? [];
  if (errosCroqui.length > 0) {
    throw new ActionError('invalid_params', `croqui da escada do sobrado inválido: ${errosCroqui.map((i) => i.message).join('; ')}`);
  }

  const hosp: HospedeiroManual = {
    tipo: 'manual',
    uso: 'borda-laje',
    caminho: planta.escada.guardaCaminho.map((q) => ({ x: q.x, y: q.y, dz: 0 })),
    fechado: false,
    ladoDeslocamento: 'esquerdo',
  };
  const guarda = makeGuardaCorpo({
    id: ctx.newId('gc'),
    levelId: superior.id,
    typeId: guardaCorpoTipoId,
    hospedeiro: hosp,
  });
  const gcCmd: Command = { type: 'addGuardaCorpo', guardaCorpo: guarda };
  applyCommand(sim, gcCmd);
  commands.push(gcCmd);

  const paredesSup = [...resSup.paredePorChave.values()].map((w) => w.id);
  const telhadoId =
    comTelhado && telhadoTipoId
      ? anexarTelhado(ctx, sim, commands, superior, altura, resSup.contornoLaje, paredesSup, telhadoTipoId, telhadoForma)
      : null;

  afirmarSemErrosNovos(p, sim, 'o sobrado gerado');

  return {
    commands,
    result: {
      largura: planta.largura,
      profundidade: planta.profundidade,
      terreoLevelId: terreo.id,
      superiorLevelId: superior.id,
      nivelSuperiorCriado,
      escadaId: stair.id,
      escadaFormato: planta.escada.formato,
      espelhos,
      guardaCorpoId: guarda.id,
      terreo: {
        ambientes: [...resTer.ambientes],
        lajeId: resTer.lajeId,
        portas: [...resTer.portas],
        janelas: [...resTer.janelas],
      },
      superior: {
        ambientes: [...resSup.ambientes],
        lajeId: resSup.lajeId,
        portas: [...resSup.portas],
        janelas: [...resSup.janelas],
      },
      ...(telhadoId ? { telhadoId } : {}),
    },
  };
}

/** Ação de alto nível para criar um sobrado completo de 2 pavimentos alinhados. */
export const sobradoActions: readonly ActionDef[] = [
  {
    id: 'sobrado.criar',
    group: 'model',
    title: { pt: 'Criar sobrado completo', en: 'Create 2-story house (sobrado)' },
    description: {
      pt: 'Gera um sobrado completo de 2 pavimentos alinhados: térreo social (sala, cozinha, lavabo, lavanderia e quarto térreo opcionais), superior íntimo (quartos, suítes e banheiros com prumadas empilhadas), escada dimensionada (reta, L ou U), vão aberto automaticamente na laje superior e guarda-corpo na borda.',
      en: 'Generates a complete aligned 2-story house with ground social rooms, upper bedrooms/suites, stacked wet rooms, sized stair, automatic upper slab opening, and guardrail.',
    },
    params: PARAMS,
    headless: true,
    mutates: true,
    run: criarSobrado,
  },
];
