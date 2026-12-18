/**
 * Capacidades (permissões) de plugins. Menor privilégio: o plugin PEDE no manifesto, o usuário CONCEDE na tela de
 * Ferramentas externas, e o host confere a concessão a cada mensagem. Não existe capacidade de escrita geral no documento.
 */
export const CAPABILITIES = {
  /** Ler a cena (snapshot e atualizações incrementais): entidades, geometria, materiais, texturas referenciadas. */
  'scene.read': 'Ler a cena do modelo',
  /** Ler a câmera 3D e receber os eventos dela. */
  'camera.read': 'Ler a câmera 3D',
  /** Receber eventos tipados de alteração do modelo e do estado da conexão. */
  'events.subscribe': 'Receber eventos de alteração',
  /** Dirigir a câmera 3D do Hestia (só vale com o modo "o plugin dirige"). */
  'camera.write': 'Sincronizar a câmera (controlar a vista 3D)',
  /** Gravar substituições de material SÓ de visualização, no espaço do próprio plugin; nunca altera o material do projeto. */
  'overrides.write': 'Salvar substituições de material de visualização',
} as const;

export type Capability = keyof typeof CAPABILITIES;

export const ALL_CAPABILITIES = Object.keys(CAPABILITIES) as Capability[];

export const isCapability = (x: unknown): x is Capability => typeof x === 'string' && Object.prototype.hasOwnProperty.call(CAPABILITIES, x);

/** Capacidades que o plugin do renderizador precisa de início (nenhuma de escrita geral). */
export const RENDERER_CAPABILITIES: readonly Capability[] = ['scene.read', 'camera.read', 'events.subscribe', 'camera.write', 'overrides.write'];

/** Dependências entre capacidades: conceder a chave sem as exigidas não faz sentido. */
export const CAPABILITY_REQUIRES: Readonly<Partial<Record<Capability, readonly Capability[]>>> = {
  'camera.write': ['camera.read'],
  'overrides.write': ['scene.read'],
};

// SUPLEMENTOS (ADR 0057, spec 08 §3): permissões do manifesto 2.0. Tabela SEPARADA de `CAPABILITIES`: o manifesto 1.x e o
// protocolo 1.0 continuam enxergando só as 5 permissões acima (nenhum plugin 1.x consegue pedir `model.write`).
export const CAPABILITIES_V2_EXTRA = {
  /** Ler o projeto como dados imutáveis (cópia): níveis, elementos, tipos, materiais, quantitativos. */
  'model.read': 'Ler o modelo do projeto',
  /** Aplicar lotes de comandos validados, atômicos, como um único passo de desfazer. Única permissão de escrita. */
  'model.write': 'Alterar o modelo do projeto',
  /** Ler e gravar o PRÓPRIO espaço de dados do suplemento no projeto. */
  'plugindata.rw': 'Guardar dados do suplemento no projeto',
  'ui.commands': 'Registrar comandos na busca de comandos',
  /** Botões e painéis na aba Suplementos da faixa (o suplemento não escolhe a aba). */
  'ui.ribbon': 'Acrescentar botões na aba Suplementos',
  'ui.panels': 'Painéis laterais declarativos',
  'ui.dialogs': 'Caixas de diálogo declarativas',
  'ui.tools': 'Ferramentas de desenho interativas',
  'io.import': 'Importar arquivos',
  'io.export': 'Exportar arquivos',
  'checks.run': 'Registrar verificações e publicar avisos',
  'content.families': 'Contribuir famílias e tipos',
  'content.materials': 'Contribuir materiais',
  'content.schedules': 'Contribuir quantitativos e tabelas',
  // AÇÕES COMO CAPACIDADE (ADR 0060, docs/ia/PLANO.md §5): um grupo de permissão por grupo de ação do catálogo.
  'actions.model': 'Executar ações de modelagem',
  'actions.project': 'Executar ações do projeto',
  'actions.docs': 'Executar ações de documentação',
  'actions.content': 'Executar ações de conteúdo',
  /** Publicar ações próprias no catálogo do host (`contributes.actions[]`). */
  'actions.contribute': 'Contribuir ações para o catálogo',
  /** Ver o projeto por imagem (captura PNG de planta, corte, 3D ou prancha). */
  'view.capture': 'Capturar vistas em imagem',
  /** Abrir e dirigir sessões PRÓPRIAS (cursor, seleção e vista da sessão; nunca as do humano). */
  'session.own': 'Abrir e dirigir sessões próprias',
  /** Reservada: rede a partir de script não existe nesta fase; o manifesto que a pedir é recusado. */
  'net.fetch': 'Acesso à rede (reservado)',
  // PLATAFORMA (ADR docs/plugins/11-plataforma.md): capacidades das ondas 1+ (portas de arquivo, eventos, tarefas,
  // webview e geometria). Só runtime `script`/`external`; o declarativo não executa código.
  /** Ler e gravar arquivos escolhidos pelo usuário (`ctx.fs`). */
  'io.file': 'Ler e gravar arquivos escolhidos pelo usuário',
  /** Receber eventos do modelo e propor comandos em reação (`ctx.events`). */
  'events.model': 'Receber eventos do modelo',
  /** Tarefas em segundo plano com progresso e cancelamento (`ctx.jobs`). */
  'jobs.run': 'Rodar tarefas em segundo plano',
  /** Painel com interface web própria em sandbox (`ctx.ui.webview`). */
  'ui.webview': 'Abrir painel com interface web própria',
  /** Consultas espaciais e geométricas (`ctx.geometry`). */
  'geometry.query': 'Consultar geometria e espaço do modelo',
  /** Operações de kernel geométrico: booleanas, offset e fillet (`ctx.geometry`). */
  'geometry.kernel': 'Executar operações de geometria (booleanas, offset, fillet)',
  /** Sobreposição de resultado/realce no viewport, efêmera (não grava no modelo). */
  'view.overlay': 'Exibir sobreposições de resultado no viewport',
} as const;

export type CapabilityV2 = Capability | keyof typeof CAPABILITIES_V2_EXTRA;

export const ALL_CAPABILITIES_V2: readonly CapabilityV2[] = [...ALL_CAPABILITIES, ...(Object.keys(CAPABILITIES_V2_EXTRA) as CapabilityV2[])];

export const isCapabilityV2 = (x: unknown): x is CapabilityV2 => isCapability(x) || (typeof x === 'string' && Object.prototype.hasOwnProperty.call(CAPABILITIES_V2_EXTRA, x));

/** Dependências do manifesto 2.0 (inclui as 1.x): pedir a chave sem as exigidas é recusado. */
export const CAPABILITY_REQUIRES_V2: Readonly<Partial<Record<CapabilityV2, readonly CapabilityV2[]>>> = {
  ...CAPABILITY_REQUIRES,
  'model.write': ['model.read'],
  'ui.ribbon': ['ui.commands'],
  'ui.tools': ['model.write'],
  'io.import': ['model.write'],
  'io.export': ['model.read'],
  'checks.run': ['model.read'],
  'content.schedules': ['model.read'],
  // Ações (ADR 0060): todo grupo de ação lê o modelo; contribuir também (o catálogo é do modelo).
  'actions.model': ['model.read'],
  'actions.project': ['model.read'],
  'actions.docs': ['model.read'],
  'actions.content': ['model.read'],
  'actions.contribute': ['model.read'],
  // Plataforma (docs/plugins/11-plataforma.md): dependências da matriz de capacidades.
  'events.model': ['model.read'],
  'ui.webview': ['ui.panels'],
  'geometry.query': ['model.read'],
  'geometry.kernel': ['geometry.query'],
  'view.overlay': ['model.read'],
};

/**
 * Constantes das permissões que o host confere a CADA chamada de porta (spec 08 §3). Fonte única: `modelPort.ts`,
 * `scriptHost.ts` e `workerRuntime.ts` usam estas, nunca texto solto. O `satisfies` garante que o nome existe na tabela V2.
 */
export const CAP_MODEL_READ = 'model.read' satisfies CapabilityV2;
export const CAP_MODEL_WRITE = 'model.write' satisfies CapabilityV2;
export const CAP_PLUGINDATA = 'plugindata.rw' satisfies CapabilityV2;
// AÇÕES COMO CAPACIDADE (ADR 0060): conferidas a cada chamada das portas de ação/sessão/captura.
export const CAP_ACTIONS_CONTRIBUTE = 'actions.contribute' satisfies CapabilityV2;
export const CAP_SESSION_OWN = 'session.own' satisfies CapabilityV2;
export const CAP_VIEW_CAPTURE = 'view.capture' satisfies CapabilityV2;
// Plataforma: a cena tesselada também é lida por suplementos de script (`ctx.scene`).
export const CAP_SCENE_READ = 'scene.read' satisfies CapabilityV2;
