# Harness do IngeTrazo (headless + AI bridge)

Harness local, autocontido (só Node stdlib) para abrir um `.igz` no **IngeTrazo de
verdade**, sem janela, consultar o modelo pelo AI bridge e validar o exportador
da Onda 1 de ponta a ponta. O binário e os arquivos de referência do IngeTrazo
ficam **fora do repositório** (`/tmp/opencode/...`); nada de GPL do IngeTrazo é
versionado aqui.

Documentação do formato `.igz`: [`docs/plugins/ingetrazo-formato.md`](../../docs/plugins/ingetrazo-formato.md).

## Instalação local (fora do repositório)

Validado com IngeTrazo **0.6.6**, Linux **x86_64** (`uname -m` = `x86_64`):

```bash
uname -m   # x86_64
mkdir -p /tmp/opencode/ingetrazo
cd /tmp/opencode/ingetrazo
curl -fsSL -o ingetrazo.tar.gz \
  https://github.com/ingelibre/ingetrazo/releases/download/v0.6.6/IngeTrazo-0.6.6-linux-x86_64.tar.gz
tar xzf ingetrazo.tar.gz
./IngeTrazo-0.6.6/ingetrazo --check
./IngeTrazo-0.6.6/ingetrazo --help
./IngeTrazo-0.6.6/ingetrazo --headless --help
```

- `--check` deve terminar com `OK` (mostra engine Rust, shaders, MCP server etc.).
- `--help` sem `--headless` é o modo antigo de PDF sem janela (`-i`/`-o`/`-p`).
- `--headless --help` mostra o modo dirigido pelo AI bridge usado aqui.
- Caminho do binário: `/tmp/opencode/ingetrazo/IngeTrazo-0.6.6/ingetrazo`.
  O harness aceita `INGETRAZO_BIN=/caminho/do/ingetrazo` ou `--bin=...`, e
  também reconhece o diretório `/tmp/opencode/ingetrazo` (procura
  `IngeTrazo-0.6.6/ingetrazo` ou `ingetrazo` dentro dele).

Arquivos de referência (opcionais, só para leitura) foram baixados para
`/tmp/opencode/ingetrazo-ref/` a partir da tag `v0.6.6`:
`docs/ai-bridge.md`, `docs/plugins.md`, `formats/igz.py`,
`scripts/ingetrazo_mcp.py`, `examples/workflow-demo/workflow-demo.igz`,
`core/{materials,layers,group,units,bim,mesh,texture}.py`, `georef/datum.py`.

Exemplo usado na validação:
`/tmp/opencode/ingetrazo-ref/examples/workflow-demo/workflow-demo.igz`
(~66 KB, format 1, 6 objetos BIM, 2 pranchas, 5 cenas) — baixado de
`https://raw.githubusercontent.com/ingelibre/ingetrazo/v0.6.6/examples/workflow-demo/workflow-demo.igz`.

## Uso do harness

```bash
node scripts/ingetrazo/harness.mjs <arquivo.igz> [--json] \
  [--export-arquivo=saida.ifc] [--timeout=120000] [--bin=caminho]
```

Opções:

| Opção | Efeito |
|---|---|
| `--json` | imprime o relatório em uma linha JSON compacta (sem ele, JSON indentado) |
| `--export-arquivo=ARQ` | chama `export_file` para `ARQ` absoluto/resolvido (`.ifc`, `.glb`, `.stl`, `.obj`, `.dae`, `.usdz`, `.dxf`...); repetível |
| `--timeout=MS` | tempo máximo total em ms (padrão `120000`; env `INGETRAZO_HARNESS_TIMEOUT_MS`) |
| `--bin=CAMINHO` | binário do IngeTrazo (`--bin` vence `INGETRAZO_BIN`, que vence o caminho padrão `/tmp/opencode/ingetrazo/...`) |
| `-h`, `--help` | ajuda |

Exemplos:

```bash
# abrir e resumir
node scripts/ingetrazo/harness.mjs /tmp/opencode/ingetrazo-ref/examples/workflow-demo/workflow-demo.igz --json

# abrir, resumir e exportar IFC + GLB
node scripts/ingetrazo/harness.mjs /tmp/opencode/ingetrazo/minimo.igz \
  --export-arquivo=/tmp/opencode/ingetrazo/saida.ifc \
  --export-arquivo=/tmp/opencode/ingetrazo/saida.glb --json

# apontar para outro binário
INGETRAZO_BIN=/caminho/ingetrazo node scripts/ingetrazo/harness.mjs arquivo.igz
```

**Saída e código de retorno.** O stdout é sempre JSON (nada de log misturado;
diagnóstico vai no próprio relatório e o stderr do filho aparece em `errors`
quando falha). Campos principais:

- `ok`: `true` só se o IngeTrazo abriu o arquivo, o bridge respondeu
  `document_info` + `query_model` e, se pedido, todas as exportações tiveram
  sucesso.
- `file`, `binary`, `durationMs`, `process` (`shutdown`, `exitCode`, `signal`).
- `summary`: `documentId`, `instanceId`, `modified`, `saveFormat`, contagens
  (`faces`, `edges`, `groups`, `componentInstances`, `dimensions`,
  `sectionPlanes`), `groupNames`, `materials`, `layers`, `bounds`, `sheets`,
  `scenes`, `georef`, `canRender`, `takeoffElements`.
- `documentInfo`, `queryModel`, `sceneInfo`, `takeoff`: respostas integrais do
  bridge.
- `exports`: lista `{path, ok, result, error}` por arquivo exportado.
- `warnings`: falhas não fatais (ex.: `get_takeoff` indisponível).
- `errors`: falhas (ex.: arquivo inválido: o IngeTrazo encerra com código 3
  antes do bridge; o relatório traz `ok:false` e a mensagem do IngeTrazo).

Exit code: `0` se abriu e respondeu; `1` se falhou ao abrir/responder/exportar;
`2` para uso inválido. O filho é sempre encerrado no `finally`: tenta
`shutdown` (com `--allow-shutdown`), fecha o `stdin` (`--exit-on-stdin-eof`),
depois `SIGTERM` e `SIGKILL` se preciso; o timeout também mata o processo.

## Como o modo headless + AI bridge funciona

O IngeTrazo é iniciado assim (nomes confirmados em `--headless --help`):

```bash
ingetrazo --headless --ai-bridge --open FILE.igz \
  --allow-save --save-format json --allow-shutdown \
  --port 0 --ready-file /tmp/port.txt --exit-on-stdin-eof
```

- `--headless`: sem janela visível; diálogos são cancelados.
- `--ai-bridge`: escuta só em `127.0.0.1`; `--port 0` escolhe porta livre.
- `--ready-file`: grava a porta quando o documento abriu e o bridge escuta.
  Também imprime `INGETRAZO_BRIDGE_PORT=<n>` na saída.
- `--open`: se o documento não abrir, termina em seguida com **exit 3** (sem
  bridge). Códigos: `0` shutdown pelo agente; `2` linha de comando inválida;
  `3` documento não abriu; `4` porta; `5` stdin fechado/sinal.
- `--exit-on-stdin-eof`: o harness mantém `stdin` aberto e fecha ao final (ou
  o SO fecha se o pai morrer).
- `--allow-shutdown` é obrigatório para `shutdown` (e é o único fim limpo, 0).
- `--allow-save`/`--save-format json` permitem `save_document` no formato JSON
  puro (não usado para transformar o arquivo do usuário no harness).

**Protocolo do bridge** (o mesmo que `scripts/ingetrazo_mcp.py` usa): TCP em
`127.0.0.1:<port>`, **uma conexão nova por chamada**, uma linha JSON de
requisição e uma linha JSON de resposta:

```json
{"id": 1, "tool": "list_documents", "args": {}}
{"id": 1, "ok": true, "result": {"documents": [{"instance_id": "...", "document_id": "...:...", "pid": 123, "name": "a.igz", "path": "/abs/a.igz", "title": "...", "dirty": false, "revision": 2}]}}
```

Depois de `list_documents`, as demais chamadas levam `instance_id` e
`document_id` no envelope:

```json
{"id": 2, "tool": "query_model", "args": {}, "instance_id": "...", "document_id": "...:..."}
```

Resposta: `{"id": n, "ok": true, "result": {...}}` ou
`{"id": n, "ok": false, "error": "..."}`. O harness usa aqui:
`list_documents`, `document_info`, `query_model`, `get_scene_info`,
`get_takeoff`, `export_file`, `shutdown`. O bridge completo expõe ainda
`run_python`, `get_object_info`, `list_layers`, `list_scenes`,
`list_materials`, `apply_material`, `import_file`, `save_document`,
`open_document`, `screenshot`, `export_view`, `export_pdf`, `render_sheet`,
`simulate_physics`, `undo`/`redo`, ferramentas de prancha/vídeo etc.
(veja `docs/ai-bridge.md` no IngeTrazo). `export_file` decide o formato pela
extensão do caminho (ex.: `.ifc`, `.glb`, `.stl`, `.obj`, `.dae`, `.usdz`).

## Verificação rápida (sem fixture versionado)

```bash
node scripts/ingetrazo/verificar.mjs
# e, opcionalmente, contra o exemplo externo:
node scripts/ingetrazo/verificar.mjs /tmp/opencode/ingetrazo-ref/examples/workflow-demo/workflow-demo.igz
```

O script gera um `.igz` mínimo (cubo de 2×3×1 m, format 1) em diretório
temporário, verifica que o harness imprime `ok: true`, 6 faces, 12 arestas,
bounds `[0,0,0]`–`[2,3,1]` e 1 elemento de takeoff (`IfcSlab` no topo), e que
um arquivo inválido sai com código diferente de 0 e `ok: false`. Nenhum `.igz`
é versionado no repositório; se precisar guardar um fixture, gere-o pelo
próprio script ou copie um exemplo livre para `tests/fixtures/ingetrazo/`
fora do controle de versão.

## Observações de ambiente

- Em Linux sem display o modo headless escolhe `offscreen` sozinho; aqui
  `can_render` veio `true` mesmo sem X. Sem OpenGL, ferramentas de imagem
  (`screenshot`, `export_view`, `render_sheet` com vista renderizada) retornam
  erro explicando; as consultas e exportações de modelo funcionam.
- Avisos de `gvfs`/`gio` no stderr do binário (`undefined symbol:
  g_task_set_static_name`) são do ambiente e não impedem a abertura.
- Abrir um `.igz` leva ~5 s (startup do app empacotado) mais o tempo de
  carga; o timeout padrão de 120 s cobre modelos maiores. Ajuste com
  `--timeout=` se necessário.
