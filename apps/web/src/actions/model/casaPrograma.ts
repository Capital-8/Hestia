/**
 * Ação `casa.criar`: casa térrea completa a partir do programa de necessidades. O gerador de `projeto/` monta várias
 * plantas (núcleo, em L com ala, compacta) dentro do terreno menos os recuos, dá nota a cada uma e constrói a melhor:
 * paredes, ambientes, laje, pisos, forros, portas, janelas, pilares das varandas e cobertura.
 */

import { ActionError, type ActionContext, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { applyCommand, beamTypeMap, columnTypeMap, floorTypeThickness, makeBeam, type Command, type Project, type RoofShape, type Vec2 } from '@hestia/model';
import { PONTO_SCHEMA, afirmarSemErrosNovos, booleano, lerProjeto, nivelDe, numeroOpcional, texto, tipoDe } from './common.ts';
import { anexarTelhado, tipoParedeSegura, type TiposConstrucao } from './plantaMaterializar.ts';
import { destacarEntrada, estiloDaFachada, pintarAmbientes, pintarFachada, pintarPontas, pisosPorUso } from './projeto/acabamentos.ts';
import type { GeometriaPavimento } from './projeto/geometria.ts';
import { materializarPlano } from './projeto/materializar.ts';
import { materializarMoveis } from './projeto/mobilia/materializar.ts';
import { CAMPOS_PROGRAMA, PROGRAMA_EMBRULHADO, escolherSolucao, implantar, semEmbrulho } from './projeto/programa.ts';
import { contagens, linhasDeAmbientes, resumoDaCasa } from './projeto/resultado.ts';
import { r4 } from './projeto/tipos.ts';
import { apoiarVaos } from './projeto/vaos.ts';

export const FORMAS_TELHADO: readonly RoofShape[] = ['gable', 'hip', 'shed'];

/** Campos de acabamento comuns a `casa.criar` e `sobrado.criar`. */
export const CAMPOS_ACABAMENTO: Readonly<Record<string, ParamSchema>> = {
  altura: { type: 'number', minimum: 2.4, maximum: 10, description: { pt: 'Altura das paredes (m); ausente = padrão do projeto.', en: 'Wall height (m).' } },
  paredeExternaTipoId: { type: 'string', minLength: 1 },
  paredeInternaTipoId: { type: 'string', minLength: 1 },
  lajeTipoId: { type: 'string', minLength: 1 },
  pisoTipoId: { type: 'string', minLength: 1 },
  comForro: { type: 'boolean', description: { pt: 'Criar forros (padrão true).', en: 'Create ceilings (default true).' } },
  forroTipoId: { type: 'string', minLength: 1 },
  telhado: { type: 'boolean', description: { pt: 'Cobertura com topo das paredes anexado (padrão true).', en: 'Roof (default true).' } },
  telhadoForma: { type: 'string', enum: [...FORMAS_TELHADO] },
  telhadoTipoId: { type: 'string', minLength: 1 },
  mobiliar: { type: 'boolean', description: { pt: 'Colocar móveis, louças e luminárias nos lugares previstos na planta (padrão false).', en: 'Place furniture, fixtures and lights (default false).' } },
};

export function tiposDeConstrucao(p: Project, params: Readonly<Record<string, JsonValue>>): TiposConstrucao {
  const comForro = booleano(params.comForro, 'comForro', true);
  return {
    extWallTypeId: tipoParedeSegura(p, params.paredeExternaTipoId, p.defaults.wallTypeId, 'paredeExternaTipoId'),
    intWallTypeId: tipoParedeSegura(p, params.paredeInternaTipoId, 'wt_alv9', 'paredeInternaTipoId'),
    lajeTipoId: tipoDe(p.slabTypes, params.lajeTipoId ?? (p.slabTypes.ls_mac12 ? 'ls_mac12' : undefined), 'lajeTipoId', 'tipo de laje'),
    pisoTipoId: tipoDe(p.floorTypes, params.pisoTipoId ?? (p.floorTypes.ft_acab ? 'ft_acab' : undefined), 'pisoTipoId', 'tipo de piso'),
    forroTipoId: comForro ? tipoDe(p.ceilingTypes, params.forroTipoId, 'forroTipoId', 'tipo de forro') : null,
    comForro,
  };
}

/** Telhado pedido: forma explícita, ou duas águas no retângulo e quatro águas no contorno recortado. */
export function telhadoDe(
  p: Project,
  params: Readonly<Record<string, JsonValue>>,
  vertices: number,
): { tipoId: string; forma: RoofShape } | null {
  let forma: RoofShape = vertices === 4 ? 'gable' : 'hip';
  if (params.telhadoForma !== undefined) {
    const f = texto(params.telhadoForma, 'telhadoForma');
    if (!(FORMAS_TELHADO as readonly string[]).includes(f)) {
      throw new ActionError('invalid_params', `"telhadoForma" inválido: "${f}"`);
    }
    forma = f as RoofShape;
  }
  if (!booleano(params.telhado, 'telhado', true)) return null;
  return { tipoId: tipoDe(p.roofTypes, params.telhadoTipoId, 'telhadoTipoId', 'tipo de telhado'), forma };
}

const PARAMS: ParamSchema = {
  type: 'object',
  properties: {
    levelId: { type: 'string', minLength: 1 },
    origem: { ...PONTO_SCHEMA, description: { pt: 'Canto inferior esquerdo da área construível (m); ausente = pelo terreno.', en: 'Origin (m).' } },
    ...CAMPOS_PROGRAMA,
    programa: PROGRAMA_EMBRULHADO,
    ...CAMPOS_ACABAMENTO,
  },
  additionalProperties: false,
};

function criarCasa(ctx: Parameters<ActionDef['run']>[0], params: Readonly<Record<string, JsonValue>>): ActionResult {
  const p: Project = lerProjeto(ctx);
  const nivel = nivelDe(p, params.levelId ?? p.levels[0]?.id ?? 'lv_0');
  const altura = numeroOpcional(params.altura, 'altura') ?? p.defaults.wallHeight;
  const escolha = escolherSolucao(p, params, { levelId: nivel.id, pavimentos: 1, comprimentoEscada: 3.19 });
  const { planta, geometrias } = escolha.solucao;

  const sim = structuredClone(p);
  const commands: Command[] = [];
  const pavimento = planta.pavimentos[0]!;
  const tipos = tiposDeConstrucao(p, params);
  const mat = materializarPlano(ctx, sim, commands, pavimento, geometrias[0]!, {
    levelId: nivel.id,
    altura,
    desloca: escolha.desloca,
    tipos,
    ...(params.pisoTipoId === undefined ? { pisoDoUso: pisosPorUso(sim, commands, tipos.pisoTipoId) } : {}),
    coberto: pavimento.comodos.flatMap((c) => c.rets),
  });
  const moveis = escolha.solucao.moveis?.[0] ?? [];
  pintarAmbientes(sim, commands, pavimento, geometrias[0]!, mat.paredePorTrecho, moveis);
  pintarPontas(sim, commands, geometrias[0]!, mat.paredePorTrecho);
  const estilo = estiloDaFachada(pavimento.comodos);
  pintarFachada(sim, commands, pavimento.comodos, geometrias[0]!, mat.paredePorTrecho, estilo.corpo);
  destacarEntrada(sim, commands, [{ geometria: geometrias[0]!, comodos: pavimento.comodos, paredePorTrecho: mat.paredePorTrecho }], estilo.destaque);

  const telhado = telhadoDe(p, { ...(p.roofTypes[estilo.telhado] ? { telhadoTipoId: estilo.telhado } : {}), ...params }, mat.contorno.length);
  const telhadoId = telhado
    ? anexarTelhado(ctx, sim, commands, nivel, altura, mat.contorno, mat.paredes, telhado.tipoId, telhado.forma)
    : null;

  if (telhadoId) vigasDasAreasAbertas(ctx, sim, commands, { levelId: nivel.id, altura, pilares: mat.pilares }, geometrias[0]!, escolha.desloca);

  const mobilia = booleano(params.mobiliar, 'mobiliar', false) ? materializarMoveis(ctx, sim, commands, nivel.id, moveis, escolha.desloca, floorTypeThickness(sim.floorTypes[tipos.pisoTipoId]!)) : null;

  const implantacao = implantar(sim, params, escolha, nivel.id, ctx.newId);
  for (const c of implantacao.commands) {
    applyCommand(sim, c);
    commands.push(c);
  }

  afirmarSemErrosNovos(p, sim, 'a casa gerada');

  return {
    commands,
    result: {
      ...resumoDaCasa({ ...escolha, premissas: [...escolha.premissas, ...implantacao.premissas] }),
      tipologia: planta.tipologia,
      ambientes: linhasDeAmbientes(mat),
      criados: contagens(mat),
      lajeId: mat.lajeId,
      ...(telhadoId ? { telhadoId } : {}),
      ...(mobilia ? { moveis: mobilia.componentes.length } : {}),
    },
  };
}

/** Viga na beirada livre da varanda e da garagem: o telhado passa acima dos pilares e eles ficariam soltos. */
function vigasDasAreasAbertas(ctx: ActionContext, sim: Project, commands: Command[], apoio: { levelId: string; altura: number; pilares: string[] }, geometria: GeometriaPavimento, desloca: Vec2): void {
  const { levelId, altura } = apoio;
  const vigas: string[] = [];
  const tipo = beamTypeMap(sim)['bt_conc_15x40'] ?? Object.values(beamTypeMap(sim))[0];
  if (!tipo) return;
  for (const t of geometria.trechos) {
    if (t.tipo !== 'aberta' || !t.entre.includes('exterior')) continue;
    const [a, b] = [t.a, t.b].map((q) => ({ x: r4(q.x + desloca.x), y: r4(q.y + desloca.y) }));
    // O beiral sobe 18 cm até a linha da parede: a viga fecha esse vão.
    const viga = makeBeam({ id: ctx.newId('b'), typeId: tipo.id, levelId, a: a!, b: b!, zOffset: r4(altura + 0.15) });
    applyCommand(sim, { type: 'addBeam', beam: viga });
    commands.push({ type: 'addBeam', beam: viga });
    vigas.push(viga.id);
  }
  const tipoPilar = columnTypeMap(sim)['ct_conc_30x30'] ?? Object.values(columnTypeMap(sim))[0];
  if (tipoPilar) apoiarVaos(ctx, sim, commands, vigas, apoio, tipoPilar.id);
}

/** Ação de alto nível para criar uma casa completa a partir de um programa arquitetônico. */
export const houseActions: readonly ActionDef[] = [
  {
    id: 'casa.criar',
    group: 'model',
    title: { pt: 'Criar casa a partir de programa', en: 'Create house from program' },
    description: {
      pt: 'Cria em uma única chamada uma casa térrea completa e pronta: várias plantas são geradas dentro do terreno (menos recuos), pontuadas e a melhor é construída com paredes, portas, janelas, varanda, garagem, laje, pisos, forros e cobertura. Depois dela não é preciso consultar nem ajustar elementos.',
      en: 'Creates a complete single-story house in one call: several plans are generated inside the lot, scored, and the best one is built.',
    },
    params: PARAMS,
    headless: true,
    mutates: true,
    run: (ctx, params) => criarCasa(ctx, semEmbrulho(params)),
  },
];
