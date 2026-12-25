/* eslint-disable max-lines -- ações elétricas e consultas de instalações compartilham validadores e planejadores do motor. */
/**
 * Ações elétricas: quadro de distribuição (mesmo planejador da faixa), circuitos e consulta/remoção dos elementos MEP.
 *
 * Os ids de elemento são emitidos pelo host (`ctx.newId`); os planejadores de `@hestia/engine` e os comandos do modelo
 * fazem a geometria e a validação, sem caminho paralelo. As consultas não mutam o projeto.
 */

import { ActionError, type ActionContext, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import {
  TIPOS_CIRCUITO,
  TIPO_PADRAO_CIRCUITO,
  consultarCircuitos,
  ehQuadro,
  familiaDaBiblioteca,
  isComponent,
  notaDe,
  proximaCorCircuito,
  proximoIdCircuito,
  proximoNomeCircuito,
  type CircuitoEletrico,
  type Component,
  type Id,
  type PontoCircuito,
  type Project,
  type TipoCircuito,
} from '@hestia/model';
import {
  comandosDoQuadro,
  diagnosticarRede,
  dominioDaFamiliaDeTubo,
  localizarParedeNoPonto,
  planejarQuadroNaParede,
} from '@hestia/engine';
import { ligacoesAbertas } from '@hestia/tools';
import {
  criarMotor,
  finalizarMotor,
  nivelDoPedido,
  numeroOpcionalDe,
  objetoDe,
  textoDe,
  textoOpcionalDe,
} from './comum.ts';

const LADOS = ['esquerda', 'direita'] as const;

export const PARAMS_QUADRO: ParamSchema = {
  type: 'object',
  properties: {
    levelId: { type: 'string', minLength: 1 },
    paredeId: { type: 'string', minLength: 1 },
    posicaoAoLongo: { type: 'number', minimum: 0 },
    lado: { type: 'string', enum: [...LADOS] },
    x: { type: 'number', minimum: -100000, maximum: 100000 },
    y: { type: 'number', minimum: -100000, maximum: 100000 },
    posicoes: { type: 'number', minimum: 1, maximum: 200 },
    tipoId: { type: 'string', minLength: 1 },
  },
  additionalProperties: false,
};

export function executarQuadroCriar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const base = ctx.read() as unknown as Project;
  const levelId = nivelDoPedido(base, params.levelId);
  const m = criarMotor(ctx, { levelId });
  let paredeId: string;
  let posicaoAoLongo: number;
  let lado: (typeof LADOS)[number];
  if (params.paredeId !== undefined) {
    paredeId = textoDe(params.paredeId, 'paredeId');
    posicaoAoLongo = numeroOpcionalDe(params.posicaoAoLongo, 'posicaoAoLongo') ?? 0;
    const l = params.lado === undefined ? 'esquerda' : textoDe(params.lado, 'lado');
    if (l !== 'esquerda' && l !== 'direita') throw new ActionError('invalid_params', '"lado" deve ser "esquerda" ou "direita"');
    lado = l;
  } else {
    if (params.x === undefined || params.y === undefined) {
      throw new ActionError('invalid_params', 'informe "paredeId"+"posicaoAoLongo" ou "x"+"y" para o quadro na parede');
    }
    const achado = localizarParedeNoPonto(m.store.project, levelId, {
      x: numeroOpcionalDe(params.x, 'x') as number,
      y: numeroOpcionalDe(params.y, 'y') as number,
    });
    if (!achado) throw new ActionError('invalid_params', 'não há parede reta do nível sob o ponto; escolha um ponto sobre a parede');
    paredeId = achado.paredeId;
    posicaoAoLongo = achado.posicaoAoLongo;
    lado = achado.lado;
  }
  const posicoes = params.posicoes === undefined ? undefined : numeroOpcionalDe(params.posicoes, 'posicoes');
  if (posicoes !== undefined && (!Number.isFinite(posicoes) || posicoes < 1 || posicoes > 200 || !Number.isInteger(posicoes))) {
    throw new ActionError('invalid_params', '"posicoes" deve ser inteiro de 1 a 200');
  }
  const tipoId = params.tipoId === undefined ? undefined : textoDe(params.tipoId, 'tipoId');
  const plano = planejarQuadroNaParede(m.store.project, {
    paredeId,
    posicaoAoLongo,
    nivelId: levelId,
    lado,
    ...(posicoes !== undefined ? { posicoes } : {}),
    ...(tipoId !== undefined ? { tipoId } : {}),
  });
  if (!plano.ok || plano.quadroId === undefined) {
    throw new ActionError('invalid_params', `não foi possível colocar o quadro: ${plano.motivo ?? 'plano recusado'}`, { paredeId });
  }
  try {
    for (const cmd of comandosDoQuadro(plano)) m.env.exec(cmd);
  } catch (e) {
    throw new ActionError('invalid_params', `não foi possível colocar o quadro: ${e instanceof Error ? e.message : String(e)}`, { paredeId });
  }
  return finalizarMotor(m, ctx, {
    id: plano.quadroId,
    nome: plano.nome,
    paredeId,
    posicaoAoLongo,
    alturaCentroMm: plano.alturaCentroMm,
    levelId,
  });
}


function pontosDeCircuito(valor: JsonValue | undefined): PontoCircuito[] {
  if (valor === undefined) return [];
  if (!Array.isArray(valor)) throw new ActionError('invalid_params', '"pontos" deve ser uma lista');
  return valor.map((item, i) => {
    const o = objetoDe(item, `pontos[${i}]`);
    const componenteId = textoDe(o.componenteId, `pontos[${i}].componenteId`);
    const potenciaVA = numeroOpcionalDe(o.potenciaVA, `pontos[${i}].potenciaVA`);
    if (potenciaVA === undefined) throw new ActionError('invalid_params', `"pontos[${i}].potenciaVA" é obrigatório`);
    const fator = numeroOpcionalDe(o.fator, `pontos[${i}].fator`);
    return { componenteId, potenciaVA, ...(fator !== undefined ? { fator } : {}) };
  });
}


function corDe(valor: JsonValue | undefined, campo: string): string {
  const cor = textoDe(valor, campo);
  if (!/^#[0-9a-fA-F]{6}$/.test(cor)) throw new ActionError('invalid_params', `"${campo}" deve ser #rrggbb`);
  return cor;
}

export function executarCircuitoListar(ctx: ActionContext, _params: Readonly<Record<string, JsonValue>>): ActionResult {
  const p = ctx.read() as unknown as Project;
  const consulta = consultarCircuitos(p);
  return {
    result: {
      total: consulta.circuitos.length,
      circuitos: consulta.circuitos.map((c) => ({
        id: c.id,
        nome: c.nome,
        tipo: c.tipo,
        tensao: c.tensao,
        cor: c.cor,
        ...(c.quadroId !== undefined ? { quadroId: c.quadroId } : {}),
        ...(c.notas !== undefined ? { notas: c.notas } : {}),
        pontos: c.pontos.map((pt) => ({
          componenteId: pt.componenteId,
          potenciaVA: pt.potenciaVA,
          ...(pt.fator !== undefined ? { fator: pt.fator } : {}),
          va: pt.va,
          rotulo: pt.rotulo,
        })),
        totalVA: c.totalVA,
        removidos: c.removidos,
      })),
      quadros: consulta.quadros,
      semQuadroVA: consulta.semQuadroVA,
    } as unknown as JsonValue,
  };
}

export function executarCircuitoCriar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const base = ctx.read() as unknown as Project;
  const m = criarMotor(ctx, { levelId: nivelDoPedido(base, undefined) });
  const cs = m.store.project.circuitosEletricos ?? {};
  const tipo = params.tipo === undefined ? TIPO_PADRAO_CIRCUITO : textoDe(params.tipo, 'tipo');
  if (!(TIPOS_CIRCUITO as readonly string[]).includes(tipo)) {
    throw new ActionError('invalid_params', `"tipo" de circuito inválido: "${tipo}"`);
  }
  const quadros = Object.values(m.store.project.elements).filter(ehQuadro);
  const quadroId = params.quadroId !== undefined
    ? textoDe(params.quadroId, 'quadroId')
    : quadros.length === 1
      ? quadros[0]!.id
      : undefined;
  if (quadroId !== undefined && !ehQuadro(m.store.project.elements[quadroId])) {
    throw new ActionError('not_found', `quadro inexistente: "${quadroId}"`, { quadroId });
  }
  const pontos = pontosDeCircuito(params.pontos);
  for (const pt of pontos) {
    if (!m.store.project.elements[pt.componenteId]) {
      throw new ActionError('not_found', `componente inexistente: "${pt.componenteId}"`, { componenteId: pt.componenteId });
    }
  }
  const notaTensao = notaDe(m.store.project, 'circuito.tensaoPadrao');
  const tensao = numeroOpcionalDe(params.tensao, 'tensao') ?? (Number.isFinite(notaTensao) ? notaTensao : 127);
  const nome = params.nome === undefined ? proximoNomeCircuito(cs) : textoDe(params.nome, 'nome').trim();
  if (!nome) throw new ActionError('invalid_params', '"nome" não pode ficar vazio');
  const cor = params.cor === undefined ? proximaCorCircuito(cs) : corDe(params.cor, 'cor');
  const circuito: CircuitoEletrico = {
    id: ctx.pluginId ? ctx.newId('cir') : proximoIdCircuito(cs),
    nome,
    tipo: tipo as TipoCircuito,
    ...(params.tipo !== undefined ? { tipoManual: true } : {}),
    tensao,
    ...(quadroId !== undefined ? { quadroId } : {}),
    pontos,
    cor,
    ...(params.notas !== undefined ? { notas: textoDe(params.notas, 'notas') } : {}),
  };
  try {
    m.env.exec({ type: 'addCircuitoEletrico', circuito });
  } catch (e) {
    throw new ActionError('invalid_params', `não foi possível criar o circuito: ${e instanceof Error ? e.message : String(e)}`);
  }
  return finalizarMotor(m, ctx, {
    id: circuito.id,
    nome: circuito.nome,
    tipo: circuito.tipo,
    tensao: circuito.tensao,
    cor: circuito.cor,
    ...(quadroId !== undefined ? { quadroId } : {}),
    pontos: circuito.pontos.length,
  });
}

export const PARAMS_CIRCUITO_EDITAR: ParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1 },
    patch: {
      type: 'object',
      properties: {
        nome: { type: 'string', minLength: 1, maxLength: 120 },
        tipo: { type: 'string', enum: [...TIPOS_CIRCUITO] },
        tensao: { type: 'number', minimum: 1, maximum: 100000 },
        cor: { type: 'string', minLength: 4, maxLength: 9 },
        notas: { type: 'string', maxLength: 2000 },
        quadroId: { type: 'string' },
        entradaQuadroId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  required: ['id', 'patch'],
  additionalProperties: false,
};

export function executarCircuitoEditar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const base = ctx.read() as unknown as Project;
  const m = criarMotor(ctx, { levelId: nivelDoPedido(base, undefined) });
  const id = textoDe(params.id, 'id');
  const atual = m.store.project.circuitosEletricos?.[id];
  if (!atual) throw new ActionError('not_found', `circuito inexistente: "${id}"`, { id });
  const patch = objetoDe(params.patch, 'patch');
  const feitos: string[] = [];
  try {
    if (patch.nome !== undefined) {
      m.env.exec({ type: 'renameCircuitoEletrico', id, nome: textoDe(patch.nome, 'patch.nome') });
      feitos.push('nome');
    }
    const alter: Partial<Pick<CircuitoEletrico, 'tipo' | 'tensao' | 'cor' | 'notas' | 'entradaQuadroId'>> = {};
    if (patch.tipo !== undefined) {
      const tipo = textoDe(patch.tipo, 'patch.tipo');
      if (!(TIPOS_CIRCUITO as readonly string[]).includes(tipo)) throw new ActionError('invalid_params', `"patch.tipo" inválido: "${tipo}"`);
      alter.tipo = tipo as TipoCircuito;
      feitos.push('tipo');
    }
    if (patch.tensao !== undefined) {
      alter.tensao = numeroOpcionalDe(patch.tensao, 'patch.tensao');
      feitos.push('tensao');
    }
    if (patch.cor !== undefined) {
      alter.cor = corDe(patch.cor, 'patch.cor');
      feitos.push('cor');
    }
    if (patch.notas !== undefined) {
      alter.notas = textoDe(patch.notas, 'patch.notas');
      feitos.push('notas');
    }
    if (patch.entradaQuadroId !== undefined) {
      alter.entradaQuadroId = textoDe(patch.entradaQuadroId, 'patch.entradaQuadroId');
      feitos.push('entradaQuadroId');
    }
    if (Object.keys(alter).length > 0) {
      m.env.exec({ type: 'updateCircuitoEletrico', id, patch: alter });
    }
    if (patch.quadroId !== undefined) {
      const q = textoDe(patch.quadroId, 'patch.quadroId').trim();
      if (q === '') m.env.exec({ type: 'moveCircuitoEletrico', id });
      else {
        if (!ehQuadro(m.store.project.elements[q])) throw new ActionError('not_found', `quadro inexistente: "${q}"`, { quadroId: q });
        m.env.exec({ type: 'moveCircuitoEletrico', id, quadroId: q });
      }
      feitos.push('quadroId');
    }
  } catch (e) {
    if (e instanceof ActionError) throw e;
    throw new ActionError('invalid_params', `não foi possível alterar o circuito: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (feitos.length === 0) throw new ActionError('invalid_params', '"patch" não pode ser vazio');
  const depois = m.store.project.circuitosEletricos?.[id];
  return finalizarMotor(m, ctx, {
    id,
    alterado: feitos,
    circuito: depois
      ? {
          id: depois.id,
          nome: depois.nome,
          tipo: depois.tipo,
          tensao: depois.tensao,
          cor: depois.cor,
          ...(depois.quadroId !== undefined ? { quadroId: depois.quadroId } : {}),
          pontos: depois.pontos.length,
        }
      : { id },
  });
}

export const PARAMS_CIRCUITO_APAGAR: ParamSchema = {
  type: 'object',
  properties: { id: { type: 'string', minLength: 1 } },
  required: ['id'],
  additionalProperties: false,
};

export function executarCircuitoApagar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const base = ctx.read() as unknown as Project;
  const m = criarMotor(ctx, { levelId: nivelDoPedido(base, undefined) });
  const id = textoDe(params.id, 'id');
  if (!m.store.project.circuitosEletricos?.[id]) {
    throw new ActionError('not_found', `circuito inexistente: "${id}"`, { id });
  }
  m.env.exec({ type: 'removeCircuitoEletrico', id });
  return finalizarMotor(m, ctx, { id });
}

export const PARAMS_INSTALACOES_LISTAR: ParamSchema = {
  type: 'object',
  properties: {
    levelId: { type: 'string', minLength: 1 },
    dominio: { type: 'string' },
    categoria: { type: 'string', enum: ['aparelho', 'tubo', 'conexao', 'eletroduto', 'caixa', 'ponto', 'quadro', 'duto', 'eletrocalha', 'outro'] },
    familiaId: { type: 'string', minLength: 1 },
    somenteAbertas: { type: 'boolean' },
    limit: { type: 'number', minimum: 1, maximum: 5000 },
    offset: { type: 'number', minimum: 0 },
  },
  additionalProperties: false,
};

function categoriaDeInstalacao(p: Project, c: Component): string {
  const fam = p.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
  const cat = fam?.categoria ?? '';
  const id = c.familyId;
  if (ehQuadro(c) || /quadro/i.test(id)) return 'quadro';
  if (/caixa/i.test(id) || cat === 'dispositivo_eletrico' && !/tomada|interruptor|luminaria|sensor|ponto_/i.test(id)) {
    // caixas de luz/passagem têm ligações só de eletroduto; tomadas/interruptores têm ponto de força.
    const temForca = (fam?.ligacoes ?? []).some((l) => l.dominio === 'eletrica_forca');
    if (!temForca && /caixa/i.test(id)) return 'caixa';
  }
  const dom = dominioDaFamiliaDeTubo(id, p) ?? fam?.ligacoes?.[0]?.dominio ?? null;
  if (dom === 'eletroduto') return /fam_eletrica_caixa/i.test(id) ? 'caixa' : 'eletroduto';
  if (dom === 'eletrocalha') return 'eletrocalha';
  if (dom === 'ar_insuflamento' || dom === 'ar_retorno') return 'duto';
  if (cat === 'duto') return 'duto';
  if (cat === 'tubulacao' || cat === 'conexao_tubo') return cat === 'tubulacao' ? 'tubo' : 'conexao';
  if (dom && ['agua_fria', 'agua_quente', 'esgoto', 'ventilacao', 'pluvial', 'gas', 'incendio'].includes(dom)) {
    return 'aparelho';
  }
  if (cat === 'eletroduto') return 'eletroduto';
  if (cat === 'luminaria' || /luminaria|tomada|interruptor|sensor|ponto_/i.test(id)) return 'ponto';
  if (cat === 'dispositivo_eletrico') return 'ponto';
  if (cat === 'loucas' || cat === 'equipamento' || cat === 'reservatorio') return 'aparelho';
  return 'outro';
}

export function executarInstalacoesListar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const p = ctx.read() as unknown as Project;
  const levelId = params.levelId === undefined ? undefined : textoDe(params.levelId, 'levelId');
  if (levelId !== undefined && !p.levels.some((l) => l.id === levelId)) {
    throw new ActionError('not_found', `nível inexistente: "${levelId}"`, { levelId });
  }
  const dominioFiltro = textoOpcionalDe(params.dominio, 'dominio');
  const categoriaFiltro = textoOpcionalDe(params.categoria, 'categoria');
  const familiaFiltro = textoOpcionalDe(params.familiaId, 'familiaId');
  const somenteAbertas = params.somenteAbertas === true;
  const abertas = new Map<Id, number>();
  for (const l of ligacoesAbertas(p)) abertas.set(l.componentId, (abertas.get(l.componentId) ?? 0) + 1);
  const circuitos = p.circuitosEletricos ?? {};
  const circuitoPorComp = new Map<Id, Id>();
  for (const c of Object.values(circuitos)) for (const pt of c.pontos) circuitoPorComp.set(pt.componenteId, c.id);
  const itens = Object.values(p.elements)
    .filter(isComponent)
    .map((c) => {
      const fam = p.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
      const dominio = dominioDaFamiliaDeTubo(c.familyId, p) ?? fam?.ligacoes?.[0]?.dominio ?? null;
      const categoria = categoriaDeInstalacao(p, c);
      return {
        id: c.id,
        kind: 'component' as const,
        familyId: c.familyId,
        familyName: fam?.nome ?? c.familyId,
        familyCategory: fam?.categoria ?? null,
        typeId: c.typeId ?? null,
        levelId: c.levelId,
        x: c.x,
        y: c.y,
        z: c.z,
        rotation: c.rotation,
        mirrored: c.mirrored,
        mark: c.mark,
        dominio,
        categoria,
        abertas: abertas.get(c.id) ?? 0,
        ...(circuitoPorComp.has(c.id) ? { circuitoId: circuitoPorComp.get(c.id) } : {}),
      };
    })
    .filter((it) => levelId === undefined || it.levelId === levelId)
    .filter((it) => dominioFiltro === undefined || it.dominio === dominioFiltro)
    .filter((it) => categoriaFiltro === undefined || it.categoria === categoriaFiltro)
    .filter((it) => familiaFiltro === undefined || it.familyId === familiaFiltro)
    .filter((it) => !somenteAbertas || it.abertas > 0)
    .sort((a, b) => a.levelId.localeCompare(b.levelId) || a.id.localeCompare(b.id));
  const offset = numeroOpcionalDe(params.offset, 'offset') ?? 0;
  const limit = numeroOpcionalDe(params.limit, 'limit') ?? itens.length;
  if (!Number.isInteger(offset) || offset < 0) throw new ActionError('invalid_params', '"offset" deve ser inteiro >= 0');
  if (!Number.isInteger(limit) || limit < 1) throw new ActionError('invalid_params', '"limit" deve ser inteiro >= 1');
  return {
    result: {
      total: itens.length,
      offset,
      limit,
      items: itens.slice(offset, offset + limit),
    } as unknown as JsonValue,
  };
}

export const PARAMS_INSTALACOES_DIAGNOSTICAR: ParamSchema = {
  type: 'object',
  properties: {
    levelId: { type: 'string', minLength: 1 },
    dominio: { type: 'string' },
    codigo: { type: 'string', minLength: 1 },
    somenteAbertas: { type: 'boolean' },
  },
  additionalProperties: false,
};


export function executarInstalacoesDiagnosticar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const p = ctx.read() as unknown as Project;
  const levelId = params.levelId === undefined ? undefined : textoDe(params.levelId, 'levelId');
  if (levelId !== undefined && !p.levels.some((l) => l.id === levelId)) {
    throw new ActionError('not_found', `nível inexistente: "${levelId}"`, { levelId });
  }
  const dominio = textoOpcionalDe(params.dominio, 'dominio');
  const codigo = textoOpcionalDe(params.codigo, 'codigo');
  const somenteAbertas = params.somenteAbertas === true;
  const todos = diagnosticarRede(p);
  const elementos = (id: Id): Component | undefined => {
    const e = p.elements[id];
    return e && isComponent(e) ? e : undefined;
  };
  const diagnosticos = todos
    .filter((d) => {
      if (codigo !== undefined && d.codigo !== codigo) return false;
      if (somenteAbertas && d.codigo !== 'ligacao_aberta') return false;
      if (levelId !== undefined) {
        const c = elementos(d.elementId);
        if (c && c.levelId !== levelId) return false;
      }
      if (dominio !== undefined) {
        const c = elementos(d.elementId);
        const fam = c ? p.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId) : undefined;
        const dom = c ? dominioDaFamiliaDeTubo(c.familyId, p) ?? fam?.ligacoes?.[0]?.dominio ?? null : null;
        if (dom !== dominio) return false;
      }
      return true;
    })
    .map((d) => ({
      codigo: d.codigo,
      elementId: d.elementId,
      ...(d.ligacaoId !== undefined ? { ligacaoId: d.ligacaoId } : {}),
      ...(d.motivo !== undefined ? { motivo: d.motivo } : {}),
    }));
  return { result: { total: diagnosticos.length, diagnosticos } as unknown as JsonValue };
}

export const PARAMS_INSTALACOES_APAGAR: ParamSchema = {
  type: 'object',
  properties: {
    ids: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, maxItems: 1000 },
  },
  required: ['ids'],
  additionalProperties: false,
};

export function executarInstalacoesApagar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const base = ctx.read() as unknown as Project;
  const m = criarMotor(ctx, { levelId: nivelDoPedido(base, undefined) });
  if (!Array.isArray(params.ids)) throw new ActionError('invalid_params', '"ids" deve ser uma lista de texto');
  const idsElementos: string[] = [];
  const circuitos: string[] = [];
  for (let i = 0; i < params.ids.length; i++) {
    const id = textoDe(params.ids[i], `ids[${i}]`);
    const e = m.store.project.elements[id];
    if (e) {
      if (!idsElementos.includes(id)) idsElementos.push(id);
      continue;
    }
    const c = m.store.project.circuitosEletricos?.[id];
    if (c) {
      if (!circuitos.includes(id)) circuitos.push(id);
      continue;
    }
    throw new ActionError('not_found', `elemento ou circuito inexistente: "${id}"`, { id });
  }
  try {
    for (const id of idsElementos) m.env.exec({ type: 'deleteElements', ids: [id] });
    for (const id of circuitos) m.env.exec({ type: 'removeCircuitoEletrico', id });
  } catch (e) {
    throw new ActionError('invalid_params', `não foi possível apagar: ${e instanceof Error ? e.message : String(e)}`);
  }
  return finalizarMotor(m, ctx, { ids: idsElementos, circuitos, count: idsElementos.length + circuitos.length });
}
