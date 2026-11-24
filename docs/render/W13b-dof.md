# W13b — DOF (profundidade de campo), módulo novo

**Data:** 2026-11-24 · **Frente:** W13b · **Crate:** `crates/render/render-post`
**Código:** `src/dof.rs` (API GPU) · `src/dof_cpu.rs` (referência em CPU) · `src/shaders/dof.wgsl`
**Testes:** `src/dof_cpu.rs` (unitários, valores literais) · `tests/dof_naga.rs` (naga) · `tests/dof_gpu.rs` (`#[ignore]`)

## 1. Objetivo e escopo

DOF do still, derivado do Enscape (`SPEC-POST-AA-LENTE §3`): CoC de lente fina (§3.2), classificação
por tiles de 16 px (§3.3), presort near/far (§3.4), gather de bokeh de **33 taps** na v1 (§3.5),
mediana 3×3 e upsample com clamp perceptual (§3.6). Focus peaking (§3.7), motion blur e TAA ficam de
fora. O módulo é **isolado**: não conhece o frame graph e nada foi ligado no grafo.

## 2. Passes (todos compute 8×8)

| # | Entrada `@group(1)` | Saída | Fórmula principal |
|---|---|---|---|
| 1 | `depth` | `coc_tiles` `Rgba32Float` | 20 amostras R2 por tile; `(maxZ, maxCoC, minZ, 1)`, `minZ = max(minZ, 5·foco)` |
| 2 | `color`, `depth`, `coc_tiles` | `downsampled` + `presort` `Rgba32Float` | 8 taps em espiral, banda `min(2,5 m; (maxZ−minZ)/2)`; `(CoC assinado, psf·wFar, psf·wNear, 1)` |
| 3 | `downsampled`, `presort` | `filtered` `Rgba32Float` | 33 taps (1+8+24), cobertura `sat(\|CoC\|·3/CoC − anel + 1)`, `near_a/(psf·33)` |
| 4 | `coc_tiles`, `filtered` | `median` `Rgba32Float` | mediana exata 3×3 (ordenação de 9) quando `CoC_tile ≥ 2 px` |
| 5 | `color`, `coc_tiles`, `median` | `color_out` `Rgba16Float` | `mix(nítido, filtrado, smoothstep(1, 2, CoC_tile))`, clamp `μ ± σ·0,85` |

CoC (pixels da resolução cheia, positivo = atrás do foco):
`força = (f²/N)·(altura_px/altura_sensor)·escala`; `CoC = força·(z − foco)/(z·(foco − f))`, com
`z` em metros e `força` em px·m. O raio é limitado a `fração_da_largura × largura`.
Presort e gather rodam em meia resolução: o passo é `CoC/2` (`DOF_HALF_RES_SCALE`).
A separação usa `w_near = smoothstep((maxZ − z)/banda)` e `w_far = 1 − w_near`; o alfa do gather é a cobertura **near**, então o primeiro plano oclui o fundo (decisão do Hestia onde a §3.5 é ambígua).

## 3. Parâmetros (`DofParams`)

`enabled`, `focus_m`, `focal_length_m`, `f_number`, `sensor_height_m`, `coc_scale`,
`max_radius_fraction` (0,02), `min_blur_px` (2,0), `clamp_sigma` (0,85), `taps` (33; 49 é v2 e fica
só no parâmetro), `kernel_angle_rad` (orientação do kernel) e `depth_ab` (`linear = −a/(raw − b)`).
Desligado (`enabled = false`, `coc_scale = 0` ou raio 0): a saída é cópia exata da entrada.

## 4. Formatos e API

- Entrada de cor: `Rgba16Float` HDR linear, `TEXTURE_BINDING`.
- Entrada de profundidade: `Depth32Float` reverse-Z bruta (`0` = céu), `TEXTURE_BINDING`.
- Saída: `Rgba16Float` com `STORAGE_BINDING` (a saída é gravada pelo `cs_upsample`).
- Internas (`coc_tiles`, `downsampled`, `presort`, `filtered`, `median`): `Rgba32Float` com
  `STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC`; o tamanho dos tiles é `ceil(w/16) × ceil(h/16)`.
- API: `DofPass::new(&device, w, h, params)` → `update(&queue, params)` → `encode(&mut encoder,
  DofInputs { color, depth }, DofOutputs { color })`. Sem frame graph e sem dependência de `FrameTargets`.

## 5. Referência em CPU e testes

`dof_cpu::process(&DofParams, &DofFrame) -> Vec<[f32; 3]>` repete as cinco etapas com a mesma ordem
de operações (mesmos truncamentos `as i32` e mesmos literais de π/PSF). Testes literais: CoC de
50 mm f/2,8 foco 5 m a 1080 px (10 m → 4,0584416 px; 100 m → 7,7110390; 2 m → 12,175325);
PSF 2/π = 0,6366198 e 1/(π·4) = 0,07957747; mediana de 9 = 0,5; tile uniforme com piso de 5 focos
([4, 0, 20, 1]); neutralidade bit a bit; energia de cor constante; determinismo em 3 hashes FNV.
O teste de GPU é ignorado no portão de CPU e compara com a referência (tolerância 2e-3). A
profundidade de entrada é a mesma do frame graph (`gbuffer.depth`, `Depth32Float`); como
`Queue::write_texture` é proibido nesse formato, o teste preenche a textura por um passe de
renderização (`readback::fill_depth_texture`, `frag_depth`), nunca por upload.

## 6. O que ficou de fora

Ligação no frame graph (texturas e ordem `dof → bloom`) é do coordenador; dilatação 3×3 dos tiles
(`DofDilate`), gather de 49 taps (v2), autofoco e focus peaking não entram nesta frente. Nuvem/céu
sem geometria fica com CoC 0 (céu nítido), decisão do Hestia a validar na janela de GPU.
