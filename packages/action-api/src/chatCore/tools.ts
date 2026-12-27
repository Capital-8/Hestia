/**
 * Executor das ferramentas do chat (`hestia_query`, `hestia_schema`, `hestia_action`, `hestia_undo`, `hestia_capture`).
 *
 * Compartilhado entre o transporte nativo no app (E1) e o bridge MCP externo (`tools/hestia-mcp`).
 */

import type { ChatCriticReport, ChatDiffMedida, ChatImage, ChatMovelStage, ChatPedidoDetalhe, ChatStageDecision, ChatVisualCapture } from '../chat.ts';
import { CHAT_LIMITS } from '../chat.ts';
import { detalharPedido } from './pedido.ts';
import { normalizeCapture, VISTAS_MOVEL, type CaptureBBox, type CaptureCamera, type CaptureKind, type CaptureRequest, type CaptureResult, type VistaMovel } from '../capture.ts';
import { executarBuscaRef, executarEtapaMovel, extrairComparacaoVisual, legendaDaCaptura } from './toolsMovel.ts';
import { ActionError, type DescribedAction, type JsonValue } from '../types.ts';
import {
  diffOf,
  exclusaoEmMassa,
  isRecord,
  type ActionRunOutput,
  type ApplyOptions,
  type ApplyResult,
  type ProposalDiff,
  type UndoResult,
} from './util.ts';

export { CHAT_SYSTEM_PROMPT, CHAT_TOOLS, type ChatToolDefinition } from './prompt.ts';

/** Teto do texto de um resultado de ferramenta enviado de volta ao modelo. */
export const CHAT_TOOL_RESULT_MAX = 4096;
/** Teto do detalhe curto mostrado no painel (`chat.event` tipo `tool`). */
const DETAIL_MAX = 160;

/** O que o humano vê no cartão "Confirmar antes de aplicar". */
export interface ChatProposta {
  readonly title: string;
  readonly summary: string;
  readonly detalhe?: ChatPedidoDetalhe;
  /** Exige confirmação mesmo com "Confirmar antes de aplicar" desligado (ex.: apagar muitos elementos). */
  readonly forcar?: boolean;
}

/**
 * Contexto de UM pedido do chat: o grupo que junta os lotes num único passo de desfazer, a permissão de gravar
 * (cartão Aplicar/Descartar, quando ligado) e o aviso de lote aplicado.
 */
export interface ChatToolContext {
  readonly group: string;
  readonly permitir: (proposta: ChatProposta) => Promise<boolean>;
  readonly aoAplicar: () => void;
  readonly buscarReferencia?: ChatToolPorts['buscarReferencia'];
  readonly registrarEtapa?: ChatToolPorts['registrarEtapa'];
  readonly obterImagemEtapa?: ChatToolPorts['obterImagemEtapa'];
}

/** Executor injetável (o transporte liga nas portas do host; os testes usam um spy). */
export type ChatToolExecutor = (name: string, args: unknown, contexto?: ChatToolContext) => Promise<unknown>;

export interface ChatToolPorts {
  readonly query: (kind: string, params: Readonly<Record<string, JsonValue>>) => Promise<JsonValue | undefined>;
  readonly listActions: () => Promise<readonly DescribedAction[]>;
  readonly describeAction: (id: string) => Promise<DescribedAction | undefined>;
  readonly runAction: (id: string, params: Readonly<Record<string, JsonValue>>) => Promise<ActionRunOutput>;
  readonly apply: (id: string, commands: readonly unknown[], options: ApplyOptions) => Promise<ApplyResult>;
  readonly capture: (request: CaptureRequest) => Promise<CaptureResult>;
  readonly undo?: () => Promise<UndoResult>;
  readonly criticar?: () => Promise<ChatCriticReport | null>;
  readonly buscarReferencia?: (pedido: {
    readonly fabricante?: string;
    readonly modelo?: string;
    readonly ano?: string;
    readonly tipoPeca: string;
  }) => Promise<JsonValue>;
  readonly registrarEtapa?: (dados: {
    readonly stage: ChatMovelStage;
    readonly title: string;
    readonly summary?: string;
    readonly diffsMm?: readonly ChatDiffMedida[];
    readonly image?: ChatImage;
  }) => Promise<{ readonly stageId: string; readonly decisao: ChatStageDecision }>;
  readonly obterImagemEtapa?: (stage: ChatMovelStage) => Promise<ChatImage | undefined>;
  readonly contexto?: ChatToolContext;
}

/** `detail` alimenta o evento `tool`; `result` é o JSON pequeno devolvido ao modelo. */
export interface ChatToolOutcome {
  readonly detail: string;
  readonly result: JsonValue;
  /** Imagens geradas pela ferramenta (enviadas à IA com visão e exibidas no chat com legenda). */
  readonly visualCaptures?: readonly ChatVisualCapture[];
  /** Comandos aplicados (uso interno do ciclo de refino/rollback; removido antes de enviar à IA). */
  readonly appliedCommands?: readonly unknown[];
}

type Args = Readonly<Record<string, JsonValue>>;

function argsDe(valor: unknown): Args {
  if (valor === undefined) return {};
  if (!isRecord(valor)) throw new ActionError('invalid_params', 'argumentos da ferramenta devem ser objeto');
  return valor as Args;
}

function textoObrigatorio(args: Args, chave: string, max: number): string {
  const valor = args[chave];
  if (typeof valor !== 'string' || valor.trim().length === 0) {
    throw new ActionError('invalid_params', `"${chave}" deve ser texto não vazio`);
  }
  const texto = valor.trim();
  if (texto.length > max) throw new ActionError('invalid_params', `"${chave}" deve ter no máximo ${max} caracteres`);
  return texto;
}

function textoOpcional(args: Args, chave: string, max: number): string | undefined {
  const valor = args[chave];
  if (valor === undefined || valor === null) return undefined;
  if (typeof valor !== 'string' || valor.trim().length === 0) {
    throw new ActionError('invalid_params', `"${chave}" deve ser texto não vazio`);
  }
  const texto = valor.trim();
  if (texto.length > max) throw new ActionError('invalid_params', `"${chave}" deve ter no máximo ${max} caracteres`);
  return texto;
}

/** Chaves próprias da ferramenta; o que vier além delas é campo da ação escrito fora de "params". */
const CHAVES_DA_FERRAMENTA = new Set(['id', 'kind', 'apply', 'params']);

/**
 * Parâmetros da ação, tolerante aos dois erros comuns de modelos: "params" como texto JSON e os campos da ação
 * escritos na raiz dos argumentos (sem "params").
 */
function parametros(args: Args): Readonly<Record<string, JsonValue>> {
  let valor: unknown = args.params;
  if (typeof valor === 'string' && valor.trim().startsWith('{')) {
    try {
      valor = JSON.parse(valor);
    } catch {
      throw new ActionError('invalid_params', '"params" veio como texto JSON inválido; envie um objeto');
    }
  }
  if (valor !== undefined && valor !== null && !isRecord(valor)) {
    throw new ActionError('invalid_params', '"params" deve ser objeto');
  }
  const soltos = Object.entries(args).filter(([chave]) => !CHAVES_DA_FERRAMENTA.has(chave));
  return { ...Object.fromEntries(soltos), ...((valor ?? {}) as Record<string, JsonValue>) };
}

interface EsquemaCurto {
  readonly type?: string;
  readonly properties?: Readonly<Record<string, EsquemaCurto>>;
  readonly required?: readonly string[];
  readonly enum?: readonly unknown[];
  readonly minimum?: number;
  readonly maximum?: number;
  readonly items?: EsquemaCurto;
  readonly description?: { readonly pt?: string } | string;
}

/** Um campo do esquema em uma linha: tipo, faixa e descrição. */
function campoEmLinha(esquema: EsquemaCurto, obrigatorio: boolean): JsonValue {
  if (esquema.type === 'object' && esquema.properties) return camposCompactos(esquema);
  if (esquema.type === 'array' && esquema.items?.properties) return [camposCompactos(esquema.items)];
  const partes: string[] = [esquema.enum ? esquema.enum.join('|') : (esquema.type ?? 'valor')];
  if (esquema.minimum !== undefined || esquema.maximum !== undefined) partes.push(`${esquema.minimum ?? ''}..${esquema.maximum ?? ''}`);
  if (obrigatorio) partes.push('obrigatório');
  const descricao = typeof esquema.description === 'string' ? esquema.description : esquema.description?.pt;
  return descricao ? `${partes.join(' ')}: ${descricao}` : partes.join(' ');
}

function camposCompactos(esquema: EsquemaCurto): { [campo: string]: JsonValue } {
  const exigidos = new Set(esquema.required ?? []);
  return Object.fromEntries(
    Object.entries(esquema.properties ?? {}).map(([campo, sub]) => [campo, campoEmLinha(sub, exigidos.has(campo))]),
  );
}

/** Mensagem de erro de parâmetros com o que o modelo precisa para refazer a chamada. */
async function erroComAjuda(erro: ActionError, id: string, enviados: number, portas: ChatToolPorts): Promise<ActionError> {
  const descrita = await portas.describeAction(id);
  const esquema = descrita?.params as EsquemaCurto | undefined;
  const aninhado = esquema?.properties?.programa?.properties;
  const campos = Object.keys(aninhado ?? esquema?.properties ?? {});
  if (campos.length === 0) return erro;
  const primeiro = esquema?.required?.[0] ?? (aninhado ? 'programa' : campos[0]);
  const exemplo = `{"id":"${id}","params":{"${primeiro}":…},"apply":false}`;
  const aviso = enviados === 0 ? 'A chamada veio SEM "params": os campos da ação vão dentro de "params". ' : '';
  return new ActionError(
    'invalid_params',
    `${erro.message}. ${aviso}Formato: ${exemplo}. Campos aceitos por ${id}: ${campos.join(', ')}.`,
  );
}

function booleanoOpcional(args: Args, chave: string, padrao: boolean): boolean {
  const valor = args[chave];
  if (valor === undefined || valor === null) return padrao;
  if (typeof valor !== 'boolean') throw new ActionError('invalid_params', `"${chave}" deve ser booleano`);
  return valor;
}

function lado(args: Args, chave: string): number | undefined {
  const valor = args[chave];
  if (valor === undefined || valor === null) return undefined;
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < 64 || valor > 4096) {
    throw new ActionError('invalid_params', `"${chave}" deve ser inteiro entre 64 e 4096`);
  }
  return valor;
}

function limitarTexto(texto: string, max: number): string {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;
}

function saida(detail: string, result: JsonValue): ChatToolOutcome {
  const limpo = limitarTexto(detail, DETAIL_MAX);
  const completo: ChatToolOutcome = { detail: limpo, result };
  if ((JSON.stringify(completo) ?? '').length <= CHAT_TOOL_RESULT_MAX) return completo;
  const texto = JSON.stringify(result) ?? 'null';
  const base = JSON.stringify({ detail: limpo, result: { truncated: true, preview: '' } }).length;
  let corte = Math.max(0, Math.floor((CHAT_TOOL_RESULT_MAX - base - 8) / 2));
  while (corte > 0) {
    const candidato: ChatToolOutcome = { detail: limpo, result: { truncated: true, preview: texto.slice(0, corte) } };
    if ((JSON.stringify(candidato) ?? '').length <= CHAT_TOOL_RESULT_MAX) return candidato;
    corte = Math.floor(corte * 0.9);
  }
  return { detail: limpo, result: { truncated: true, preview: '' } };
}

function resumoDiff(diff: ProposalDiff): string {
  const partes = [`${diff.commands} comandos`];
  if (diff.created > 0) partes.push(`+${diff.created}`);
  if (diff.changed > 0) partes.push(`~${diff.changed}`);
  if (diff.deleted > 0) partes.push(`-${diff.deleted}`);
  return partes.join(' ');
}

function resumoConsulta(kind: string, resultado: JsonValue | undefined): string {
  if (isRecord(resultado)) {
    if (typeof resultado.notaGeral === 'number') return `nota ${resultado.notaGeral}/10`;
    if (typeof resultado.total === 'number') return `${resultado.total} itens`;
    if (Array.isArray(resultado.levels)) return `${resultado.levels.length} níveis`;
    if (Array.isArray(resultado.items)) return `${resultado.items.length} itens`;
    if (typeof resultado.elements === 'number') return `${resultado.elements} elementos`;
    if (typeof resultado.rev === 'number') return `rev ${resultado.rev}`;
    if (typeof resultado.name === 'string') return resultado.name;
  }
  return kind;
}

function erroDeApply(resultado: Extract<ApplyResult, { ok: false }>): ActionError {
  const codigo = resultado.code === 'unsupported' ? 'invalid_params' : resultado.code;
  return new ActionError(codigo, resultado.message, { rev: resultado.rev });
}

/** Imagem em base64 nunca vai como texto ao modelo (estouraria a conversa). */
function semBase64(valor: JsonValue): JsonValue {
  return isRecord(valor) && typeof valor.imagemBase64 === 'string' ? ({ ...valor, imagemBase64: 'imagem omitida nesta conversa' } as unknown as JsonValue) : valor;
}

function extrairImagemVisualGenerica(id: string, valor: unknown): readonly ChatVisualCapture[] {
  if (!isRecord(valor) || typeof valor.imagemBase64 !== 'string') return [];
  const b64 = valor.imagemBase64;
  if (b64.length === 0 || b64.length > CHAT_LIMITS.maxImageBase64) return [];
  const label = id === 'criador.tracar' ? 'Traçado na referência' : id === 'criador.referencia' ? 'Referência aberta' : `Imagem (${id})`;
  return [{
    kind: 'movel',
    label,
    image: {
      mime: 'image/png',
      base64: b64,
      ...(typeof valor.width === 'number' ? { width: valor.width } : {}),
      ...(typeof valor.height === 'number' ? { height: valor.height } : {}),
      caption: label,
    },
  }];
}

async function consultar(args: Args, portas: ChatToolPorts): Promise<ChatToolOutcome> {
  const kind = textoObrigatorio(args, 'kind', 160);
  const resultado = (await portas.query(kind, parametros(args))) ?? null;
  const visualCaptures = extrairImagemVisualGenerica(kind, resultado);
  return {
    ...saida(resumoConsulta(kind, resultado), { kind, result: semBase64(resultado) }),
    ...(visualCaptures.length > 0 ? { visualCaptures } : {}),
  };
}

async function descrever(args: Args, portas: ChatToolPorts): Promise<ChatToolOutcome> {
  const id = textoOpcional(args, 'id', 160);
  if (id !== undefined) {
    const descrita = await portas.describeAction(id);
    if (!descrita) throw new ActionError('not_found', `ação desconhecida: "${id}"`);
    // Só o essencial, em português: a descrição inteira (todos os idiomas) é cara e é reenviada a cada rodada.
    return saida(id, {
      id: descrita.id,
      mutates: descrita.mutates,
      description: descrita.description?.pt ?? descrita.title?.pt ?? descrita.id,
      params: camposCompactos((descrita.params ?? {}) as EsquemaCurto),
    } as unknown as JsonValue);
  }
  const acoes = await portas.listActions();
  const grupos: Record<string, string[]> = {};
  for (const acao of acoes) (grupos[acao.group] ??= []).push(acao.id);
  const resumo = Object.fromEntries(Object.entries(grupos).map(([grupo, ids]) => [grupo, ids.join(' ')]));
  return saida(`${acoes.length} ações`, { count: acoes.length, actions: resumo });
}

async function executar(args: Args, portas: ChatToolPorts): Promise<ChatToolOutcome> {
  const id = textoObrigatorio(args, 'id', 160);
  const aplicar = booleanoOpcional(args, 'apply', false);
  const enviados = parametros(args);
  let saidaAcao: ActionRunOutput;
  try {
    saidaAcao = await portas.runAction(id, enviados);
  } catch (erro) {
    if (erro instanceof ActionError && erro.code === 'invalid_params') {
      throw await erroComAjuda(erro, id, Object.keys(enviados).length, portas);
    }
    throw erro;
  }
  const commands = [...saidaAcao.commands];
  const base = {
    id,
    rev: saidaAcao.rev,
    commands: commands.length,
    ...(saidaAcao.result !== undefined ? { result: saidaAcao.result } : {}),
  };
  if (commands.length === 0) {
    const cmp = extrairComparacaoVisual(id, base, saidaAcao.result, saida);
    if (cmp) return cmp;
    const visualCaptures = extrairImagemVisualGenerica(id, saidaAcao.result);
    const semImagem = 'result' in base ? { ...base, result: semBase64(base.result as JsonValue) } : base;
    const semGravar = { ...semImagem, applied: false } as unknown as JsonValue;
    // O fluxograma vai inteiro para o painel desenhar (ao modelo segue só o resumo, ver `turn.ts`).
    if (id === 'fluxo.propor') return { detail: 'fluxograma proposto', result: semGravar };
    return {
      ...saida('sem alterações', semGravar),
      ...(visualCaptures.length > 0 ? { visualCaptures } : {}),
    };
  }
  const ensaio = await portas.apply(id, commands, { baseRev: saidaAcao.rev, dryRun: true });
  if (!ensaio.ok) throw erroDeApply(ensaio);
  const diff = diffOf(commands, ensaio.rehearsal);
  if (!aplicar) {
    return saida(`ensaio: ${resumoDiff(diff)}`, {
      ...base,
      dryRun: true,
      applied: false,
      diff,
    } as unknown as JsonValue);
  }
  const contexto = portas.contexto;
  if (contexto && !(await contexto.permitir({ title: id, summary: resumoDiff(diff), detalhe: await detalharPedido(portas.query, id, parametros(args), commands), ...(exclusaoEmMassa(commands) ? { forcar: true } : {}) }))) {
    return saida('descartado pelo usuário', {
      ...base,
      dryRun: false,
      applied: false,
      discarded: true,
      message: 'o usuário não autorizou a gravação; pare e pergunte o que ele prefere',
    } as unknown as JsonValue);
  }
  const aplicado = await portas.apply(id, commands, {
    baseRev: saidaAcao.rev,
    ...(contexto ? { group: contexto.group } : {}),
  });
  if (!aplicado.ok) throw erroDeApply(aplicado);
  contexto?.aoAplicar();
  return {
    ...saida(`aplicado: ${aplicado.applied} (rev ${aplicado.rev})`, {
      ...base,
      dryRun: false,
      applied: true,
      appliedCommands: aplicado.applied,
      rev: aplicado.rev,
      diff,
    } as unknown as JsonValue),
    appliedCommands: commands,
  };
}

async function desfazer(portas: ChatToolPorts): Promise<ChatToolOutcome> {
  if (!portas.undo) throw new ActionError('internal', 'este host não oferece desfazer ao chat');
  const resultado = await portas.undo();
  if (resultado.ok) return saida(`desfeito (rev ${resultado.rev})`, { undone: true, rev: resultado.rev });
  return saida(resultado.message, { undone: false, code: resultado.code, message: resultado.message });
}

function normalizarCamera(camera: CaptureCamera): CaptureCamera {
  return normalizeCapture({ kind: '3d', camera }).camera as CaptureCamera;
}

function normalizarBBox(bbox: CaptureBBox): CaptureBBox {
  return normalizeCapture({ kind: 'plan', levelId: '_', bbox }).bbox as CaptureBBox;
}

async function capturar(args: Args, portas: ChatToolPorts): Promise<ChatToolOutcome> {
  const kind = textoObrigatorio(args, 'kind', 20);
  if (kind !== 'plan' && kind !== '3d' && kind !== 'section' && kind !== 'sheet' && kind !== 'movel') {
    throw new ActionError('invalid_params', `captura inválida: "${kind}"`);
  }
  const levelId = textoOpcional(args, 'levelId', 160);
  const sectionId = textoOpcional(args, 'sectionId', 160);
  const sheetId = textoOpcional(args, 'sheetId', 160);
  const familiaId = textoOpcional(args, 'familiaId', 160);
  const vistaBruta = textoOpcional(args, 'vista', 32);
  if (vistaBruta !== undefined && !(VISTAS_MOVEL as readonly string[]).includes(vistaBruta)) {
    throw new ActionError('invalid_params', `vista inválida: "${vistaBruta}"`);
  }
  const vista = vistaBruta as VistaMovel | undefined;
  const width = lado(args, 'width');
  const height = lado(args, 'height');
  const camera = args.camera === undefined || args.camera === null ? undefined : normalizarCamera(args.camera as unknown as CaptureCamera);
  const bbox = args.bbox === undefined || args.bbox === null ? undefined : normalizarBBox(args.bbox as unknown as CaptureBBox);
  const request: CaptureRequest = {
    kind: kind as CaptureKind,
    ...(levelId === undefined ? {} : { levelId }),
    ...(sectionId === undefined ? {} : { sectionId }),
    ...(sheetId === undefined ? {} : { sheetId }),
    ...(familiaId === undefined ? {} : { familiaId }),
    ...(vista === undefined ? {} : { vista }),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(camera === undefined ? {} : { camera }),
    ...(bbox === undefined ? {} : { bbox }),
  };
  normalizeCapture(request);
  const png = await portas.capture(request);
  const legenda = legendaDaCaptura(png.kind, request);
  const visualKind: ChatVisualCapture['kind'] = png.kind === 'sheet' ? 'plan' : png.kind;
  const visualCaptures: ChatVisualCapture[] =
    png.mime === 'image/png' && png.base64.length > 0 && png.base64.length <= CHAT_LIMITS.maxImageBase64
      ? [{
          kind: visualKind,
          label: legenda,
          image: { mime: 'image/png', base64: png.base64, width: png.width, height: png.height, caption: legenda },
        }]
      : [];
  const detalhe = png.kind === 'movel' ? `${legenda} (${png.width}x${png.height})` : `png ${png.width}x${png.height}`;
  return {
    ...saida(detalhe, {
      kind: png.kind,
      mime: png.mime,
      width: png.width,
      height: png.height,
      ...(png.kind === 'movel' ? { legenda } : {}),
      ...(familiaId === undefined ? {} : { familiaId }),
      ...(vista === undefined ? {} : { vista }),
    }),
    ...(visualCaptures.length > 0 ? { visualCaptures } : {}),
  };
}

async function buscarRef(args: Args, portas: ChatToolPorts): Promise<ChatToolOutcome> {
  const tipoPeca = textoObrigatorio(args, 'tipoPeca', 80);
  const fabricante = textoOpcional(args, 'fabricante', 80);
  const modelo = textoOpcional(args, 'modelo', 100);
  const ano = textoOpcional(args, 'ano', 32);
  return executarBuscaRef(
    { ...(fabricante ? { fabricante } : {}), ...(modelo ? { modelo } : {}), ...(ano ? { ano } : {}), tipoPeca },
    portas,
    saida,
  );
}

async function etapaMovel(args: Args, portas: ChatToolPorts): Promise<ChatToolOutcome> {
  const stage = textoObrigatorio(args, 'stage', 32);
  const title = textoObrigatorio(args, 'title', 160);
  const summary = textoOpcional(args, 'summary', 800);
  const diffsMm = Array.isArray(args.diffsMm) ? (args.diffsMm as unknown as readonly ChatDiffMedida[]) : undefined;
  return executarEtapaMovel(
    { stage, title, ...(summary === undefined ? {} : { summary }), ...(diffsMm === undefined ? {} : { diffsMm }) },
    portas,
    saida,
  );
}

export async function executeChatTool(
  name: string,
  args: unknown,
  portas: ChatToolPorts,
): Promise<ChatToolOutcome> {
  const reg = argsDe(args);
  if (name === 'hestia_query') return consultar(reg, portas);
  if (name === 'hestia_schema') return descrever(reg, portas);
  if (name === 'hestia_action') return executar(reg, portas);
  if (name === 'hestia_capture') return capturar(reg, portas);
  if (name === 'hestia_busca_referencia') return buscarRef(reg, portas);
  if (name === 'hestia_etapa_movel') return etapaMovel(reg, portas);
  if (name === 'hestia_undo') return desfazer(portas);
  throw new ActionError('invalid_params', `ferramenta de chat desconhecida: "${name}"`);
}
