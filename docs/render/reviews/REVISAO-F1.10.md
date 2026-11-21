# Parecer independente — F1.10 (raster mínimo e frame graph na ordem canônica)

**Revisor:** subagente independente (não autor do card) · **Data:** 2026-11-21
**Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`
**Branch/revisão:** `feat/render-enscape-like` / `87b57af5a698b43cc54de4d7b62cf75b7abda1cb`
(lidos de `.git/HEAD` e `.git/refs/heads/feat/render-enscape-like`; **não há `git` no `PATH`** deste ambiente,
então não foi possível rodar `git status`, diffar contra a base nem provar que arquivos de outros donos estão
intactos — a afirmação do relatório nesse ponto não foi verificada por diff).
**Escopo:** card F1.10 de `PLANO-F1.md`; `render-frame-graph.json`; `ARQUITETURA-RUST.md` §4/§7;
`SPEC-CAMERA-LENTE.md` §4; `SPEC-POST-AA-LENTE.md` §9; `DESVIOS.md` §2.1; relatório `F1.10-RELATORIO.md`.
**Limites:** nenhum código/spec/fixture foi editado; nenhum commit; a única escrita de fonte no repositório é este
arquivo (o bench gerou/atualizou `tests/render/out/benchmark/f1.10-frame-bench.json`, que é saída ignorada).
Sem subagentes; nenhum modelo fora de `opencode-go`; `deepseek-v4-pro` não foi usado.

---

## 0. Re-revisão 2026-11-21 — correções A1/M1/M3/M6, DVs e baixos

> **Veredito vigente: APROVADO COM RESSALVAS (baixas).** As seções 1–4 abaixo são o parecer original
> (pré-correções) e ficam como histórico; esta seção 0 é o veredito que vale. Nenhum bloqueante.

### 0.1 Comandos (todos exit 0)

| Verificação | Resultado |
|---|---|
| `cargo fmt --all --check` (`crates/render`) | 0, sem diff |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0, sem warning |
| `cargo test --workspace` | **312 passed / 0 failed**, 34 suítes (inclui `material_cache` com GPU real) |
| `node scripts/check-render-contracts.mjs --strict` | 0 erro, 1 aviso isento, **8 ok**, check 3 = **11 passes v1** |
| `node scripts/check-render-boundaries.mjs` | **8/8** |
| `cargo check -p render-wasm --target wasm32-unknown-unknown` | 0 |
| `frame_bench` (RX 580/radv, 5+10) | mediana **7,43 ms**, p95 **12,52 ms**, 134,6 fps; 1º frame 18,66 ms; 72 MiB; 5 draw calls; 0 culled |
| PNG regenerado em `/tmp/opencode/f110-re-verify.png` | **byte-idêntico** ao do repo; SHA `7f40413a…b06`, 2 331 851 B |

### 0.2 Itens pedidos

| Item | Verificação |
|---|---|
| **A1** | `material_signature()` entrou na chave (`upload.rs:152-156`) e cobre id, cor, gloss, opacidade, metalness, alpha, double-sided, normal scale, texturas (slot+id), mapeamento (escala/rotação/offset/repeat) e emissivos (`upload.rs:267-306`). O teste `material_cache.rs:17-39` roda no RX 580 e passou: cena repetida = 0 B; cor e gloss alterados = upload > 0. Teste unitário da assinatura também passa. |
| **M1** | `GBUFFER_COLOR_FORMAT = Rgba8UnormSrgb` (`gbuffer.rs:21`), fragmento escreve linear e `textureLoad` decodifica no consumo (`gbuffer.rs:7-10`; `screen.wgsl`); `DV-11` (`DESVIOS.md:29`) e o `note` do JSON (`render-frame-graph.json:54`) foram reconciliados. Teste `gbuffer_de_cor_e_srgb_de_8_bits` passou. |
| **M3** | O segundo render pass desapareceu: `sky.irradiance` é `Rgba32Float` 1×1 com `COPY_DST` (`gbuffer.rs:28-30,101-109`) e é escrito por `queue.write_texture` dentro do nó 3 (`frame_graph.rs:328-349`). `grep` de `begin_render_pass` em `frame_graph.rs` dá 4 (gbuffer, sky, direct, ambient); não há `sky-irradiance` como pass. |
| **M6** | `write_png_atomic` faz `exists` check, `.part` com `create_new` → `write_all` → `sync_all` → `rename` → `fsync` do diretório (`render-post/src/lib.rs:111-174`), remove `.part` em erro e recusa sobrescrita (`EncodeError::AlreadyExists`). O teste `escrita_atomica_recusa_sobrescrita_e_nao_deixa_part` passou. O bench usa `write_png_atomic_overwriting` explicitamente. |
| **DVs** | `DV-58` (double-sided), `DV-59` (texturas/mapeamento), `DV-60` (A2/F1-P1/T-V1-046), `DV-61` (A3/readback wasm), `DV-62` (M4/T-V1-049) e `DV-63` (M5/cache) estão em `DESVIOS.md:58-63`, com dono `RENDER` e fase; `DV-64` documenta a evidência em `tests/render/out/`. |
| **Baixos** | Dither Bayer 4×4 de ½ LSB (`lib.rs:60-87`; teste ±1 LSB), exposição `1/(1,2·2^EV)` (`params.rs:31-32`; teste), mediana = média das posições 4–5 e p95 nearest-rank (`frame_bench.rs:52-54`), JSON §5.5 com `os`/`medianFps`/`p95FrameMs`/`vramPeakMb:null`/`notes` (`frame_bench.rs:64-87`) e wasm restrito a `BROWSER_WEBGPU` (`gpu.rs:81-88`) foram implementados; `cargo check` wasm passou. B7 (comentários near/far) e B8 (parse por bytes) também estão corrigidos. |

### 0.3 O PNG de 2 331 851 B — dither e conteúdo

- Novo SHA-256: `7f40413ae1023c2aea5236dfeaefed0225270b19c75320c283665b3e1ab67b06`; 1920×1080,
  RGBA 8-bit, alpha 255. Regenerado com o bench nesta revisão: **byte-idêntico** (mesmo SHA e 2 331 851 B).
- O tamanho é **explicado pelo dither**, não por conteúdo novo: o dither de ½ LSB em RGB transforma
  áreas chapadas em padrão de ±1 LSB (a amostra de céu em (100..116, 10..26) tem 5 valores, 165/166 etc.),
  o que destrói a predição do filtro `Sub`. O PNG usa filtro `Sub` em **todas as 1080 linhas** e a
  compressão default do `png` 0.17; por isso 2,33 MB para 8,29 MB de RGBA cru (28%). Re-codificando os
  mesmos pixels com filtro adaptativo (PIL) o arquivo cai para ~119 KB — a imagem é altamente compressível;
  o custo é do filtro/compressão default, não de ruído de render. Opcional: `set_filter(Paeth)`/
  `AdaptiveFilterType` no encoder (não é regressão de imagem).
- Conteúdo continua correto: mesma geometria/composição da cena, sem HUD/gizmo, sem clipping
  (extremos RGB por canal: R 75–232, G 88–231, B 106–230; alpha 255 em toda a imagem). A média RGB
  caiu de (175,34; 189,85; 202,55) para (164,71; 179,99; 193,95), coerente com a exposição
  1/1,2 = 0,833 (linear ~17% mais escura; em sRGB ~6% na média) e com o dither.
  Não vi artefato, banda ou inversão de gamma; o “ruído” é o dither intencional.

### 0.4 Ressalvas que restam (baixas, sem veto)

1. **F1-P1/T-V1-046 e T-V1-049 continuam abertos** por decisão declarada (`DV-60`/`DV-62`): o número é
   offscreen e o working set é estimado; a view em primeiro plano e o pico por `medir-gpu-memoria.mjs`
   são F1.14. `DV-61` mantém o readback wasm para F1.17. Isso é aceitável para o card, mas o F1.10 não
   deve ser lido como gate de perf fechado.
2. **ACES:** `render-frame-graph.json:163` e `DV-15` (`DESVIOS.md:33`) ainda dizem “ACES Hill”; o shader
   (`tonemap.wgsl:1`) e `DV-57` dizem Narkowicz. O B5 foi corrigido só na exposição; falta reconciliar
   a curva na doc/JSON (baixo).
3. **JSON §5.5 do bench:** o artefato tem `os`/`medianFps`/`p95FrameMs`/`vramPeakMb`/`notes`, mas não
   `rustc`/`gitRev` (o template de `BENCHMARK.md:419-423` pede); o relatório tem esses campos, o JSON
   gerado não. Baixo.
4. **Relatório principal desatualizado no corpo:** `F1.10-RELATORIO.md` §2 ainda diz 304/33 (agora 312/34),
   §5 ainda fala de `DV-50…57` e “ambiente constante”, e a linha 66 ainda diz “dentro de … (`F1-P1`)”
   embora `DV-60` diga que o gate está aberto; só o aviso do topo aponta para `CORRECOES-F1.10.md`.
   Baixo, mas convém atualizar §2/§5/§7.
5. **Tamanho do PNG:** 2,33 MB é legal, mas 24× o anterior por causa do filtro `Sub` + dither; se o
   still 4K usar o mesmo encoder, o arquivo cresce na mesma proporção. Ajustar filtro/compressão é
   otimização, não correção de imagem. Baixo.
6. **B11 (integração):** o relatório ainda diz que F1.7/F1.9 chamam `run_frame`; `grep` em
   `dispatch.rs`, `preview/**` e `render-wasm` não encontra chamada. O card expõe a API; a integração
   continua pendente. Baixo.
7. **M6 bordas:** `path.exists()` + `rename` tem janela TOCTOU para overwrite; `write_png_atomic_overwriting`
   remove o destino antes e pode perdê-lo se a escrita falhar (é o caminho do bench, não do still); `fsync`
   do diretório é no-op fora de Unix. Baixo/F1.11.
8. **Doc do dither:** `lib.rs:64` diz `[-0,5, +0,4375]`, mas `(15+0,5)/16−0,5 = +0,46875`. Baixo.

**Veredito da re-revisão: APROVADO COM RESSALVAS (baixas).** A1/M1/M3/M6 foram corrigidos e provados;
A2/A3/M2/M4/M5 estão declarados com dono/fase; os baixos pedidos foram implementados e testados.
Não há bloqueante. O que impede “aprovado puro” são as ressalvas 0.4 (gates de perf abertos por desvio
declarado e inconsistências de documentação), não uma regressão de imagem ou de código.

---

## 1. Evidência executada nesta revisão

| Verificação | Resultado |
|---|---|
| `cargo fmt --check` em `crates/render` | **exit 0**, sem diff |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 0**, sem warning |
| `cargo test --workspace` | **exit 0**, **304 passed / 0 failed**, 33 suítes |
| `node scripts/check-render-contracts.mjs --strict` | **exit 0**, 0 erro, 1 aviso isento, 0 pendente, **8 ok**, check 3 com **11 passes v1** |
| `node scripts/check-render-boundaries.mjs` | **exit 0**, 8/8 regras |
| `cargo check -p render-wasm --target wasm32-unknown-unknown` | **exit 0** (compila; runtime web não executado) |
| `cargo run --release -p render-service --example frame_bench -- REF-praca-v1.json /tmp/opencode/f110-verify.png` | ver §1.2 |
| PNG `tests/render/out/f1.10-primeiro-frame.png` | 1920×1080, RGBA 8-bit, 96 415 B; SHA-256 `59ff6da8…db3d`; **byte-idêntico** ao PNG gerado nesta revisão |

### 1.1 Frame graph

`PASS_ORDER` em `render-service/src/frame_graph.rs:31-43` é literalmente:

`gbuffer-culling → shadows-csm → sky-atmosphere → direct-lighting-materials → ambient-ibl-ssao →
dof → bloom-down → bloom-up → sharpen → tonemap → encode`

— 11 nós, mesma ordem de `render-frame-graph.json:44-…` e de `stages.scene + stages.post`.
O teste `ordem_do_grafo_e_identica_ao_json` compara `passes[]` e os dois `stages`; o teste de
`render-raster/tests/frame_graph_order.rs` confere os 5 nós de cena, seus `reads` e `writes`.
Check 3 verde. Nenhum nó removido, duplicado ou reordenado.

`reads`/`writes` do JSON formam uma cadeia coerente (gbuffer → sombra/céu → direto → ambiente → pós → LDR → arquivo).
As diferenças de **alocação** da F1 (`shadow.csm` e `sky.transmittance/inscatter` não produzidos; `hdr.*` alias)
estão declaradas em `DESVIOS §2.1` (`DV-50`, `DV-51`, `DV-54`, `DV-55`).

### 1.2 Bench reproduzido (ambiente real desta máquina)

```json
{"gpu":"AMD Radeon RX 580 2048SP (RADV POLARIS10)","backend":"vulkan","deviceType":"discretegpu",
 "driver":"radv","software":false,"preset":"balanced","resolution":"1920x1080","warmup":5,"runs":10,
 "graphCreateMs":636.93,"firstFrameMs":20.66,"medianFrameMs":11.64,"p95FrameMs":14.09,
 "medianFps":85.9,"drawCalls":5,"culled":0,"vramMiB":72,"vramTarget":true,"vramLimit":true}
```

- Hardware **RX 580 / Vulkan / radv**; `software:false`; Mesa 26.0.8 e kernel 7.0.0-43 conferem com
  `/etc/os-release` e `/usr/share/vulkan/icd.d`; `rustc 1.97.1`.
- O PNG de `/tmp/opencode/f110-verify.png` tem o **mesmo SHA-256** do PNG do relatório: 96 415 B,
  1920×1080, RGBA 8-bit, só chunks `IHDR/IDAT/IEND` (sem metadado de screenshot). É **render**, não captura.
- `drawCalls=5`, `culled=0`, working set **72 MiB** (bate com a conta de texturas+buffers).

### 1.3 Primeiro frame

O PNG mostra piso, parede, cubo, cilindro e esfera sob céu gradiente; **nenhum HUD, gizmo ou overlay**.
É 1920×1080 RGBA 8-bit. O hash do relatório confere.

---

## 2. Achados por severidade

### Bloqueante

**Nenhum.** Ordem canônica, reverse-Z, shaders, PNG, bench e os gates de fmt/clippy/test/strict passam.
O parecer não é “reprovado”; é **aprovado com ressalvas** (§3).

### Alto

| # | Achado | Arquivo:linha | Correção |
|---|---|---|---|
| **A1** | O cache de malha promete chave por “material efetivo” (`upload.rs:1`), mas a chave usa só o **id** do material (`material_key`), não `color`/`gloss`. Editar a cor/rugosidade de um material com o mesmo id reutiliza a malha antiga com albedo **velho** (o albedo é assado no vértice em `upload.rs:197-203`). | `render-raster/src/upload.rs:148` e `:264-276` | Incluir hash/valor de `color`+`gloss` na chave (ou limpar/invalidar o cache por `sceneRevision`; melhor: albedo em uniform por material). Teste: mudar a cor do mesmo id e exigir pixel novo. |
| **A2** | O número de performance é do **frame graph offscreen + readback**, não da view `render` em primeiro plano com canvas real, que é o método de `T-V1-046`/`F1-P1`. O relatório reconhece isso em `F1.10-RELATORIO.md:72-75`, mas a linha 66 diz “dentro de … (`F1-P1`)”. | `docs/render/reviews/F1.10-RELATORIO.md:66-75`; `MATRIZ-TESTES-V1.md:118`; `BENCHMARK.md:397` | Não rotular como F1-P1 fechado; medir a view real (F1.9/F1.14) ou manter o gate explicitamente aberto. O raster isolado atende ≥30 fps/p95, mas o gate não está provado. |
| **A3** | `read_ldr` faz `map_async` + `device.poll(wait_indefinitely)` + `mpsc::recv()` síncrono. No backend **WebGPU** o `poll` é no-op (documentado no próprio wgpu 30) e o callback de mapa não roda enquanto a thread bloqueia ⇒ deadlock no worker web. | `render-service/src/frame_graph.rs:470-482` | Caminho assíncrono no wasm (Promise/`on_submitted_work_done`/`map_async` sem `recv` bloqueante); o `cargo check` wasm passou, mas o runtime não foi provado. Fecha em F1.17. |

### Médio

| # | Achado | Arquivo:linha | Correção |
|---|---|---|---|
| **M1** | `DV-11` e o `note` do JSON dizem GBuffer de albedo **sRGB** com decode EOTF **no consumo**; o código decodifica no upload e guarda **linear** em `Rgba8Unorm`. Além de divergir da spec, 8 bits lineares perdem precisão em tons escuros. | `render-raster/src/gbuffer.rs:15-16`; `upload.rs:201` e `:249`; `shaders/screen.wgsl:91,113`; `DESVIOS.md:29`; `render-frame-graph.json:54` | Guardar sRGB 8-bit e decodificar em `fs_direct`/`fs_ambient`, ou usar `Rgba8UnormSrgb`/16-bit; se a decisão for decode no upload, atualizar `DV-11` e o JSON e declarar a precisão. |
| **M2** | `SceneMaterial.double_sided` e `textures` são ignorados sem linha em `DESVIOS §2.1`/`PLANO-F1 §5.3`. O pipeline culla sempre `Face::Back` e o vértice só carrega `albedo`/`roughness`. Material double-sided/plano visto por trás desaparece; material com textura vira cor chapada. | `render-raster/src/pipeline.rs:136`; `upload.rs:197-203`; `scene.rs:608-612` | Implementar `double_sided` (cull none por draw) e amostragem de textura, ou registrar `DV-58`/`DV-59` com fase/dono; o placeholder sem linha reprova por `PLANO-F1 §5.3`. |
| **M3** | Há um **segundo render pass** (`sky-irradiance`, só clear 1×1) dentro do nó `sky-atmosphere`, além do pass `sky-atmosphere`. O grafo tem 11 nós, mas a GPU vê 6 passes de cena (5 nós + esse clear) antes do tonemap. | `render-service/src/frame_graph.rs:327-349` | Fundir o clear no próprio nó (segundo color attachment/`clear_texture`) ou declarar explicitamente o sub-passe; o aceite fala “nenhum passe novo fora do grafo”. |
| **M4** | `T-V1-049` exige pico medido por `scripts/medir-gpu-memoria.mjs`; o relatório reporta **working set próprio estimado** (72 MiB), não VRAM de pico. | `docs/render/reviews/F1.10-RELATORIO.md:69`; `MATRIZ-TESTES-V1.md:121` | Rodar o script/registrar `perf.memoria.json`; se não for possível, rotular “estimativa de alocações do renderer, não pico de VRAM” e manter T-V1-049 aberto. |
| **M5** | O cache de malhas nunca é evictado: cada `transform`/material novo cria uma entrada e bytes residentes; cenas trocadas no mesmo grafo crescem sem limite (T-V1-049). | `render-raster/src/upload.rs:99-103` e `:154-156`; `frame_graph.rs:231` | Limpar/evictar por `sceneRevision` ou LRU; medir o working set após N trocas de cena. |
| **M6** | `write_png_atomic` faz `.part` → `rename` **sem `fsync`** e sem recusa de sobrescrita; `ARQUITETURA-RUST §3.9` exige `.part` → `fsync` → `rename`. É usado pelo bench e será reutilizado pelo still (F1.11). | `render-post/src/lib.rs:92-98` | Adicionar `File::sync_all` antes do rename e guarda de overwrite; remover `.part` em erro. F1.10 não é gate disso, mas o utilitário foi entregue como “atômico”. |

### Baixo

| # | Achado | Arquivo:linha | Correção |
|---|---|---|---|
| **B1** | O PNG dito “primeiro frame” é o **10º frame medido**: `last` é inicializado com o 1º, mas o loop de 10 medições o sobrescreve e o `write_png_atomic` grava `last`. | `render-service/examples/frame_bench.rs:38,45,55` | Gravar `frame` (1º) ou renomear para `f1.10-frame-medido.png`; o hash é o mesmo por determinismo, mas o rótulo engana. |
| **B2** | Mediana de 10 amostras usa `samples[5]` (mediana superior), não a média das posições 4 e 5; p95 vira o máximo. | `render-service/examples/frame_bench.rs:52-53` | Média central e p95 por posto/nearest-rank documentado; BENCHMARK §5.3 só exige “mediana e p95”, mas o método deve ser explícito. |
| **B3** | O JSON de ambiente do relatório não tem `medianFps`, `p95FrameMs`, `vramPeakMb` e `notes` (campos de `BENCHMARK §5.5`) e não há JSON de bench em `tests/render/out/benchmark/`. | `frame_bench.rs:59-64`; `F1.10-RELATORIO.md:51-56`; `BENCHMARK.md:419-423` | Emitir um JSON §5.5 completo e salvá-lo em `out/benchmark/` (a pasta já existe e é ignorada). |
| **B4** | O comentário do tonemap e o `note` do `encode` prometem **dither**; `encode_png` não faz dither. | `render-post/src/shaders/tonemap.wgsl:53`; `render-post/src/lib.rs:71-90`; `render-frame-graph.json` (`encode.note`) | Implementar dither ±1 LSB ou remover a promessa e registrar em `DV-57`. |
| **B5** | Exposição usa `2^EV`; `SPEC-POST §9.3` define `1/(1.2·2^EV)`. ACES é Narkowicz (DV-57), mas `DV-15` ainda diz “ACES Hill, mesma curva”. | `render-post/src/params.rs:31`; `DESVIOS.md:33-34,57` | Alinhar a fórmula/sinal de EV ou registrar o desvio; reconciliar `DV-15` com `DV-57`. |
| **B6** | `DV-53` diz ambiente **constante 0,35**; `fs_ambient` multiplica por `0.5+0.5*hemi`, variando ~0,175–0,35. | `render-raster/src/shaders/screen.wgsl:115-116`; `DESVIOS.md:53` | Tornar constante ou mudar `DV-53` para “hemisférico simples”. |
| **B7** | Com reverse-Z, os planos `z≥0` e `z≤1` são **far** e **near**, respectivamente; os comentários de `culling.rs` rotulam ao contrário. O conjunto de 6 planos e a orientação estão corretos (teste passa), então é documentação. | `render-raster/src/culling.rs:70-72` | Corrigir os comentários/nomes; não é bug de culling. |
| **B8** | `srgb_hex_to_linear` fatia `&hex[1..3]` etc.; um `#` + caracteres multibyte de 7 bytes pode cair em fronteira UTF-8 e dar `panic`. Hoje `validate.rs:857` recusa fora de `#rrggbb`, mas `run_frame` não valida o snapshot. | `render-raster/src/upload.rs:280-290`; `render-core/src/validate.rs:857`; `frame_graph.rs:216` | Parse por bytes (`hex.as_bytes()`) ou `get(offset..offset+2)`; validar/`Result` em `run_frame`. |
| **B9** | O relatório não traz o bloco “Conformidade — F1.10” do template `PLANO-F1 §5.2` (P1–P12, placeholders, riscos abertos). | `F1.10-RELATORIO.md` (todo) | Acrescentar o bloco; hoje a conformidade está narrativa. |
| **B10** | O PNG do gate está em `tests/render/out/`, que é **ignorado** (`.gitignore:17`); o hash não viaja no commit. É regenerável pelo bench (provamos), mas o artefato do aceite não é versionado. | `.gitignore:17`; `F1.10-RELATORIO.md:40,102` | Mover a evidência para caminho rastreado (ex.: `docs/render/reviews/evidencias/`) ou documentar o comando de regeneração e o hash. |
| **B11** | `F1.7/F1.9` ainda **não chamam** `FrameGraph::run_frame`; só o exemplo/teste usam. O relatório diz “F1.7/F1.9 chamam” (presente). | `render-service/src/frame_graph.rs:499-504`; grep em `render-service/src/{dispatch,preview}` sem chamadas; `F1.10-RELATORIO.md:14` | Dizer “expõe para F1.7/F1.9” e adicionar o ponto de chamada quando esses donos integrarem; o primeiro frame é hoje um artefato do bench, não da view. |
| **B12** | No wasm, `GpuContext::new` usa `InstanceDescriptor::new_without_display_handle()` sem restringir `Backends`; com as features `gles`+`webgpu`, o adaptador pode cair em WebGL2, que `ARQUITETURA §4.2` proíbe. | `render-raster/src/gpu.rs:81`; `Cargo.toml` (features) | No wasm, `backends: wgpu::Backends::BROWSER_WEBGPU`; teste de `hello`/`unsupported` em F1.17. |

---

## 3. Veredito original (pré-correções; histórico)

> O veredito vigente é o da **§0**. Esta seção preserva o parecer da primeira rodada.

**APROVADO COM RESSALVAS.** Veto não exercido: não há bloqueante de ordem, reverse-Z, shader, PNG ou gate de build.
O núcleo do card está correto e reproduzível: os 11 nós na ordem exata, G-buffer cor/normal/depth, câmera
perspective reverse-Z (`d=1` near, `d=0` far), culling CPU, upload, HDR, tonemap e PNG 1080p **renderizado**
(byte-idêntico ao regenerado), com 5 draw calls e 72 MiB de working set.

Condições para o coordenador considerar F1.10 “sem ressalvas”:

1. **A1** (cache de material) antes de F1.7/F1.9 consumirem `run_frame` — é a única falha funcional com
   efeito visível em edição de material.
2. **A2/M4** — não declarar `F1-P1`/`T-V1-046` nem `T-V1-049` fechados: o relatório mede o grafo offscreen e
   uma estimativa própria, não a view em primeiro plano nem o pico de VRAM.
3. **A3** — o readback síncrono precisa de caminho wasm antes de F1.17.
4. **M1/M2/M3** — reconciliar GBuffer/DV-11, declarar double-sided/texturas e o sub-passe `sky-irradiance`.

`F1-P2/T-V1-047`: o primeiro frame do grafo é ~20 ms; a criação de device/pipelines (1,9 s frio, 103–636 ms
quente) fica fora. Isso é aceitável **se** o grafo for criado no boot; se entrar no caminho de sync, o TTF
precisa ser medido com ele.

---

## 4. Reprodução

```sh
cd crates/render
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd ../..
node scripts/check-render-contracts.mjs --strict
node scripts/check-render-boundaries.mjs
cd crates/render
cargo run --release -p render-service --example frame_bench -- \
  ../../tests/render/reference/scenes/REF-praca-v1.json /tmp/f110.png
cd ../..
sha256sum /tmp/f110.png tests/render/out/f1.10-primeiro-frame.png
```

O PNG gerado nesta revisão foi idêntico byte a byte ao do relatório
(`59ff6da8574f0a6b35a0e96b34b0f6e06e86a94b5e81436a7ae1f7228c56db3d`), o que prova que ele é **render** e não screenshot.
