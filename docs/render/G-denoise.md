# G-denoise — Denoiser Espaço-Temporal Estilo SVGF

Relatório técnico da frente **G-denoise** na branch `render/g-denoise` (empilhada sobre `render/g-upscale`).

## 1. Arquitetura Implementada

1. **SVGF Espaço-Temporal para Sombras Suaves e GI (`crates/render/render-post`)**:
   - `crates/render/render-post/src/svgf.rs` (`SvgfPass`) + `crates/render/render-post/src/shaders/svgf.wgsl`:
     - Executa logo após a composição de iluminação direta, ambiente/AO e DDGI (`targets.hdr`), antes de `ssr`, `fog`, `alpha-pass` e `taa` (sem alterar os 18 nós de `PASS_ORDER`).
     - **Desmodulação/remodulação segura de albedo** (`eff_albedo`): preserva detalhes finos de textura, superfícies metálicas e emissores sem borrar microtextura.
     - **Reprojeção temporal (`cs_svgf_temporal`)**: valida histórico por profundidade linear relativa (`≤ 8 %`), cosseno da normal (`≥ 0,90`) e diferença de albedo (`≤ 0,18`), acumulando momentos de 1ª e 2ª ordem (`m1`, `m2`, variância `σ² = max(m2 − m1², 0)`) com teto de `12` quadros para reação rápida sem fantasma em órbita.
     - **À-trous em 3 níveis (`cs_svgf_atrous_1`, `_2`, `_4`)**: filtro bilateral guiado por normal (`pow(..., 32)`), profundidade linear, albedo e variância temporal (`σ_l`), remodulando ao final para devolver a iluminação filtrada em `targets.hdr`.
   - **Convergência para captura**: em estágios progressivos de repouso (`1..3`) a força decai suavemente com o índice Halton (`svgf_strength_for_frame`), e desliga por completo (`0.0`) no estágio final de repouso (`RefinoCaptura`) e na captura still para preservar paridade exata.
   - Espelho em CPU e 5 testes unitários em `crates/render/render-post/src/svgf_cpu.rs`.

2. **SSR em Rugosidade Média (`crates/render/render-raster/src/ssr.rs`, `shaders/ssr.wgsl`)**:
   - Adicionadas 3 passadas à-trous (`cs_ssr_atrous_1`, `cs_ssr_atrous_2`, `cs_ssr_atrous_4`) sobre o resultado resolvido do SSR para superfícies em rugosidade média (`0,06..0,40`), mantendo espelhos (`r < 0,06`) e modo `full_res` (estágio 4 e captura) sem blur espacial e sem realimentar o histórico temporal com borrão acumulado.

## 2. Validação e Benchmarks (RX 580, 67 % → 1280×720 em órbita contínua)

Executado com `examples/denoise_bench.rs` a meio caminho de órbita (`45` quadros após `24` de aquecimento):

| Cena | Modo | Mediana (ms) | p95 (ms) | Ruído Laplaciano | Redução de ruído | Delta GPU (ms) |
|---|---|---:|---:|---:|---:|---:|
| `v3-cena1` (dia) | Antes (`denoise OFF`) | 15.77 | 17.37 | 0.797 | — | — |
| `v3-cena1` (dia) | **Depois (`SVGF + SSR 3-níveis`)** | **15.54** | **16.72** | **0.734** | **-7.9 %** | **-0.23 ms** |
| `v3-cena2` (noite) | Antes (`denoise OFF`) | 20.40 | 35.59 | 0.775 | — | — |
| `v3-cena2` (noite) | **Depois (`SVGF + SSR 3-níveis`)** | **22.34** | **25.30** | **0.743** | **-4.1 %** | **+1.94 ms** |

Testes: `70` (`render-core`), `136` (`render-post`), `309` (`render-raster`), `252` (`render-service`), `check-render-contracts --strict` aprovado (`8/8 ok`). Imagens em órbita e em repouso salvas em `~/hestia-tools/gemini/g-denoise/{antes,depois}/`.
