# G-profissional — Junção Teto/Parede na Prévia e Fireflies na Borda da Janela

Branch empilhada sobre `render/g-correcoes` para corrigir os dois defeitos visuais identificados no benchmark `integra-final-cena1` (v0.2.7).

## e) Faixa branca fina na junção teto/parede exclusiva da prévia

- **Causa raiz**:
  - No preset `preview: "balanced"`, o CSM opera a `1024²` sem RT de sombra (`rt_shadow_samples = 0`, ~20,65 mm/texel na cascata 0 do `integra-final-cena1`), enquanto a captura opera em `4096²` (~5,16 mm/texel) + RT híbrido (`min(RT, CSM)`).
  - Em `cascade_visibility` (`crates/render/render-raster/src/shaders/screen.wgsl`), a busca de bloqueadores do PCSS testava apenas taps distribuídos numa espiral de Vogel (sem provar o texel central `offset = 0`, `plane_gap = 0`) e somava o `shadow_plane_gap` **isotrópico** (`distance_texels · texel · tan θ`) também na direção voltada para o bloqueador. Em paredes verticais rasantes (`tan θ ≈ 1,52`), `bias_m + normal_offset + gap` chegava a `~17,4 cm`, deixando o topo da parede imediatamente abaixo do telhado (~9,6–15,0 cm ao longo do raio solar) testar iluminado (`1.0`) e formar a faixa branca pura vista só na prévia. Além disso, o CAS HDR (`sharpen.wgsl`) nas duas bordas dessa faixa produzia overshoot preto (`0,0,0`).
- **Correções**:
  - `crates/render/render-raster/src/shaders/screen.wgsl` (`cascade_visibility`):
    - Testa sempre o texel central (`q_center`) com `plane_gap = 0` (`d_center > d_r`) antes dos taps da espiral, e ajusta o critério de umbra fechada para `blocker_hits == blocker_steps + 1u`.
    - Deriva a inclinação direcional do receptor nos eixos ortográficos da cascata (`slope_xy` a partir de `data.view_proj`) e limita o deslocamento do plano em cada tap por `[0, shadow_plane_gap(length(offset), ...)]` em vez de aplicar o pior caso isotrópico em direção ao telhado; no filtro PCF e no caminho rápido `SHADOW_CONTACT_FAST_TEXELS`, usa `+0,5` texel bilinear sobre a inclinação direcional limitado pelo teto isotrópico.
  - `crates/render/render-raster/src/shadow_receiver_cpu.rs`:
    - Espelha exatamente o probe do texel central e a inclinação direcional (`slope_u`, `slope_v`) mantendo intactos todos os invariantes W25b/W63 (`plano_inclinado_de_0_a_85_graus_nao_tem_acne`, `painel_de_18_mm_projeta_sombra_continua_sem_faixas`).
    - Novo teste unitário `juncao_parede_telhado_em_previa_1024_nao_vaza_sol` cobrindo a junção parede vertical + cobertura a `1024²` (`0.0` sob o telhado e `1.0` na parede exposta sem acne).

## f) Pontos de ruído (fireflies e ringing) na borda da janela

- **Causa raiz**:
  - Origem dupla observada no comparativo histórico (`v5-cena1` × `mescla-cena1` / `integra-final-cena1`):
    1. No passe transparente (`alpha_ssr.wgsl` e `alpha.wgsl`), o traço `trace_glass_ssr` usava apenas `32` passos Hi-Z (insuficiente em resolução cheia 1:1 na captura), não aplicava `ssr_thickness_fade` (retorno binário `0/1`), calculava `hit_dist = za - w0` em vez da distância real do raio e caía no IBL de céu aberto sem modulação por `frame.lighting.y` nem teto de radiância — criando saltos binários de 1 pixel entre o interior (~0,3 HDR) e o céu (~15+ HDR). Em `alpha.wgsl`, `d_ggx` ainda usava `nh²·(α²−1)+1` sem proteção em `roughness` baixo nem clamp especular (`HDR_F16_MAX = 65504`).
    2. O passe pós-TAA `sharpen` (W76 CAS em HDR linear, `crates/render/render-post/src/shaders/sharpen.wgsl`) operava por canal sem guarda de alcance HDR: ao lado de pixels de céu/vidro brilhantes, o peso negativo por canal derrubava a luminância do caixilho abaixo de `0` (clampado para pontos pretos `10,8,5`) e invertia razões RGB (pontos amarelo-marrons).
- **Correções**:
  - **Guarda HDR e anti-ringing no CAS** (`render-post/src/params.rs`, `shaders/sharpen.wgsl`, `sharpen_cpu.rs`, `tests/shader_validate.rs`):
    - Novas constantes declaradas: `SHARPEN_HDR_EDGE_RATIO_START = 4.0`, `SHARPEN_HDR_EDGE_RATIO_END = 12.0`, `SHARPEN_UNDERSHOOT_FLOOR = 0.65`, `SHARPEN_OVERSHOOT_CEIL = 1.35`.
    - `sharpen_pixel` agora usa um peso único por pixel (mínimo entre os canais para evitar desvio cromático), reduz suavemente o peso a zero em bordas de alto alcance HDR (`max_c / min_c` de `4×` a `12×`) e limita o resultado em `[0.65·centro, 1.35·centro]`.
    - Novos testes unitários em `sharpen_cpu.rs`: `borda_hdr_janela_nao_gera_halo_preto_nem_desvio_cromatico` e `firefly_isolado_nao_e_amplificado_pelo_cas`.
  - **Estabilidade do SSR no vidro e teto especular** (`render-raster/src/params.rs`, `shaders/alpha_ssr.wgsl`, `shaders/alpha.wgsl`, `alpha_cpu.rs`, `tests/ssr_naga.rs`, `tests/alpha_naga.rs`):
    - Novas constantes declaradas: `SSR_GLASS_MAX_STEPS = 64` (antes `32`), `GLASS_SPECULAR_MAX_RADIANCE = 32.0`, `GLASS_INTERIOR_IBL_FLOOR = 0.35`.
    - `alpha_ssr.wgsl`: adiciona `ssr_thickness_fade`, `sanitize_hdr`, distância real `u_mid * ray_len`, modulação do `ibl_env` pela visibilidade de céu (`mix(0.35, 1.0, frame.lighting.y)`) e saneamento NaN/Inf/teto em `ssr_rgb` e saída.
    - `alpha.wgsl`: adota `d_ggx` estável (`nh²·α² + (1−nh²)`), saneamento `sanitize_hdr(..., 32.0)` nos lóbulos especulares de sol/luzes e modulação `sky_scale` no IBL do fallback sem SSR.
    - `alpha_cpu.rs`: adiciona espelhos puros `glass_d_ggx_stable`, `clamp_glass_specular`, `glass_ibl_sky_scale` e teste `ggx_estavel_e_guarda_anti_firefly_do_vidro`; constantes verificadas contra WGSL em `ssr_naga.rs` e `alpha_naga.rs`.

## Estado da validação (aguardando liberação da máquina)

- Durante a escrita deste branch a máquina esteve ocupada com a integração em paralelo; nenhuma compilação (`cargo`), validação WGSL (`naga`), `typecheck` ou renderização em GPU foi executada ainda.
- **Pendente ao liberar a máquina ("máquina livre")**:
  1. `cargo fmt --all --check`
  2. `cargo clippy -p render-post -p render-raster -p render-service --all-targets -- -D warnings`
  3. `cargo test -p render-post -p render-raster --lib --tests` (inclui `shader_validate`, `alpha_naga`, `ssr_naga`, `shadow_receiver_cpu`, `alpha_cpu`, `sharpen_cpu`)
  4. `node scripts/check-render-contracts.mjs --strict`
  5. Re-renderização GPU em `integra-final-cena1` (prévia + captura) comparando a junção parede/telhado na prévia e a borda da janela nas duas imagens antes/depois.
