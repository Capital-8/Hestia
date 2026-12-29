/**
 * Base comum das ações de instalações (água, esgoto, elétrica, dutos e eletrocalha).
 *
 * As ações NÃO criam um motor paralelo: montam um `ToolEnv` de rascunho sobre um `ProjectStore` descartável, chamam as
 * MESMAS ferramentas de `@hestia/tools` (`TuboTool`, `EletrodutoTool`, `DutoTool`, `BandejaTool`, `ComponentTool`) e os
 * planejadores de `@hestia/engine` (`planejarPontoNaParede`, `planejarQuadroNaParede`, `ligarTodasAsPortas`, ...). Os
 * comandos emitidos são remapeados para os ids do host (`ctx.newId`) e devolvidos ao registro único, que ensaia, mostra
 * a prévia e aplica o lote atômico num passo de desfazer.
 */

import { ActionError, type ActionContext, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { diagnosticarRede, type Diagnostico } from '@hestia/engine';
import { ProjectStore, type Command, type Id, type Project } from '@hestia/model';
import { DEFAULT_SNAP, type PointerInfo, type ToolEnv, type ToolOptions } from '@hestia/tools';

export interface MotorInstalacao {
  readonly base: Project;
  readonly store: ProjectStore;
  readonly env: ToolEnv;
  readonly options: ToolOptions;
  readonly comandos: Command[];
  readonly falas: string[];
  readonly levelId: Id;
}

/** Nível pedido no parâmetro ou o primeiro do projeto (térreo). */
export function nivelDoPedido(p: Project, valor: JsonValue | undefined, campo = 'levelId'): Id {
  if (valor === undefined) {
    const primeiro = [...p.levels].sort((a, b) => a.elevation - b.elevation)[0];
    if (!primeiro) throw new ActionError('invalid_params', 'o projeto não tem níveis');
    return primeiro.id;
  }
  if (typeof valor !== 'string' || valor.trim() === '') {
    throw new ActionError('invalid_params', `"${campo}" deve ser texto não vazio`);
  }
  if (!p.levels.some((l) => l.id === valor)) {
    throw new ActionError('not_found', `nível inexistente: "${valor}"`, { [campo]: valor });
  }
  return valor;
}

/** Opções mínimas da ferramenta (mesmos padrões do editor; snap desligado para posição explícita da ação). */
export function opcoesDaFerramenta(base: Project, patch: Partial<ToolOptions> = {}): ToolOptions {
  return {
    snap: { ...DEFAULT_SNAP, enabled: false },
    wallTypeId: base.defaults.wallTypeId,
    locationLine: 'wallCenter',
    wallHeight: base.defaults.wallHeight,
    chain: true,
    wallShape: 'line',
    doorTypeId: base.defaults.doorTypeId,
    windowTypeId: base.defaults.windowTypeId,
    floorTypeId: 'ft_ceram',
    floorOffset: 0,
    slabTypeId: 'ls_mac12',
    slabOffset: 0,
    slabSlopePercent: 2,
    ceilingTypeId: 'ct_gesso',
    ceilingOffset: 2.6,
    ...patch,
  } as ToolOptions;
}

/** Cria o ambiente de rascunho: `env.exec` registra o comando e atualiza o rascunho, como a ferramenta faz no app. */
export function criarMotor(
  ctx: ActionContext,
  opcoes: { levelId?: Id; options?: Partial<ToolOptions> } = {},
): MotorInstalacao {
  const base = ctx.read() as unknown as Project;
  const levelId = opcoes.levelId ?? nivelDoPedido(base, undefined);
  const store = new ProjectStore(base);
  const options = opcoesDaFerramenta(base, opcoes.options);
  const comandos: Command[] = [];
  const falas: string[] = [];
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => levelId,
    selection: () => [],
    setSelection: () => {},
    exec: (cmd) => {
      comandos.push(cmd);
      store.exec(cmd);
    },
    transaction: (_label, fn) => {
      fn();
    },
    metersPerPixel: () => 0.01,
    gridStep: () => 0.1,
    say: (m) => {
      falas.push(m);
    },
    alert: (m) => {
      falas.push(m);
    },
    done: () => {},
    options: () => options,
    setOptions: (patch) => {
      Object.assign(options, patch);
    },
    lang: () => 'pt',
    section: () => null,
    isSectionView: () => false,
  };
  return { base, store, env, options, comandos, falas, levelId };
}

export const ponteiro = (x: number, y: number, extra: Partial<PointerInfo> = {}): PointerInfo => ({
  raw: { x, y },
  shift: false,
  ctrl: false,
  alt: false,
  ...extra,
});

function trocarIds<T>(valor: T, mapa: ReadonlyMap<string, string>): T {
  if (typeof valor === 'string') return (mapa.get(valor) ?? valor) as T;
  if (Array.isArray(valor)) return valor.map((item) => trocarIds(item, mapa)) as T;
  if (typeof valor === 'object' && valor !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) out[k] = trocarIds(v, mapa);
    return out as T;
  }
  return valor;
}

/** Ids de elemento criados no rascunho, na ordem de criação (comparados aos do projeto de origem). */
export function idsCriados(m: MotorInstalacao): Id[] {
  const antes = new Set(Object.keys(m.base.elements));
  return Object.keys(m.store.project.elements).filter((id) => !antes.has(id));
}

/** Remove o prefixo de bloqueio das falas da ferramenta para a mensagem de erro da ação. */
export function mensagemDaFerramenta(m: MotorInstalacao, reserva: string): string {
  const fala = [...m.falas].reverse().map((f) => f.trim()).find((f) => f !== '');
  if (!fala) return reserva;
  return fala.replace(/^Bloqueado:\s*/i, '').replace(/^([A-Za-zÀ-ÿ]+):\s*/, (_x, nome: string) => `${nome}: `);
}

export function erroDeFerramenta(m: MotorInstalacao, contexto: string, reserva = 'não foi possível concluir a operação'): never {
  throw new ActionError('invalid_params', `${contexto}: ${mensagemDaFerramenta(m, reserva)}`);
}

/**
 * Fecha a ação: remapeia os ids gerados pela ferramenta para os ids emitidos pelo host (`ctx.newId`), inclui o
 * diagnóstico da rede no resultado (salvo `semDiagnostico`) e devolve `commands` + `result`.
 */
export function finalizarMotor(
  m: MotorInstalacao,
  ctx: ActionContext,
  resultado: Record<string, unknown> = {},
  opcoes: { semDiagnostico?: boolean } = {},
): ActionResult {
  const mapa = new Map<string, string>();
  for (const id of idsCriados(m)) {
    const prefixo = id.includes('_') ? id.slice(0, id.indexOf('_')) : 'cm';
    mapa.set(id, ctx.newId(prefixo));
  }
  // O lote de plugin só aceita JSON puro (sem `undefined`) e comandos de topo permitidos: achata `batch` interno das
  // ferramentas (os mesmos comandos, na mesma ordem, num único lote atômico) e remove props opcionais vazias.
  const achatar = (lista: readonly unknown[]): unknown[] => lista.flatMap((cmd) => {
    const c = cmd as { type?: unknown; commands?: unknown };
    return c.type === 'batch' && Array.isArray(c.commands) ? achatar(c.commands) : [cmd];
  });
  const comandos = JSON.parse(JSON.stringify(achatar(m.comandos.map((cmd) => trocarIds(cmd, mapa))))) as unknown[];
  const diagnostico: Diagnostico[] = diagnosticoDeRede(m, mapa);
  const corpo = trocarIds(resultado, mapa);
  const final: Record<string, unknown> = {
    ...corpo,
    ...(opcoes.semDiagnostico ? {} : { diagnostico: diagnostico as unknown as JsonValue }),
  };
  return { commands: comandos, result: final as JsonValue };
}

function diagnosticoDeRede(m: MotorInstalacao, mapa: ReadonlyMap<string, string>): Diagnostico[] {
  return diagnosticarRede(m.store.project).map((d) => trocarIds(d, mapa));
}

/** Diagnóstico da rede no projeto de origem (para as consultas). */
export function diagnosticarProjeto(p: Project): Diagnostico[] {
  return diagnosticarRede(p);
}

export const PONTO_X_Y_SCHEMA: ParamSchema = {
  type: 'object',
  properties: {
    x: { type: 'number' },
    y: { type: 'number' },
    z: { type: 'number' },
  },
  required: ['x', 'y'],
  additionalProperties: false,
};

export function numeroDe(valor: JsonValue | undefined, campo: string): number {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    throw new ActionError('invalid_params', `"${campo}" deve ser um número finito`);
  }
  return valor;
}

export function numeroOpcionalDe(valor: JsonValue | undefined, campo: string): number | undefined {
  return valor === undefined ? undefined : numeroDe(valor, campo);
}

export function textoDe(valor: JsonValue | undefined, campo: string): string {
  if (typeof valor !== 'string') throw new ActionError('invalid_params', `"${campo}" deve ser texto`);
  return valor;
}

export function textoOpcionalDe(valor: JsonValue | undefined, campo: string): string | undefined {
  return valor === undefined ? undefined : textoDe(valor, campo);
}

export function objetoDe(valor: JsonValue | undefined, campo: string): Readonly<Record<string, JsonValue>> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw new ActionError('invalid_params', `"${campo}" deve ser um objeto`);
  }
  return valor as Readonly<Record<string, JsonValue>>;
}

export function booleanoDe(valor: JsonValue | undefined, campo: string, padrao: boolean): boolean {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'boolean') throw new ActionError('invalid_params', `"${campo}" deve ser booleano`);
  return valor;
}
