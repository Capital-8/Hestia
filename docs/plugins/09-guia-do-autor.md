# Guia do autor de suplementos

Para quem quer escrever um suplemento do Hestia. Decisão: [0057](../decisoes/0057-suplementos-geral.md). Especificação: [08](08-suplementos-v2.md). Guia prático da plataforma (Ondas 1–2): [13](13-guia-plataforma.md). Contrato das novas capacidades: [11](11-plataforma.md). Assets `.wasm`: [12](12-wasm.md). Referência completa das portas, comandos e códigos de erro: [10](10-referencia-da-api.md). Autoria com IA (skill, cookbook e receitas): [18](18-autoria-com-ia.md).
Unidades em todo o guia: comprimento em **metro (m)**, área em **metro quadrado (m2)**, volume em **metro cúbico (m3)**, ângulo em **radiano (rad)**, tempo em **milissegundos (ms)**, memória em **mebibytes (MiB)**.

## 1. O que é um suplemento

Um suplemento é uma pasta (ou um arquivo `.hestiapkg`, que é um zip) com um `manifest.json` na raiz e, conforme o tipo, um arquivo de código. O manifesto **pede** o que o suplemento quer fazer; o usuário **concede**, permissão por permissão, na tela **Suplementos > Gerenciar suplementos**. Instalar nunca executa nada e nunca concede nada.

### Escolha o runtime

| Runtime | Use quando | Código | Onde roda |
|---|---|---|---|
| `declarative` | tabelas de norma, materiais, famílias, verificações e quantitativos que se descrevem em JSON | nenhum | dentro do Hestia (o mais seguro) |
| `script` | precisa de lógica: ferramentas de desenho, importar e exportar formatos, regras complexas, ler a cena tesselada, trocar arquivos, reagir ao modelo ou rodar tarefas | JavaScript (módulo ES, `entry`) | Worker isolado: sem DOM, sem rede, sem armazenamento, com limite de tempo e de memória; as portas atuais estão em [13](13-guia-plataforma.md) |
| `external` | integra um programa que já roda no computador (renderizador, IA) | no programa externo | processo separado, WebSocket em `127.0.0.1`; exige token de pareamento ([07](07-pareamento-por-token.md)) |

Este guia trata de `declarative` e `script`. O `external` é o plugin de integração do [0047](../decisoes/0047-plugins-de-integracao.md) e aparece na mesma tela de gestão.

## 2. Passo a passo

### 2.1 Criar

```
npm run suplementos:novo -- com.minhaempresa.contador --nome "Contador"
```

Cria `suplementos-autor/contador/` com `manifest.json`, `main.js` (ambos comentados), `README.md` e `hestia-plugin.d.ts` (tipos para o editor completar `ctx`; esse arquivo não entra no pacote). O `id` é reverso-DNS em minúsculas e **nunca muda** entre versões: é por ele que o Hestia reconhece uma atualização.

Para abrir com tipos no editor, deixe `// @ts-check` no começo do `main.js` e use `/** @param {import('./hestia-plugin').HestiaContext} ctx */` nos handlers.

### 2.2 Escrever

Edite `manifest.json` (o que pede e o que contribui) e `main.js` (cada função **exportada** é um handler que o manifesto pode citar). Regras do script:

1. Toda porta de `ctx` é **assíncrona**: use `await`.
2. `ctx.model`, `ctx.data`, `ctx.scene`, `ctx.fs`, `ctx.events`, `ctx.jobs` e `ctx.actions/session/capture` só existem se a permissão correspondente foi concedida. Teste antes de usar (`if (!ctx.scene) ...`). `ctx.assets` (`.wasm` do próprio pacote) não pede permissão extra.
3. Para alterar o projeto você devolve **comandos** a `ctx.model.apply(rotulo, comandos)`. O Hestia valida, aplica o lote inteiro (ou nada) e registra **um único** passo de Desfazer. A escrita ampliada (DirectShape `addGeneric`/`updateGeneric`, estruturais, anotações, `setElementPluginData`) está em [13 §9](13-guia-plataforma.md#9-comandos-de-escrita-ampliados-modelwrite) e [10 §4](10-referencia-da-api.md#4-comandos-permitidos-em-modelapply).
4. O que o handler devolve é mostrado numa caixa de resultado: texto, `{ title, message }` (textos `{ pt, en }`) ou JSON.
5. Falhou? A exceção vira linha do log do suplemento e aviso na barra de estado; o Hestia segue. Três falhas em 60000 ms desativam o suplemento (estado "falhou"; o usuário vê o motivo e usa **Reativar**).
6. Portas da plataforma (detalhes, limites e receitas em [13](13-guia-plataforma.md)):
   - `ctx.scene.read()`/`texture(id)` (`scene.read`, script/external) e input `{ project, scene, fileName }` nos exportadores;
   - `ctx.fs` (`io.file`): `pick`, `saveBegin/saveChunk/saveEnd/saveAbort` e `save` — arquivos mediados pelo usuário (navegador/Tauri);
   - `ctx.data.element` (`plugindata.rw`): dados do plugin ligados a um elemento existente;
   - `ctx.events.on(kind, fn)` (`events.model` + `model.read`; reação exige `model.write`): devolve `{ commands, label }`, sem eco e sem reagir a undo/redo/load por padrão;
   - `ctx.jobs.run({ name, run(signal, progress) })` (`jobs.run`): tarefa em segundo plano com progresso e cancelamento;
   - `ctx.assets` (script, sem permissão extra): lê `.wasm` do próprio pacote (detalhes em [12](12-wasm.md));
   - painel webview (`ui.panels` + `ui.webview`, `webview: { entry }`): HTML do pacote em iframe sandbox e ponte `window.HestiaWebview` (`call`, `onEvent`).

### 2.3 Testar sem abrir o app

O testkit carrega o manifesto com o **mesmo validador do app**, simula o `ctx` com as portas reais (lista branca de comandos, atomicidade, espaço de dados, portão de permissões) sobre um projeto em memória e roda seu script no mesmo runtime de Worker de produção. Exemplo com vitest:

```ts
import { carregarPasta, criarTeste } from '../../sdk/testkit.ts';

it('conta elementos', async () => {
  const t = await criarTeste(carregarPasta('suplementos-autor/contador'), { grants: ['model.read', 'ui.commands'] });
  expect(await t.call('ola')).toMatchObject({ title: { pt: 'Contagem' } });
  expect(t.temPermissao('model.write')).toBe(false);
  t.fechar();
});
```

O que o `Teste` oferece: `call(handler, ...args)`, `store` (o projeto em memória, para conferir o efeito), `lotes` (cada `model.apply` com o resultado do host), `logs`, `dados()` e `dadosSomenteLeitura()`, `registry` (o que o app mostraria com estas permissões; contribuição sem permissão fica escondida), `temPermissao(cap)` e `fechar()`. Para as portas da plataforma também expõe `scene`, `overlays` (`get`/`clear`/`version`), `arquivosSalvos`, `jobs`, `assets`, `aplicar(commands, label?)` + `aguardarEventos()` (updaters), `cancelarJob(id)` e `aguardarJob(id)`. `OpcoesTeste` aceita `scene` (fonte ou conteúdo estático), `arquivos`/`fs` (`ctx.fs` em memória ou custom), `geometry` (opcional) e `events` (padrão ligado). `grants` simula a concessão parcial: só vale o que o manifesto pede. Exemplos de uso estão em `tests/sdk.test.ts` e `tests/testkitPlataforma.test.ts`.

O testkit cobre `model`/`data`, permissões, registro e manifesto, e simula sem abrir o app as portas novas: `ctx.scene`, `ctx.fs`, `ctx.events` (broker real do app sobre o store em memória), `ctx.jobs`, `ctx.overlay`, `ctx.assets` (`.wasm` do pacote) e `ctx.geometry` básico (`bbox`/`mesh`/`inBox`/`raycast` derivados da cena; faces/kernel só com `geometry` custom). Webview/UI continuam exigindo teste no app/integração (veja `apps/web/src/plugins/platform.integration.test.ts` e `webviewBridge.test.ts`). Receitas e fluxo completo de autoria estão em [13 §11](13-guia-plataforma.md#11-fluxo-de-autoria-com-ia-ou-pessoa) e [18](18-autoria-com-ia.md).

### 2.4 Empacotar

```
npm run suplementos:empacotar -- suplementos-autor/contador
```

Antes de gerar o `.hestiapkg`, o comando **valida** a pasta com o validador do app e imprime erros legíveis, por exemplo:

```
contador: ERRO
  erro : Permissão desconhecida: "voar" [unknown_capability].
  erro : A permissão "model.write" exige também "model.read"; acrescente-a em "capabilities" [missing_dependency].
  erro : O manifesto cita o handler "calcula", mas "main.js" não exporta essa função [handler_missing].
```

Pasta com erro não gera pacote e o comando termina com código 1 (serve para CI). `--validar` só valida. A saída vai para `<pasta>/dist/<nome>.hestiapkg`. Ficam fora do pacote: `*.d.ts`, `*.test.*`, a pasta `testes/`, `node_modules`, `dist` e arquivos ocultos. Tipos aceitos dentro do pacote: `json`, `js`, `mjs`, `svg`, `png`, `md`, `txt` e `wasm`; executáveis nativos continuam recusados. Assets `.wasm` precisam de cabeçalho `\0asm` versão 1, nome relativo em ASCII terminando em `.wasm` minúsculo (ex.: `wasm/calc.wasm`) e seguem os mesmos limites: até 200 arquivos, 8 MiB por arquivo, 16 MiB no total (detalhes em [12-wasm.md](12-wasm.md)).

### 2.5 Instalar e atualizar

No Hestia: aba **Suplementos > Gerenciar suplementos** (ou **Alt+Shift+P**, ou a busca de comandos) > **Instalar suplemento (.hestiapkg)** ou, em desenvolvimento, **Instalar de uma pasta**. O Hestia mostra o `README.md`, o aviso de **pacote sem assinatura** (aceito com aviso) e as permissões pedidas; nada vem marcado. Depois de **Conceder e ativar**, os botões aparecem na aba Suplementos e os comandos na busca.

Para **atualizar**, aumente `version` (semver `x.y.z`) e use **Atualizar…** no cartão do suplemento. O pacote precisa ter o **mesmo `id`**. As permissões já concedidas continuam; só as **novas** pedem decisão. Se a nova versão aumentar `dataSchema`, projetos salvos com ela ficam **somente leitura** para versões antigas (o gerenciador avisa).

## 3. Permissões

Peça o **mínimo**. O manifesto pode pedir, e o usuário concede ou não:

| Permissão | Dá acesso a | Exige |
|---|---|---|
| `model.read` | `ctx.model.read()`: cópia do projeto | |
| `model.write` | `ctx.model.apply` e `newId`: lotes de comandos validados | `model.read` |
| `plugindata.rw` | `ctx.data` e `ctx.data.element`: espaço de dados próprio no projeto (1 MiB) | |
| `scene.read` | `ctx.scene.read()`/`texture(id)` (script e external) e input `scene` em exportadores | |
| `io.file` | `ctx.fs`: ler/gravar arquivos escolhidos pelo usuário (mediado, até 512 MiB) | |
| `events.model` | `ctx.events.on`: eventos do modelo e reações `{ commands, label }` (aplicar exige `model.write`) | `model.read` |
| `jobs.run` | `ctx.jobs.run`: tarefas em segundo plano com progresso e cancelamento | |
| `ui.commands` | comandos na busca de comandos | |
| `ui.ribbon` | botões na aba Suplementos | `ui.commands` |
| `ui.panels` | painéis laterais declarativos ou webview | |
| `ui.webview` | painel HTML sandbox (`webview: { entry }` + `window.HestiaWebview`) | `ui.panels` |
| `ui.dialogs` | diálogos declarativos | |
| `ui.tools` | ferramentas de desenho interativas | `model.write` |
| `io.import` | importadores | `model.write` |
| `io.export` | exportadores (handler recebe `project`, `fileName` e `scene` se `scene.read`) | `model.read` |
| `checks.run` | verificações no painel de problemas | `model.read` |
| `content.families` | famílias e tipos | |
| `content.materials` | materiais | |
| `content.schedules` | quantitativos | `model.read` |
| `actions.model` / `project` / `docs` / `content` | chamar ações do host por grupo (`ctx.actions.run`) | `model.read` |
| `actions.contribute` | publicar ações próprias (`contributes.actions[]`) | `model.read` |
| `view.capture` | capturar vistas em PNG (`ctx.capture`) | |
| `session.own` | dirigir sessões próprias (`ctx.session`) | |
| `geometry.query`, `geometry.kernel`, `view.overlay` | `ctx.geometry` (`bbox`/`mesh`/`inBox`/`raycast`/`faceList`/`face`; kernel 2D `union`/`difference`/`intersection`/`offset`/`closeGaps`/`area` com `geometry.kernel`) e `ctx.overlay` (`set`/`update`/`clear`, efêmero) | `model.read` / `geometry.query` / `model.read` |

`net.fetch` é reservada: o manifesto que a pede é recusado (script não acessa a rede). `declarative` não pode pedir `model.write`, `ui.tools`, `io.import` nem nada que exija código (`scene.read`, `io.file`, `events.model`, `jobs.run`, `ui.webview`, `geometry.*`, `view.overlay`, `actions.*`, `view.capture`, `session.own`). As permissões de renderizador (`camera.read`, `camera.write`, `events.subscribe`, `overrides.write`) são só do runtime `external`; `scene.read` agora vale para `script` e `external`. A concessão pode ser **parcial**: o suplemento ativa só o concedido e as contribuições sem permissão ficam escondidas; seu código deve tratar a falta de cada porta (`ctx.model`, `ctx.data`, `ctx.scene`, `ctx.fs`, `ctx.events`, `ctx.jobs`...). Revogar ou conceder depois reinicia o suplemento. Veja a tabela completa e exemplos de manifesto em [13 §1](13-guia-plataforma.md#1-manifesto-2x-e-capabilities).

## 4. Pontos de contribuição (`contributes`) com exemplos

Cada exemplo abaixo existe em `plugins-exemplo/` e passa no teste que valida e empacota todos eles.

| Ponto | Para que serve | Exemplo |
|---|---|---|
| `commands` + `ribbon` | comando na busca e botão na aba Suplementos | `contador-portas/` (script, só lê o modelo) |
| `dialogs` | diálogo com campos `number`, `text`, `choice`, `bool`, `length`, `angle` | `grade-de-paredes/` |
| `tools` | ferramenta interativa (cliques com snap, prévia, comandos) | `grade-de-paredes/` |
| `panels` | painel lateral declarativo (`text`, `value`, `row`, `table`, `button`, `input`) ou webview (`webview: { entry }` com `ui.webview`) formato em [10](10-referencia-da-api.md) §6 (os campos de diálogo de `grade-de-paredes/` usam as mesmas unidades) | `grade-de-paredes/` (declarativo); painel webview em [13 §8](13-guia-plataforma.md#8-painel-webview-uiwebview--webview--entry) |
| `importers` e `exporters` | importar/exportar arquivos (o exportador recebe `scene` se `scene.read` foi concedida) | `csv-paredes/` (com janela, destino e tarefa longa em vez de `exporters`: `exportar-ingetrazo/`) |
| `checks` | verificação no painel de problemas | `verificacoes-quantitativos/` (declarativo, por regra) |
| `schedules` | quantitativo em tabela, com totais e CSV | `verificacoes-quantitativos/` |
| `materials` | materiais carregáveis no projeto | `materiais-exemplo/` (declarativo) |
| `families` | tipos de parede, abertura etc. carregáveis | `familias-exemplo/` (declarativo) |
| `actions` | ações headless publicadas no catálogo do host (`actions.contribute`) | `cotas-por-lado/` |

Receitas prontas (exportador com cena, leitura de cena + arquivo, painel webview, verificação reativa, tarefa em segundo plano e plugin com `.wasm`) estão em [13 §10](13-guia-plataforma.md#10-receitas-prontas) e [18 §5](18-autoria-com-ia.md#5-receitas-curtas-copiáveis). Exemplos novos: `cena-resumo/` (lê `ctx.scene`) e `relatorio-html/` (salva HTML com `ctx.fs.save`).

Notas por ponto:

- **Textos visíveis** aceitam `"texto"`, `{ "pt": "...", "en": "..." }` ou `"%chave"` (tabela `i18n` do manifesto, com `pt` e `en` obrigatórios). Título até 80 caracteres.
- **Ação** (`run`): `{ "type": "handler" | "dialog" | "tool" | "exporter" | "importer" | "check" | "schedule", "ref": "<id ou função>" }`.
- **Verificações**: `rule` é uma expressão JSONLogic restrita que descreve o que é **correto**; **regra falsa gera um item** com código `plugin:<id>:<check>`. Alternativa de script: `handler` devolvendo `[{ elementId?, message? }]`. Veja campos consultáveis e operadores em [10](10-referencia-da-api.md).
- **Diálogos e painéis**: campos `length` e `angle` são exibidos e digitados **nas unidades do projeto**; seu handler recebe **metro e radiano**. Valores passam por validação (tipo, `min`/`max`, opção válida) antes de chegar a você.
- **Ferramentas**: o Hestia captura os pontos (com Orto, Polar e snaps do app) e chama seu handler `onCommit` com eventos; você responde com `draft` (prévia), `commit` (lote de comandos) e `done`. Esc cancela.
- **Importadores**: o resultado é um lote de comandos; o usuário vê uma **prévia** e confirma; um passo de Desfazer.
- **Famílias e materiais**: ficam no pacote; só entram no projeto quando o usuário clica em **Carregar conteúdo**, sob o prefixo `<id do suplemento>:`; nada do projeto é substituído.

## 5. Limites

| Limite | Valor |
|---|---|
| Tempo de uma chamada ao script | 2000 ms por padrão; teto 30000 ms (`limits.timeoutMs`) |
| Tempo de um importador ou exportador | 10 min, fixo do app; mostra o andamento e o usuário pode cancelar |
| Memória do Worker | 64 MiB por padrão; teto 256 MiB (`limits.memoryMiB`) |
| Comandos por lote | 5000 por padrão; teto 50000 no manifesto, mas o host aplica no máximo 5000 por `model.apply`; 8 MiB de JSON por lote |
| Falhas até "falhou" | 3 em 60000 ms |
| Dados no projeto | 1 MiB por suplemento, 4 MiB no total; JSON puro, profundidade 16, chaves até 64 caracteres |
| Manifesto | 256 KiB; `contributes` com até 200 entradas por ponto; expressão até 500 caracteres e profundidade 12 |
| Resultado de handler | texto até 4000 caracteres |
| Importar/exportar | arquivo até 64 MiB |
| Verificação | até 200 itens por verificação; mensagem até 300 caracteres |
| Quantitativo | até 5000 linhas |
| Log | 500 entradas por suplemento, 500 caracteres cada |
| Pacote | 200 arquivos, 8 MiB por arquivo, 16 MiB no total; `.wasm`: 8 MiB/arquivo, 16 MiB somados, até 200 assets ([12](12-wasm.md)) |
| Arquivos via `ctx.fs` | 512 MiB por arquivo; bloco `saveChunk` até 8 MiB (o atalho `save` fatia em 2 MiB no Worker) |
| Tarefas (`ctx.jobs`) | 16 ativas por plugin e 64 no total; 2 rodando por plugin e 4 no total; timeout padrão 10 min (1 s a 1 h); resultado até 8 MiB; progresso até 2048 bytes/160 caracteres; histórico de 20 concluídas por plugin |
| Painel webview | HTML 512 KiB, asset 2 MiB (total 4 MiB), requisição 1 MiB, resposta 8 MiB, evento 256 KiB, 30 req/s, 8 em voo, RPC 10 s (detalhes em [13 §8](13-guia-plataforma.md#8-painel-webview-uiwebview--webview--entry)) |

O manifesto só **pede** limites; o Hestia nunca passa do teto. Outros limites da plataforma (eventos: 64 assinaturas/plugin, 20 reações/s, profundidade 8; dados por elemento) estão em [10](10-referencia-da-api.md) e [13](13-guia-plataforma.md).

## 6. Boas práticas de segurança

1. **Peça o mínimo.** Quem lê o modelo não precisa de `model.write`. Explique no `README.md` por que cada permissão é necessária: o texto aparece antes da concessão.
2. **Trate a falta de permissão.** O usuário pode conceder só parte; devolva uma mensagem clara em vez de lançar exceção.
3. **Nunca confie em dados do projeto.** Nomes e textos vêm de arquivos de terceiros; não os use para montar código nem comandos sem conferir.
4. **Não registre dados do modelo no log.** O log só aparece no gerenciador, mas o usuário pode copiá-lo e enviá-lo.
5. **Comandos só pela porta.** Use `model.newId` para ids de elementos novos (ids inventados são recusados) e os tipos de comando da lista branca. Lote inválido recusa tudo; confira o `{ ok, index, error }` devolvido.
6. **Idempotência.** Handlers podem ser chamados de novo; evite estado global que sobreviva a reinícios (o Worker é recriado quando as permissões mudam ou após falha). O que precisa durar vai em `ctx.data`.
7. **Versione os dados.** Ao mudar o formato guardado em `ctx.data`, aumente `dataSchema` e leia dados antigos com tolerância.
8. **Sem rede, sem execução dinâmica.** O Worker não tem `fetch`, `WebSocket` nem armazenamento; não use `eval` nem `new Function`.
9. **Pacote sem assinatura é aceito com aviso.** Distribua por um canal que o usuário confie e publique o `id` e a versão.
10. **Desinstalar não remove o que já entrou no projeto** (conteúdo carregado e dados). Não dependa de limpeza automática.
11. **Arquivos e cena são cópias mediadas.** `ctx.fs` só acessa o que o usuário escolheu; não tente caminhos absolutos. Em exportadores, confira se `scene` veio (exige `scene.read`); em handlers grandes, use `ctx.fs.save` por blocos em vez de devolver >64 MiB.
12. **Eventos sem laço.** O host suprime eco do próprio plugin e ignora reações a undo/redo/load por padrão, mas sua reação pode ser rejeitada por versão desatualizada (`expectedVersion`); mantenha-a curta, idempotente e limitada. Reações exigem `model.write`.
13. **Jobs cooperativos.** Em `ctx.jobs.run`, verifique `signal.aborted`, faça `await` periódico e reporte progresso; erro/timeout encerram o Worker e as tarefas do plugin viram `failed`.
14. **Webview é sandbox.** A página não tem rede (`connect-src 'none'`), não acessa o app e só fala pela ponte `window.HestiaWebview`; trate resultados como dados não confiáveis e respeite os limites de mensagens.

## 7. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| `[unknown_capability]` ao empacotar | nome de permissão errado (veja a tabela da §3) |
| `[missing_dependency]` | falta pedir a permissão exigida (`model.write` exige `model.read`) |
| `[handler_missing]` | o manifesto cita uma função que `main.js` não exporta |
| `[api_incompatible]` | `hestiaApi` maior que a do Hestia (hoje `"1.0"`) |
| Estado "Aguardando permissões" | nada foi concedido; abra **Permissões** no cartão |
| Estado "Falhou" | veja o motivo no cartão e o **Registro**; **Reativar** tenta de novo |
| O botão não aparece | falta `ui.ribbon` (e `ui.commands`) concedido, ou o `command` do botão não existe |
| `permission_denied: <cap>` | a porta exige uma capability não concedida (ex.: `io.file`, `events.model`, `jobs.run`, `scene.read`); confira a tabela da §3 |
| `unavailable: <porta>` | a porta existe mas o host não injetou o serviço (ex.: `fs.*`/`events.*` sem fonte no app, ou `jobs.run` no webview) |
| `ctx.scene`/`ctx.fs`/`ctx.events`/`ctx.jobs` é `undefined` | falta conceder a permissão correspondente (concessão parcial) |
| Painel webview não abre (`missing_entry`/`file_type`) | o HTML não está no pacote ou está fora do formato válido (veja [13 §8](13-guia-plataforma.md#8-painel-webview-uiwebview--webview--entry)) |
