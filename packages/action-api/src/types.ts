/** Tipos do contrato de ações (docs/ia/PLANO.md §5). Sem dependências: nada de React, store ou `@hestia/model`. */

/** Grupo de permissão de uma ação. `model` é a modelagem central (paredes, aberturas, lajes, telhado...). */
export const ACTION_GROUPS = ['model', 'project', 'docs', 'content', 'query'] as const;
export type ActionGroup = (typeof ACTION_GROUPS)[number];

/** Permissão exigida por grupo. O host confere a cada chamada, como nas portas de suplemento. */
export const ACTION_PERMISSIONS: Readonly<Record<ActionGroup, string>> = {
  model: 'actions.model',
  project: 'actions.project',
  docs: 'actions.docs',
  content: 'actions.content',
  query: 'model.read',
};

/** Texto bilíngue no padrão do repositório. */
export interface Bilingual {
  readonly pt: string;
  readonly en: string;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * Subconjunto de JSON Schema aceito nos parâmetros de uma ação. O validador é restrito de propósito: barato de
 * manter e suficiente para o agente descobrir e preencher campos sem adivinhar.
 *
 * Regra de objeto: quando `properties` existe e `additionalProperties` não é `true`, chave desconhecida é recusada
 * (erro de digitação do modelo não passa em silêncio).
 */
export interface ParamSchema {
  readonly type?: 'object' | 'array' | 'string' | 'number' | 'boolean';
  readonly description?: Bilingual | string;
  readonly properties?: Readonly<Record<string, ParamSchema>>;
  readonly required?: readonly string[];
  readonly items?: ParamSchema;
  readonly enum?: readonly JsonPrimitive[];
  readonly default?: JsonValue;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly additionalProperties?: boolean;
}

/** Cópia imutável do projeto. Opaco de propósito, como em `@hestia/plugin-api`. */
export type ProjectSnapshot = { readonly [key: string]: unknown };

/** O que a ação recebe. `newId` vem do host: ids inventados são recusados no lote. */
export interface ActionContext {
  readonly sessionId: string;
  /** Suplemento que chamou; `null` quando a origem é a interface humana. */
  readonly pluginId: string | null;
  /** Revisão do projeto no início da chamada (concorrência otimista, D6). */
  readonly rev: number;
  read(): ProjectSnapshot;
  newId(prefix: string): string;
}

/**
 * Resultado de uma ação. `commands` (quando houver) entram pelo caminho único de escrita: ensaio, prévia e
 * aplicação atômica em um passo de desfazer. `result` é dado para o chamador (nunca aplicado).
 */
export interface ActionResult<R = JsonValue> {
  readonly commands?: readonly unknown[];
  readonly result?: R;
}

export type ActionRun = (
  ctx: ActionContext,
  params: Readonly<Record<string, JsonValue>>,
) => ActionResult | Promise<ActionResult>;

/** Definição de uma ação. `headless: true` é obrigatório: ação que abre diálogo não entra no registro. */
export interface ActionDef {
  /** Host: `nivel.criar`. Contribuída por suplemento: `<pluginId>:<id>`. */
  readonly id: string;
  readonly group: ActionGroup;
  readonly title: Bilingual;
  readonly description?: Bilingual;
  /** Nota curta de uso (quando usar, o que conferir), entregue ao Arquiteto como fonte única. */
  readonly note?: Bilingual;
  readonly params?: ParamSchema;
  readonly headless: true;
  readonly mutates: boolean;
  readonly run: ActionRun;
}

/** Forma pública devolvida por `describe` / `list` (sem a implementação). */
export interface DescribedAction {
  readonly id: string;
  readonly group: ActionGroup;
  readonly permission: string;
  readonly title: Bilingual;
  readonly description?: Bilingual;
  /** Nota curta de uso (quando usar, o que conferir), fonte única para a faixa, o chat e o MCP. */
  readonly note?: Bilingual;
  readonly params?: ParamSchema;
  readonly mutates: boolean;
}

export const ACTION_ERROR_CODES = [
  'not_found',
  'not_headless',
  'invalid_params',
  'bad_id',
  'duplicate',
  'conflict',
  'forbidden',
  'internal',
] as const;
export type ActionErrorCode = (typeof ACTION_ERROR_CODES)[number];

/** Erro tipado do contrato. A mensagem é para log/depuração; o `code` é o que o cliente trata. */
export class ActionError extends Error {
  constructor(
    readonly code: ActionErrorCode,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'ActionError';
  }
}
