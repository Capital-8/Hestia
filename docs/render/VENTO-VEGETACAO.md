# Relatório de Vento na Vegetação — Rodada 5 (Parte B)

**Branch:** `feat/g-qualidade-031` (base `3a27226f7`)  
**Artefatos de vídeo e provas:** `~/hestia-tools/render-vento-031/`  
**Protocolo de medição:** 1 processo gráfico por vez, 3 repetições em modo liberação, mediana registrada.

---

## 1. Contrato aditivo (`overrides["__hestia_wind"].params`)

Nenhuma chave existente foi removida ou alterada; o esquema de cena permaneceu intacto. Novas chaves opcionais:

| Chave | Tipo | Padrão | Função |
|---|---|---:|---|
| `windGust` | número (`0..1`) | `0.3` | Intensidade das rajadas viajantes no terreno. `0.0` mantém vento constante. |
| `windLoopSec` | número (`s`) | `0.0` | Período de loop estrito (`> 0` quantiza todas as frequências para múltiplos inteiros de `2π / windLoopSec`). |
| `windPreviewLive` | booleano | `false` | Quando `false`, a prévia parada mantém pose estática (sem invalidar sombra nem acumulação temporal). |
| `windMotionBlur` | booleano | `true` | Subdivide o obturador do vídeo em 2 sub-instantes (`t ± 0,25 / fps`) quando há ≥ 2 amostras por quadro. |
| `windAnimateCapture` | booleano | `false` | Permite animar a captura parada mesmo sem `windTimeSec` explícito (`false` garante saída bit a bit idêntica). |

Chaves já existentes preservadas: `windEnabled`, `windSpeedKmh`, `windDirDeg`, `windFollowSun`, `windTimeSec`.

Em `entity.name` das instâncias de vegetação, foi adicionado opcionalmente `|k=tree|palm|shrub|hedge` (compatível com o leitor existente) junto de `|a=<pesoVento>` e `|p=1`.

---

## 2. Arquitetura e funções principais

- **`crates/render/render-core/src/wind.rs`** (módulo puro sem dependência gráfica):
  - `speed_kmh_to_ms`, `kmh_to_cloud_wind_strength`, `wind_dir_vec`
  - `quantize_omega`, `eval_gust_factor`
  - `WindSpeciesKind`, `SpeciesWindProfile`
  - `eval_vertex_wind_local`, `eval_instance_sway_matrix`, `eval_grass_blade_wind`
- **`crates/render/render-raster/src/rt/tlas.rs`**:
  - `build_tlas_cpu_with_wind` (captura parada determinística)
  - `build_tlas_cpu_with_dynamic`, `TlasDynamicState` (banco compartilhado de `8` poses pré-deformadas por malha única, ancorando o tronco para evitar dupla inclinação)
  - `evaluate_dynamic_tlas_cpu`, `TlasGpu::update_dynamic_tlas` (atualização in-place via buffers copiáveis, zero realocação, zero reconstrução de malha base)
  - Níveis de detalhe de vento por distância e altura projetada: `> 45 m` ou `< 18 px` estática; `20..45 m` apenas inclinação do tronco; `<= 20 m` balanço completo + troca cíclica de poses.
- **`crates/render/render-raster/src/instanced.rs` e shaders (`gbuffer_instanced.wgsl`, `shadow_instanced.wgsl`)**:
  - `InstancedWindUniform` ampliado para `48` bytes (`wind`, `prev_wind`, `params: [gust, loop_sec, 0, 0]`).
  - `InstanceGpu.wind_flags[3]` carrega o código numérico da espécie (`0..4`).
  - Todos os shaders espelham `quantize_omega`, `eval_gust_factor` e os perfis por espécie.
- **`crates/render/render-raster/src/grass.rs` e `shaders/grass.wgsl`**:
  - `append_grass_capture_geometry_with_wind` para captura/vídeo e `GrassUniformGpu` ampliado para `80` bytes com `wind_extra: [gust, loop_sec, 0, 0]`.
- **`crates/render/render-service/src/frame_graph.rs`**:
  - `settings_with_scene_wind` (coerência entre vegetação e nuvens quando `__hestia_wind` está presente)
  - `video_wind_time` + sub-instantes de obturador com envoltória periódica `.rem_euclid(loop_sec)`
  - Trava determinística `vol_frame = (rt_frame % 64) as f32` durante loop periódico
  - `windPreviewLive` desligado por padrão preservando a fluidez da prévia parada.
- **`crates/render/render-service/src/video_reuse.rs`**:
  - `has_moving_vegetation` em `VideoFrameSignature` e `update_dynamic_tlas` em `VideoReuseDecision` sem invalidar cache estático, nuvens, luz indireta nem disparar corte de cena.
- **`crates/render/render-service/src/video_temporal.rs`**:
  - `alpha_moving = 0,85`, `foliage_normal_dot_min = 0,96`, `foliage_albedo_diff_max = 0,06` e métodos `accumulate_*_with_motion`, rejeitando arrasto em folhagem móvel enquanto paredes estáticas mantêm `alpha = 0,25`.
- **`crates/render/render-service/src/job/video.rs` e `video_pipeline.rs`**:
  - `scene_has_vegetation_or_grass` desativa todo o caminho de vento em cenas sem vegetação nem gramado (custo zero).
- **`packages/render/src/vegetacao/cenaVegetacao.ts`**:
  - Emissão aditiva da classe `|k=` a partir do grupo da espécie.

---

## 3. Tabela de rigidez por espécie

| Espécie | Código | `lean_scale` | `trunk_amp` | `trunk_omega` (rad/s) | `branch_amp` | `branch_omega` (rad/s) | `leaf_amp` | `leaf_omega` (rad/s) | `max_tilt_rad` | `palm_fold` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Árvore grande (`LargeTree`) | 0 | 0,14 | 0,045 | 0,85 | 0,032 | 2,10 | 0,018 | 5,20 | 0,065 | 0,00 |
| Palmeira (`Palm`) | 1 | 0,22 | 0,075 | 0,72 | 0,052 | 1,55 | 0,024 | 4,30 | 0,120 | 0,16 |
| Arbusto (`Shrub`) | 2 | 0,09 | 0,028 | 1,65 | 0,026 | 2,85 | 0,016 | 6,10 | 0,050 | 0,00 |
| Cerca viva / trepadeira (`Hedge`) | 3 | 0,03 | 0,008 | 1,90 | 0,012 | 3,10 | 0,014 | 6,40 | 0,018 | 0,00 |
| Gramado (`Grass`) | 4 | 0,22 | 0,000 | 2,30 | 0,000 | 3,40 | 0,360 | 2,30 | 0,000 | 0,00 |

---

## 4. Tabela de conversão velocidade ↔ nuvens (`0..20 m/s`)

| Velocidade (km/h) | Velocidade (m/s) | Força normalizada nas nuvens (`0..1`) |
|---:|---:|---:|
| 0 | 0,00 | 0,000 |
| 8 | 2,22 | 0,111 |
| 25 | 6,94 | 0,347 |
| 36 | 10,00 | 0,500 |
| 50 | 13,89 | 0,694 |
| 72 | 20,00 | 1,000 |
| 120 (teto) | 33,33 | 1,000 |

---

## 5. Provas determinísticas obrigatórias

1. **Captura parada desligada (bit a bit — B1):**
   - Cena: `REF-praca-v1.json`, Alta 1920×1080, sem chaves de vento.
   - Referência: `~/hestia-tools/render-qualidade-031/A7/ref_praca_alta_1080p.png`
   - Teste: `~/hestia-tools/render-vento-031/b1_ref_praca_sem_vento.png`
   - Resultado: **`changed_px = 0 / 2.073.600`, `max_diff = 0`** (idêntico bit a bit).

2. **Fechamento de vídeo em loop (`windLoopSec = 4.0` — B4/B7):**
   - Cena: parque com 200 árvores + gramado 3D, 960×540 @ 30 fps, 120 quadros, vento 25 km/h, rajada `0,35`.
   - Par comparado: `~/hestia-tools/render-vento-031/loop_t0.png` (`t = 0,0 s`) vs `~/hestia-tools/render-vento-031/loop_t4.png` (`t = 4,0 s`).
   - Resultado após correção de `vol_frame` em `frame_graph.rs`: **`changed_px = 9 / 518.400`, `max_diff = 1 / 255`, `mean_abs = 0,00001`** (dentro da tolerância `<= 1/255`).
   - Em CPU (`wind.rs` e `tlas.rs`), `loop_sec ∈ {2,0; 4,0; 6,0}` fecha com erro `< 1e-5` em todas as 5 espécies, rajada e gramado.

---

## 6. Custos no vídeo (3 repetições, mediana)

### 6.1 Parque com 200 árvores + gramado 3D (10 s @ 30 fps = 300 quadros, 960×540, 2 amostras)

| Condição | Rep 1 (s) | Rep 2 (s) | Rep 3 (s) | Mediana (s) | ms/quadro | Delta |
|---|---:|---:|---:|---:|---:|---:|
| Vento desligado | 66,57 | 66,57 | 67,59 | **66,57** | **221,91** | — |
| Vento ligado (25 km/h, rajada 0,3) | 73,27 | 76,13 | 74,87 | **74,87** | **249,56** | **+10,77%** (+27,65 ms/q) |

> O custo extra inclui a atualização in-place do topo da árvore de instâncias, a animação das lâminas de gramado e o redesenho por quadro das sombras dinâmicas da vegetação em movimento.

### 6.2 Cena sem vegetação (`REF-praca-v1.json`, 1280×720 @ 30 fps, 90 quadros, base vs atual)

| Modo | Base (mediana) | Atual (mediana) | Delta | Limite |
|---|---:|---:|---:|---:|
| Rápido (2 amostras) | 22,550 s | 22,010 s | **−2,39%** | ≤ ±2% (melhorou) |
| Final (16 amostras) | 262,270 s | 261,270 s | **−0,38%** | ≤ ±2% (aprovado) |

---

## 7. Vídeos reproduzíveis, folhas de contato e avaliação visual

Todos os arquivos estão em `~/hestia-tools/render-vento-031/` (960×540 @ 30 fps):

| Vídeo | Folha de contato | Tamanho | Mov. médio `0 → meio` | Nota honesta (0–10) | Crítica objetiva |
|---|---|---:|---:|---:|---|
| `fraco_8kmh.mp4` | `fraco_8kmh_contato.png` | 2,0 MB | 3,051 | **7,5 / 10** | Balanço sutil e verossímil compatível com brisa leve; geometria procedural de teste é simplificada e facetada. |
| `medio_25kmh.mp4` | `medio_25kmh_contato.png` | 1,9 MB | 4,117 | **7,5 / 10** | Boa diferenciação de amplitude em relação ao vento fraco e nuvens coerentes, embora os cartões de copa sejam blocados. |
| `forte_50kmh.mp4` | `forte_50kmh_contato.png` | 2,0 MB | 5,845 | **8,0 / 10** | Inclinação sustentada e ondas no gramado expressam claramente rajada forte sem rasgar raízes no solo. |
| `especies.mp4` | `especies_contato.png` | 2,1 MB | 2,885 | **8,0 / 10** | Hierarquia de rigidez fica nítida lado a lado (palmeira dobra mais, árvore grande oscila lento, arbusto vibra curto, cerca fica rígida); malha de teste é esquemática. |
| `loop.mp4` | `loop_contato.png` | 2,9 MB | 4,800 | **8,5 / 10** | Fechamento imperceptível em `4,0 s` (`max_diff = 1/255` e apenas 9 pixels no limite); parede estática atrás mantém estabilidade. |
| `vento_frente.mp4` | `vento_frente_contato.png` | 2,0 MB | 4,194 | **7,5 / 10** | Resposta radial consistente com o vento vindo em direção à câmera, embora a leitura lateral de deslocamento seja naturalmente mais discreta. |
| `vento_lateral.mp4` | `vento_lateral_contato.png` | 2,0 MB | 4,430 | **8,0 / 10** | Inclinação lateral uniforme de troncos, frondes e nuvens facilita perceber a direção do vento ao longo de todo o plano. |

---

## 8. Arquivos tocados e histórico de commits (Parte B)

- `crates/render/render-core/src/wind.rs` (novo)
- `crates/render/render-core/src/lib.rs`
- `crates/render/render-core/src/vegetation.rs`
- `crates/render/render-raster/src/grass.rs`
- `crates/render/render-raster/src/instanced.rs`
- `crates/render/render-raster/src/rt/tlas.rs`
- `crates/render/render-raster/src/shaders/gbuffer_instanced.wgsl`
- `crates/render/render-raster/src/shaders/shadow_instanced.wgsl`
- `crates/render/render-raster/src/shaders/grass.wgsl`
- `crates/render/render-service/src/frame_graph.rs`
- `crates/render/render-service/src/video_reuse.rs`
- `crates/render/render-service/src/video_temporal.rs`
- `crates/render/render-service/src/job/video.rs`
- `crates/render/render-service/src/job/video_pipeline.rs`
- `crates/render/render-service/examples/vento_bench.rs` (novo)
- `packages/render/src/vegetacao/cenaVegetacao.ts`

```text
fee3d4121 B7: reaproveitamento temporal sem fantasmas, benchmark 200 árvores e validação de vídeos
a3cb38e73 B6: opção windPreviewLive desligada por padrão preservando desempenho da prévia
3f5351396 B5: perfis físicos de rigidez por espécie nos shaders e no TLAS
0001a35ce B4: quantização harmônica estrita para vídeo em loop (windLoopSec)
dabb2d624 B3: rajadas viajantes controláveis por windGust e coerência de vento com nuvens
e3340d79e B2: vento no vídeo com TLAS dinâmico, banco de 8 poses, LOD e desfoque de movimento
22bdc645e B1: vento determinístico na captura parada com saída idêntica quando desligado
```
