# __NOME__

Descreva aqui, em linguagem simples, o que o suplemento faz e por que pede cada permissão. Este texto aparece na tela de
instalação do Hestia, antes de o usuário conceder qualquer coisa.

## Permissões

- `model.read`: lê o projeto para contar os elementos.
- `ui.commands` e `ui.ribbon`: o comando aparece na busca de comandos e como botão na aba Suplementos.

Para usar as portas novas peça só o necessário e explique cada uma no `README.md`:

| Permissão | Porta / uso |
|---|---|
| `scene.read` | `ctx.scene.read()` / `texture(id)` e input `scene` em exportadores (`script`/`external`) |
| `io.file` | `ctx.fs.pick` / `saveBegin`/`saveChunk`/`saveEnd`/`saveAbort` / `save` (arquivos mediados pelo usuário; até 512 MiB) |
| `plugindata.rw` | `ctx.data` e `ctx.data.element` (dados do plugin no projeto; 1 MiB/plugin) |
| `events.model` (exige `model.read`) | `ctx.events.on(...)`; reagir devolve `{ commands, label }` e exige `model.write` |
| `jobs.run` | `ctx.jobs.run({ name, run(signal, progress) })` — segundo plano, progresso e cancelamento |
| `ui.panels` + `ui.webview` | painel HTML sandbox (`contributes.panels[].webview = { entry }` + `window.HestiaWebview`) |
| `geometry.query` / `geometry.kernel` / `view.overlay` | `ctx.geometry` (`bbox`/`mesh`/`inBox`/`raycast`/`faceList`/`face`; kernel 2D com `geometry.kernel`) e `ctx.overlay` (`set`/`update`/`clear`, efêmero) |
| `net.fetch` | reservada: recusada no manifesto; script não acessa a rede |

`ctx.assets` (assets `.wasm` do próprio pacote) **não** pede permissão extra. `ctx.fs`, `ctx.scene`, `ctx.events`, `ctx.jobs` e `ctx.data` só existem se a permissão foi concedida — teste a existência antes de usar. Veja exemplos comentados no `main.js`, receitas em `docs/plugins/13-guia-plataforma.md` §10 e o fluxo de autoria com IA/testkit em `docs/plugins/13-guia-plataforma.md` §11 e `docs/plugins/18-autoria-com-ia.md`.

## Campos do `manifest.json`

| Campo | Para que serve |
|---|---|
| `manifestVersion` | Sempre `2`. |
| `id` | Identificador único, reverso-DNS em minúsculas (`com.empresa.nome`). Não muda entre versões. |
| `version` | `x.y.z`. Aumente a cada publicação; o Hestia mantém as permissões já concedidas ao atualizar. |
| `hestiaApi` | Versão da API do Hestia que você usa (`"1.0"`). |
| `runtime` | `script` (JavaScript em Worker), `declarative` (só JSON) ou `external` (processo separado). |
| `entry` | Só `script`: o arquivo do código. |
| `capabilities` | Permissões que o suplemento PEDE; o usuário decide o que CONCEDE. Peça o mínimo; dependências (ex.: `model.write` exige `model.read`) são obrigatórias. |
| `limits` | Só `script`: tempo por chamada (ms; padrão 2000, teto 30000), memória (MiB; padrão 64, teto 256) e comandos por lote (padrão 5000, teto efetivo 5000). O Hestia nunca passa do teto. |
| `dataSchema` | Versão do formato dos dados que você guarda no projeto (inclusive por elemento). Aumente quando mudar o formato. |
| `contributes` | O que o suplemento acrescenta: comandos, botões, painéis (`view` declarativa ou `webview: { entry }`), diálogos, ferramentas, importadores, exportadores, famílias, materiais, quantitativos, verificações e ações (`actions[]`). |
| `i18n` | Textos opcionais por idioma (`pt` e `en` obrigatórios) usados com `"%chave"` nos rótulos. |

Exemplo de painel webview em `contributes` (requer `ui.panels` e `ui.webview`):

```json
"panels": [
  { "id": "painel", "title": { "pt": "Meu painel", "en": "My panel" }, "dock": "properties",
    "webview": { "entry": "ui/painel.html" } }
]
```

O HTML entra no pacote (o leitor aceita `.html`, `.css` e imagens) e recebe `window.HestiaWebview` (`call(method, params)`, `onEvent(fn)`). Métodos permitidos: `model.read`, `model.apply`, `jobs.run`, `jobs.cancel`, `jobs.list`, `events.subscribe`, `plugin.call`. A página roda em iframe sandbox, sem rede.

## Assets `.wasm` (opcional)

Se o suplemento usar WebAssembly, coloque os arquivos `.wasm` na pasta (ex.: `wasm/calculadora.wasm`). Eles entram no `.hestiapkg` sem permissão extra, mas precisam ter cabeçalho `\0asm` versão 1, nome simples em ASCII terminando em `.wasm` e respeitar os limites do pacote (8 MiB por arquivo, 16 MiB no total, 200 arquivos). O script acessa os bytes pelo `ctx.assets` (`await ctx.assets?.list()` e `await ctx.assets?.bytes('wasm/calculadora.wasm')`) e pode instanciar com `WebAssembly.instantiate`. Detalhes em `docs/plugins/12-wasm.md`.

## Comandos úteis

```bash
npm run suplementos:empacotar -- --validar <pasta-ou-nome>
npm run suplementos:empacotar -- <pasta-ou-nome>
```

Passo a passo completo: `docs/plugins/09-guia-do-autor.md`. Referência da API: `docs/plugins/10-referencia-da-api.md`. Plataforma e receitas: `docs/plugins/13-guia-plataforma.md`.
