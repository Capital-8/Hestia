# Plano: plataforma de Suplementos ampliada (janelas, estado, IA, exportação, análise)

**Estado:** PLANO. **Nada deste documento está implementado.** Escrito em 2026-12-01 para decidir o que fazer e em que ordem; cada fase vira um ADR e uma especificação própria antes de qualquer código.
**Parte de:** ADR [0057](../decisoes/0057-suplementos-geral.md) e [08-suplementos-v2.md](08-suplementos-v2.md). **Estende, não substitui:** tudo que o 0057 decidiu continua valendo (menor privilégio, escrita só por comandos validados, um passo de Desfazer, falha isolada, manifesto como dado não confiável).
**Numeração:** o ADR de abertura deste plano deve ser o próximo número livre em `docs/decisoes` (hoje o maior é 0060; há números duplicados históricos, renumere se colidir).

Unidades, como no resto da documentação: comprimento em metro, ângulo em radiano, tempo em ms, memória em MiB, tamanhos em bytes ou MiB.

---

## 1. Objetivo

Fazer dos Suplementos uma plataforma capaz de hospedar, sem mudar o núcleo a cada novo caso:

1. **Ferramentas de uso geral** com acesso a quase tudo que o Hestia faz (modelagem, documentação, famílias, níveis).
2. **Interface própria do suplemento que não atrapalha o trabalho:** painéis acopláveis e janelas flutuantes não modais, formulários longos, abas, tabelas, gráficos simples e chat.
3. **Estado do suplemento:** configurações do usuário, segredos (chaves de API), sessões e histórico de conversas, cenários nomeados (variações).
4. **IA por chave de API** que projeta, detalha, gera cortes, vistas e anotações, sempre com prévia e um passo de Desfazer.
5. **Análise** (estrutural, elétrica e outras) com resultados devolvidos ao modelo e à tela.
6. **Exportação e importação em qualquer formato,** inclusive formatos que o Hestia não conhece, definidos pelo usuário.
7. **Ponte com programas externos** no desktop, começando pelo IngeTrazo.

Fora de escopo deste plano: Python embutido, edição colaborativa de suplementos, serviço na nuvem do Hestia para IA.

---

## 2. O que existe hoje (verificado no código em 2026-12-01)

| Área | Situação | Onde |
|---|---|---|
| Runtimes | declarativo, script (Worker isolado), externo (WebSocket em loopback) | `packages/plugin-api/src/` |
| Permissões | 20 permissões; `net.fetch` reservada e recusada | `permissions.ts`, `08 §3` |
| Contribuições | `commands`, `ribbon`, `panels`, `dialogs`, `tools`, `importers`, `exporters`, `families`, `materials`, `schedules`, `checks` | `contributes.ts`, `contributesTypes.ts` |
| Interface do suplemento | Diálogo **modal** (`PluginDialog.tsx`) e painel declarativo só nas docas `properties` e `browser` (`PluginPanel.tsx`) | `apps/web/src/ui/` |
| Vocabulário de interface | 6 blocos: `text`, `value`, `row`, `table`, `button`, `input`; limites: profundidade 6, 200 nós, 12 colunas | `panelView.ts` |
| Docas | `DockPanel = 'props' \| 'browser'`; lados `left`/`right`; largura 250 a 560 px; preferência em `localStorage` (`hestia.dock`) | `apps/web/src/editor/dockLayout.ts` |
| Escrita no modelo | lote atômico validado, lista branca `PLUGIN_ALLOWED_COMMANDS` (modelagem, tipos, materiais, `updateElements`, `deleteElements`, `transform`, dados do plugin) | `packages/model/src/pluginCommands.ts` |
| Comandos que **existem** no modelo mas **não** estão na lista branca | `addView`, `updateView`, `addPlanView`, `updatePlanView`, `upsertLevel`, `deleteLevel`, `addGridLine`, `upsertDimensionFamily`, `upsertTagFamily`, `setSectionGraphics`, `setPlanGraphics`, entre outros. Há `sheets` no projeto (`Project.sheets`); os comandos de prancha **não foram inventariados** | `packages/model/src/commands.ts`, `types.ts` |
| Dados do suplemento no projeto | `Project.plugins.data[pluginId]`: 1 MiB por suplemento, 4 MiB no projeto | `pluginData.ts` |
| Armazenamento de pacotes e permissões concedidas | IndexedDB (cai para memória sem IndexedDB) | `supStore.ts` |
| IA | exemplo `plugins-exemplo/assistente-ia` com regra fixa, sem IA real; prévia de lote (`BatchPreview`) pronta | `batchPreview.ts` |
| Desktop | `suplementos.rs` lê pasta de suplemento (só leitura, sem executar); `collab.rs` tem servidor WebSocket | `desktop/src-tauri/src/` |
| Exportadores | handler devolve bytes (até 64 MiB) ou modelo declarativo; já existem IFC4, DXF, PDF, CSV no app | `exporters[]`, `ifcExport.ts`, `dxfExport.ts` |
| Extração de geometria para suplementos | existe para renderizadores (`extractElementMeshes`, `buildSceneContent`), não exposta a exportadores | `sceneExport.ts` |

**Inconsistência de documentação a corrigir na Fase 0:** o `07-pareamento-por-token.md` marca a fase I como IMPLEMENTADA, enquanto o `08` e o ADR 0057 ainda a chamam de PROPOSTA.

---

## 3. Decisões assumidas por padrão (a confirmar antes da Fase 1)

Estas são as recomendações feitas na discussão. Se alguma mudar, as fases indicadas mudam junto.

| # | Decisão | Padrão assumido | Afeta |
|---|---|---|---|
| D1 | Elementos novos definidos por suplemento (estrutural e elétrica de verdade) | **Entram, como Fase 8, no fim e opcional.** As fases 1 a 7 não dependem dela | F8 |
| D2 | Interface de terceiros | **Só vocabulário declarativo,** renderizado pelo host. Sem HTML, sem iframe, sem canvas livre. Canvas restrito só se um caso real exigir | F1 |
| D3 | IA e chave de API | **A chamada de IA é feita pelo host** (permissão `ai.complete`). O suplemento nunca vê a chave. Rede própria só para runtime externo, como hoje | F2, F5 |
| D4 | Distribuição | Instalação manual de `.hestiapkg` nas fases 1 a 8. Loja e assinatura na Fase 9 | F9 |
| D5 | Plataformas | Tudo funciona na web e no desktop, exceto a **ponte local** (processos e sockets), que é só desktop | F7 |
| D6 | Versão da API | Mudanças **aditivas**: a API do host sobe de 1.0 para 1.x (mesmo `major`). Manifesto antigo continua válido | todas |

---

## 4. Arquitetura-alvo

Quatro camadas independentes. Um suplemento usa só as que precisa.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Suplemento (declarativo | script em Worker | externo)                     │
│   pede permissões, contribui com pontos, recebe eventos, devolve dados    │
└───────────────▲──────────────────────────────────────────────────────────┘
                │ portas do host (só dados; nunca Project mutável)
┌───────────────┴──────────────────────────────────────────────────────────┐
│ 1. Interface    windows[], vocabulário v2, docas, flutuantes, chat        │
│ 2. Estado       settings, cofre de segredos, sessões, cenários            │
│ 3. Ações        comandos por família, ações do host, resumo do modelo     │
│ 4. Saídas       exportadores, jobs, resultados de análise, ponte local    │
└───────────────▲──────────────────────────────────────────────────────────┘
                │ validação, limites, concessão do usuário, log por suplemento
┌───────────────┴──────────────────────────────────────────────────────────┐
│ Host (apps/web) + núcleo (packages/model, geom, io)                       │
└──────────────────────────────────────────────────────────────────────────┘
```

Princípios que não mudam:
- **O host desenha, o suplemento descreve.** A interface do suplemento é dado validado por `parse*`, com limites; nada de código de terceiros no DOM.
- **O suplemento nunca recebe segredo, `Project` mutável ou `ProjectStore`.** Recebe cópias e pede ações.
- **Toda escrita é lote de comandos validado,** atômico, com prévia opcional e um passo de Desfazer.
- **Falha isolada:** suplemento quebrado não impede o app de abrir; todo ponto novo precisa de estado "falhou" e de log.

---

## 5. Fases

Tamanhos relativos: **P** (pequeno), **M** (médio), **G** (grande), **GG** (muito grande). Cada fase termina com testes, documentação e exemplo; nenhuma fase deixa o app pior sem o suplemento instalado.

### Fase 0: Fundações e auditoria (P)

**Objetivo:** fechar o desenho antes de escrever funcionalidade.
- ADR de abertura (este plano resumido) e especificação por fase em `docs/plugins/`.
- Política de versão da API do host (1.x aditivo), regras de depreciação, matriz de compatibilidade (manifesto 1.x e 2.0, os 11 casos de `plugins.test.ts` e de `rustRenderer.integ.ts`).
- **Inventário completo de `Command`** (`commands.ts` e arquivos `*Commands.ts`): para cada comando, decidir `liberar`, `liberar com restrição` ou `negar`, com justificativa. Entregável: tabela em `docs/plugins/`.
- Inventário dos ganchos de interface (onde cabe uma doca nova) e da extração de geometria.
- Corrigir a inconsistência 07 × 08 × ADR 0057.
- Modelo de ameaças atualizado (janelas ricas, segredo, IA, ponte local).

**Aceite:** documentos revisados pelo dono do projeto; nenhum código de produto alterado.

### Fase 1: Interface do suplemento (G)

**Objetivo:** janelas e painéis que ficam abertos enquanto o usuário trabalha.

1. **Ponto novo `windows[]`** em `contributes`, permissão `ui.windows` (exige `ui.commands`). Cada janela declara `id`, `title`, `mode` preferido, tamanho mínimo e padrão, ícone e `view`.
2. **Modos de exibição:**
   - **Acoplada:** novas docas além de `props`/`browser` (esquerda, direita e inferior), com abas e redimensionamento; generalizar `DockPanel` para aceitar `plugin:<pluginId>:<windowId>`.
   - **Flutuante não modal:** movível, redimensionável, minimizável, fixável; nunca captura o foco do canvas além do clique; `Esc` e atalhos de modelagem continuam funcionando fora dela.
   - **Modal:** o `PluginDialog` atual, só para confirmações.
3. **Vocabulário de interface v2** (extensão de `ViewNode`, mantendo os 6 blocos atuais):
   - **Estrutura:** `tabs`, `group` (recolhível), `section`, `split`, `scroll`, `divider`.
   - **Entrada:** `textarea`, `select`, `radio`, `slider`, `color`, `material-picker`, `type-picker` (família/tipo), `element-picker` (escolher elemento na cena), `level-picker`, campos com unidade (`length`, `angle`, `area`), validação e dependência entre campos.
   - **Saída:** `table` editável e ordenável, `list`, `tree`, `badge`, `progress`, `chart` simples (barras, linhas, dispersão, com dados declarados), `markdown` restrito (sem HTML, sem imagens externas), `code`.
   - **Chat:** `chat` (lista de mensagens com papel, texto formatado, anexos de proposta), `composer` (caixa de entrada com envio e botões), `proposal` (cartão de lote com prévia, Aplicar e Cancelar).
   - Limites novos e explícitos (profundidade, nós, linhas de tabela com paginação, tamanho de texto) em `VIEW_LIMITS`.
4. **Protocolo de eventos:** o host envia `open`, `close`, `change`, `click`, `select`, `submit`, `selection-changed` e `model-changed` (com agrupamento e limite de taxa); o suplemento responde com `view` completo ou **patch** (`ui.update`) para evitar redesenhar tudo.
5. **Foco, atalhos e acessibilidade:** teclado, leitor de tela (rótulos obrigatórios), tema claro e escuro, i18n (pt, en e demais idiomas do app).
6. **Gerenciamento:** o usuário abre, fecha, move e esconde janelas; layout guardado por usuário (como `hestia.dock`), nunca no projeto.

**Arquivos prováveis:** `packages/plugin-api/src/panelView.ts` (ou `windowView.ts`), `contributesTypes.ts`, `contributes.ts`, `apps/web/src/ui/Plugin*.tsx`, `apps/web/src/editor/dockLayout.ts`, `Dock.tsx`, `dockDrag*.ts`, i18n.
**Riscos:** desempenho de redesenho (mitigar com patch, limite de taxa e virtualização de lista); colisão de atalhos; janelas flutuantes sobre o canvas WebGPU (testar em web e desktop).
**Aceite:** suplemento de demonstração com painel acoplado, janela flutuante e formulário longo, usável durante a modelagem sem tirar o foco; testes de `parseView` com entradas hostis; teste de interface com Playwright.

### Fase 2: Estado do suplemento (M)

**Objetivo:** configurações, segredos, sessões e variações.

1. **`settings`:** configurações **por usuário** (não viajam com o projeto), com esquema declarado no manifesto (`settingsSchema`), tela gerada pelo host no gerenciador e acessível do suplemento (`ctx.settings`). Permissão `settings.rw` (próprio espaço).
2. **Cofre de segredos:** armazenamento de chaves e tokens separado do restante. No desktop, preferir o chaveiro do sistema; na web, IndexedDB com a ressalva de que o navegador não protege contra quem tem acesso à máquina (documentar). **O suplemento não lê o segredo:** só pede ao host que o use (ver `ai.complete` na Fase 5 e `net` na Fase 7). Permissão `secrets.use`.
3. **Sessões e histórico:** coleções por suplemento (`ctx.store`) com `create`, `append`, `list`, `get`, `delete`; escolha de escopo **projeto** ou **dispositivo**. Limite maior que o do `plugindata.rw` atual (1 MiB) para sessões no dispositivo (valor a definir, p. ex. 50 MiB por suplemento), com política de limpeza e exportação.
4. **Cenários (variações):** estrutura de dados padronizada `scenarios` (nome, parâmetros, data, nota) em `plugindata`, com troca de cenário, duplicação e comparação lado a lado na interface.
5. **Migração:** `dataSchema` e `settingsSchema` versionados, com gancho `migrate` no suplemento; dados de versão maior que a instalada ficam preservados e somente leitura (como hoje).
6. **Gestão:** o gerenciador lista e limpa dados do suplemento e dados órfãos de suplementos desinstalados (pendências do ADR 0057).
7. **Concessões no projeto salvo:** gravar `grants` (campo já existe no tipo) ou decidir mantê-las só no dispositivo, e documentar.

**Arquivos prováveis:** `packages/model/src/pluginData.ts`, `apps/web/src/plugins/supStore.ts`, novo `supSettings.ts` e `supSecrets.ts`, `supManage.ts`, `desktop/src-tauri/src/` (chaveiro).
**Aceite:** suplemento de demonstração com tela de configurações, duas sessões persistidas e três cenários; reinício do app preserva tudo; nenhuma API devolve segredo ao suplemento (teste).

### Fase 3: Ações e comandos do host (G)

**Objetivo:** dar acesso a quase todas as ferramentas, sem abrir o store.

1. **Famílias de permissão de escrita** no lugar de uma lista única, mantendo `model.write` como está:
   - `model.write.docs`: vistas e plantas (`addView`, `updateView`, `addPlanView`, ...), gráficos de seção e planta, **pranchas** (após o inventário), cotas e famílias de anotação.
   - `model.write.levels`: níveis e eixos (`upsertLevel`, `deleteLevel`, `addGridLine`, ...), com restrições para não apagar nível com elementos sem confirmação.
   - `model.write.types`: edição de tipos e famílias do projeto além do prefixo `<pluginId>:` (com confirmação do usuário por tipo alterado).
   - Outras famílias conforme o inventário da Fase 0.
   Cada comando liberado precisa de validador de argumentos, regra de ids emitidos pelo host e teste de propriedade (lote aleatório não corrompe `validateProject`).
2. **Registro de ações do host** (`host.actions`): ações nomeadas e versionadas que o suplemento invoca como se fosse o usuário, sempre por lote validado: `gerar-corte`, `cotas-automaticas`, `montar-prancha`, `criar-vista`, `etiquetar-ambientes`. Cada ação tem esquema de parâmetros, resultado e permissão. O host recusa o que o usuário não concedeu.
3. **Leitura ampliada:** `model.read` com consultas (por tipo, nível, região) e **`model.summary`**: resumo compacto do modelo para IA e relatórios (níveis, ambientes, paredes com coordenadas, aberturas, áreas), com tamanho controlado.
4. **Esquema dos comandos:** gerar um **JSON Schema** a partir dos validadores (uma única fonte da verdade) para o SDK, para a documentação e para a IA.
5. **Famílias:** leitura de tipos do projeto e um fluxo de criação e edição de família por comandos; ligação futura com o editor de famílias existente.
6. **Seleção e visualização:** ler e definir a seleção, centralizar a câmera, ligar e desligar camadas (somente visualização, sem alterar o projeto).

**Arquivos prováveis:** `packages/model/src/pluginCommands.ts`, `permissions.ts`, `hostPorts.ts`, `appModelPort.ts`, novo `hostActions.ts`, geração de schema em `sdk/`.
**Riscos:** cada comando liberado amplia a superfície de dano; mitigação pela lista branca por família, pelo teste de propriedade e pela prévia obrigatória para lotes grandes ou destrutivos.
**Aceite:** suplemento de demonstração que cria uma vista, um corte e uma prancha com cotas por lote validado, com um único Desfazer; tentativa de comando fora da família concedida é recusada.

### Fase 4: Tarefas longas, análise e resultados (G)

**Objetivo:** viabilizar análise estrutural, elétrica e outras sem travar o editor.

1. **`jobs`:** tarefa longa com progresso, cancelamento e retomada; fila e limite de concorrência; indicador na interface. Limites de tempo maiores só sob opt-in do manifesto e concessão do usuário (hoje o teto é 30 s por chamada).
2. **Runtime WASM (decisão futura):** o ADR atual recusa `.wasm`; avaliar liberar para cálculo pesado, com os mesmos limites de memória e tempo. Alternativa: runtime externo.
3. **Resultados no modelo e na tela** (`results.write`):
   - **Cores por valor** sobre elementos (mapa de tensão, utilização, carga), reaproveitando `overrides.write`.
   - **Overlays declarativos** na vista (linhas, setas, rótulos, diagramas de esforço), sem desenho livre; `overlays[]` com limites.
   - **Painel de problemas:** `checks.run` com `handler`, severidade e navegação até o elemento (já existe parte).
   - **Tabelas de resultado** como `schedules` calculados por handler.
4. **Dados por elemento:** associar parâmetros do suplemento a elementos existentes (espaço de dados por id) para propriedades como carga, perfil, circuito. Aparecem em painel de propriedades contribuído (`panels` com `when`).
5. **Relatórios:** geração de memorial em tabela e exportação (junto da Fase 6).

**Aceite:** suplemento de demonstração "análise simples" que calcula uma grandeza por elemento em job cancelável, pinta o resultado e lista avisos; o editor continua responsivo (medir quadros por segundo).

### Fase 5: IA (G)

**Objetivo:** assistente de projeto com chave de API, sem expor a chave.

1. **`ai.complete` (permissão):** o suplemento envia mensagens e recebe a resposta; o **host** faz a chamada ao provedor usando a chave do cofre. Provedores configuráveis (API da Anthropic, compatíveis com OpenAI, modelo local) por configuração do usuário, não por código do suplemento.
2. **Privacidade e consentimento:** mostrar ao usuário **o que sai** (contexto do projeto enviado) antes do primeiro uso, com resumo ou tamanho; opção de enviar só o resumo; lista de hosts alcançados; bloqueio por organização.
3. **Streaming e controle de custo:** resposta em partes, cancelamento, limite de tokens por chamada e por sessão, contador visível.
4. **Uso de ferramentas (tool use) do lado do host:** a IA chama ferramentas expostas pelo suplemento (ler resumo, listar tipos, criar lote) em laço controlado pelo host, com limite de passos e **aprovação do usuário** em cada lote de escrita (prévia).
5. **Contexto para projetar:** `model.summary`, JSON Schema dos comandos e exemplos, mais os resultados das ações do host (Fase 3).
6. **Segurança contra injeção de instruções:** texto vindo do projeto ou da internet entra no contexto como dado, nunca com autoridade; nenhuma ação de escrita sem prévia e confirmação; log por sessão.
7. **Suplemento oficial "Assistente":** janela de chat acoplável (Fase 1), sessões persistidas (Fase 2), prévia e aplicar (Fase 3), cenários de projeto (Fase 2). Evolui do exemplo `assistente-ia`.
8. **Web e CORS:** chamar provedores direto do navegador depende da política de cada provedor; **verificar** antes de decidir se a web precisa de um repasse (proxy) opcional. No desktop a chamada sai pelo processo nativo.

**Aceite:** com chave configurada, o usuário descreve "sala de 4 por 5 com porta e janela", vê a prévia, aplica e desfaz com um clique; chave nunca aparece em log, no projeto nem em memória do Worker (teste); sem confirmação, nada muda.

### Fase 6: Exportação e importação (G)

**Objetivo:** qualquer formato, inclusive os que o usuário inventar.

1. **API de geometria para exportadores** (`export.geometry`): malhas trianguladas por elemento, camadas, classe BIM, propriedades, materiais, unidades, georreferência, instâncias de componente. Aproveita `extractElementMeshes` e `buildSceneContent`; cuidado com custo (entregar em partes, com progresso).
2. **Bibliotecas de escrita no SDK** (puro, sem rede): OBJ/MTL, DAE (COLLADA), glTF/GLB, STL, DXF, CSV, JSON, XML, ZIP; para um autor montar um formato em poucas linhas.
3. **Opções e predefinições:** `exporters[].options` gera diálogo de opções (escala, eixos, níveis incluídos, camadas) e guarda predefinições por usuário.
4. **Exportação grande:** progresso, cancelamento, entrega em arquivo ou em vários arquivos (zip).
5. **Importadores equivalentes** (`io.import`) com relatório de perdas.
6. **Construtor de formato (sem código):** tela em que o usuário escolhe a origem (elementos, tipos, quantitativos), mapeia campos para colunas, tags ou nós, escolhe a saída (texto delimitado, JSON, XML, texto por modelo) e **salva como suplemento declarativo** compartilhável. Linguagem de modelo limitada (variáveis, laços, condições, formatação de número), sem execução de código. Para formatos binários, usar um suplemento de script.
7. **Formatos do próprio Hestia** continuam no app (IFC, DXF, PDF, CSV); a API nova não os substitui.

**Aceite:** exportador "OBJ com materiais" feito só com SDK; formato personalizado criado pelo construtor, exportado e reimportado; exportação de modelo grande sem travar a interface.

### Fase 7: Ponte local no desktop (M a G)

**Objetivo:** integrar programas externos, começando pelo IngeTrazo, sem dar shell ao suplemento.

1. **Permissão `local.launch` e `local.socket`** (só desktop), concedidas **por suplemento e por alvo**: o suplemento declara um programa e o usuário **aponta o executável** na hora da concessão; argumentos vêm de uma lista permitida no manifesto; sem shell, sem pipe arbitrário, sem comando livre.
2. **Pastas temporárias de troca** gerenciadas pelo host, apagadas ao fim.
3. **Socket local** (127.0.0.1) só para portas declaradas e aprovadas, com o token de pareamento já implementado para runtime externo.
4. **Suplemento "IngeTrazo"** (exemplo e produto):
   - **Nível 1 (já viável na Fase 6):** exportar OBJ, DAE ou glTF para o IngeTrazo abrir.
   - **Nível 2 (Fase 7):** gravar o arquivo em pasta temporária, abrir o IngeTrazo com `--open`, e, se o usuário quiser, enviar comandos pela "AI bridge" (socket local, um JSON por linha).
   - **Licença:** o IngeTrazo é GPL-3.0 e o Hestia é MIT. O suplemento só troca arquivos e mensagens com o programa já instalado; **não copia nem liga código do IngeTrazo** ao Hestia.
   - **Formato:** preferir um formato intermediário estável (DAE ou glTF) em vez do `.igz`, porque o IngeTrazo está na versão 0.x e o formato pode mudar.
   - **A verificar antes de implementar** (informação lida do README, não confirmada no código): quais formatos o IngeTrazo importa de fato na versão instalada (DXF/DWG aparecem de forma inconsistente; IFC consta como planejado), nomes e parâmetros do `import_file` do modo headless, e o comportamento por sistema operacional.
5. **Web:** a ponte não existe; o suplemento oferece o exportador (nível 1).

**Aceite:** com o IngeTrazo instalado, um clique exporta, abre e confirma que o arquivo chegou; sem a concessão, nada executa; tentativa de passar argumento fora da lista é recusada (teste).

### Fase 8: Elementos próprios de suplemento (GG, opcional; decisão D1)

**Objetivo:** permitir domínios novos de verdade (pontos elétricos, circuitos, barras e cargas estruturais).

1. **`elementKinds[]` no manifesto:** esquema dos campos, regras de validação, ícone, categoria, comportamento de seleção e de aderência (snap), rótulos.
2. **Geometria:** por malha declarada, perfil extrudado ou gerada por handler (cacheada), com nível de detalhe; participação em corte, planta e 3D com estilos gráficos próprios.
3. **Persistência no projeto:** elementos do suplemento em estrutura própria dentro do projeto, com `schema` por tipo e migração.
4. **Arquivo aberto sem o suplemento:** os elementos ficam preservados, visíveis como "órfãos" e somente leitura; nunca são apagados.
5. **Interoperabilidade:** mapeamento para IFC (classe e propriedades) declarado pelo suplemento.
6. **Colaboração:** definir o comportamento no modo colaborativo (`collab`) antes de liberar.
7. **Desfazer, cópia, matriz, bloqueio e quantitativos** funcionando com os elementos novos.

**Riscos:** mexe no modelo, na validação, no desfazer, na exportação e na colaboração. É a fase com maior risco de regressão; só começa com D1 confirmada e um piloto estreito (por exemplo, ponto elétrico simples).
**Aceite:** piloto elétrico (pontos e quadro de cargas) e piloto estrutural (barra e carga distribuída) com salvar, abrir, desfazer, exportar IFC e abrir sem o suplemento.

### Fase 9: Distribuição e confiança (M a G)

- Índice ou loja da comunidade (decisão separada: hospedagem, curadoria, política de conteúdo).
- **Assinatura digital** de pacotes e verificação; hoje o app aceita pacote sem assinatura, com aviso.
- Atualização de suplementos, dependência entre suplementos, revisão de permissões a cada versão (nova permissão exige nova concessão).
- Revisão de segurança independente antes de abrir a terceiros.

### Fase 10: SDK, documentação e exemplos (contínua)

- Tipos do SDK (`hestia-plugin.d.ts`) e `testkit` acompanhando cada fase, incluindo simulação de interface e de IA.
- `suplementos:novo` com modelos (painel, chat, exportador, análise).
- Exemplos oficiais: chat de IA, quadro de cargas elétrico, análise estrutural simples, exportador personalizado, IngeTrazo.
- Guia do autor e referência da API atualizados a cada fase.

---

## 6. Ordem, dependências e marcos

```
F0 ─┬─► F1 ─┬─► F2 ─┬─► F5 (IA)
    │       │       └─► F4 (análise)
    ├─► F3 ─┴────────► F5, F4
    └─► F6 ─► F7 (IngeTrazo nível 2)
F8 depende de F1, F2, F3, F4 e da decisão D1.   F9 depende de F1 a F7.
```

| Marco | Fases | O que o usuário ganha |
|---|---|---|
| **M1: interface e estado** | F0, F1, F2 | Painéis e janelas próprias, formulários, configurações, sessões. Já serve para quem faz ferramentas gerais |
| **M2: IA e ferramentas** | F3, F5 | Assistente de projeto com prévia; acesso a vistas, cortes e pranchas |
| **M3: saídas** | F6, F7 | Exportar em qualquer formato, construtor de formato, IngeTrazo |
| **M4: análise** | F4 | Resultados em cores, overlays, jobs |
| **M5: domínios novos e comunidade** | F8, F9 | Estrutural e elétrica de verdade; loja e assinatura |

Cada marco é entregável sozinho e deixa o app estável. O plano **não** assume prazos; a estimativa por fase só mostra o tamanho relativo.

---

## 7. Segurança e privacidade (transversal)

| Risco | Medida |
|---|---|
| Interface maliciosa de terceiros | Só dados validados por `parse*`; sem HTML, sem URL, sem script; limites de nós, profundidade e tamanho |
| Vazamento de chave de API | Cofre separado; o suplemento nunca lê o segredo; a chamada é feita pelo host; segredo fora de log, projeto e Worker |
| Envio de dados do projeto a terceiros | Consentimento por suplemento e por provedor; prévia do contexto enviado; opção de enviar só o resumo; lista de hosts |
| IA executa ação indevida | Só emite lote de comandos; prévia obrigatória; lista branca por família; limite de passos; log |
| Injeção de instruções por conteúdo do projeto | Conteúdo externo entra como dado; nenhuma escrita sem confirmação |
| Execução local indevida (Fase 7) | Alvo e argumentos declarados e aprovados; sem shell; executável escolhido pelo usuário |
| Suplemento trava o editor | Limites de tempo e memória; `jobs` fora do fio principal; estado "falhou" após falhas repetidas (já existe) |
| Lote corrompe o projeto | Transação atômica, `validateProject`, teste de propriedade por comando liberado |
| Compatibilidade quebrada | API 1.x aditiva; testes de compatibilidade 1.x; `dataSchema` com migração |

## 8. Qualidade, testes e processo

- **Testes por fase:** unidade (validadores com entradas hostis), integração (pacote, instalação, permissões, execução), interface (Playwright, tema claro e escuro, teclado) e desempenho (quadros por segundo com janelas abertas; exportação de modelo grande).
- **Propriedade:** lotes aleatórios de comandos liberados nunca produzem projeto inválido.
- **CI:** respeitar o limite de linhas por arquivo e as regras de fronteira entre pacotes (`check-boundaries`); manter módulos pequenos.
- **i18n:** textos novos em pt e en e nos demais idiomas do app; textos de suplemento via `i18n` do manifesto.
- **Documentação viva:** cada fase atualiza `08`, `09`, `10` e o SDK; este plano ganha uma tabela de estado por fase.
- **Revisão:** cada fase passa por revisão de segurança curta antes de liberar permissões novas.

## 9. Casos de referência (critério de que a plataforma serve)

1. **Assistente de IA:** chat acoplável, sessões, prévia, aplicar, desfazer, cenários A e B de uma casa.
2. **Quadro de cargas elétrico:** tabela editável por circuito, cálculo em job, avisos no painel de problemas, exportação CSV e relatório.
3. **Análise estrutural simples:** parâmetros por elemento, cálculo em job cancelável, cores por utilização e diagrama de esforços como overlay.
4. **Exportador personalizado:** construtor de formato (sem código) e um exportador binário por script, com opções e predefinições.
5. **IngeTrazo:** nível 1 (arquivo) e nível 2 (abrir e enviar no desktop).

## 10. Decisões e verificações pendentes

**Decisões do dono do projeto:**
1. Confirmar D1 a D6 (seção 3).
2. Limite de armazenamento de sessões no dispositivo (sugestão: 50 MiB por suplemento) e política de limpeza.
3. Permitir `.wasm` no pacote para cálculo pesado (F4) ou usar só runtime externo.
4. Provedores de IA suportados na primeira versão.
5. Política da loja (F9): hospedagem, curadoria e modelo de conteúdo.

**Verificações antes de especificar:**
1. Inventário de comandos de **pranchas** e anotações no modelo (não feito).
2. CORS e política dos provedores de IA para chamada direta do navegador.
3. Custo de extrair geometria para exportadores em modelos grandes (`extractElementMeshes`).
4. Quais docas e áreas da tela aceitam painéis novos sem conflito com o editor 3D (WebGPU).
5. Formatos realmente aceitos pelo IngeTrazo na versão alvo e sua API de linha de comando.
6. Comportamento de elementos de suplemento no modo colaborativo (antes da F8).

## 11. Estado por fase

| Fase | Estado |
|---|---|
| F0 Fundações e auditoria | não iniciada |
| F1 Interface | não iniciada |
| F2 Estado | não iniciada |
| F3 Ações e comandos | não iniciada |
| F4 Tarefas e análise | não iniciada |
| F5 IA | não iniciada |
| F6 Exportação e importação | não iniciada |
| F7 Ponte local (IngeTrazo) | não iniciada |
| F8 Elementos próprios | não iniciada (depende de D1) |
| F9 Distribuição | não iniciada |
| F10 SDK e exemplos | contínua |
