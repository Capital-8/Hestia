# Binários externos do Tauri (F1.8)

`tauri.conf.json` declara `bundle.externalBin: ["binaries/hestia-renderer"]`. O Tauri exige o binário
com o sufixo do alvo **antes** de `tauri dev`/`tauri build`:

```sh
cargo build --release -p render-service --bin hestia-renderer
triple=$(rustc -vV | sed -n 's/^host: //p')
mkdir -p desktop/src-tauri/binaries
cp crates/render/target/release/hestia-renderer \
   "desktop/src-tauri/binaries/hestia-renderer-$triple"
```

No build, o Tauri copia o arquivo para a pasta do executável do app (`target/debug`/`target/release`
e o pacote instalado); `render_spawn` procura `hestia-renderer` ao lado do executável ou o caminho de
`HESTIA_RENDERER_BIN` (só para testes). O binário **não** entra no git.

O sidecar não é iniciado no boot: `render_spawn` é chamado pela view de render. O token sai do
arquivo `~/.config/hestia-renderer/token` (`0600`) — o app não passa `--token-file`, para os dois
lados usarem o mesmo padrão de `render-service/src/auth.rs`; o valor nunca vai para `argv`,
`localStorage` ou log.
