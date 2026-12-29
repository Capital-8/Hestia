# Binários externos do Tauri (F1.8)

`tauri.conf.json` declara `bundle.externalBin: ["binaries/hestia-renderer", "binaries/hestia-mcp"]`. O Tauri exige
cada binário com o sufixo do alvo **antes** de `tauri dev`/`tauri build`:

```sh
cargo build --release -p render-service --bin hestia-renderer
triple=$(rustc -vV | sed -n 's/^host: //p')
mkdir -p desktop/src-tauri/binaries
cp crates/render/target/release/hestia-renderer \
   "desktop/src-tauri/binaries/hestia-renderer-$triple"
```

A ponte MCP (`hestia-mcp`) é um executável único gerado pelo script multiplataforma (também roda no
`beforeBuildCommand` do build desktop):

```sh
node scripts/dev/build-mcp-sidecar.mjs          # gera desktop/src-tauri/binaries/hestia-mcp-<triple>[.exe]
node scripts/dev/build-mcp-sidecar.mjs --check  # só verifica
```

No build, o Tauri copia os arquivos para a pasta do executável do app (`target/debug`/`target/release`
e o pacote instalado); `render_spawn` procura `hestia-renderer` ao lado do executável ou o caminho de
`HESTIA_RENDERER_BIN` (só para testes), e `assistente_caminho_mcp` devolve o caminho absoluto de
`hestia-mcp` ao lado do executável (ou `HESTIA_MCP_BIN`, só para testes). Os binários **não** entram no git.

O sidecar não é iniciado no boot: `render_spawn` é chamado pela view de render. O token sai do
arquivo `~/.config/hestia-renderer/token` (`0600`) — o app não passa `--token-file`, para os dois
lados usarem o mesmo padrão de `render-service/src/auth.rs`; o valor nunca vai para `argv`,
`localStorage` ou log.
