# Plataforma de plugins do Hestia (API 3) — contrato e plano

Estado: **Ondas 1–4 implementadas e integradas; Onda 5 (verificação/endurecimento) executada**. Este documento é a fonte de
verdade do contrato das novas capacidades de plugin. Complementa `08-suplementos-v2.md`, `09-guia-do-autor.md` e
`10-referencia-da-api.md` (guia prático em `13-guia-plataforma.md`).

Onda 4 entregue: testkit completo (`sdk/testkit.ts`, `tests/testkitPlataforma.test.ts`), plugin de arquivo único
(`17-arquivo-unico.md`), skill de autoria com IA (`18-autoria-com-ia.md`) e plugin-vitrine de análise estrutural
(`plugins-exemplo/analise-estrutural`, `16-analise-estrutural.md`).

Onda 3 entregue: `ctx.geometry` (consultas espaciais + faces + kernel 2D), overlay de resultado no viewport
(`view.overlay` / `ctx.overlay`, `15-overlay.md`), dados estruturais no modelo (`14-dados-estruturais.md`), docs/DX
(`13-guia-plataforma.md`, exemplos novos) e E2E real do exportador no app (`tests/e2e/plugin-ingetrazo.mjs`).

Entregue nas Ondas 1–2:

- `ctx.scene.read()`/`ctx.scene.texture()` no runtime `script`, input `scene` no exportador (`scene.read`).
- `ctx.fs` (`io.file`, streaming/mediado; navegador + Tauri).
- `ctx.data.element` (dados do plugin por elemento, comandos `setElementPluginData`/`deleteElementPluginData`).
- Escrita ampliada: DirectShape (`addGeneric`/`updateGeneric` validados), estruturais, cortina, terreno/massa, anotações.
- `ctx.events` + `ModelEventBroker` (updaters transacionais com `events.model`) e `subscribeChanges` no `ProjectStore`.
- `ctx.jobs` + `JobManager` + UI de progresso/cancelar na barra de status (`jobs.run`).
- Painel webview sandbox (`ui.webview`, `webview: { entry }`, protocolo `hestia.webview/1`) com provedor no boot.
- Assets `.wasm` no pacote e `ctx.assets` (`docs/plugins/12-wasm.md`).
- Plugin exportador `Hestia → IngeTrazo (.igz)` (`plugins-exemplo/exportar-ingetrazo`) e harness headless do IngeTrazo
  (`scripts/ingetrazo/`).

Objetivo: qualquer plugin consegue ler o modelo e a cena tesselada, escrever de forma transacional,
trocar arquivos com o usuário, reagir a eventos, rodar tarefas e desenhar resultado — **sem alterar o
núcleo do Hestia**. Tudo atrás de permissões (capabilities) concedidas pelo usuário.

Regras gerais:

- O plugin continua só recebendo **cópias** (projeto/cena congelados ou clonados) e continua só
  **escrevendo por comandos validados** (um passo de desfazer, atômico).
- Cada porta nova usa um nome de capability estável; o host confere a permissão **a cada chamada**.
- Runtime `script` (Worker) é o caminho padrão; `external` fica para processos longos (renderizador,
  solver nativo). `declarative` não executa código.
- Nada de tipos novos de elemento definidos por plugin: geometria gerada por plugin entra como
  `generic` (DirectShape) com classe IFC e propriedades.

## Matriz de capacidades

| Capability | Exige | Permite | Runtime |
|---|---|---|---|
| `scene.read` | — | ler a cena tesselada (entidades, malhas, materiais, texturas) | script, external |
| `model.read` | — | ler o projeto paramétrico (`ctx.model.read`) | todos |
| `model.write` | `model.read` | aplicar lotes de comandos validados (`ctx.model.apply`) | script, external |
| `plugindata.rw` | — | dados do plugin no projeto (`ctx.data`) | todos |
| `io.export` | `model.read` | exportadores (`exporters[]`); recebe `project` + `scene` | todos |
| `io.import` | `model.write` | importadores (`importers[]`) | script, external |
| `io.file` | — | ler/gravar arquivos escolhidos pelo usuário (`ctx.fs`) | script, external |
| `events.model` | `model.read` | receber eventos do modelo e propor comandos em reação (`ctx.events`) | script, external |
| `jobs.run` | — | tarefas em segundo plano com progresso e cancelamento (`ctx.jobs`) | script, external |
| `ui.webview` | `ui.panels` | painel com interface web própria (sandbox) | script, external |
| `geometry.query` | `model.read` | consultas espaciais/geométricas (`ctx.geometry`) | script, external |
| `geometry.kernel` | `geometry.query` | operações de kernel (booleanas, offset, fillet) | script, external |
| `net.fetch` | — | acesso à rede mediado pelo host (reservado) | — |
| `ui.commands`, `ui.ribbon`, `ui.panels`, `ui.dialogs`, `ui.tools` | — | UI declarativa/ferramentas | todos |
| `checks.run`, `content.*`, `actions.*`, `view.capture`, `session.own` | — | como já definido em `08-suplementos-v2.md` | como já definido |

O runtime `script` não pode pedir `camera.*` nem `overrides.write` (reservados a renderizadores
externos) por enquanto.

## Portas do runtime `script`

### `ctx.scene` (`scene.read`)

```ts
interface HestiaScene {
  /** Cópia da cena atual: cena + id estável do projeto. */
  read(): Promise<HestiaSceneContent>;
  /** Bytes de uma textura referenciada por `SceneTexture.id` (ou null). */
  texture(id: string): Promise<{ mime: string; bytes: Uint8Array } | null>;
}
```

`HestiaSceneContent` é o mesmo `SceneContent` do contrato de cena (`projectId`, `projectName`,
`entities` com `mesh` tesselada — `positions`, `indices`, `groups` por material, `hash` —,
`materials`, `textures`). Entidades de todos os `kind`, inclusive `generic` (IFC/MEP), com
`levelId`, `name` e `materialIds`.

O exportador recebe `scene` como terceiro membro do input, além de `project` e `fileName`:

```ts
export async function exportar(ctx, { project, scene, fileName }) { ... }
```

`scene` é montado sob demanda (mesma extração da GPU, `buildSceneContent`), congelado por revisão;
sem cena 3D aberta os `mesh` podem vir `null` (o host deve garantir a montagem antes de exportar).

### `ctx.fs` (`io.file`)

```ts
interface HestiaFs {
  /** Abre o seletor do host e devolve o arquivo escolhido (cópia dos bytes) ou null. */
  pick(opts?: { title?: string; extensions?: string[] }): Promise<{ name: string; bytes: Uint8Array } | null>;
  /** Inicia uma gravação mediada pelo usuário. Devolve um id de escrita ou null se cancelou. */
  saveBegin(opts: { name: string; mime?: string }): Promise<{ id: string } | null>;
  /** Escreve um bloco (Uint8Array); resolve quando o host aceitou o bloco. */
  saveChunk(id: string, bytes: Uint8Array): Promise<void>;
  /** Conclui a gravação e devolve o nome final. */
  saveEnd(id: string): Promise<{ name: string }>;
  /** Cancela e descarta a gravação em andamento. */
  saveAbort(id: string): Promise<void>;
  /** Atalho: arquivo inteiro numa chamada (usa o mesmo caminho mediado, sem o teto de 64 MiB do retorno de handler). */
  save(name: string, bytes: Uint8Array | string, mime?: string): Promise<{ name: string }>;
}
```

### Próximas portas (Onda 2/3 — contrato detalhado quando implementadas)

- `ctx.events` (`events.model`): `on('model.change' | 'model.commit' | 'document.open' | 'document.save', fn)`;
  updater devolve `{ commands, label }` aplicados em transação, com guarda de reentrância.
- `ctx.jobs` (`jobs.run`): `run({ name, run(signal, progress) })` → job id, progresso/cancelamento.
- `ctx.geometry` (`geometry.query`): sólidos/malhas por elemento, bbox, raycast, interseção, conectividade.
- `geometry.kernel`: booleanas/offset/fillet pelo kernel do host.
- `ui.webview`: painel sandbox com HTML do pacote + ponte tipada.

## Onda 1 (esta entrega)

1. **Cena no `script` + exportador** (`scene.read`, `ctx.scene`, input `scene` no exportador, `io.file`
   básico se couber na mesma costura). Testes de contrato em `packages/plugin-api` e integração em
   `apps/web/src/plugins`.
2. **Escrita mais ampla no modelo**: `addGeneric`/`updateGeneric` (DirectShape) garantidos a plugins
   com validação de malha/limites; comandos estruturais (`addColumn`, `addBeam`, `addFooting` e
   upserts/deletes de tipos) e outros tipos nativos na lista branca; dados do plugin por elemento.
3. **Harness do IngeTrazo**: instalação local (fora do repositório), abertura headless de `.igz`,
   consulta (`query_model`/`get_takeoff`) e exportação, para validar o exportador de ponta a ponta.

## Ondas seguintes (resumo)

- **Onda 2 — plataforma viva**: eventos/updaters, jobs/progresso/cancelar, painel webview, `.wasm` no
  pacote, I/O de arquivo completo, rede mediada.
- **Onda 3 — engenharia e visualização**: consultas geométricas/espaciais, operações de kernel,
  coloração de resultado/overlay, relatórios/pranchas, dados de análise (cargas, propriedades).
- **Onda 4 — autoria para IA**: SDK completo, templates/cookbook, plugin de arquivo único, skill/MCP de
  autoria, plugins-vitrine (exportador IngeTrazo + análise estrutural).
- **Onda 5 — endurecimento**: revisão de segurança/permissões, performance, catálogo/assinatura.

## Critérios de pronto (Onda 1)

- `npx vitest run` dos testes novos e existentes afetados passa; `tsc` sem novos erros.
- Um suplemento `script` com `capabilities: ["model.read", "scene.read", "io.export"]` recebe
  `project` + `scene` (incluindo `generic` de IFC) e devolve bytes; sem `scene.read` a chave `scene`
  não vem e `ctx.scene` não existe.
- Plugin com `model.write` consegue criar/editar `generic` e elementos estruturais via lote, com undo
  e validação; lote inválido não altera nada.
- O harness do IngeTrazo abre um `.igz` real headless e devolve um relatório JSON verificável por
  script/teste.

## Onda 5 — verificação executada

- `npx vitest run` (áreas da plataforma, modelo estrutural, SDK, exemplos, testkit e geometria/overlay): **713 testes
  verdes em 59 arquivos**.
- `npx tsc -p tsconfig.json --noEmit`: **sem erros**.
- `npm run build` (web/Vite single-file + cópia do wasm): **ok**.
- `node tests/e2e/plugin-ingetrazo.mjs`: **exit 0** — exporta pela UI via suplemento, baixa `.igz` e o IngeTrazo 0.6.6
  headless abre (`ok:true`, sem warnings) com 7 elementos de takeoff coerentes (4 paredes, laje, porta, janela).
- `npx eslint` nos arquivos novos/alterados: **0 erros** (restam só warnings pré-existentes de outros arquivos).
- `node scripts/check-units.mjs`: as ocorrências dos arquivos desta plataforma foram sanadas; o portão global ainda
  acusa arquivos pré-existentes/fora deste trabalho no working tree (`iluminacao.ts`, `fonteDeLuz.ts`, `luzParaCena.ts`,
  `DecimalField.tsx` e base de linha desatualizada) — não tocados aqui.
- Catálogo/assinatura de plugins (marketplace) e `net.fetch` mediado continuam fora do escopo desta rodada; o webview
  ainda não liga `jobs.run`/`events.subscribe` no provedor do app (retornam `unavailable`); o kernel é 2D (sem
  booleanas 3D/fillet).
