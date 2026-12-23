/**
 * Ação `sobrado.criar`: sobrado completo de 2 pavimentos sobre o mesmo contorno. Por padrão usa o gerador de
 * `projeto/` (várias plantas pontuadas, escada em U, varanda e garagem); com `escadaFormato` "L" ou "reta" usa o
 * planejador de faixas, que aceita esses formatos.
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
  floorTypeThickness,
  wallThicknessOf,
} from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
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
import { CAMPOS_ACABAMENTO, FORMAS_TELHADO, telhadoDe, tiposDeConstrucao } from './casaPrograma.ts';
import { planejarSobrado, type FormatoEscadaSobrado } from './layoutSobrado.ts';
import { montarPlanoEscadaSobrado, type PlanoEscadaSobrado } from './layoutSobradoAux.ts';
import { anexarTelhado, materializarPavimento, tipoParedeSegura } from './plantaMaterializar.ts';
import type { Trecho } from './projeto/geometria.ts';
import { destacarEntrada, estiloDaFachada, pintarAmbientes, pintarFachada, pintarPontas, pisosPorUso } from './projeto/acabamentos.ts';
import { contornoDe, espessuraDaLaje, materializarPlano, vigasDeTransicao } from './projeto/materializar.ts';
import { materializarMoveis } from './projeto/mobilia/materializar.ts';
import { CAMPOS_PROGRAMA, PROGRAMA_EMBRULHADO, comprimentoEscadaU, escolherSolucao, implantar, semEmbrulho } from './projeto/programa.ts';
import { contagens, linhasDeAmbientes, resumoDaCasa } from './projeto/resultado.ts';

const FORMATOS_ESCADA: readonly FormatoEscadaSobrado[] = ['auto', 'reta', 'L', 'U'];

const PARAMS: ParamSchema = {
  type: 'object',
  properties: {
    terreoLevelId: { type: 'string', minLength: 1, description: { pt: 'Nível do térreo (ausente = menor cota).', en: 'Ground floor level id.' } },
    levelId: { type: 'string', minLength: 1, description: { pt: 'Apelido de "terreoLevelId".', en: 'Alias of terreoLevelId.' } },
    superiorLevelId: { type: 'string', minLength: 1, description: { pt: 'Nível superior (ausente = nível acima ou cria Pavimento 2).', en: 'Upper floor level id.' } },
    origem: { ...PONTO_SCHEMA, description: { pt: 'Canto inferior esquerdo da área construível (m); ausente = pelo terreno.', en: 'Origin (m).' } },
    ...CAMPOS_PROGRAMA,
    programa: PROGRAMA_EMBRULHADO,
    ...CAMPOS_ACABAMENTO,
    escadaFormato: { type: 'string', enum: [...FORMATOS_ESCADA], description: { pt: 'Formato da escada: auto (U), L ou reta.', en: 'Stair shape.' } },
    escadaTipoId: { type: 'string', minLength: 1 },
    guardaCorpoTipoId: { type: 'string', minLength: 1 },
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

interface Niveis {
  readonly p: Project;
  readonly sim: Project;
  readonly commands: Command[];
  readonly terreo: Level;
  readonly superior: Level;
  readonly nivelSuperiorCriado: boolean;
}

function prepararNiveis(ctx: Parameters<ActionDef['run']>[0], params: Readonly<Record<string, JsonValue>>): Niveis {
  const p = lerProjeto(ctx);
  const sim = structuredClone(p);
  const commands: Command[] = [];
  const terreo = nivelTerreo(sim, params.terreoLevelId ?? params.levelId);
  if (params.superiorLevelId !== undefined) {
    const superior = nivelDe(sim, params.superiorLevelId, 'superiorLevelId');
    if (superior.elevation <= terreo.elevation + 1.5) {
      throw new ActionError('invalid_params', '"superiorLevelId" precisa estar acima do térreo');
    }
    return { p, sim, commands, terreo, superior, nivelSuperiorCriado: false };
  }
  const acima = levelAbove(sim, terreo.id);
  if (acima && acima.elevation > terreo.elevation + 1.5) {
    return { p, sim, commands, terreo, superior: acima, nivelSuperiorCriado: false };
  }
  const superior = makeLevel({ id: ctx.newId('lv'), name: 'Pavimento 2', elevation: terreo.elevation + 3 });
  const cmdLv: Command = { type: 'upsertLevel', level: superior };
  applyCommand(sim, cmdLv);
  commands.push(cmdLv);
  return { p, sim, commands, terreo, superior, nivelSuperiorCriado: true };
}

function adicionarEscada(
  ctx: Parameters<ActionDef['run']>[0],
  sim: Project,
  commands: Command[],
  plano: PlanoEscadaSobrado,
  o: { terreo: Level; superior: Level; escadaTipoId: string; espelhos: number; piso: number },
): string {
  const partes = gerarPartesEscada({
    formato: plano.formato,
    base: plano.base,
    dir: direcao(plano.rotation),
    rotation: plano.rotation,
    width: plano.width,
    espelhos: o.espelhos,
    piso: o.piso,
    turn: plano.turn,
    landingDepth: plano.landingDepth,
    gap: plano.gap,
    risersFirst: plano.risersFirst,
  });
  const stair = makeStair({
    id: ctx.newId('st'),
    typeId: o.escadaTipoId,
    levelId: o.terreo.id,
    topLevelId: o.superior.id,
    height: o.superior.elevation - o.terreo.elevation,
    openingMode: 'full',
    openingRect: plano.openingRect,
    openingMargin: plano.openingMargin,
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
  return stair.id;
}

function adicionarGuarda(
  ctx: Parameters<ActionDef['run']>[0],
  sim: Project,
  commands: Command[],
  levelId: string,
  typeId: string,
  caminho: readonly Vec2[],
): string {
  const hosp: HospedeiroManual = {
    tipo: 'manual',
    uso: 'borda-laje',
    caminho: caminho.map((q) => ({ x: q.x, y: q.y, dz: 0 })),
    fechado: false,
    ladoDeslocamento: 'esquerdo',
  };
  const guarda = makeGuardaCorpo({ id: ctx.newId('gc'), levelId, typeId, hospedeiro: hosp });
  const cmd: Command = { type: 'addGuardaCorpo', guardaCorpo: guarda };
  applyCommand(sim, cmd);
  commands.push(cmd);
  return guarda.id;
}

const LARGURA_ESCADA = 0.95;
const VAO_ENTRE_LANCES = 0.1;
const FAIXA_MORTA_NO_PE = 1.2;

/** Guarda-corpo do furo: a borda de cima sobre o lance de saída e as laterais sem parede do pavimento superior. */
function guardasDoFuro(paredes: readonly Trecho[], x0: number, y0: number, topo: number): Vec2[][] {
  const temParede = (x: number): boolean =>
    paredes.some((t) => {
      if (t.tipo === 'aberta' || Math.abs(t.a.x - t.b.x) > 1e-6) return false;
      const cobre = Math.min(Math.max(t.a.y, t.b.y), topo) - Math.max(Math.min(t.a.y, t.b.y), y0);
      return Math.abs(t.a.x - x) < 0.3 && cobre > (topo - y0) / 2;
    });
  const esquerda = x0 + 0.14;
  const direita = x0 + 0.22 + 2 * LARGURA_ESCADA + VAO_ENTRE_LANCES + 0.08;
  const paredeEsquerda = temParede(esquerda);
  const bordas: Vec2[][] = [
    [{ x: paredeEsquerda ? x0 + 0.1 : esquerda, y: topo }, { x: x0 + 0.22 + LARGURA_ESCADA + VAO_ENTRE_LANCES / 2, y: topo }],
  ];
  // Faixa estreita entre o começo do furo e a parede da frente: a lateral segue até a parede e a fecha.
  const pe = (x: number): number => {
    const faces = paredes
      .filter((t) => t.tipo !== 'aberta' && Math.abs(t.a.y - t.b.y) < 1e-6 && x >= Math.min(t.a.x, t.b.x) - 0.01 && x <= Math.max(t.a.x, t.b.x) + 0.01)
      .map((t) => t.a.y)
      .filter((y) => y < y0 - 0.02 && y > y0 - FAIXA_MORTA_NO_PE);
    return faces.length ? Math.max(...faces) + 0.055 : y0;
  };
  if (!paredeEsquerda) bordas.push([{ x: esquerda, y: pe(esquerda) }, { x: esquerda, y: topo }]);
  if (!temParede(direita)) bordas.push([{ x: direita, y: topo }, { x: direita, y: pe(direita) }]);
  return bordas;
}

function criarSobradoGerado(ctx: Parameters<ActionDef['run']>[0], params: Readonly<Record<string, JsonValue>>): ActionResult {
  const { p, sim, commands, terreo, superior, nivelSuperiorCriado } = prepararNiveis(ctx, params);
  const rise = superior.elevation - terreo.elevation;
  const altura = numeroOpcional(params.altura, 'altura') ?? Math.min(p.defaults.wallHeight, rise);
  const escadaTipoId = tipoDe(sim.stairTypes, params.escadaTipoId, 'escadaTipoId', 'tipo de escada');
  const stTipo = sim.stairTypes[escadaTipoId]!;
  const espelhos = riserCountFor(rise, stTipo.maxRiser);
  const piso = treadFor(rise / espelhos, treadRuleOf(stTipo));
  const uLen = comprimentoEscadaU(sim, rise, escadaTipoId);

  const escolha = escolherSolucao(sim, params, { levelId: terreo.id, pavimentos: 2, comprimentoEscada: uLen });
  const { planta, geometrias } = escolha.solucao;
  const [baixo, alto] = [planta.pavimentos[0]!, planta.pavimentos[1]!];
  const tipos = tiposDeConstrucao(sim, params);
  const guardaCorpoTipoId = tipoDe(sim.tiposGuardaCorpo ?? {}, params.guardaCorpoTipoId, 'guardaCorpoTipoId', 'tipo de guarda-corpo');
  const retsBaixo = baixo.comodos.flatMap((c) => c.rets);
  const retsAlto = alto.comodos.flatMap((c) => c.rets);

  const pisoDoUso = params.pisoTipoId === undefined ? { pisoDoUso: pisosPorUso(sim, commands, tipos.pisoTipoId) } : {};
  // Parede do térreo sobe até a face de baixo da laje de cima: sem a fresta que mostrava o miolo da alvenaria.
  const alturaTerreo = params.altura === undefined ? Math.max(altura, rise - espessuraDaLaje(sim, tipos.lajeTipoId)) : altura;
  const resTer = materializarPlano(ctx, sim, commands, baixo, geometrias[0]!, {
    levelId: terreo.id,
    altura: alturaTerreo,
    desloca: escolha.desloca,
    tipos,
    ...pisoDoUso,
    coberto: retsBaixo,
    vaoEscada: planta.escada?.vao,
  });
  // A laje de cima cobre também o que o térreo tem fora do pavimento superior.
  const resSup = materializarPlano(ctx, sim, commands, alto, geometrias[1]!, {
    levelId: superior.id,
    altura,
    desloca: escolha.desloca,
    tipos,
    ...pisoDoUso,
    coberto: [...retsAlto, ...retsBaixo],
    guardaCorpoTipoId,
    vaoEscada: planta.escada?.vao,
  });
  const apoioDasVigas = { levelId: terreo.id, altura: alturaTerreo, pavimento: baixo, geometria: geometrias[0]!, pilares: resTer.pilares };
  const vigas = vigasDeTransicao(ctx, sim, commands, apoioDasVigas, { levelId: superior.id, geometria: geometrias[1]! }, escolha.desloca);

  const moveis = [escolha.solucao.moveis?.[0] ?? [], escolha.solucao.moveis?.[1] ?? []] as const;
  const pavimentos = [
    { pavimento: baixo, geometria: geometrias[0]!, criado: resTer },
    { pavimento: alto, geometria: geometrias[1]!, criado: resSup },
  ];
  pavimentos.forEach((q, i) => {
    pintarAmbientes(sim, commands, q.pavimento, q.geometria, q.criado.paredePorTrecho, moveis[i]!);
    pintarPontas(sim, commands, q.geometria, q.criado.paredePorTrecho);
  });
  const estilo = estiloDaFachada([...baixo.comodos, ...alto.comodos]);
  for (const q of pavimentos) pintarFachada(sim, commands, q.pavimento.comodos, q.geometria, q.criado.paredePorTrecho, estilo.corpo);
  destacarEntrada(
    sim,
    commands,
    pavimentos.map((q) => ({ geometria: q.geometria, comodos: q.pavimento.comodos, paredePorTrecho: q.criado.paredePorTrecho })),
    estilo.destaque,
  );

  const vao = planta.escada!.vao;
  // Os dois lances ficam no meio do vão: sobra a mesma folga para a parede de cada lado.
  const x0 = vao.x0 + escolha.desloca.x - 0.045;
  const y0 = vao.y0 + escolha.desloca.y;
  // O lance de chegada leva o degrau a mais: assim a borda do furo fica rente ao último espelho.
  const primeiro = Math.floor(espelhos / 2);
  const plano = montarPlanoEscadaSobrado({
    formato: 'U',
    x0,
    y0,
    y1: y0,
    uLen: uLen - (espelhos % 2 === 1 ? piso : 0),
    retaLen: 0,
    n1U: primeiro,
    n1L: 0,
    n2L: 0,
    piso,
    wEscada: LARGURA_ESCADA,
    patamar: LARGURA_ESCADA,
    gapU: VAO_ENTRE_LANCES,
  });
  const escadaId = adicionarEscada(ctx, sim, commands, plano, { terreo, superior, escadaTipoId, espelhos, piso });
  const paredesLocais = geometrias[1]!.trechos.map((t) => ({
    ...t,
    a: { x: t.a.x + escolha.desloca.x, y: t.a.y + escolha.desloca.y },
    b: { x: t.b.x + escolha.desloca.x, y: t.b.y + escolha.desloca.y },
  }));
  const [guardaCorpoId] = guardasDoFuro(paredesLocais, x0, y0, y0 + 0.22 + uLen + 0.08).map((caminho) =>
    adicionarGuarda(ctx, sim, commands, superior.id, guardaCorpoTipoId, caminho),
  );

  // O telhado cobre só o pavimento de cima; garagem e varanda que passam dele ficam sob a própria laje.
  const contornoAlto = contornoDe(retsAlto, wallThicknessOf(sim.wallTypes[tipos.extWallTypeId]!) / 2, escolha.desloca);
  const telhado = telhadoDe(sim, { ...(sim.roofTypes[estilo.telhado] ? { telhadoTipoId: estilo.telhado } : {}), ...params }, contornoAlto.length);
  const telhadoId = telhado
    ? anexarTelhado(ctx, sim, commands, superior, altura, contornoAlto, resSup.paredes, telhado.tipoId, telhado.forma)
    : null;
  const mobilia = booleano(params.mobiliar, 'mobiliar', false)
    ? [terreo, superior].map((nivel, i) => materializarMoveis(ctx, sim, commands, nivel.id, moveis[i]!, escolha.desloca, floorTypeThickness(sim.floorTypes[tipos.pisoTipoId]!)).componentes.length)
    : null;

  const implantacao = implantar(sim, params, escolha, terreo.id, ctx.newId);
  for (const c of implantacao.commands) {
    applyCommand(sim, c);
    commands.push(c);
  }

  afirmarSemErrosNovos(p, sim, 'o sobrado gerado');

  return {
    commands,
    result: {
      ...resumoDaCasa({ ...escolha, premissas: [...escolha.premissas, ...implantacao.premissas] }),
      tipologia: planta.tipologia,
      terreoLevelId: terreo.id,
      superiorLevelId: superior.id,
      nivelSuperiorCriado,
      escadaId,
      escadaFormato: 'U',
      espelhos,
      ...(guardaCorpoId ? { guardaCorpoId } : {}),
      ...(vigas.length ? { vigas: vigas.length } : {}),
      terreo: { ambientes: linhasDeAmbientes(resTer), criados: contagens(resTer), lajeId: resTer.lajeId },
      superior: { ambientes: linhasDeAmbientes(resSup), criados: contagens(resSup), lajeId: resSup.lajeId },
      ...(telhadoId ? { telhadoId } : {}),
      ...(mobilia ? { moveis: mobilia[0]! + mobilia[1]! } : {}),
    },
  };
}

function criarSobrado(ctx: Parameters<ActionDef['run']>[0], params: Readonly<Record<string, JsonValue>>): ActionResult {
  const escadaFormato = formatoEscadaDe(params.escadaFormato);
  if (escadaFormato !== 'L' && escadaFormato !== 'reta') return criarSobradoGerado(ctx, params);
  const { p, sim, commands, terreo, superior, nivelSuperiorCriado } = prepararNiveis(ctx, params);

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

  const escadaId = adicionarEscada(ctx, sim, commands, planta.escada, { terreo, superior, escadaTipoId, espelhos, piso });
  const guardaCorpoId = adicionarGuarda(ctx, sim, commands, superior.id, guardaCorpoTipoId, planta.escada.guardaCaminho);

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
      escadaId,
      escadaFormato: planta.escada.formato,
      espelhos,
      guardaCorpoId,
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
      pt: 'Cria em uma única chamada um sobrado completo e pronto: térreo social, pavimento íntimo, escada, guarda-corpo, varandas, garagem, lajes, pisos, forros e cobertura; várias plantas são pontuadas e a melhor é construída. Depois dela não é preciso consultar nem ajustar elementos.',
      en: 'Generates a complete aligned 2-story house with ground social rooms, upper bedrooms/suites, stacked wet rooms, sized stair, automatic upper slab opening, and guardrail.',
    },
    params: PARAMS,
    headless: true,
    mutates: true,
    run: (ctx, params) => criarSobrado(ctx, semEmbrulho(params)),
  },
];
