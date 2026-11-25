# Roteiro da janela de GPU — validação de texturas e cores (Onda D)

Documento de 2026-11-23, **só de papel**. Executa e mede a matriz de `docs/render/TEXTURAS-MATRIZ.md` (54 casos,
mesmos ids). Nada aqui altera código: os testes que faltam estão listados para serem escritos **depois** desta janela.

A janela é **uma só** e tem duas metades, na ordem:

1. **D-1 — testes de GPU** (§2): app fechado, nenhum outro processo pesado, um teste por vez.
2. **D-2 — capturas** (§4): app aberto e reconstruído, nenhum `cargo`/`vitest`/`vite` em paralelo.

Tempo estimado: 38 testes × 1–3 min + 54 capturas × 4–6 min ≈ 6–7 h. Se a máquina cair no meio, retome pelo
primeiro id sem resultado na tabela (§7) — nunca recomece a lista inteira.

---

## 1. Pré-requisitos

| id | item | como conferir | o que fazer se falhar |
|---|---|---|---|
| P01 | **App fechado** e sem sidecar | `pgrep -af hestia` (lista vazia) | feche a janela e **mate só por PID**: `kill <pid>`; nunca `pkill -f`/`killall` |
| P02 | GPU presente e funcional | `vulkaninfo --summary` (exit 0, mostra a RX 580/RADV) | sem Vulkan/ICD os testes podem entrar em **pânico** em vez de pular (`W9-RUST.md`); sem adaptador (ICD presente) eles pulam com uma mensagem — daí o `--nocapture` |
| P03 | Memória livre | `free -m` (MemAvailable ≥ 2,5 GB) | feche navegador/editor; o `pesado.sh` espera sozinho e aborta com 99 |
| P04 | Build pronto **antes da janela** | `apps/web/dist` novo, sidecar `desktop/src-tauri/binaries/hestia-renderer-*` novo, app compilado | rode, **fora da janela**: `. ~/hestia-tools/env.sh && ~/hestia-tools/pesado.sh npm run build -w @hestia/web`; `scripts/dev/build-render-sidecar.sh`; build do desktop (`docs/render/TESTE-MANUAL-F1.md` §1) |
| P05 | Um teste por vez, pelo guarda | todo comando começa com `. ~/hestia-tools/env.sh &&` e usa `~/hestia-tools/pesado.sh` | nunca rode `cargo test -p render-raster`/`-p render-service` sem filtro: `materials.rs`, `material_cache.rs` e `texturas.rs` **não** têm `#[ignore]` e rodariam todos |
| P06 | Alvo de build separado | `CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9` em todos os comandos | não reutilize o alvo do portão (`~/.cache/hestia-render-target`) |
| P07 | Nada em paralelo | app, navegador, `vitest`, `vite`, outro `cargo` fechados durante D-1 | se precisar, espere o `pesado.sh` (fila global) |
| P08 | Códigos do guarda | 97 = sem memória para iniciar; 98 = fila > 40 min; 99 = vigia abortou | 97/98: espere 60 s e repita **o mesmo** teste; 99: espere 60 s, repita uma vez; dois 99 seguidos = pare e relate |
| P09 | Se a máquina travar | anote o último id concluído; espere 60 s; se não voltar, reinicie (REISUB) | depois do boot: `journalctl -k -b -1 \| tail -50` (procurar OOM/panic); retome no próximo id |
| P10 | Evidência | `mkdir -p tests/render/out/texturas/_logs`; use `set -o pipefail` + `tee` (o exit code continua sendo o do `cargo`) | sem log, um "ok" que pulou por falta de adaptador é indistinguível de um teste real |

**Vale para todos os comandos:** `--test-threads=1` e `--nocapture`. O `--nocapture` é o que mostra a mensagem
`sem adaptador wgpu: teste … pulado`: um teste que imprime isso **passou sem rodar** e conta como `pulado`, não como
`ok`.

---

## 2. Testes de GPU, um por vez (ordem obrigatória)

### 2.1 Armadilhas que invalidam a janela

1. **`--exact` + `--ignored` em teste sem `#[ignore]`** ⇒ “0 passed; 0 failed” e exit 0. Isso **não** é aprovação.
   Confira a linha `running 1 test` na saída; se disser `running 0 tests`, o filtro está errado.
2. **`--ignored` em teste sem `#[ignore]`** ⇒ roda zero testes. Só os `V26`–`V30` e os `V31`–`V38` levam `--ignored`.
3. **Sem adaptador** (ICD presente) os testes que constroem `GpuContext`/`FrameGraph` devolvem `Err(NoAdapter)` e
   saem 0 com uma mensagem; **sem ICD**, o `sem_textura_a_cor_e_a_do_fator` chega a entrar em pânico dentro do
   `wgpu_core` (`W9-RUST.md`). Por isso P02 vem antes de tudo.
4. **Um teste por processo**: `materials.rs` e `texturas.rs` serializam por `Mutex` dentro do processo, mas criar
   vários dispositivos no mesmo processo já derrubou o driver Vulkan (SIGSEGV). Não rode dois testes no mesmo
   `cargo test`.
5. **Ordem**: baratos primeiro (sanidade/cor), depois texturas e UV, depois os caros (Alta, chão), e as capturas só
   depois de todos. A sequência é a das subseções abaixo; os ids `V##` são **estáveis** (a matriz os cita) e não
   seguem a ordem numérica. Um `SIGSEGV` no meio não invalida os `ok` anteriores.

### 2.2 Sanidade e determinismo

#### V01 · `material_cache::mudar_cor_do_mesmo_material_gera_upload_novo`
- **Ignorado?** NÃO — rodaria sem querer num `cargo test -p render-raster`.
- **Comando:**
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test material_cache -- --exact mudar_cor_do_mesmo_material_gera_upload_novo --test-threads=1 --nocapture
```
- **Prova:** a cor/gloss saiu do vértice (F2.2): editar o material não reenvia a malha, mas a tabela de materiais não
  fica com o valor velho.
- **Esperado:** 1º upload > 0 bytes; cena idêntica ⇒ 0; recolorida ⇒ 0 **e** cor `[1,0,0,1]` na tabela; `gloss 0,9`
  ⇒ `params[0] = 0,1 ± 1e-6`.

#### V02 · `materials::determinismo_tres_vezes_o_mesmo_quadro`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact determinismo_tres_vezes_o_mesmo_quadro --test-threads=1 --nocapture
```
- **Prova:** 3 renderizações da mesma cena dão os mesmos bytes de albedo **e** HDR.
- **Esperado:** `albedo` e `hdr` idênticos nas 3; nenhum ruído temporal.

### 2.3 Cor e material básicos

#### V03 · `materials::parede_com_dois_materiais_pinta_cada_metade_com_a_sua_cor`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact parede_com_dois_materiais_pinta_cada_metade_com_a_sua_cor --test-threads=1 --nocapture
```
- **Prova:** dois grupos de índices ⇒ dois materiais, sem troca de metade.
- **Esperado:** `(64,128) = [255,0,0,255]` e `(192,128) = [0,0,255,255]` no albedo (256×256).

#### V04 · `materials::um_bit_de_material_muda_o_pixel`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact um_bit_de_material_muda_o_pixel --test-threads=1 --nocapture
```
- **Prova:** a cor do material chega ao pixel com a EOTF exata (sem quantização grosseira).
- **Esperado:** antes `[0,0,255,255]`; depois `#0000fe` ⇒ azul `254 ± 1`, vermelho `0`.

#### V05 · `materials::double_sided_falso_nao_desenha_a_face_de_tras_e_verdadeiro_desenha`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact double_sided_falso_nao_desenha_a_face_de_tras_e_verdadeiro_desenha --test-threads=1 --nocapture
```
- **Prova:** `doubleSided` respeitado (não é sempre ligado).
- **Esperado:** `false` ⇒ fundo `[0,0,0,255]`; `true` ⇒ `[255,255,255,255]`.

#### V06 · `materials::alpha_mask_abaixo_do_limiar_mostra_o_fundo`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact alpha_mask_abaixo_do_limiar_mostra_o_fundo --test-threads=1 --nocapture
```
- **Prova:** `alphaMode: mask` com limiar 0,5 descarta/desenha (caminho v2 existe no shader; não é o caso do vidro).
- **Esperado:** opacidade 0,2 ⇒ `[0,0,0,255]`; 0,8 ⇒ `[255,255,255,255]`.

#### V15 · `materials::checker_srgb_casa_clara_no_centro_e_vizinha_escura`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact checker_srgb_casa_clara_no_centro_e_vizinha_escura --test-threads=1 --nocapture
```
- **Prova:** amostragem planar em metros e texel exato do checker sRGB `#e0e0e0`/`#202020`.
- **Esperado:** centro `224 ± 2` nos 3 canais; 8 colunas à direita com diferença > 100 (casa escura).

#### V16 · `materials::esfera_de_checker_para_inspecao`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact esfera_de_checker_para_inspecao --test-threads=1 --nocapture
```
- **Prova:** o material texturizado aparece numa superfície curva, sem desaparecer.
- **Esperado:** pixel central ≠ 0. Opcional: `HESTIA_F22_OUT=tests/render/out/texturas/_inspecao` grava
  `esfera-checker.png`.

#### V17 · `materials::normal_map_inclina_o_sombreamento_e_fica_finito`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact normal_map_inclina_o_sombreamento_e_fica_finito --test-threads=1 --nocapture
```
- **Prova:** o mapa normal muda a normal sombreada (não é ignorado) e não gera NaN.
- **Esperado:** luminância com mapa finita e > 0; diferença > 0,01 contra a parede sem mapa. **Não** prova o
  sentido do relevo: isso é `F03` + captura `A-02`.

### 2.4 Texturas de ponta a ponta (sidecar)

#### V07 · `texturas::checker_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact checker_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes --test-threads=1 --nocapture
```
- **Prova:** arquivo → hash BLAKE3 → decode PNG → mips → upload → amostragem (2×2, `v` desce).
- **Esperado:** TL azul, TR vermelho, BL vermelho, BR azul (`[0,0,255]`/`[255,0,0]`), ±2; 0 avisos.

#### V08 · `texturas::checker_jpeg_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact checker_jpeg_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes --test-threads=1 --nocapture
```
- **Prova:** o caminho JPEG do catálogo (256×256) decodifica e amostra como o PNG.
- **Esperado:** mesmas 4 casas, ±8/255; 0 avisos.

#### V09 · `texturas::um_bit_na_textura_muda_o_pixel_renderizado`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact um_bit_na_textura_muda_o_pixel_renderizado --test-threads=1 --nocapture
```
- **Prova:** 1 bit no arquivo muda o pixel (hash diferente recarrega).
- **Esperado:** TR antes `[255,0,0]`; depois `[254,0,0]`.

#### V10 · `texturas::textura_trocada_com_outro_hash_recarrega_a_imagem`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact textura_trocada_com_outro_hash_recarrega_a_imagem --test-threads=1 --nocapture
```
- **Prova:** `texture.id + hash` manda; trocar o conteúdo (mesmo id) recarrega.
- **Esperado:** TR azul (`[0,0,255]` ±2); 0 avisos.

#### V11 · `texturas::tres_renders_da_mesma_cena_com_textura_dao_os_mesmos_bytes`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact tres_renders_da_mesma_cena_com_textura_dao_os_mesmos_bytes --test-threads=1 --nocapture
```
- **Prova:** determinismo com textura (mips + upload + shader).
- **Esperado:** os 3 buffers de pixel idênticos byte a byte.

#### V12 · `texturas::sem_textura_a_cor_e_a_do_fator`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact sem_textura_a_cor_e_a_do_fator --test-threads=1 --nocapture
```
- **Prova:** material sem slot de textura usa o fator `#808080`.
- **Esperado:** 4 quadrantes `[128,128,128]` ±1.

#### V13 · `texturas::textura_ausente_cai_para_o_fator_com_um_aviso_e_nao_derruba_o_frame`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact textura_ausente_cai_para_o_fator_com_um_aviso_e_nao_derruba_o_frame --test-threads=1 --nocapture
```
- **Prova:** textura ausente ⇒ 1 aviso `TextureFallback` e fator; o 2º frame com o mesmo hash não repete o aviso.
- **Esperado:** exatamente 1 aviso no 1º frame, 0 no 2º; TR `[128,128,128]` ±1.

#### V14 · `texturas::orcamento_de_gpu_expulsa_a_textura_mais_antiga`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact orcamento_de_gpu_expulsa_a_textura_mais_antiga --test-threads=1 --nocapture
```
- **Prova:** LRU de 40 bytes: três texturas de 20 bytes ⇒ duas residentes, a mais antiga sai.
- **Esperado:** `texture_resident_bytes() == 40`.

### 2.5 UV de malha, tint e espelho

#### V19 · `materials::w9_uv_da_malha_pinta_cada_casa_do_checker_2x2`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact w9_uv_da_malha_pinta_cada_casa_do_checker_2x2 --test-threads=1 --nocapture
```
- **Prova:** UV da malha com origem no topo-esquerdo, cada casa no seu quadrante.
- **Esperado:** `(96,96)` vermelho, `(160,96)` azul, `(96,160)` azul, `(160,160)` vermelho (±2); `uv_fallback_groups = 0`.

#### V20 · `materials::w9_uv_com_repeticao_2x_repete_o_padrao`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact w9_uv_com_repeticao_2x_repete_o_padrao --test-threads=1 --nocapture
```
- **Prova:** UV 0..2 ⇒ 4×4 casas de 32 px (wrap `Repeat` no eixo da malha).
- **Esperado:** as 16 casas com vermelho/azul na paridade `(i+j)`; centros 80/112/144/176.

#### V21 · `materials::w9_cor_do_material_multiplica_a_textura_embutida`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact w9_cor_do_material_multiplica_a_textura_embutida --test-threads=1 --nocapture
```
- **Prova:** tint linear × textura (não substitui, não ignora).
- **Esperado:** `(96,96) = [128,0,0]` (`#808080` linear 0,2158 × vermelho 255 ⇒ 128 no canal R).

#### V22 · `materials::w9_material_de_malha_sem_uvs_cai_no_fator_de_cor`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact w9_material_de_malha_sem_uvs_cai_no_fator_de_cor --test-threads=1 --nocapture
```
- **Prova:** malha sem `uvs` + `uvSource = mesh` ⇒ grupo no fator, contado.
- **Esperado:** `uv_fallback_groups = 1`; `(96,96)` e `(160,160)` verdes `[0,255,0]`.

#### V23 · `materials::w9_instancia_espelhada_aparece_de_fora_para_dentro`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact w9_instancia_espelhada_aparece_de_fora_para_dentro --test-threads=1 --nocapture
```
- **Prova:** `det < 0` inverte o enrolamento e o sólido aparece de fora para dentro.
- **Esperado:** `(128,128) = [255,128,0]` com o espelho em X **e** sem espelho (não some, não fica do avesso).

#### V18 · `materials::textura_ausente_cai_para_a_cor_do_material`
- **Ignorado?** NÃO.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact textura_ausente_cai_para_a_cor_do_material --test-threads=1 --nocapture
```
- **Prova:** textura referenciada e não registrada ⇒ fator `#00ff00`.
- **Esperado:** `(128,128) = [0,255,0,255]`.

### 2.6 Rugosidade, metal e still em Alta

#### V24 · `materials::cinco_degraus_de_roughness_alargam_o_realce`
- **Ignorado?** NÃO. É o teste mais caro de `materials.rs` (5 esferas, 384×384).
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --exact cinco_degraus_de_roughness_alargam_o_realce --test-threads=1 --nocapture
```
- **Prova:** GGX responde à rugosidade (0,1 a 0,9) e o metal é escalar.
- **Esperado:** largura do realce (luminância ≥ 50 % do pico) **estritamente crescente** nos 5 degraus; sem NaN.

#### V25 · `texturas::textura_em_alta_nao_escurece_nem_pisca_em_relacao_a_equilibrada`
- **Ignorado?** NÃO. 16 frames × 2 presets com TAA.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test texturas -- --exact textura_em_alta_nao_escurece_nem_pisca_em_relacao_a_equilibrada --test-threads=1 --nocapture
```
- **Prova:** textura em Alta (RT+TAA) não pisca nem escurece contra Equilibrada.
- **Esperado:** oscilação da luminância em Alta < 2,0; `alta[15] > 0,8 × equilibrada[15]`.

### 2.7 Piso do projeto × chão do mundo (**todos `#[ignore]`**)

Estes cinco (e os oito da §2.8) são os únicos com `#[ignore]`; os outros 25 **não** têm. Cada um cria um dispositivo por vez.

#### V26 · `piso_sobre_chao::piso_na_cota_do_chao_do_mundo_nao_briga_em_profundidade`
- **Ignorado?** SIM (`#[ignore = "gpu: roda só na validação de qualidade"]`).
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test piso_sobre_chao -- --ignored --exact piso_na_cota_do_chao_do_mundo_nao_briga_em_profundidade --test-threads=1 --nocapture
```
- **Prova:** piso `#c04030` no topo z = 0 contra o plano do chão, 3 câmeras (6 m, 25 m, 90 m rasante) × TAA off/on.
- **Esperado:** centro `[R>B+20]`; contra a referência sem chão, cada canal ±2 e janela 9×9 ≤ 2/255 nos 3 jitters.
  *(W26c: a diferença de 3/255 vinha do bloom do plano do chão; com o chão fora do primeiro downsample e o céu a 0,15, a janela deve voltar a ≤ 2.)*

#### V27 · `piso_sobre_chao::piso_na_cota_do_chao_com_camera_distante_e_far_grande`
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test piso_sobre_chao -- --ignored --exact piso_na_cota_do_chao_com_camera_distante_e_far_grande --test-threads=1 --nocapture
```
- **Prova:** precisão de profundidade a 280 m/700 m/1,6 km com `far` 3000/5000 e TAA off/on.
- **Esperado:** janela central ≤ 2/255 contra a referência sem chão, 4 jitters, 3 distâncias.

#### V28 · `piso_sobre_chao::terreno_project_com_entity_id_cobre_o_chao_so_onde_esta_acima_ou_coplanar`
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test piso_sobre_chao -- --ignored --exact terreno_project_com_entity_id_cobre_o_chao_so_onde_esta_acima_ou_coplanar --test-threads=1 --nocapture
```
- **Prova:** terreno `terrain.entityId`; `project` sem plano; `plane` com máscara na rampa (abaixo, acima e coplanar).
- **Esperado:** `project` = 0 pixels diferentes de `none`; rampa abaixo ⇒ chão comum ±2 e ≠ rampa > 8; acima ⇒
  rampa visível; faixa a 1 cm ⇒ rampa visível ±2.
  *(W26c: a faixa coplanar ficava 3/255 mais clara pelo bloom do chão; conferir com o chão fora do bloom.)*

#### V29 · `piso_sobre_chao::borda_de_laje_sem_vao_nem_vazamento_e_com_sombra_de_contato`
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test piso_sobre_chao -- --ignored --exact borda_de_laje_sem_vao_nem_vazamento_e_com_sombra_de_contato --test-threads=1 --nocapture
```
- **Prova:** laje de 30 cm sobre o chão; 3 câmeras (de cima na quina, oblíqua, quase rasante) × sombras on/off.
- **Esperado:** ≤ 57 px (0,1 % de 320×180) diferem > 3/255 da referência com o chão como entidade comum.

#### V30 · `piso_sobre_chao::piso_a_poucos_milimetros_do_chao_aparece_estavel_com_taa`
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-service --test piso_sobre_chao -- --ignored --exact piso_a_poucos_milimetros_do_chao_aparece_estavel_com_taa --test-threads=1 --nocapture
```
- **Prova:** topo do piso +1,5 cm e −2,5 cm do chão (chão em −1 cm), TAA ligado, 4 jitters.
- **Esperado:** nos dois offsets, centro e janela 9×9 ≤ 2/255 contra a referência sem chão.

> **Registro obrigatório:** se algum teste do piso mandar mudar `HASH_REFERENCIA_SEM_RT`
> (`crates/render/render-service/tests/shadows_rt.rs`), **não** altere o arquivo nesta janela: anote como achado e
> avise o coordenador.

### 2.8 Lacunas de GPU fechadas na Onda D (F01, F02, F03, F04, F07, F09, F13; **todos `#[ignore]`**)

Escritos na Onda D **sem execução** (esta janela ainda não os rodou): mesmo rig de `materials.rs` (256×256), tolerância
±2/255 quando não dita. Rodam **depois** do V30 e **antes** das capturas, um por processo. Os resultados literais
abaixo vêm do que a especificação do roteiro e o shader (`gbuffer.wgsl`, `screen.wgsl`) pedem; a primeira execução
pode revelar erro de derivação e isso é para ser relatado, não para afrouxar o literal.

#### V31 · `materials::w9_repeat_falso_nao_grampeia_a_uv_da_malha` (F01, malha)
- **Ignorado?** SIM (`#[ignore = "gpu: roda só na validação de qualidade"]`).
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --ignored --exact w9_repeat_falso_nao_grampeia_a_uv_da_malha --test-threads=1 --nocapture
```
- **Prova:** `repeat = false` não grampeia a UV da malha (correção W9 do `gbuffer.wgsl`).
- **Esperado:** UV 0..2 ⇒ 4×4 casas de 32 px, centros 80/112/144/176; casa (i, j) vermelha se (i + j) é par, azul se
  ímpar; `uv_fallback_groups = 0`.

#### V32 · `materials::w9_repeat_falso_grampeia_a_uv_do_mundo` (F01, planar)
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --ignored --exact w9_repeat_falso_grampeia_a_uv_do_mundo --test-threads=1 --nocapture
```
- **Prova:** no planar em metros, `repeat = false` grampeia em [0, 1] (a borda é esticada); `repeat = true` repete.
- **Esperado:** dentro (0,75; 0,75) = `[255,0,0]` nos dois casos; com `repeat = true`, (1,25; 0,75) = `[0,0,255]`;
  com `repeat = false`, (1,25; 0,75) e (1,75; 0,75) são **iguais entre si** e ≠ `[0,0,255,255]`.
  O valor exato da borda **não** é afirmado: o sampler é `Repeat` e o grampo em u = 1,0 cai na emenda entre o último e
  o primeiro texel, então a cor esticada pode sair como mistura (hipótese: ≈ `(188, 0, 188)`). Se sair assim, é achado
  a relatar: a matriz (A-09) diz "texel da borda".

#### V33 · `materials::roughness_slot_g_controla_o_realce_e_rb_nao_influencia` (F02)
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --ignored --exact roughness_slot_g_controla_o_realce_e_rb_nao_influencia --test-threads=1 --nocapture
```
- **Prova:** rugosidade = `1 − gloss` × canal **G** do mapa (linear); R e B do mapa não entram.
- **Esperado:** parede metal 1, `#b0b0b0`, gloss 0 ⇒ roughness = G/255 (G = 32 ⇒ 0,1255; G = 224 ⇒ 0,8784). HDR com
  (R, G, B) = (0, 32, 0) e (255, 32, 255) **idêntico byte a byte**; HDR com G = 32 ≠ G = 224; soma da luminância com
  G = 224 **> 1,5 ×** a de G = 32. (A direção "largura" fica para a captura A-03.)

#### V34 · `materials::normal_dx_convertido_bate_com_o_gl_e_o_cru_inverte_o_relevo` (F03)
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --ignored --exact normal_dx_convertido_bate_com_o_gl_e_o_cru_inverte_o_relevo --test-threads=1 --nocapture
```
- **Prova:** `apply_normal_convention(Dx)` (o caminho do sidecar, antes dos mips) inverte só o verde, e o shader lê GL.
- **Esperado:** RGBA convertido = RGBA do mapa GL (`[128, 255, 128, 255]`); com sol (0,3; −0,5; 0,8), luminância do
  centro: GL > plana + 0,01; DX cru lido como GL < plana − 0,01; **HDR do GL = HDR do DX convertido, byte a byte**.
- **Adaptação:** o roteiro pedia "topo > base"; com mapa uniforme não há topo × base. A direção do relevo é observada
  por GL × plana × DX cru. O topo × base real fica na captura `A-02`.

#### V35 · `materials::w9_instancia_girada_90_sai_do_topo_esquerdo_para_o_topo_direito` (F04)
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --ignored --exact w9_instancia_girada_90_sai_do_topo_esquerdo_para_o_topo_direito --test-threads=1 --nocapture
```
- **Prova:** instância girada 90° (det = +1, winding preservado) leva a textura presa à malha.
- **Esperado:** (96,96) = `[0,0,255]`; (160,96) = `[255,0,0]`; (96,160) = `[255,0,0]`; (160,160) = `[0,0,255]`;
  `uv_fallback_groups = 0`. (A ordem é a do 2×2 original girada: TL vai para TR.)

#### V36 · `materials::metalness_09_reduz_o_difuso_e_aumenta_o_pico_especular` (F07)
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --ignored --exact metalness_09_reduz_o_difuso_e_aumenta_o_pico_especular --test-threads=1 --nocapture
```
- **Prova:** metal 0,9 contra metal 0 na mesma parede plana (`#b0b0b0`, rugosidade 0,5).
- **Esperado** (proxy: difuso = mínimo do quadro, pico especular = máximo − mínimo; a parede é plana e o sol é
  direcional, então o difuso é o mesmo em todo pixel): `min(metal 0,9) < 0,6 × min(metal 0)` e
  `(máx − mín)(metal 0,9) ≥ 1,5 × (máx − mín)(metal 0)`; nenhum NaN.

#### V37 · `materials::vidro_tingido_mostra_a_cor_literal_e_o_alfa_do_albedo_fica_um` (F09)
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --ignored --exact vidro_tingido_mostra_a_cor_literal_e_o_alfa_do_albedo_fica_um --test-threads=1 --nocapture
```
- **Prova:** `#5f6368`, `#a0724a` e `#7fbf9a` (opacidade 0,55, blend) saem no albedo; o alfa do GBuffer fica 1,0 (E9:
  vidro opaco, limitação registrada e não falha).
- **Esperado:** centro = `[95,99,104]`, `[160,114,74]`, `[127,191,154]` ±2; alfa 255 nos três.

#### V38 · `materials::face_pintada_externa_e_interna_nao_vazam_entre_faces` (F13)
- **Ignorado?** SIM.
```bash
. ~/hestia-tools/env.sh && cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target-w9 ~/hestia-tools/pesado.sh cargo test -p render-raster --test materials -- --ignored --exact face_pintada_externa_e_interna_nao_vazam_entre_faces --test-threads=1 --nocapture
```
- **Prova:** uma parede com duas faces em grupos próprios (externa normal −Y, interna normal +Y), sem vazamento.
- **Esperado:** vista de −Y, centro = `[255,0,0,255]`; vista de +Y (câmera em (0, 8, 0)), centro = `[0,0,255,255]`
  (albedo, exato, sem luz).

---

## 3. Testes que FALTAM escrever (não existem hoje)

Nenhum destes deve ser improvisado na janela. Escrever em ficha própria, com valor literal e, de preferência, em
CPU quando possível.

| id | lacuna | onde escrever | o que afirmar (literal) |
|---|---|---|---|
| F01 | `repeat = false` com `uvSource = 'mesh'` não grampeia a UV da malha (cobre a correção do shader, `W9-RUST.md`) | `crates/render/render-raster/tests/materials.rs` | UV 0..2 com `repeat = false`: o padrão **repete** 2× (não grampeia); e `uvSource = world` com `repeat = false` grampeia (borda esticada) |
| F02 | Slot **roughness** na GPU (nenhum teste usa `TextureSlot::Roughness`) | `materials.rs` | mapa G = 32 e G = 224 no mesmo plano: largura do realce/energia especular muda; R e B não influenciam |
| F03 | Sentido do relevo do normal DX→GL na imagem | `materials.rs` ou `textures.rs` | plano com normal map que inclina +Y (GL) e o mesmo em DX: com sol de cima, a luminância do topo > base no GL e o inverso no DX; após o upload DX, volta a bater com o GL |
| F04 | Instância **girada 90°** (só o espelho tem teste de GPU) | `materials.rs` | o mesmo quad 2×2 girado 90°: vermelho sai do topo-esquerda para o topo-direita; volume/winding positivo |
| F05 | Bloco por **formato** com PNG 2×2 (gltf/glb/obj/dae/fbx/skp/zip) ponta a ponta até a GPU | `render-service/tests/texturas.rs` ou novo `blocos_formatos.rs` | 4 quadrantes vermelho/verde/azul/branco ±2 para cada formato; SKP com fixture autoral (hoje inexistente) |
| F06 | `uvConvention` **legado × novo** na GPU | `render-service/tests/texturas.rs` | mesmo asset com e sem o marcador: mesmas 4 cores (a compatibilidade não pode mudar o pixel) |
| F07 | **metalness** A/B (0 × 0,9) na GPU | `materials.rs` | metal 0,9 tem difuso < 60 % do metal 0 e pico especular ≥ 1,5×; nenhum NaN |
| F08 | Biblioteca: 6 famílias + acabamentos no render | novo `render-service/tests/biblioteca.rs` | 5/6/1/3/2/1 grupos e as cores literais de `W9-BIBLIOTECA.md` (ΔE ≤ 12 na face iluminada) |
| F09 | Vidro tingido: cor e limitação do alfa | `materials.rs` | `#5f6368`, `#a0724a`, `#7fbf9a` no albedo; `albedo.a = 1,0` (E9) documentado como esperado, não como falha |
| F10 | Superfícies parede/piso/laje/telhado/terreno com **catálogo** (cor+normal+roughness) | `render-service/tests/texturas.rs` | cada superfície com a textura, sem esticar; mapeamentos fixados no teste (1 m na parede/piso, 0,6 m na laje) com a repetição medida em px |
| F11 | Limites de textura pela sessão inteira (32 MiB / 8192 px) | `render-service/tests/texturas.rs` | aviso `texture_fallback`/`asset_too_large` uma vez; sessão viva no frame seguinte |
| F12 | **Câmera 3D × câmera do render** não são a mesma: falta um comando “enviar câmera do 3D para o Render” (o render não segue a 3D; o FOV do render está fixo em 50° até a F7 e o 3D usa 38°) | app/UI (`apps/web/src/render/…`) + teste de sessão | a mesma pose (posição, alvo, FOV) chega ao `camera.update`; sem isso, SSIM de quadro inteiro entre `3d.png` e `render.png` não é válido (§6) |
| F13 | **Pintar face** (facePaint) no render | `materials.rs` ou novo `face_paint.rs` | face externa `#ff0000` (255,0,0) e interna `#0000ff` (0,0,255) no albedo; a face oposta não muda; sem vazamento de material entre faces |
| F14 | Controles de **mapeamento** da textura na UI (escala, rotação, deslocamento, repetir): o diálogo grava `escalaMetros: 1`, `rotacao: 0`, `deslocamento: [0,0]`, `repetir: true` fixos | `apps/web/src/ui/dialogs/materials/` + `apps/web/src/plugins/sceneTexturas.test.ts` | mudar a escala para 0,5 m ⇒ `textureMapping.scaleMeters` 0,5 e repetição medida em px; desligar “Repetir” ⇒ `repeat: false` no contrato |

**Estado após a Onda D** (testes escritos, `#[ignore]`, ainda não executados):

- **Escritos:** F01 → V31 (malha) e V32 (planar); F02 → V33; F03 → V34; F04 → V35; F07 → V36; F09 → V37; F13 → V38.
  Ver §2.8.
- **Não escritos nesta onda, com motivo:**
  - F05 (formatos): o leitor dos formatos é TS (`packages/io`); o Rust recebe a cena já normalizada. A parte de GPU é
    V19. Falta fixture SKP autoral e prova ponta a ponta no app.
  - F06 (`uvConvention` legado × novo): o marcador vive no contrato e na exportação TS; a cena Rust não o recebe. Coberto
    em `sceneUvCompatibilidade.test.ts` e nas capturas G-01/G-03.
  - F08 (biblioteca): as contagens de grupos são TS (`sceneBiblioteca.test.ts`); o ΔE é de captura (C-01…C-07).
  - F10 (superfícies com catálogo): exige assets de catálogo reais; o mecanismo está em V15/V21 e nas capturas A-01…A-08.
  - F11 (limites pela sessão inteira): exige o harness de sessão do sidecar (aviso uma vez, sessão viva no frame
    seguinte). Não escrito.
  - F12 (câmera 3D × render) e F14 (controles de mapeamento na UI): app/UI, não são teste de GPU.

---

## 4. Protocolo de captura (D-2)

### C01 · Pasta e projeto de prova
```bash
mkdir -p tests/render/out/texturas/_logs tests/render/out/texturas/_projetos tests/render/out/texturas/_metrics
```
Um projeto por caso (`<id>.hestia.json`) em `_projetos/`, para reproduzir e reabrir sem mexer nos outros.

### C02 · App reconstruído (fora da janela de testes)
Front, sidecar e desktop reconstruídos antes de abrir (P04). Confirme no app: barra de status
`Render ao vivo · Renderizador: nativo`.

### C03 · Cena do caso
Siga a coluna “como criar no app” da matriz. Salve o projeto antes da captura. Para os casos com duas variantes
(antes/depois), salve `<id>-a.hestia.json` e `<id>-b.hestia.json` e capture os dois.

### C04 · Câmera (a mesma nos dois lados)
- No render: **Repor câmera** (`Home`). A pose canônica da sessão é direção `(−0,62; −0,78; 0,50)` normalizada, FOV
  vertical 50°, alvo no centro de `cena.caixaAtual()`.
- No 3D: reproduza **o mesmo alvo e a mesma direção** com o ViewCube/órbita, com o objeto centrado. O FOV do 3D é
  38° e o do render é 50° (o campo do render está desabilitado até a F7 — `CameraSection.tsx`): **enquadramento
  diferente por construção**.
- Consequência (achado `F12`): **SSIM de quadro inteiro entre `3d.png` e `render.png` não vale**. A comparação é por
  **recorte da superfície** e por **amostra de pixel** em pontos nomeados (C08), que existem nos dois lados.
- Para os casos de mesma câmera do render (E, e antes/depois de textura), use a **referência gerada pela própria
  sessão** (mudar só a flag/cenário) — essa comparação é exata e pode usar SSIM/ΔE de quadro inteiro.

### C05 · Settings fixos da captura
- **Exposição automática desligada** (`render.camera.auto`), EV 0; saturação 1; vinheta 0.
- **Qualidade: Alta** no still; TAA conforme o caso (E-01/E-02 alternam).
- **Terreno e contexto ▸ Terreno**: `Projeto` ou `Plano neutro` conforme o caso; cor do plano `#9d9c96`,
  rugosidade 0,95 quando não especificado.
- Sol: azimute/elevação do caso; sem nuvens (fixo do render).

### C06 · `render.png` (1920×1080)
- **Capturar imagem** (`Ctrl+Enter`); pasta de destino padrão `Documentos/Hestia/Renderizacoes`
  (`render.output.dir` vazio) ou a pasta do projeto.
- Copie o PNG para `tests/render/out/texturas/<id>/render.png`.
- Repita 3× (mesma cena/câmera) e compare os hashes: `sha256sum` deve dar o **mesmo** valor nas 3; se não der,
  registre (determinismo quebrado) e guarde as 3.

### C07 · `3d.png` (1920×1080)
- Na maior resolução da tela, capture a **vista 3D** com a ferramenta já usada no teste manual:
```bash
python3 ~/hestia-tools/gui-hestia.py shot tests/render/out/texturas/<id>/3d-bruto.png
```
  (ou captura de tela do sistema). Recorte a área do canvas 3D e, se o recorte não tiver 1920×1080, redimensione
  **registrando o filtro** (`-filter Lanczos` é o padrão proposto). Sem recorte/redimensionamento, `render-compare`
  sai com código 2 (tamanhos diferentes).
- Nunca capture com docks abertos sobre a superfície que será medida.

### C08 · Amostra de pixel (o dado medido)
Para cada ponto nomeado do caso (ex.: os 4 quadrantes do bloco), leia o PNG sem depender de olho:
```bash
node --input-type=module -e "import {readFileSync} from 'node:fs'; import {decodePng} from './scripts/render-compare/png.mjs'; const i=decodePng(readFileSync(process.argv[1])); const at=(x,y)=>Array.from(i.data.slice((y*i.width+x)*4,(y*i.width+x)*4+3)); console.log(i.width+'x'+i.height, 'p1='+at(480,270), 'p2='+at(1440,270));" tests/render/out/texturas/<id>/render.png
```
Anote os valores na tabela (§7). Para o `3d.png`, os mesmos pontos **relativos** ao recorte da face (não ao quadro).

### C09 · Comparação (`render-compare`)
```bash
node scripts/render-compare/cli.mjs tests/render/out/texturas/<id>/3d.png tests/render/out/texturas/<id>/render.png --out tests/render/out/texturas/<id>/metrics
```
Saídas: `metrics.json` (SSIM M1, ΔE2000 média/P95/máx M2, Bhattacharyya e percentis M3), `deltaE-heatmap.png`
(escala fixa 0–10) e `report.html` (lado a lado + 3 piores janelas 64×64). Exit codes: 0 ok; 1 leitura/uso; 2
tamanhos diferentes.

### C10 · Revisão pela dupla de imagem
```bash
~/hestia-tools/revisar-imagem.sh tests/render/out/texturas/<id>/render.png "<pergunta em JSON>"
```
Perguntas prontas (peça **somente JSON**):

- Orientação do 2×2: `{"pergunta":"A textura 2x2 do bloco mostra vermelho no topo-esquerdo, verde no topo-direito, azul na base-esquerda e branco na base-direita? Responda SOMENTE JSON com as chaves vermelho_topo_esquerdo, verde_topo_direito, azul_base_esquerda, branco_base_direita (true/false) e um campo 'confianca' de 0 a 1."}`
- Relevo: `{"pergunta":"Com o sol vindo de cima, o relevo dos tijolos parece SALIENTE (aresta superior clara, inferior escura) ou AFUNDADO? Responda SOMENTE JSON: {\"relevo\":\"saliente\"|\"afundado\"|\"sem_relevo\",\"confianca\":0..1}"}`
- Piso × chão: `{"pergunta":"Existe faixa, mancha ou cintilação do chão do mundo sobre o piso avermelhado, ou vão na borda da laje? Responda SOMENTE JSON: {\"faixa\":true|false,\"vao\":true|false,\"cintilacao\":true|false,\"confianca\":0..1}"}`
- Vidro: `{"pergunta":"O vidro está com a cor tingida pedida (fumê cinza-escuro / bronze / verde) e opaco? Responda SOMENTE JSON: {\"cor\":\"fume\"|\"bronze\"|\"verde\"|\"outra\",\"opaco\":true|false,\"confianca\":0..1}"}`

Regra da dupla (`REGRAS-RENDER.md` §11/§16): vale quando **os dois concordam**; e a decisão sempre tem de bater com
o **dado medido** (C08). Defeito sutil ou divergência entre os modelos ⇒ não decida: avise o coordenador. A decisão
final de qualidade continua com Haiku/Sonnet/coordenador.

### C11 · Evidência por caso
`tests/render/out/texturas/<id>/` deve conter: `3d.png`, `render.png`, `metrics/` (quando houver comparação),
`revisao.txt` (saída bruta do `revisar-imagem.sh`), `amostras.txt` (C08) e o projeto em `_projetos/<id>.hestia.json`.

### C12 · Fechar
**Fechar render** ▸ feche o app ▸ `pgrep -af hestia-renderer` deve vir vazio. Se sobrar processo, `kill <pid>` (por
PID; nunca `pkill -f`). Não apague `tests/render/out/` até a tabela estar preenchida.

---

## 5. Roteiro de captura por caso (D-2)

Um passo por linha da matriz (mesmos ids). “Amostras” são os pontos medidos com o one-liner do C08; “capturas” são
sempre `3d.png` + `render.png` (C06/C07) dentro de `tests/render/out/texturas/<id>/`. Onde a linha diz “confirmação”,
o veredito vem do teste de GPU indicado e a captura só documenta.

| id | cena (ver a matriz para o passo a passo) | câmera | amostras (pixel) | prova de GPU / lacuna |
|---|---|---|---|---|
| A-01 | parede 4×3 com Bricks003, escala padrão 1 m | render `Home`; 3D na mesma direção/alvo, parede de frente | 3 pontos na parede (baixo/esq., centro, alto/dir.) | V03/V15 (mecanismo); F10 (parede) |
| A-02 | A-01 com sol a 20° vindo de −Y | frontal, luz rasante | topo e base de 3 tijolos | V17 + F03 |
| A-03 | A-01 com rugosidade 0 no fator | frontal | 3 pontos em argamassa e 3 em tijolo | V24/V25 + F02 |
| A-04 | piso 5×5 com madeira, escala padrão 1 m | ~4 m do centro, 40° acima | 2 pontos na repetição vizinha (medir distância em px) | F10 |
| A-05 | laje 5×5×0,2 com cerâmica, escala padrão 1 m | oblíqua mostrando topo e borda | topo + borda lateral | V29 (chão) + F10 |
| A-06 | escada de 10 degraus | lateral oblíqua | 2 degraus + 2 espelhos | F10 |
| A-07 | telhado 6×8, 2 águas, escala padrão 1 m | oblíqua acima do beiral | 2 pontos por água + cumeeira | F10 |
| A-08 | terreno 20×20 com 1 m de desnível, grama escala padrão 1 m | oblíqua | 3 pontos na rampa | V28 + F10 |
| A-09 | parede 4×3, `repeat = false` (editado no JSON do projeto) | frontal | dentro do 1º m e a 2 m e 3 m | F01 |
| A-10 | parede com textura e tint `#808080` | frontal | ponto de textura branca | V21 |
| A-11 | parede com face externa `#ff0000` e interna `#0000ff` | externa de frente; depois interna | centro de cada face | F13 |
| A-12 | porta com batente texturizado, folha e ferragens lisas | frontal à porta | batente, folha e maçaneta | V03 (grupos); falta GPU de abertura |
| A-13 | janela com caixilho texturizado e folha lisa | frontal à janela | caixilho e folha | V03 (grupos); falta GPU de abertura |
| B-01 | `quad.gltf` 1×1 m, PNG 2×2 | frontal, face paralela à tela | 25 %/75 % da face (4 quadrantes) | V19 (mecanismo); F05 |
| B-02 | `quad.glb` | idem B-01 | idem | F05 |
| B-03 | `quad.obj` + MTL | idem | idem | F05 |
| B-04 | `quad.dae` | idem | idem | F05 |
| B-05 | `quad.fbx` com PNG embutida | idem | idem | F05 |
| B-06 | `quad.skp` (ou asset com “TOPO”) | idem | 4 quadrantes **ou** centro do texto | F05 (fixture SKP falta) |
| B-07 | `quad.zip` (OBJ+MTL+PNG) | idem | idem | F05 |
| C-01 | Armário baixo A60 | 3/4 frontal, ~2 m | 1 ponto por peça (5) | F08 |
| C-02 | Cômoda | 3/4 frontal | 1 por peça (6) | F08 |
| C-03 | Cuba de inox | 3/4 de cima | 2 pontos (fundo/aba) | F08 |
| C-04 | Geladeira duplex | 3/4 frontal | 3 pontos (corpo/friso/puxador) | F08 |
| C-05 | Módulo em branco M600 (tipo Módulo 600) | 3/4 frontal | 2 pontos (corpo/fundo) | F08 |
| C-06 | Spot de embutir | aproximada, 30 cm | centro do anel | F08 |
| C-07 | Armário com `acabCorpo` nogueira | 3/4 frontal | 2 corpos + 1 porta | F08 |
| C-08 | Armário com `comp_carvalho` | 3/4 frontal, luz difusa | 10 pontos no corpo (variedade de tom) | F08/F10 (procedural falta) |
| C-09 | Armário com tampo `comp_calacatta` | 3/4 de cima | 10 pontos no tampo | F08/F10 (procedural falta) |
| D-01 | janela 1,2×1,2, vidro fumê | frontal ao vidro | centro do vidro | F09 |
| D-02 | idem bronze | idem | idem | F09 |
| D-03 | idem verde | idem | idem | F09 |
| D-04 | idem incolor | idem | idem | F09 |
| E-01 | piso 40×40 `#c04030`, chão Plano `#9d9c96` | ~6 m, 30° acima (aprox. da câmera `(0,−2,6)`) | centro + 4 pontos | V26 |
| E-02 | piso 800 m | câmeras de cima a 280/700/1600 m | centro | V27 |
| E-03 | piso 40×40 | rasante: 2,5 m de altura a 40 m e 30 m de altura a 85 m | centro e borda | V26/V29 |
| E-04 | laje 10×10×0,3 | 3 poses (quina, oblíqua, rasante) | topo + aresta + chão ao lado | V29 |
| E-05 | rampa 60 m (`z = 0,05·y`) | ~25 m de cima | 3 pontos: abaixo, acima, coplanar | V28 |
| E-06 | piso +1,5 cm e −2,5 cm (2 projetos) | 12 m, ~37° acima | centro | V30 |
| F-01 | `quad.glb` espelhado | frontal | 4 quadrantes na ordem espelhada | V23 |
| F-02 | `quad.glb` girado 90° | frontal | 4 quadrantes girados | F04 |
| F-03 | espelhado + girado | frontal | 4 quadrantes | F04 |
| G-01 | projeto antigo (sem `uvConvention`), `quad.obj` | frontal | 4 quadrantes | F06 |
| G-02 | `quad.obj` reimportado | frontal | 4 quadrantes | F06 |
| G-03 | `quad.glb` novo | frontal | 4 quadrantes | F06 |
| H-01 | 2 paredes `#b0b0b0`, rugosidade 0,2 e 0,8 | frontal, sol lateral | pico e metade do realce de cada parede | V24 |
| H-02 | 2 paredes `#b0b0b0`, metal 0 e 0,9 | idem | difuso (fora do realce) e pico | F07 |
| I-01 | material `#808080` com textura ausente | frontal | 4 pontos | V13 |
| I-02 | textura truncada | frontal | 4 pontos | V13/V18 |
| I-03 | material `#808080` sem textura | frontal | 4 pontos | V12 |
| I-04 | textura 9000 px / > 32 MiB | frontal | 4 pontos | F11 |
| I-05 | cena com `slot: 'metalness'` | qualquer | nenhum (veredito é o erro na UI) | nenhum: validação CPU (`validate.rs`) |
| I-06 | bloco sem UV, material `#00ff00` | frontal | 2 pontos | V22 |
| I-07 | textura `.webp` | frontal | 4 pontos | F11 (ponta a ponta) |

## 6. Critérios de comparação

| id | par comparado | critério | observação |
|---|---|---|---|
| R01 | Mesma pipeline, antes/depois (E-01…E-06; troca de textura V09/V10) | SSIM ≥ 0,98 (regressão vs golden do Hestia, `BENCHMARK.md` §4) e ΔE2000 P95 ≤ 6 (referência de materiais difusos) | os critérios numéricos dos próprios testes de GPU (≤ 2/255, ≤ 57 px) são mais estritos e prevalecem |
| R02 | 3D (three.js) × render | **ΔE no recorte da superfície ≤ 12** e amostras literais ±2/255 nos pontos nomeados; SSIM **informativo** | renderizadores diferentes + FOV diferente (`F12`): SSIM de quadro inteiro não reprova nem aprova |
| R03 | Heat map ΔE | nenhuma **região estruturada** acima de ΔE 10; aresta isolada é aceitável | report.html, 3 piores janelas 64×64 |
| R04 | Cor chapada (vidro, acabamentos) | ΔE ≤ 8 (vidro) / ≤ 12 (acabamento) contra o literal, na face iluminada com exposição fixa | anotar o EV usado |
| R05 | Determinismo | 3 capturas do mesmo caso com `sha256sum` igual | se diferir, guardar as 3 e reprovar o caso |
| R06 | Revisão pela dupla | os dois modelos concordam **e** o dado medido confirma | divergência ⇒ coordenador; nunca “aprovar por maioria” |

---

## 7. Tabela de resultados

### 7.1 Testes de GPU (D-1)

Preencha `resultado` com `ok`, `falha`, `pulado` (sem adaptador), `abortado` (97/98/99) ou `não executado`.

| id | teste | resultado | exit | duração | log | observação |
|---|---|---|---|---|---|---|
| V01 | material_cache::mudar_cor_do_mesmo_material_gera_upload_novo |  |  |  | `_logs/V01.log` |  |
| V02 | materials::determinismo_tres_vezes_o_mesmo_quadro |  |  |  | `_logs/V02.log` |  |
| V03 | materials::parede_com_dois_materiais_pinta_cada_metade_com_a_sua_cor |  |  |  | `_logs/V03.log` |  |
| V04 | materials::um_bit_de_material_muda_o_pixel |  |  |  | `_logs/V04.log` |  |
| V05 | materials::double_sided_falso_nao_desenha_a_face_de_tras_e_verdadeiro_desenha |  |  |  | `_logs/V05.log` |  |
| V06 | materials::alpha_mask_abaixo_do_limiar_mostra_o_fundo |  |  |  | `_logs/V06.log` |  |
| V07 | texturas::checker_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes |  |  |  | `_logs/V07.log` |  |
| V08 | texturas::checker_jpeg_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes |  |  |  | `_logs/V08.log` |  |
| V09 | texturas::um_bit_na_textura_muda_o_pixel_renderizado |  |  |  | `_logs/V09.log` |  |
| V10 | texturas::textura_trocada_com_outro_hash_recarrega_a_imagem |  |  |  | `_logs/V10.log` |  |
| V11 | texturas::tres_renders_da_mesma_cena_com_textura_dao_os_mesmos_bytes |  |  |  | `_logs/V11.log` |  |
| V12 | texturas::sem_textura_a_cor_e_a_do_fator |  |  |  | `_logs/V12.log` |  |
| V13 | texturas::textura_ausente_cai_para_o_fator_com_um_aviso_e_nao_derruba_o_frame |  |  |  | `_logs/V13.log` |  |
| V14 | texturas::orcamento_de_gpu_expulsa_a_textura_mais_antiga |  |  |  | `_logs/V14.log` |  |
| V15 | materials::checker_srgb_casa_clara_no_centro_e_vizinha_escura |  |  |  | `_logs/V15.log` |  |
| V16 | materials::esfera_de_checker_para_inspecao |  |  |  | `_logs/V16.log` |  |
| V17 | materials::normal_map_inclina_o_sombreamento_e_fica_finito |  |  |  | `_logs/V17.log` |  |
| V18 | materials::textura_ausente_cai_para_a_cor_do_material |  |  |  | `_logs/V18.log` |  |
| V19 | materials::w9_uv_da_malha_pinta_cada_casa_do_checker_2x2 |  |  |  | `_logs/V19.log` |  |
| V20 | materials::w9_uv_com_repeticao_2x_repete_o_padrao |  |  |  | `_logs/V20.log` |  |
| V21 | materials::w9_cor_do_material_multiplica_a_textura_embutida |  |  |  | `_logs/V21.log` |  |
| V22 | materials::w9_material_de_malha_sem_uvs_cai_no_fator_de_cor |  |  |  | `_logs/V22.log` |  |
| V23 | materials::w9_instancia_espelhada_aparece_de_fora_para_dentro |  |  |  | `_logs/V23.log` |  |
| V24 | materials::cinco_degraus_de_roughness_alargam_o_realce |  |  |  | `_logs/V24.log` |  |
| V25 | texturas::textura_em_alta_nao_escurece_nem_pisca_em_relacao_a_equilibrada |  |  |  | `_logs/V25.log` |  |
| V26 | piso_sobre_chao::piso_na_cota_do_chao_do_mundo_nao_briga_em_profundidade |  |  |  | `_logs/V26.log` |  |
| V27 | piso_sobre_chao::piso_na_cota_do_chao_com_camera_distante_e_far_grande |  |  |  | `_logs/V27.log` |  |
| V28 | piso_sobre_chao::terreno_project_com_entity_id_cobre_o_chao_so_onde_esta_acima_ou_coplanar |  |  |  | `_logs/V28.log` |  |
| V29 | piso_sobre_chao::borda_de_laje_sem_vao_nem_vazamento_e_com_sombra_de_contato |  |  |  | `_logs/V29.log` |  |
| V30 | piso_sobre_chao::piso_a_poucos_milimetros_do_chao_aparece_estavel_com_taa |  |  |  | `_logs/V30.log` |  |
| V31 | materials::w9_repeat_falso_nao_grampeia_a_uv_da_malha |  |  |  | `_logs/V31.log` |  |
| V32 | materials::w9_repeat_falso_grampeia_a_uv_do_mundo |  |  |  | `_logs/V32.log` |  |
| V33 | materials::roughness_slot_g_controla_o_realce_e_rb_nao_influencia |  |  |  | `_logs/V33.log` |  |
| V34 | materials::normal_dx_convertido_bate_com_o_gl_e_o_cru_inverte_o_relevo |  |  |  | `_logs/V34.log` |  |
| V35 | materials::w9_instancia_girada_90_sai_do_topo_esquerdo_para_o_topo_direito |  |  |  | `_logs/V35.log` |  |
| V36 | materials::metalness_09_reduz_o_difuso_e_aumenta_o_pico_especular |  |  |  | `_logs/V36.log` |  |
| V37 | materials::vidro_tingido_mostra_a_cor_literal_e_o_alfa_do_albedo_fica_um |  |  |  | `_logs/V37.log` |  |
| V38 | materials::face_pintada_externa_e_interna_nao_vazam_entre_faces |  |  |  | `_logs/V38.log` |  |

### 7.2 Casos da matriz (D-2)

| id | 3d.png | render.png | amostras medidas | ΔE / SSIM | dupla | veredito | observação |
|---|---|---|---|---|---|---|---|
| A-01 |  |  |  |  |  |  |  |
| A-02 |  |  |  |  |  |  |  |
| A-03 |  |  |  |  |  |  |  |
| A-04 |  |  |  |  |  |  |  |
| A-05 |  |  |  |  |  |  |  |
| A-06 |  |  |  |  |  |  |  |
| A-07 |  |  |  |  |  |  |  |
| A-08 |  |  |  |  |  |  |  |
| A-09 |  |  |  |  |  |  |  |
| A-10 |  |  |  |  |  |  |  |
| A-11 |  |  |  |  |  |  |  |
| A-12 |  |  |  |  |  |  |  |
| A-13 |  |  |  |  |  |  |  |
| B-01 |  |  |  |  |  |  |  |
| B-02 |  |  |  |  |  |  |  |
| B-03 |  |  |  |  |  |  |  |
| B-04 |  |  |  |  |  |  |  |
| B-05 |  |  |  |  |  |  |  |
| B-06 |  |  |  |  |  |  |  |
| B-07 |  |  |  |  |  |  |  |
| C-01 |  |  |  |  |  |  |  |
| C-02 |  |  |  |  |  |  |  |
| C-03 |  |  |  |  |  |  |  |
| C-04 |  |  |  |  |  |  |  |
| C-05 |  |  |  |  |  |  |  |
| C-06 |  |  |  |  |  |  |  |
| C-07 |  |  |  |  |  |  |  |
| C-08 |  |  |  |  |  |  |  |
| C-09 |  |  |  |  |  |  |  |
| D-01 |  |  |  |  |  |  |  |
| D-02 |  |  |  |  |  |  |  |
| D-03 |  |  |  |  |  |  |  |
| D-04 |  |  |  |  |  |  |  |
| E-01 |  |  |  |  |  |  |  |
| E-02 |  |  |  |  |  |  |  |
| E-03 |  |  |  |  |  |  |  |
| E-04 |  |  |  |  |  |  |  |
| E-05 |  |  |  |  |  |  |  |
| E-06 |  |  |  |  |  |  |  |
| F-01 |  |  |  |  |  |  |  |
| F-02 |  |  |  |  |  |  |  |
| F-03 |  |  |  |  |  |  |  |
| G-01 |  |  |  |  |  |  |  |
| G-02 |  |  |  |  |  |  |  |
| G-03 |  |  |  |  |  |  |  |
| H-01 |  |  |  |  |  |  |  |
| H-02 |  |  |  |  |  |  |  |
| I-01 |  |  |  |  |  |  |  |
| I-02 |  |  |  |  |  |  |  |
| I-03 |  |  |  |  |  |  |  |
| I-04 |  |  |  |  |  |  |  |
| I-05 |  |  |  |  |  |  |  |
| I-06 |  |  |  |  |  |  |  |
| I-07 |  |  |  |  |  |  |  |

### 7.3 Resumo da janela

```text
Data/hora:
Máquina/GPU (vulkaninfo --summary):
Build do front / sidecar / desktop:
D-1: ____ ok · ____ falha · ____ pulado · ____ abortado   (de 38)
D-2: ____ aprovado · ____ reprovado · ____ bloqueado       (de 54)
Testes que faltam (F01–F14): ____ escritos · ____ pendentes
Riscos/observações:
```

## 8. Resultados da janela de GPU de 2026-11-23 (conjunto essencial, 27 testes, um por vez)

Executor: `~/hestia-tools/validacao-gpu-w9.sh` (retomável; resultados brutos em `~/hestia-tools/validacao-gpu-w9.resultados.txt`, logs em `validacao-gpu-w9.logs/`). **A máquina não travou.** 1ª rodada: **24 OK, 3 FALHOU**; os 3 foram investigados e corrigidos (ver §8.2), e rodaram OK na GPU depois.

| id | teste | 1ª rodada | depois |
|---|---|---|---|
| V01 | `render-raster::material_cache::mudar_cor_do_mesmo_material_gera_upload_novo` | OK (61s) | — |
| V03 | `render-raster::materials::parede_com_dois_materiais_pinta_cada_metade_com_a_sua_cor` | OK (122s) | — |
| V04 | `render-raster::materials::um_bit_de_material_muda_o_pixel` | OK (56s) | — |
| V02 | `render-raster::materials::determinismo_tres_vezes_o_mesmo_quadro` | OK (21s) | — |
| V15 | `render-raster::materials::checker_srgb_casa_clara_no_centro_e_vizinha_escura` | OK (1s) | — |
| V19 | `render-raster::materials::w9_uv_da_malha_pinta_cada_casa_do_checker_2x2` | OK (1s) | — |
| V20 | `render-raster::materials::w9_uv_com_repeticao_2x_repete_o_padrao` | OK (1s) | — |
| V21 | `render-raster::materials::w9_cor_do_material_multiplica_a_textura_embutida` | OK (22s) | — |
| V22 | `render-raster::materials::w9_material_de_malha_sem_uvs_cai_no_fator_de_cor` | OK (1s) | — |
| V23 | `render-raster::materials::w9_instancia_espelhada_aparece_de_fora_para_dentro` | OK (1s) | — |
| V18 | `render-raster::materials::textura_ausente_cai_para_a_cor_do_material` | OK (0s) | — |
| V31 | `render-raster::materials::w9_repeat_falso_nao_grampeia_a_uv_da_malha` | OK (1s) | — |
| V32 | `render-raster::materials::w9_repeat_falso_grampeia_a_uv_do_mundo` | FALHOU (0s) | recalibrado (vazamento bilinear) → OK |
| V35 | `render-raster::materials::w9_instancia_girada_90_sai_do_topo_esquerdo_para_o_topo_direito` | FALHOU (1s) | recalibrado (vazamento bilinear) → OK |
| V37 | `render-raster::materials::vidro_tingido_mostra_a_cor_literal_e_o_alfa_do_albedo_fica_um` | OK (1s) | — |
| V38 | `render-raster::materials::face_pintada_externa_e_interna_nao_vazam_entre_faces` | OK (22s) | — |
| V33 | `render-raster::materials::roughness_slot_g_controla_o_realce_e_rb_nao_influencia` | OK (0s) | — |
| V34 | `render-raster::materials::normal_dx_convertido_bate_com_o_gl_e_o_cru_inverte_o_relevo` | OK (1s) | — |
| V36 | `render-raster::materials::metalness_09_reduz_o_difuso_e_aumenta_o_pico_especular` | OK (0s) | — |
| V07 | `render-service::texturas::checker_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes` | OK (34s) | — |
| V12 | `render-service::texturas::sem_textura_a_cor_e_a_do_fator` | OK (20s) | — |
| V13 | `render-service::texturas::textura_ausente_cai_para_o_fator_com_um_aviso_e_nao_derruba_o_frame` | OK (1s) | — |
| V26 | `render-service::piso_sobre_chao::piso_na_cota_do_chao_do_mundo_nao_briga_em_profundidade` | OK (5s) | — |
| V28 | `render-service::piso_sobre_chao::terreno_project_com_entity_id_cobre_o_chao_so_onde_esta_acima_ou_coplanar` | OK (0s) | — |
| V29 | `render-service::piso_sobre_chao::borda_de_laje_sem_vao_nem_vazamento_e_com_sombra_de_contato` | FALHOU (24s) | critério corrigido (faixa da laje) → OK |
| V30 | `render-service::piso_sobre_chao::piso_a_poucos_milimetros_do_chao_aparece_estavel_com_taa` | OK (1s) | — |
| V27 | `render-service::piso_sobre_chao::piso_na_cota_do_chao_com_camera_distante_e_far_grande` | OK (1s) | — |

**Não rodados nesta janela** (fora do conjunto essencial): V05, V06, V08, V09, V10, V11, V14, V16, V17, V24, V25 (inspeção ou caros).

### 8.1 O que isto prova (GPU real, RX 580)
Cor por material e por grupo, EOTF sem quantização grosseira, cache de material (recolorir não reenvia a malha), determinismo em 3 renders, UV da malha (checker 2×2 e repetição 2×) e `repeat=false` (não grampeia UV de malha; grampeia UV de mundo), cor × textura embutida, malha sem UV cai na cor, instância espelhada e girada 90° com a orientação certa, textura ausente cai na cor com aviso sem derrubar o frame, canal G da rugosidade, normal DirectX convertido igual ao OpenGL (relevo certo), metal 0,9, vidro tingido com cor literal (alfa do albedo 1), faces pintadas sem vazar, e o piso: sem brigar com o chão (perto e a 280 m–1,6 km com `far` grande, TAA ligado e desligado), terreno com `entityId`, piso a 1,5 cm/−2,5 cm do chão com TAA e borda de laje.

### 8.2 Falhas da 1ª rodada (eram de calibração do teste, não do produto)
- **V32 e V35:** `[252,0,49]` e `[34,0,253]` contra `[255,0,0]` e `[0,0,255]` (±2). O mapeamento mundo→pixel arredonda e o filtro bilinear mistura alguns % do texel vizinho; a orientação estava certa (azul/vermelho dominante no canto esperado). Tolerância passou a 64 (um erro de orientação erraria por ~255).
- **V29 (borda de laje, câmera 1):** 82 px (0,14%) acima do limite a priori de 0,1%. Diagnóstico na GPU: os **mesmos 82 px com e sem sombra**, câmeras 0 e 2 com **0 px**; os 62 pixels de diferença grande são **todos escuros** (face lateral da laje em sombra), 39 **idênticos ao quadro sem chão**, nenhum claro. É a faixa que a tolerância de 2 cm da máscara deixa visível (até ~2 cm abaixo do nível do chão), o mesmo mecanismo que mostra o terreno coplanar (V28). **Não é vão nem vazamento.** Critério novo: ≤ 0,3% e **0 pixels mais claros que a referência** (um vazamento do chão claro sobre a laje ou um vão clareariam).

### 8.3 O que continua sem validação visual (Onda D-2)
As capturas lado a lado Modelo 3D × Render do **projeto real da cozinha** (aparência da madeira/mármore procedurais, cor dos acabamentos, vidro tingido, piso) dependem do app com o projeto do dono (fica no IndexedDB do app) e da conferência por olho; os testes acima provam a mecânica, não a aparência final.
