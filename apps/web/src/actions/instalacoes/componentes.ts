/* eslint-disable max-lines -- ações de instalação reunidas pelo motor comum (aparelhos, caixas, pontos e edição de componente). */
/**
 * Inserção de componentes de instalação a partir da biblioteca (aparelhos sanitários, caixas, pontos e peças).
 *
 * Usa a MESMA ferramenta `ComponentTool` do app (encaixe em parede/forro, caixa embutida, lâmpada no soquete e caixa
 * de teto). A família é carregada do projeto ou da biblioteca no mesmo lote; o id final vem de `ctx.newId`.
 */

import { ActionError, type ActionContext, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { comandosDoPlano, faceDaParede, localizarParedeNoPonto, planejarPontoNaParede, poseNaFace, valorDaFamilia } from '@hestia/engine';
import {
  familiaDaBiblioteca,
  isComponent,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import { ComponentTool, type ToolOptions } from '@hestia/tools';
import {
  erroDeFerramenta,
  finalizarMotor,
  idsCriados,
  nivelDoPedido,
  objetoDe,
  ponteiro,
  textoDe,
  textoOpcionalDe,
  numeroOpcionalDe,
  booleanoDe,
  criarMotor,
  type MotorInstalacao,
} from './comum.ts';

/** Apelidos curtos de aparelhos sanitários usados pelo Arquiteto; o id da biblioteca continua aceito em `familiaId`. */
export const FAMILIAS_APARELHO: Readonly<Record<string, Id>> = {
  vaso: 'fam_vaso_sanitario',
  bacia: 'fam_bacia_caixa_acoplada',
  lavatorio: 'fam_lavatorio',
  chuveiro: 'fam_chuveiro_misturador',
  chuveiro_eletrico: 'fam_chuveiro_eletrico',
  ralo: 'fam_ralo',
  banheira: 'fam_banheira_embutir',
  pia: 'fam_pia_cozinha',
  tanque: 'fam_tanque_lavar',
  caixa_agua: 'fam_caixa_dagua',
  torneira: 'fam_torneira_jardim',
  bomba: 'fam_bomba_centrifuga',
  aquecedor: 'fam_aquecedor_gas_passagem',
  prumada_af: 'fam_prumada_af',
  prumada_aq: 'fam_prumada_aq',
  prumada_esgoto: 'fam_prumada_esgoto',
  prumada_vent: 'fam_prumada_vent',
  prumada_pluvial: 'fam_prumada_pluvial',
  prumada_gas: 'fam_prumada_gas',
};

export interface PedidoComponente {
  readonly familiaId: string;
  readonly typeId?: string | null;
  readonly levelId?: Id;
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly rotation?: number;
  readonly mirrored?: boolean;
  readonly mark?: string;
  readonly values?: Readonly<Record<string, number | string | boolean>>;
  readonly paredeId?: string;
  readonly posicaoAoLongo?: number;
  readonly lado?: 'esquerda' | 'direita';
  readonly semCaixaTeto?: boolean;
}

/** Família do projeto ou da biblioteca; grava no rascunho se ainda não estiver no projeto. */
export function garantirFamilia(m: MotorInstalacao, familiaId: string): Familia {
  const existente = m.store.project.componentFamilies?.[familiaId];
  if (existente) return existente;
  const biblioteca = familiaDaBiblioteca(familiaId);
  if (!biblioteca) {
    throw new ActionError('not_found', `família de instalação inexistente: "${familiaId}"`, { familiaId });
  }
  const copia = structuredClone(biblioteca);
  m.env.exec({ type: 'upsertFamily', family: copia });
  return m.store.project.componentFamilies?.[familiaId] ?? copia;
}

function valoresDe(valor: JsonValue | undefined, campo: string): Readonly<Record<string, number | string | boolean>> | undefined {
  if (valor === undefined) return undefined;
  const entrada = objetoDe(valor, campo);
  const saida: Record<string, number | string | boolean> = {};
  for (const [k, v] of Object.entries(entrada)) {
    if (typeof v !== 'number' && typeof v !== 'string' && typeof v !== 'boolean') {
      throw new ActionError('invalid_params', `"${campo}.${k}" deve ser número, texto ou booleano`);
    }
    saida[k] = v;
  }
  return saida;
}

function pontoDoPedido(m: MotorInstalacao, fam: Familia, typeId: string | null, pedido: PedidoComponente): { x: number; y: number } {
  if (pedido.paredeId !== undefined) {
    const face = faceDaParede(m.store.project, pedido.paredeId, m.levelId, pedido.lado ?? 'esquerda');
    if (!face.ok) throw new ActionError('invalid_params', `parede inválida para o componente: ${face.motivo}`, { paredeId: pedido.paredeId });
    const aoLongo = pedido.posicaoAoLongo ?? 0;
    if (!Number.isFinite(aoLongo) || aoLongo < 0 || aoLongo > face.face.comprimento) {
      throw new ActionError('invalid_params', 'a posição ao longo da parede está fora do comprimento', {
        paredeId: pedido.paredeId,
        posicaoAoLongo: aoLongo,
        comprimento: face.face.comprimento,
      });
    }
    const L = valorDaFamilia(fam, typeId, 'L', 80);
    const pose = poseNaFace(face.face, aoLongo, L);
    return { x: pose.x, y: pose.y };
  }
  if (pedido.x === undefined || pedido.y === undefined) {
    throw new ActionError('invalid_params', 'informe "x" e "y" ou "paredeId" (com "posicaoAoLongo")');
  }
  return { x: pedido.x, y: pedido.y };
}

/** Executa a inserção pelo mesmo `ComponentTool` e devolve o id temporário (rascunho) do componente criado. */
export function inserirComponenteNoMotor(m: MotorInstalacao, pedido: PedidoComponente): { id: Id; familia: Familia; typeId: Id | null } {
  const familia = garantirFamilia(m, pedido.familiaId);
  const typeId = pedido.typeId ?? null;
  if (typeId !== null && !familia.tipos.some((t) => t.id === typeId)) {
    throw new ActionError('not_found', `tipo inexistente na família "${familia.id}": "${typeId}"`, { typeId, familiaId: familia.id });
  }
  const at = pontoDoPedido(m, familia, typeId, pedido);
  const antes = new Set(idsCriados(m));
  const patch: Partial<ToolOptions> = {
    componentFamilyId: familia.id,
    componentTypeId: typeId,
    insercaoComponente: {
      ...(pedido.rotation !== undefined ? { rotacao: pedido.rotation } : {}),
      ...(pedido.mirrored !== undefined ? { espelhado: pedido.mirrored } : {}),
      ...(pedido.mark !== undefined ? { marca: pedido.mark } : {}),
      ...(pedido.values !== undefined ? { valores: pedido.values } : {}),
      ...(pedido.z !== undefined ? { cota: pedido.z } : {}),
      ...(pedido.semCaixaTeto === true ? { semCaixaTeto: true } : {}),
    },
  };
  Object.assign(m.options, patch);
  const ferramenta = new ComponentTool(m.env);
  ferramenta.start();
  const p = ponteiro(at.x, at.y);
  ferramenta.move(p);
  ferramenta.click(p);
  ferramenta.cancel();
  const novos = idsCriados(m).filter((id) => !antes.has(id));
  const criado = novos
    .map((id) => m.store.project.elements[id])
    .find((e): e is Component => isComponent(e) && e.familyId === familia.id);
  if (!criado) erroDeFerramenta(m, 'não foi possível inserir o componente', 'a ferramenta não criou o componente');
  return { id: criado.id, familia, typeId: criado.typeId ?? null };
}

const PARAMS_BASE_INSERIR: ParamSchema['properties'] = {
  familyId: { type: 'string', minLength: 1, description: { pt: 'Id da família (projeto ou biblioteca).', en: 'Family id (project or library).' } },
  levelId: { type: 'string', minLength: 1 },
  typeId: { type: 'string', minLength: 1 },
  x: { type: 'number', minimum: -100000, maximum: 100000 },
  y: { type: 'number', minimum: -100000, maximum: 100000 },
  z: { type: 'number', minimum: -1000, maximum: 1000 },
  rotation: { type: 'number', minimum: -Math.PI * 2, maximum: Math.PI * 2 },
  mirrored: { type: 'boolean' },
  mark: { type: 'string', maxLength: 120 },
  values: { type: 'object', description: { pt: 'Valores de parâmetros da instância.', en: 'Instance parameter values.' } },
  paredeId: { type: 'string', minLength: 1 },
  posicaoAoLongo: { type: 'number', minimum: 0 },
  lado: { type: 'string', enum: ['esquerda', 'direita'] },
};

export const PARAMS_COMPONENTE_INSERIR: ParamSchema = {
  type: 'object',
  properties: { ...PARAMS_BASE_INSERIR },
  required: ['familyId'],
  additionalProperties: false,
};

function pedidoDeParametros(params: Readonly<Record<string, JsonValue>>, familiaId: string): PedidoComponente {
  const values = valoresDe(params.values, 'values');
  const lado = params.lado === undefined ? undefined : (textoDe(params.lado, 'lado') as 'esquerda' | 'direita');
  if (lado !== undefined && lado !== 'esquerda' && lado !== 'direita') {
    throw new ActionError('invalid_params', '"lado" deve ser "esquerda" ou "direita"');
  }
  return {
    familiaId,
    ...(params.levelId !== undefined ? { levelId: textoDe(params.levelId, 'levelId') } : {}),
    ...(params.typeId !== undefined ? { typeId: textoDe(params.typeId, 'typeId') } : {}),
    ...(params.x !== undefined ? { x: numeroOpcionalDe(params.x, 'x') } : {}),
    ...(params.y !== undefined ? { y: numeroOpcionalDe(params.y, 'y') } : {}),
    ...(params.z !== undefined ? { z: numeroOpcionalDe(params.z, 'z') } : {}),
    ...(params.rotation !== undefined ? { rotation: numeroOpcionalDe(params.rotation, 'rotation') } : {}),
    ...(params.mirrored !== undefined ? { mirrored: booleanoDe(params.mirrored, 'mirrored', false) } : {}),
    ...(params.mark !== undefined ? { mark: textoOpcionalDe(params.mark, 'mark') } : {}),
    ...(values !== undefined ? { values } : {}),
    ...(params.paredeId !== undefined ? { paredeId: textoDe(params.paredeId, 'paredeId') } : {}),
    ...(params.posicaoAoLongo !== undefined ? { posicaoAoLongo: numeroOpcionalDe(params.posicaoAoLongo, 'posicaoAoLongo') } : {}),
    ...(lado !== undefined ? { lado } : {}),
  };
}

export function executarComponenteInserir(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const base = ctx.read() as unknown as Project;
  const familiaId = textoDe(params.familyId, 'familyId');
  const levelId = nivelDoPedido(base, params.levelId);
  const m = criarMotor(ctx, { levelId });
  const pedido = pedidoDeParametros(params, familiaId);
  const r = inserirComponenteNoMotor(m, pedido);
  return finalizarMotor(m, ctx, {
    id: r.id,
    familyId: r.familia.id,
    typeId: r.typeId,
    levelId,
  });
}

export const PARAMS_APARELHO_CRIAR: ParamSchema = {
  type: 'object',
  properties: {
    tipo: {
      type: 'string',
      enum: Object.keys(FAMILIAS_APARELHO),
      description: { pt: 'Aparelho/equipamento sanitário de biblioteca; alternativo a "familiaId".', en: 'Library plumbing fixture; alternative to "familyId".' },
    },
    ...PARAMS_BASE_INSERIR,
  },
  additionalProperties: false,
};

export function executarAparelhoCriar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const tipo = params.tipo === undefined ? undefined : textoDe(params.tipo, 'tipo');
  const familiaIdParam = params.familiaId === undefined ? undefined : textoDe(params.familyId, 'familyId');
  const familiaId = familiaIdParam ?? (tipo !== undefined ? FAMILIAS_APARELHO[tipo] : undefined);
  if (!familiaId) throw new ActionError('invalid_params', 'informe "familiaId" ou um "tipo" de aparelho sanitário');
  if (tipo !== undefined && FAMILIAS_APARELHO[tipo] === undefined) {
    throw new ActionError('invalid_params', `"tipo" de aparelho inválido: "${tipo}"`);
  }
  const base = ctx.read() as unknown as Project;
  const levelId = nivelDoPedido(base, params.levelId);
  const m = criarMotor(ctx, { levelId });
  const r = inserirComponenteNoMotor(m, pedidoDeParametros(params, familiaId));
  return finalizarMotor(m, ctx, { id: r.id, familyId: r.familia.id, typeId: r.typeId, levelId, aparelho: tipo ?? r.familia.id });
}

export const PARAMS_CAIXA_CRIAR: ParamSchema = {
  type: 'object',
  properties: {
    familiaId: {
      type: 'string',
      minLength: 1,
      description: {
        pt: 'Família de caixa; ausente = caixa de luz 4x2 da biblioteca.',
        en: 'Box family; absent = library 4x2 lighting box.',
      },
    },
    ...PARAMS_BASE_INSERIR,
  },
  additionalProperties: false,
};

export function executarCaixaCriar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const familiaId = params.familiaId === undefined ? 'fam_eletrica_caixa_4x2' : textoDe(params.familiaId, 'familiaId');
  const base = ctx.read() as unknown as Project;
  const levelId = nivelDoPedido(base, params.levelId);
  const m = criarMotor(ctx, { levelId });
  const r = inserirComponenteNoMotor(m, pedidoDeParametros({ ...params, familiaId }, familiaId));
  return finalizarMotor(m, ctx, { id: r.id, familyId: r.familia.id, typeId: r.typeId, levelId });
}

/** Ids das famílias de ponto elétrico por classe curta. */
export const FAMILIAS_PONTO: Readonly<Record<'tomada' | 'interruptor' | 'luz', Id>> = {
  tomada: 'fam_tomada_2p_t',
  interruptor: 'fam_interruptor_simples',
  luz: 'fam_luminaria_teto',
};

export const PARAMS_PONTO_CRIAR: ParamSchema = {
  type: 'object',
  properties: {
    tipo: {
      type: 'string',
      enum: ['tomada', 'interruptor', 'luz'],
      description: { pt: 'Classe do ponto elétrico: tomada, interruptor ou luz.', en: 'Electrical point class: outlet, switch or light.' },
    },
    familiaId: { type: 'string', minLength: 1 },
    levelId: { type: 'string', minLength: 1 },
    typeId: { type: 'string', minLength: 1 },
    paredeId: { type: 'string', minLength: 1 },
    posicaoAoLongo: { type: 'number', minimum: 0 },
    lado: { type: 'string', enum: ['esquerda', 'direita'] },
    x: { type: 'number', minimum: -100000, maximum: 100000 },
    y: { type: 'number', minimum: -100000, maximum: 100000 },
    z: { type: 'number', minimum: -1000, maximum: 1000 },
    rotation: { type: 'number', minimum: -Math.PI * 2, maximum: Math.PI * 2 },
    mirrored: { type: 'boolean' },
    mark: { type: 'string', maxLength: 120 },
    values: { type: 'object' },
    nivelAltura: { type: 'string', enum: ['padrao', 'media', 'alta'] },
    agrupar: { type: 'boolean' },
    empilhar: { type: 'boolean' },
  },
  additionalProperties: false,
};

export function executarPontoCriar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const tipo = params.tipo === undefined ? 'tomada' : textoDe(params.tipo, 'tipo');
  if (tipo !== 'tomada' && tipo !== 'interruptor' && tipo !== 'luz') {
    throw new ActionError('invalid_params', `"tipo" inválido: "${tipo}" (use tomada, interruptor ou luz)`);
  }
  const familiaId = params.familiaId === undefined ? FAMILIAS_PONTO[tipo] : textoDe(params.familiaId, 'familiaId');
  const base = ctx.read() as unknown as Project;
  const levelId = nivelDoPedido(base, params.levelId);
  const m = criarMotor(ctx, { levelId });

  if (tipo === 'luz' || (params.paredeId === undefined && params.x !== undefined && params.y !== undefined && familiaId === FAMILIAS_PONTO.luz)) {
    const r = inserirComponenteNoMotor(m, pedidoDeParametros({ ...params, familiaId }, familiaId));
    return finalizarMotor(m, ctx, { id: r.id, familyId: r.familia.id, typeId: r.typeId, levelId, tipo });
  }

  // Tomada/interruptor na parede: mesmo planejador da faixa (caixa embutida, altura da nota de projeto e agrupamento).
  const fam = garantirFamilia(m, familiaId);
  let paredeId: string;
  let posicaoAoLongo: number;
  let lado: 'esquerda' | 'direita';
  if (params.paredeId !== undefined) {
    paredeId = textoDe(params.paredeId, 'paredeId');
    posicaoAoLongo = numeroOpcionalDe(params.posicaoAoLongo, 'posicaoAoLongo') ?? 0;
    const l = params.lado === undefined ? 'esquerda' : textoDe(params.lado, 'lado');
    if (l !== 'esquerda' && l !== 'direita') throw new ActionError('invalid_params', '"lado" deve ser "esquerda" ou "direita"');
    lado = l;
  } else {
    if (params.x === undefined || params.y === undefined) {
      throw new ActionError('invalid_params', 'informe "paredeId"+"posicaoAoLongo" ou "x"+"y" para o ponto na parede');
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
  const tipoId = params.typeId === undefined ? null : textoDe(params.typeId, 'typeId');
  if (tipoId !== null && !fam.tipos.some((t) => t.id === tipoId)) {
    throw new ActionError('not_found', `tipo inexistente na família "${fam.id}": "${tipoId}"`, { typeId: tipoId, familiaId: fam.id });
  }
  const plano = planejarPontoNaParede(m.store.project, {
    familiaId: fam.id,
    ...(tipoId !== null ? { tipoId } : {}),
    paredeId,
    posicaoAoLongo,
    nivelId: levelId,
    lado,
    agrupar: params.agrupar === undefined ? true : booleanoDe(params.agrupar, 'agrupar', true),
    ...(params.nivelAltura !== undefined
      ? { nivelAltura: textoDe(params.nivelAltura, 'nivelAltura') as 'padrao' | 'media' | 'alta' }
      : {}),
    ...(params.empilhar !== undefined ? { empilhar: booleanoDe(params.empilhar, 'empilhar', false) } : {}),
  });
  if (!plano.ok || plano.dispositivoId === undefined) {
    throw new ActionError('invalid_params', `não foi possível colocar o ponto: ${plano.motivo ?? 'plano recusado'}`, { paredeId });
  }
  const dispId = plano.dispositivoId;
  // Ajustes opcionais de instância no primeiro dispositivo criado antes de gravar.
  const valores = valoresDe(params.values, 'values');
  const marca = params.mark === undefined ? undefined : textoDe(params.mark, 'mark');
  const comandos = comandosDoPlano(plano).map((cmd) => {
    if (cmd.type !== 'addComponent' || cmd.component.id !== dispId) return cmd;
    return {
      ...cmd,
      component: {
        ...cmd.component,
        ...(valores !== undefined ? { values: { ...(cmd.component.values ?? {}), ...valores } } : {}),
        ...(marca !== undefined ? { mark: marca } : {}),
      },
    };
  });
  for (const cmd of comandos) m.env.exec(cmd as never);
  return finalizarMotor(m, ctx, {
    id: dispId,
    ...(plano.caixaId !== undefined ? { caixaId: plano.caixaId } : {}),
    paredeId,
    posicaoAoLongo,
    agrupou: plano.agrupou,
    alturaMm: plano.alturaMm,
    levelId,
    tipo,
    avisos: plano.avisos,
  });
}



export const PARAMS_COMPONENTE_EDITAR: ParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1 },
    patch: {
      type: 'object',
      properties: {
        typeId: { type: 'string' },
        mark: { type: 'string', maxLength: 120 },
        values: { type: 'object' },
        x: { type: 'number', minimum: -100000, maximum: 100000 },
        y: { type: 'number', minimum: -100000, maximum: 100000 },
        z: { type: 'number', minimum: -1000, maximum: 1000 },
        rotation: { type: 'number', minimum: -Math.PI * 2, maximum: Math.PI * 2 },
        mirrored: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  required: ['id', 'patch'],
  additionalProperties: false,
};

export function executarComponenteEditar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const base = ctx.read() as unknown as Project;
  const levelId = nivelDoPedido(base, undefined);
  const m = criarMotor(ctx, { levelId });
  const id = textoDe(params.id, 'id');
  const atual = m.store.project.elements[id];
  if (!isComponent(atual)) {
    throw new ActionError('not_found', `componente inexistente: "${id}"`, { id });
  }
  const entrada = objetoDe(params.patch, 'patch');
  const patch: Record<string, unknown> = {};
  const alterado: string[] = [];
  if (entrada.typeId !== undefined) {
    const typeId = entrada.typeId === null ? null : textoDe(entrada.typeId, 'patch.typeId');
    if (typeId !== null) {
      const fam = m.store.project.componentFamilies?.[atual.familyId] ?? familiaDaBiblioteca(atual.familyId);
      if (!fam?.tipos.some((t) => t.id === typeId)) {
        throw new ActionError('not_found', `tipo inexistente na família "${atual.familyId}": "${typeId}"`, { typeId });
      }
    }
    patch.typeId = typeId;
    alterado.push('typeId');
  }
  if (entrada.mark !== undefined) {
    patch.mark = textoDe(entrada.mark, 'patch.mark');
    alterado.push('mark');
  }
  if (entrada.values !== undefined) {
    const vals = valoresDe(entrada.values, 'patch.values');
    patch.values = { ...(atual.values ?? {}), ...(vals ?? {}) };
    alterado.push('values');
  }
  for (const chave of ['x', 'y', 'z', 'rotation'] as const) {
    if (entrada[chave] !== undefined) {
      const n = entrada[chave];
      if (typeof n !== 'number' || !Number.isFinite(n)) throw new ActionError('invalid_params', `"patch.${chave}" deve ser número finito`);
      patch[chave] = n;
      alterado.push(chave);
    }
  }
  if (entrada.mirrored !== undefined) {
    if (typeof entrada.mirrored !== 'boolean') throw new ActionError('invalid_params', '"patch.mirrored" deve ser booleano');
    patch.mirrored = entrada.mirrored;
    alterado.push('mirrored');
  }
  if (alterado.length === 0) throw new ActionError('invalid_params', '"patch" não pode ser vazio');
  try {
    m.env.exec({ type: 'updateComponent', id, patch: patch as never });
  } catch (e) {
    throw new ActionError('invalid_params', `não foi possível alterar o componente: ${e instanceof Error ? e.message : String(e)}`);
  }
  return finalizarMotor(m, ctx, { id, alterado, levelId });
}
