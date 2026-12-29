# Assets `.wasm` em suplementos (Onda 2)

Estado: **dados, validação, empacotador, instalação e contrato do host implementados**; a ligação dentro do Worker
(`workerRuntime.ts` / `scriptHost.ts` / `loader.ts`) está especificada abaixo e ainda **não** foi feita (arquivos
reservados a outra entrega). Até lá, o `.wasm` é aceito, validado, empacotado, instalado e preservado, mas o script ainda
não vê `ctx.assets`.

## 1. Formato e regras

Um `.wasm` é um **asset do próprio pacote**, como o `entry` JavaScript: não pede permissão nova e não dá acesso a nada
fora do pacote do suplemento. Nada executa no empacotamento, na instalação nem na validação.

- **Cabeçalho obrigatório:** 8 bytes iniciais `00 61 73 6d` (`\0asm`) e versão **1** little-endian (`01 00 00 00`).
  Arquivo menor que 8 bytes, assinatura errada ou versão diferente é recusado com código `wasm`.
- **Nome:** relativo, separador `/`, sem `/` inicial, sem `\`, sem unidade do Windows, sem `..`, sem `.`, sem segmento
  oculto (começando por `.`), sem nome reservado do Windows (`con`, `nul`, `com1`…), segmentos ASCII
  `[A-Za-z0-9_][A-Za-z0-9._-]*`, extensão `.wasm` **minúscula**, caminho até 240 caracteres. Nome fora disso é recusado
  com `bad_path`; travessia (`../`, absoluto etc.) também.
- **Limites:** 8 MiB por arquivo `.wasm`, 16 MiB somados os `.wasm`, no máximo 200 assets `.wasm`; valem também os
  limites do pacote (200 arquivos, 8 MiB/arquivo, 16 MiB descompactado total, razão 100:1 no zip). Estourou:
  `too_big_file`, `too_big_total` ou `too_many_files`.
- **MIME:** `application/wasm`.
- **Compatibilidade:** pacotes existentes sem `.wasm` continuam iguais; `InstalledPackage.wasm` é opcional (registros
  antigos não o têm).

Arquivos executáveis nativos (`.exe`, `.dll`, `.so`, `.dylib`, `.bat`, `.cmd`, `.sh`, `.msi`, `.app`) continuam
recusados com `file_type`. Outros tipos fora da lista (`json`, `js`, `mjs`, `svg`, `png`, `md`, `txt`, `wasm`) também.

## 2. Onde é validado

| Etapa | Arquivo | O que faz |
|---|---|---|
| Leitura do pacote (zip e pasta) | `packages/io/src/pkg.ts` | `openPackage` / `openPackageFolder` aceitam `.wasm`, conferem nome, tamanho, cabeçalho/versão e montam `OpenedPackage.wasm` com `{ name, size, mime, sha256 }`; os bytes ficam em `OpenedPackage.files`. |
| Empacotador | `scripts/empacotar-suplementos.mts` + `sdk/validar.ts` | `lerPasta` inclui `.wasm`; `validarArquivos` chama o mesmo `openPackageFolder`; `createZip` guarda os bytes; o pacote gerado reabre com `openPackage`. |
| Instalação/persistência | `apps/web/src/plugins/installer.ts` (`supStore.ts` inalterado) | guarda os bytes em `InstalledPackage.files` e os descritores em `InstalledPackage.wasm`; `Uint8Array` e descritores sobrevivem a `structuredClone` (IndexedDB/`MemoryKv`). |
| Host (dados/porta) | `packages/plugin-api/src/wasmAssets.ts` | validação/limites/hash, `createWasmAssetStore`, portas do host, API do Worker e helpers. |

`sha256` é calculado no host (`sha256Hex`, JS puro, igual no navegador/Worker/Node) e fica no descritor serializável;
os bytes nunca são alterados. O hash serve para conferência/diagnóstico e para diferenciar versões de assets.

Códigos de erro do pacote relacionados: `wasm` (cabeçalho/versão inválidos), `bad_path` (nome/travessia),
`too_big_file` (arquivo > 8 MiB), `too_big_total` (total > 16 MiB), `too_many_files` (> 200), `file_type` (extensão
fora da lista). No SDK, `validarArquivos` mostra a mensagem legível com o código entre colchetes (`[wasm]`, etc.).

## 3. API do host (`@hestia/plugin-api` — `src/wasmAssets.ts`)

> Exportado por `packages/plugin-api/src/index.ts`; o runtime `script` expõe `ctx.assets` (ligado na Onda 2).

```ts
WASM_ASSET_MIME = 'application/wasm'
WASM_ASSET_LIMITS = { maxBytes: 8 MiB, maxTotalBytes: 16 MiB, maxAssets: 200, maxNameLength: 240, version: 1 }

isValidWasmAssetName(name): boolean
assertWasmAssetName(name): string                 // lança WasmAssetError('bad_name')
wasmHeaderIssue(bytes): string | null
validateWasmAssetBytes(bytes, name?): void        // lança WasmAssetError('bad_magic' | 'bad_version' | 'too_big')
sha256Hex(bytes): string

createWasmAssetStore(files, opts?): WasmAssetStore
```

`createWasmAssetStore` recebe `ReadonlyMap<string, Uint8Array>` (como `OpenedPackage.files`) ou um objeto
`Record<string, Uint8Array>` (como `InstalledPackage.files`), ignora arquivos que não terminam em `.wasm`, valida cada
asset e devolve um armazenamento **somente leitura do próprio suplemento**, com cópias defensivas:

```ts
interface WasmAssetStore {
  list(): string[];                 // nomes ordenados
  has(name): boolean;
  size(name): number | null;
  sha256(name): string | null;
  info(name): { name, size, mime, sha256 } | null;
  infos(): Array<{ name, size, mime, sha256 }>; // serializável em JSON
  bytes(name): Uint8Array | null;   // cópia; null para ausente/nome inválido
  require(name): Uint8Array;        // cópia; lança WasmAssetError('bad_name' | 'not_found')
  readonly count: number;
  readonly totalBytes: number;
}
```

Erros estáveis (`WasmAssetError.code`): `bad_name`, `too_many`, `too_big`, `too_big_total`, `bad_magic`,
`bad_version`, `not_found`, `bad_response` (resposta malformada da porta).

Portas do host (para ligar no `ScriptHost`):

```ts
pluginWasmScriptPorts(store): { assetsList(): string[]; assetsGet(name): Uint8Array | null }
```

## 4. Contrato do runtime `script` (`ctx.assets`)

Sem permissão extra: o suplemento só acessa os `.wasm` do **próprio** pacote (o `pluginId` é fixado pelo host, como em
`ctx.data`). O Worker não lê disco/zip; pede os bytes por porta assíncrona ao host:

| Porta Worker → host | Argumentos | Resposta |
|---|---|---|
| `assets.list` | `[]` | `string[]` (nomes ordenados dos `.wasm` do pacote) |
| `assets.get` | `[name]` | `Uint8Array` (cópia) ou `null` se não existir/nome inválido |

No script, o contrato tipado (`sdk/hestia-plugin.d.ts`, `HestiaContext.assets?`, tipo `HestiaAssets`) é:

```ts
interface HestiaAssets {
  /** Nomes dos assets .wasm do pacote (ex.: `wasm/calc.wasm`). */
  list(): Promise<string[]>;
  /** Cópia dos bytes do asset, ou null se não existir. Nome fora do padrão é rejeitado. */
  bytes(name: string): Promise<Uint8Array | null>;
}
```

Exemplo de handler:

```js
export async function calcula(ctx) {
  const bytes = await ctx.assets?.bytes('wasm/calc.wasm');
  if (!bytes) throw new Error('asset wasm ausente');
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return { message: String(instance.exports.soma(2, 3)) };
}
```

O lado Worker já tem pronto em `packages/plugin-api/src/wasmAssets.ts`:

```ts
PLUGIN_ASSET_PORT_METHODS = { list: 'assets.list', get: 'assets.get' }
createPluginAssetsApi(request): PluginAssetsApi   // request(method, args) => Promise<unknown>
compileWasmAsset(assets, name): Promise<WebAssembly.Module>
loadWasmAsset(assets, name, imports?): Promise<WebAssembly.Instance>
```

`createPluginAssetsApi` valida o nome antes de chamar a porta, rejeita resposta que não seja `Uint8Array` válido (checa
cabeçalho/versão de novo), limita o array de `list` e devolve sempre cópia. Helpers de URL opcionais (não usados pelo
runtime): `pluginAssetUrl(pluginId, name)` / `parsePluginAssetUrl(url)` (`plugin-asset://<id>/<nome.wasm>`) e
`createWasmObjectUrl(bytes)` / `revokeWasmObjectUrl(url)` (`blob:` com `application/wasm`).

## 5. Ligação no runtime (implementada)

`ctx.assets` está ligado ponta a ponta:

- `packages/plugin-api/src/index.ts` exporta `wasmAssets.ts`; `workerRuntime.ts` expõe `ctx.assets` (sempre, sem
  capability extra) e `scriptHost.ts` mapeia `assets.list`/`assets.get` como portas sem capability
  (`PORT_PERMISSION` aceita `null`).
- `apps/web/src/plugins/loader.ts`, em `startScript`, cria `createWasmAssetStore(pkg.files)` do **próprio pacote** e
  mescla `pluginWasmScriptPorts(assets)` nas portas do `ScriptHost` (isolamento por suplemento).
- Testes: `packages/plugin-api/src/wasmAssets.test.ts`, `packages/io/src/pkg.test.ts`,
  `apps/web/src/plugins/installer.test.ts`, `apps/web/src/plugins/platform.integration.test.ts` (Worker real em
  memória lendo `ctx.assets.bytes`) e `tests/sdk.test.ts` (empacotador com `.wasm`).
- Opcional ainda não ligado no `sdk/testkit.ts`: para testar `ctx.assets` sem o app, monte o store a partir dos
  arquivos do pacote e mescle `pluginWasmScriptPorts(assets)` nas portas do `ScriptHost` do teste.
