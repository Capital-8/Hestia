/**
 * As 10 tools MCP do contrato (docs/ia/PLANO.md §5.3, G5).
 *
 * O bridge é um suplemento externo `kind: 'agent'`: cada tool é uma chamada ao contrato de ações, nunca um caminho
 * privilegiado. `action` ensaia por padrão (`dryRun: true`) e devolve `proposalId`; `apply` aplica o lote ensaiado.
 */

import type { CaptureBBox, CaptureCamera, CaptureRequest } from '../../../packages/action-api/src/capture.ts';
import type { Cursor } from '../../../packages/action-api/src/session.ts';
import { ActionError, type JsonValue, type ParamSchema } from '../../../packages/action-api/src/types.ts';
import { exclusaoEmMassa } from '../../../packages/action-api/src/chatCore/util.ts';
import { detalharPedido } from '../../../packages/action-api/src/chatCore/pedido.ts';
import type { ConsultaPedido } from '../../../packages/action-api/src/chatCore/pedido.ts';
import type { McpBridge } from './bridge.ts';
import type { ApplyResult, HostConnection } from './host.ts';
import {
  boolOpcional,
  boolParam,
  booleano,
  diffOf,
  inteiro,
  type ProposalDiff,
  isRecord,
  listaTexto,
  numero,
  numeroParam,
  objeto,
  objetoOpcional,
  texto,
  textoParam,
  textResult,
  toJsonSchema,
  type ToolResult,
} from './support.ts';

export { diffOf } from './support.ts';
export type { ProposalDiff, ToolContent, ToolResult } from './support.ts';

interface CallContext {
  readonly bridge: McpBridge;
  readonly conn: HostConnection;
  readonly args: Readonly<Record<string, JsonValue>>;
}

interface ToolDef {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ParamSchema;
  run(ctx: CallContext): Promise<ToolResult>;
}

const ID_ACAO = textoParam('id da ação do registro, ex.: "nivel.criar"');
const PARAMS_ACAO: ParamSchema = { type: 'object', description: 'parâmetros da ação (validados pelo registro)' };

function registroDoArg(valor: JsonValue | undefined, rotulo: string): Readonly<Record<string, JsonValue>> {
  if (!isRecord(valor)) throw new ActionError('invalid_params', `"${rotulo}" deve ser objeto`);
  return valor as unknown as Readonly<Record<string, JsonValue>>;
}

function numeroDoArg(reg: Readonly<Record<string, JsonValue>>, chave: string, rotulo: string): number {
  const valor = reg[chave];
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    throw new ActionError('invalid_params', `${rotulo} deve ser número`);
  }
  return valor;
}

function ponto3DoArg(valor: JsonValue | undefined, rotulo: string): CaptureCamera['eye'] {
  const reg = registroDoArg(valor, rotulo);
  return {
    x: numeroDoArg(reg, 'x', `${rotulo}.x`),
    y: numeroDoArg(reg, 'y', `${rotulo}.y`),
    z: numeroDoArg(reg, 'z', `${rotulo}.z`),
  };
}

function cameraDoArg(valor: JsonValue | undefined): CaptureCamera | undefined {
  if (valor === undefined) return undefined;
  const reg = registroDoArg(valor, 'camera');
  return {
    eye: ponto3DoArg(reg.eye, 'camera.eye'),
    target: ponto3DoArg(reg.target, 'camera.target'),
    ...(reg.up !== undefined ? { up: ponto3DoArg(reg.up, 'camera.up') } : {}),
    ...(reg.fov !== undefined ? { fov: numeroDoArg(reg, 'fov', 'camera.fov') } : {}),
  };
}

function ponto2DoArg(valor: JsonValue | undefined, rotulo: string): CaptureBBox['min'] {
  const reg = registroDoArg(valor, rotulo);
  return { x: numeroDoArg(reg, 'x', `${rotulo}.x`), y: numeroDoArg(reg, 'y', `${rotulo}.y`) };
}

function bboxDoArg(valor: JsonValue | undefined): CaptureBBox | undefined {
  if (valor === undefined) return undefined;
  const reg = registroDoArg(valor, 'bbox');
  return { min: ponto2DoArg(reg.min, 'bbox.min'), max: ponto2DoArg(reg.max, 'bbox.max') };
}

const VETOR3_SCHEMA: ParamSchema = objeto(
  { x: numeroParam('x (m)'), y: numeroParam('y (m)'), z: numeroParam('z (m)') },
  ['x', 'y', 'z'],
);
const PONTO2_SCHEMA: ParamSchema = objeto({ x: numeroParam('x (m)'), y: numeroParam('y (m)') }, ['x', 'y']);

const TOOLS: readonly ToolDef[] = [
  {
    name: 'session.info',
    description: 'Sessão do agente, revisão, níveis, contagem de elementos e catálogo do host.',
    inputSchema: objeto({}),
    run: async ({ conn }) => {
      const info = await conn.transport.info(conn.sessionId);
      return textResult({ host: conn.transport.kind, ...info });
    },
  },
  {
    name: 'schema',
    description:
      'Descreve uma ação (com "action") ou lista o catálogo COMPACTO (id, grupo, mutates, título), com filtro de ' +
      'grupo/texto e paginação (limit/offset). O catálogo não traz os schemas de parâmetros: peça "action" para detalhar.',
    inputSchema: objeto({
      action: ID_ACAO,
      group: textoParam('filtra pelo grupo (model, project, docs, content, query)'),
      filter: textoParam('filtra por trecho do id, título ou descrição'),
      query: textoParam('alias de "filter"'),
      limit: { type: 'number', minimum: 1, maximum: 500, description: 'itens por página (padrão 100)' },
      offset: { type: 'number', minimum: 0, description: 'deslocamento na lista filtrada' },
    }),
    run: async ({ conn, args }) => {
      const id = args.action === undefined ? undefined : texto(args, 'action');
      if (id === undefined) {
        const acoes = await conn.transport.listActions();
        const grupo = args.group === undefined ? undefined : texto(args, 'group');
        const filtroBruto = args.filter ?? args.query;
        if (filtroBruto !== undefined && typeof filtroBruto !== 'string') {
          throw new ActionError('invalid_params', '"filter" deve ser texto');
        }
        const filtro = filtroBruto === undefined ? undefined : filtroBruto.trim().toLowerCase();
        const filtradas = acoes.filter((acao) => {
          if (grupo !== undefined && acao.group !== grupo) return false;
          if (filtro === undefined || filtro === '') return true;
          const alvo = `${acao.id} ${acao.group} ${acao.title.pt} ${acao.title.en} ${acao.description?.pt ?? ''} ${acao.description?.en ?? ''}`.toLowerCase();
          return alvo.includes(filtro);
        });
        const limit = args.limit === undefined ? 100 : inteiro(args, 'limit');
        if (limit < 1 || limit > 500) throw new ActionError('invalid_params', '"limit" deve ficar entre 1 e 500');
        const offset = args.offset === undefined ? 0 : inteiro(args, 'offset');
        if (offset < 0) throw new ActionError('invalid_params', '"offset" deve ser >= 0');
        const pagina = filtradas.slice(offset, offset + limit).map((acao) => ({
          id: acao.id,
          group: acao.group,
          mutates: acao.mutates,
          title: acao.title.pt,
        }));
        const nextOffset = offset + pagina.length < filtradas.length ? offset + pagina.length : null;
        return textResult({
          count: filtradas.length,
          total: acoes.length,
          offset,
          limit,
          returned: pagina.length,
          hasMore: nextOffset !== null,
          ...(nextOffset === null ? {} : { nextOffset }),
          actions: pagina,
        });
      }
      const descrita = await conn.transport.describeAction(id);
      if (!descrita) throw new ActionError('not_found', `ação desconhecida: "${id}"`);
      return textResult(descrita);
    },
  },
  {
    name: 'query',
    description:
      'Leitura dirigida (sem alterar nada). Padrão "projeto.resumo" (revisão, níveis e contagem); aceita qualquer ' +
      'consulta do grupo query do registro (ex.: "niveis.listar", "elementos.listar", "projeto.criticar"). Se o host ' +
      'não tiver a consulta como query, use a tool "action" com o id da consulta.',
    inputSchema: objeto({
      kind: { type: 'string', default: 'projeto.resumo', description: 'id da consulta do grupo query' },
      params: PARAMS_ACAO,
    }),
    run: async ({ conn, args }) => {
      const kind = args.kind === undefined ? 'projeto.resumo' : texto(args, 'kind').trim();
      if (!kind || kind.length > 200) throw new ActionError('invalid_params', '"kind" deve ter 1..200 caracteres');
      const params = objetoOpcional(args, 'params');
      const info = await conn.transport.info(conn.sessionId);
      const summary = conn.transport.query
        ? await conn.transport.query(kind, params)
        : (await conn.transport.runAction(conn.sessionId, kind, params)).result;
      if (isRecord(summary) && typeof summary.imagemBase64 === 'string' && summary.imagemBase64.length > 0) {
        const b64 = summary.imagemBase64;
        const meta: Record<string, unknown> = { kind, rev: info.rev, summary: { ...summary } };
        delete (meta.summary as Record<string, unknown>).imagemBase64;
        return {
          content: [
            { type: 'text', text: JSON.stringify(meta) },
            { type: 'image', data: b64, mimeType: 'image/png' },
          ],
          structuredContent: meta,
        };
      }
      return textResult({ kind, rev: info.rev, summary: summary ?? null });
    },
  },
  {
    name: 'action',
    description:
      'Executa ação headless pelo registro. dryRun (padrão true) ensaia e devolve proposalId; dryRun:false grava ' +
      'com a política de confirmação. Para casa/sobrado/ambientes novos, chame antes fluxo.propor e aguarde a ' +
      'aprovação do usuário.',
    inputSchema: objeto(
      {
        id: ID_ACAO,
        params: PARAMS_ACAO,
        dryRun: boolParam('true (padrão) ensaia; false aplica na hora'),
      },
      ['id'],
    ),
    run: async ({ bridge, conn, args }) => {
      const id = texto(args, 'id');
      const params = objetoOpcional(args, 'params');
      const dryRun = boolOpcional(args, 'dryRun', true);
      const saida = await conn.transport.runAction(conn.sessionId, id, params);
      const commands = [...saida.commands];
      if (commands.length === 0) {
        if (isRecord(saida.result) && typeof saida.result.imagemBase64 === 'string' && saida.result.imagemBase64.length > 0) {
          const b64 = saida.result.imagemBase64;
          const limpo = { ...saida.result };
          delete limpo.imagemBase64;
          const meta = { id, rev: saida.rev, applied: false, result: limpo };
          return {
            content: [
              { type: 'text', text: JSON.stringify(meta) },
              { type: 'image', data: b64, mimeType: 'image/png' },
            ],
            structuredContent: meta,
          };
        }
        return textResult({ id, rev: saida.rev, applied: false, result: saida.result ?? null });
      }
      const ensaio = await conn.transport.apply(conn.sessionId, `${id} (ensaio)`, commands, {
        dryRun: true,
        baseRev: saida.rev,
      });
      if (!ensaio.ok) throw fromApply(ensaio);
      const diff = diffOf(commands, ensaio.rehearsal);
      const resumo = resumoDoDiff(diff);
      if (!dryRun) {
        const confirmado = await bridge.confirmarGravacao(conn.sessionId, {
          title: id,
          summary: resumo,
          detalhe: await detalharPedido(consultaDe(conn), id, params, commands),
          ...(exclusaoEmMassa(commands) ? { forcar: true } : {}),
        });
        if (!confirmado) {
          return textResult({
            id,
            dryRun: false,
            applied: 0,
            rev: ensaio.rev,
            discarded: true,
            rehearsal: ensaio.rehearsal,
            diff,
            result: saida.result ?? null,
            message: bridge.motivoDaRecusa(),
          });
        }
        const aplicado = await conn.transport.apply(conn.sessionId, id, commands, { baseRev: saida.rev });
        bridge.encerrarPedido(aplicado.ok ? 'aplicado' : 'falhou');
        if (!aplicado.ok) throw fromApply(aplicado);
        return textResult({
          id,
          dryRun: false,
          applied: aplicado.applied,
          rev: aplicado.rev,
          rehearsal: aplicado.rehearsal,
          diff,
          result: saida.result ?? null,
        });
      }
      const proposta = bridge.addProposal({
        actionId: id,
        label: id,
        sessionId: conn.sessionId,
        rev: saida.rev,
        commands,
        params,
        summary: resumo,
        ...(saida.result !== undefined ? { result: saida.result } : {}),
      });
      return textResult({
        id,
        dryRun: true,
        rev: saida.rev,
        proposalId: proposta.id,
        commands,
        rehearsal: ensaio.rehearsal,
        diff,
        result: saida.result ?? null,
      });
    },
  },
  {
    name: 'apply',
    description: 'Aplica o lote de uma proposta (proposalId + rev). Atômico no host; um passo de desfazer.',
    inputSchema: objeto(
      {
        proposalId: textoParam('id devolvido pelo ensaio'),
        rev: { type: 'number', minimum: 0, description: 'revisão em que a proposta foi ensaiada' },
      },
      ['proposalId', 'rev'],
    ),
    run: async ({ bridge, conn, args }) => {
      const proposalId = texto(args, 'proposalId');
      const rev = inteiro(args, 'rev');
      const proposta = bridge.findProposal(proposalId);
      if (!proposta) throw new ActionError('not_found', `proposta desconhecida ou já aplicada: "${proposalId}"`);
      if (proposta.sessionId !== conn.sessionId) {
        throw new ActionError('forbidden', 'proposta pertence a outra sessão', { sessao: proposta.sessionId });
      }
      if (proposta.rev !== rev) {
        throw new ActionError('conflict', `proposta ensaiada na revisão ${proposta.rev}; rev informada ${rev}`, {
          esperada: proposta.rev,
          informada: rev,
        });
      }
      const confirmado = await bridge.confirmarGravacao(conn.sessionId, {
        title: proposta.label,
        summary: proposta.summary ?? `${proposta.commands.length} comandos`,
        detalhe: await detalharPedido(consultaDe(conn), proposta.actionId, proposta.params ?? {}, proposta.commands),
        ...(exclusaoEmMassa(proposta.commands) ? { forcar: true } : {}),
      });
      if (!confirmado) {
        return textResult({
          proposalId: proposta.id,
          actionId: proposta.actionId,
          applied: 0,
          rev: proposta.rev,
          discarded: true,
          message: bridge.motivoDaRecusa(),
        });
      }
      const aplicado = await conn.transport.apply(conn.sessionId, proposta.label, proposta.commands, { baseRev: rev });
      bridge.encerrarPedido(aplicado.ok ? 'aplicado' : 'falhou');
      if (!aplicado.ok) throw fromApply(aplicado);
      bridge.dropProposal(proposta.id);
      return textResult({
        proposalId: proposta.id,
        actionId: proposta.actionId,
        applied: aplicado.applied,
        rev: aplicado.rev,
        rehearsal: aplicado.rehearsal,
        ...(proposta.result !== undefined ? { result: proposta.result } : {}),
      });
    },
  },
  {
    name: 'mutate',
    description: 'Ensaia (padrão) ou aplica comandos crus, com rev para concorrência otimista.',
    inputSchema: objeto(
      {
        commands: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: 500 },
        label: { type: 'string', maxLength: 120, default: 'mutate', description: 'rótulo do lote' },
        dryRun: boolParam('true (padrão) ensaia; false aplica'),
        rev: { type: 'number', minimum: 0, description: 'revisão esperada do projeto' },
      },
      ['commands'],
    ),
    run: async ({ bridge, conn, args }) => {
      const commands = args.commands;
      if (!Array.isArray(commands)) throw new ActionError('invalid_params', '"commands" deve ser lista');
      const label = args.label === undefined ? 'mutate' : texto(args, 'label');
      const dryRun = boolOpcional(args, 'dryRun', true);
      const atual = await conn.transport.info(conn.sessionId);
      const rev = args.rev === undefined ? atual.rev : inteiro(args, 'rev');
      const ensaio = await conn.transport.apply(conn.sessionId, `${label} (ensaio)`, commands, {
        dryRun: true,
        baseRev: rev,
      });
      if (!ensaio.ok) throw fromApply(ensaio);
      const diff = diffOf(commands, ensaio.rehearsal);
      const resumo = resumoDoDiff(diff);
      if (!dryRun) {
        const confirmado = await bridge.confirmarGravacao(conn.sessionId, {
          title: label,
          summary: resumo,
          detalhe: await detalharPedido(consultaDe(conn), 'mutate', {}, commands),
          ...(exclusaoEmMassa(commands) ? { forcar: true } : {}),
        });
        if (!confirmado) {
          return textResult({
            dryRun: false,
            label,
            applied: 0,
            rev: ensaio.rev,
            discarded: true,
            rehearsal: ensaio.rehearsal,
            diff,
            message: bridge.motivoDaRecusa(),
          });
        }
        const aplicado = await conn.transport.apply(conn.sessionId, label, commands, { baseRev: rev });
        bridge.encerrarPedido(aplicado.ok ? 'aplicado' : 'falhou');
        if (!aplicado.ok) throw fromApply(aplicado);
        return textResult({
          dryRun: false,
          label,
          applied: aplicado.applied,
          rev: aplicado.rev,
          rehearsal: aplicado.rehearsal,
          diff,
        });
      }
      const proposta = bridge.addProposal({ actionId: 'mutate', label, sessionId: conn.sessionId, rev, commands, summary: resumo });
      return textResult({
        dryRun: true,
        label,
        rev,
        proposalId: proposta.id,
        commands,
        rehearsal: ensaio.rehearsal,
        diff,
      });
    },
  },
  {
    name: 'capture',
    description: 'Captura PNG determinística de planta, 3D, corte, prancha ou móvel isolado (familiaId e vista), com câmera (3D) e região (planta) opcionais.',
    inputSchema: objeto(
      {
        kind: { type: 'string', enum: ['plan', '3d', 'section', 'sheet', 'movel'], description: 'tipo de vista' },
        familiaId: textoParam('móvel (obrigatório em movel)'),
        vista: { type: 'string', enum: ['perspectiva', 'frente', 'lado', 'costas', 'baixo'], description: 'lado da foto em movel' },
        levelId: textoParam('nível (obrigatório em plan)'),
        sectionId: textoParam('seção (obrigatório em section)'),
        sheetId: textoParam('prancha (obrigatório em sheet)'),
        width: { type: 'number', minimum: 64, maximum: 4096, description: 'largura em px' },
        height: { type: 'number', minimum: 64, maximum: 4096, description: 'altura em px' },
        camera: objeto(
          {
            eye: VETOR3_SCHEMA,
            target: VETOR3_SCHEMA,
            up: VETOR3_SCHEMA,
            fov: { type: 'number', minimum: 10, maximum: 120, description: 'campo de visão vertical (graus)' },
          },
          ['eye', 'target'],
        ),
        bbox: objeto(
          {
            min: PONTO2_SCHEMA,
            max: PONTO2_SCHEMA,
          },
          ['min', 'max'],
        ),
      },
      ['kind'],
    ),
    run: async ({ conn, args }) => {
      const kind = texto(args, 'kind');
      if (kind !== 'plan' && kind !== '3d' && kind !== 'section' && kind !== 'sheet' && kind !== 'movel') {
        throw new ActionError('invalid_params', `captura inválida: "${kind}"`);
      }
      const camera = cameraDoArg(args.camera);
      const bbox = bboxDoArg(args.bbox);
      const request: CaptureRequest = {
        kind,
        ...(args.levelId !== undefined ? { levelId: texto(args, 'levelId') } : {}),
        ...(args.sectionId !== undefined ? { sectionId: texto(args, 'sectionId') } : {}),
        ...(args.sheetId !== undefined ? { sheetId: texto(args, 'sheetId') } : {}),
        ...(args.familiaId !== undefined ? { familiaId: texto(args, 'familiaId') } : {}),
        ...(args.vista !== undefined ? { vista: texto(args, 'vista') as NonNullable<CaptureRequest['vista']> } : {}),
        ...(args.width !== undefined ? { width: inteiro(args, 'width') } : {}),
        ...(args.height !== undefined ? { height: inteiro(args, 'height') } : {}),
        ...(camera ? { camera } : {}),
        ...(bbox ? { bbox } : {}),
      };
      const png = await conn.transport.capture(request);
      const meta = { kind: png.kind, mime: png.mime, width: png.width, height: png.height };
      return {
        content: [
          { type: 'text', text: JSON.stringify(meta) },
          { type: 'image', data: png.base64, mimeType: png.mime },
        ],
        structuredContent: meta,
      };
    },
  },
  {
    name: 'selection',
    description: 'Lê ou troca a seleção da sessão (mode set/add/remove).',
    inputSchema: objeto({
      ids: { type: 'array', items: { type: 'string' }, maxItems: 10_000, description: 'ids selecionados' },
      mode: { type: 'string', enum: ['set', 'add', 'remove'], default: 'set', description: 'como aplicar' },
    }),
    run: async ({ conn, args }) => {
      const info = await conn.transport.info(conn.sessionId);
      if (args.ids === undefined) return textResult({ selection: info.session.selection });
      const ids = listaTexto(args, 'ids');
      const mode = args.mode === undefined ? 'set' : texto(args, 'mode');
      if (mode !== 'set' && mode !== 'add' && mode !== 'remove') {
        throw new ActionError('invalid_params', `modo inválido: "${mode}"`);
      }
      const atual = info.session.selection;
      const proximos =
        mode === 'set' ? ids : mode === 'add' ? [...atual, ...ids] : atual.filter((id) => !ids.includes(id));
      const sessao = await conn.transport.setSelection(conn.sessionId, proximos);
      return textResult({ selection: sessao.selection });
    },
  },
  {
    name: 'cursor',
    description: 'Lê ou move o cursor ghost da sessão (sem tocar na vista do humano).',
    inputSchema: objeto({
      x: numeroParam('coordenada x'),
      y: numeroParam('coordenada y'),
      label: { type: 'string', maxLength: 40, description: 'rótulo ao lado do cursor' },
      visible: boolParam('visibilidade do cursor'),
    }),
    run: async ({ conn, args }) => {
      const patch: Partial<Cursor> = {
        ...(args.x !== undefined ? { x: numero(args, 'x') } : {}),
        ...(args.y !== undefined ? { y: numero(args, 'y') } : {}),
        ...(args.label !== undefined ? { label: texto(args, 'label') } : {}),
        ...(args.visible !== undefined ? { visible: booleano(args, 'visible') } : {}),
      };
      if (Object.keys(patch).length === 0) {
        const info = await conn.transport.info(conn.sessionId);
        return textResult({ cursor: info.session.cursor });
      }
      const sessao = await conn.transport.setCursor(conn.sessionId, patch);
      return textResult({ cursor: sessao.cursor });
    },
  },
  {
    name: 'undo',
    description: 'Desfaz o lote da própria sessão; se o topo for de outra, recusa com undo_not_mine.',
    inputSchema: objeto({}),
    run: async ({ bridge, conn }) => {
      const resultado = await conn.transport.undo(conn.sessionId);
      if (!resultado.ok) {
        throw new ActionError(resultado.code === 'undo_not_mine' ? 'forbidden' : 'not_found', resultado.message, {
          hostCode: resultado.code,
        });
      }
      bridge.registrarDesfeito();
      return textResult({ undone: true, rev: resultado.rev });
    },
  },
];

const consultaDe = (conn: HostConnection): ConsultaPedido => async (kind, params) =>
  conn.transport.query
    ? conn.transport.query(kind, params)
    : (await conn.transport.runAction(conn.sessionId, kind, params)).result;

function resumoDoDiff(diff: ProposalDiff): string {
  const partes = [`${diff.commands} comandos`];
  if (diff.created > 0) partes.push(`+${diff.created}`);
  if (diff.changed > 0) partes.push(`~${diff.changed}`);
  if (diff.deleted > 0) partes.push(`-${diff.deleted}`);
  return partes.join(' ');
}

function fromApply(resultado: Extract<ApplyResult, { ok: false }>): ActionError {
  const codigo =
    resultado.code === 'conflict' ? 'conflict' : resultado.code === 'forbidden' ? 'forbidden' : 'invalid_params';
  return new ActionError(codigo, resultado.message, { hostCode: resultado.code, rev: resultado.rev });
}

/** Metadados para `tools/list` (JSON Schema compatível com o MCP). */
export function toTool(def: ToolDef): Record<string, unknown> {
  return { name: def.name, description: def.description, inputSchema: toJsonSchema(def.inputSchema) };
}

/** Nomes das tools, na ordem do contrato §5.3 (usado pelos testes e pelo README). */
export const TOOL_NAMES = TOOLS.map((tool) => tool.name);

export { TOOLS };
