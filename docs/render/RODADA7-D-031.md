# Rodada 7-D — Relatório Técnico e Visual

**Ramo:** `feat/g-rodada7-031`  
**Saídas:** `/home/dennylson/hestia-tools/render-rodada7-031/D/` (pastas `A/`, `B/` e `C/` preservadas intactas).

## 1. Causas Raiz e Correções Aplicadas (Itens 1–8)

1. **Curva de brilho do Clipe 1 (`q151..q420`)**:
   - **Causas:** (a) dupla compensação de `pre_exp_stops` em `video.rs` (`locked_ev = prev_ev + (cur_pre - prev_pre)`), que escurecia o crepúsculo e estourava o amanhecer; (b) `day_ev_bias` desligado durante o nascer/pôr do sol (`q420` ultrapassava o meio-dia); (c) `night_ev_cap` só entrando tarde demais (`18:50h..19:00h` abria `ev` até `-3.35`); (d) hiato entre `twi_fade` e `night_gate` no crepúsculo.
   - **Correções:** removida a soma/subtração redundante de `pre_exp_stops` em `video.rs`; `day_ev_bias = -0.70 * day_k.max(sunset_k)` e `target_cap = 1.65` suave a partir de `6°` de elevação solar em `frame_graph.rs`; `twi_keep` / `twi_fade` alinhados à rampa noturna (`-1°` a `-12°`) e `night_gate = smoothstep(-0.02, -0.16, sun.z)` em `sky_gpu.wgsl`.
   - **Testes adicionados:** `crepusculo_e_noite_monotonicos_sem_vale_escuro` e `noite_sem_duplo_boost_nas_luminarias_e_ceu_independe_de_luzes`.

2. **Céu noturno azul vivo demais**:
   - Removido o `sky_moon_boost` de `35×` condicional a `has_lamps` (`sky_display_pre_exp = pre_exp_scale`).
   - Recalibrado `airglow_vis`, `sky_grad_col`, `blue_vis` e `star_field` em `sky_gpu.wgsl` para azul-ardósia noturno calmo e escuro com estrelas pontuais (`rgb ≈ (9, 16, 25)` no céu aberto da sonda).

3. **Muro da varanda estourando em branco com degraus**:
   - **Causa:** duplo reforço nas luzes artificiais (`pre_exp_scale ≈ 923×` no upload + `LIGHT_NIGHT_BOOST = 120×` no shader = `110.760×`).
   - **Correção:** `LIGHT_NIGHT_BOOST` reduzido para `24.0` e `light_night_boost = (raw_dusk_scale / pre_exp_scale.max(1.0) - 1.0).max(0.0)` em `frame_graph.rs` (zero duplo reforço à noite), além de `innerConeDeg: 28°` nos refletores da varanda em `generate-passeio-r7.mjs`.
   - **Resultado:** pico no muro caiu de `245/255` (estourado com arcos duros) para `119/255` com degradê suave e contínuo.

4. **Copas acima do alcance das lâmpadas em preto sem volume**:
   - Elevado o piso de `airglow_z/h` em `frame_graph.rs` (`[1.05e-4, 1.15e-4, 1.26e-4]` / `[1.20e-4, 1.32e-4, 1.45e-4]`, mantendo razão `b/r < 1.25` para não azular paredes claras) e o `airglow_col` para `neutral_ibl` em `sky_gpu.wgsl`.
   - **Resultado:** copas fora do alcance subiram de `7.0/255` (C) para `14.6–26.5/255` (D), escuras/azuladas e com volume legível.

5. **Acender lâmpada mudava o céu**:
   - `sky_display_pre_exp` e `light_sky.zenith/horizon` agora são estritamente independentes de `has_lamps`.
   - Adicionadas as opções `--fixed-phys-ev` e `--lod-scale` em `vento_bench.rs` e desativado `night_look` automático no benchmark comparativo para travar exatamente a mesma exposição física entre `com_luzes` e `sem_luzes`.

6. **Chão preto à noite, "mar" no horizonte e faixa laranja/verde no crepúsculo**:
   - `TER-GRAMA` ampliado de `±52 m` para `±240 m` em `generate-passeio-r7.mjs`.
   - Removido o `airglow_band` brilhante no horizonte de `sky_gpu.wgsl` e suavizados `sunset_warmth_impl` e a faixa de horizonte (`hor_soft`).
   - `screen.wgsl` usa `sky_horizon.w = frame_sky.daylight` para atenuar a névoa aérea quando o sol está abaixo do horizonte (eliminando a faixa clara ao fundo quando a Lua está alta).

7. **Flores do ipê-amarelo virando estrelas gigantes perto de `q300`**:
   - Em `geradorArvore.ts`, `flowerScale` reduzido de `1.85..5.1` para `1.05..1.80` (aresta máxima de triângulo `< 0.25 m` nos 3 níveis, validada em `vegetacao.test.ts`).
   - Parada `t = 9.7` do Clipe 1 ajustada para `[-0.2, -1.5, 2.35]`, fora da copa do ipê.

8. **Árvores mudando de forma entre níveis de detalhe (LOD0/LOD1/LOD2)**:
   - `geradorArvore.ts`, `geradorOutros.ts` e `gerador.ts`: esqueleto e contagens estruturais fixados nos 3 níveis com semente única `skelRng = mulberry32(hashSeed(sp.id, variacao, 0))` e sorteio local independente por nó (`nodeRng`), sem deslocar galhos/frondes/caules.
   - `material.rs`, `instanced.rs` e `frame_graph.rs`: adicionado `veg_lod_dist_scale` (`1.0` na prévia, `2.5` em captura/vídeo), `veg_near_tri_budget = u32::MAX` em captura/vídeo e teste unitário `lod_escala_video_e_orcamento_ilimitado_evitam_troca_proxima`.
   - `vegetacao.test.ts`: teste automático de consistência de esqueleto e volume da copa entre LOD0, LOD1 e LOD2 para **todas** as espécies do catálogo.
   - Custo em 1080p (20 quadros do Clipe 1, média *steady*): `--lod-scale 1.0` = `1355.2 ms/quadro` vs `--lod-scale 2.5` = `1345.5 ms/quadro` (**sem custo adicional**, diferença `-0.7%` dentro do ruído).

## 2. Comparativo Noturno (C × D, mesma exposição física em D)

| Caso | Céu (L / RGB) | Copa esq. (L) | Muro (L / máx) | Chão/Passeio (L) |
| --- | ---: | ---: | ---: | ---: |
| C (Antes) COM luzes | `67.4` (`50, 68, 112`) | `7.0` | `36.4` (`245`) | `217.9` |
| C (Antes) SEM luzes | `8.5` (`2, 8, 31`) | `3.1` | `12.1` (`195`) | `1.7` |
| D (Depois) COM luzes | `7.5` (`4, 8, 13`) | `14.6` | `12.3` (`119`) | `97.9` |
| D (Depois) SEM luzes | `12.2` (`7, 13, 21`) | `14.8` | `14.0` (`146`) | `35.6` |

*Observação honesta sobre a caixa `ceu` em D:* na sonda isolada sem nuvens deslocadas (`q011` ON vs OFF), a diferença foi `dL = 0.3/255` (`4.8` vs `4.5`). No comparativo final `q280` do vídeo completo, a caixa `ceu` mediu `7.5` vs `12.2` porque o quadro `280` isolado (`--only-frame`) não acumulou os `279` quadros prévios de advecção das nuvens, então uma nuvem escura caiu parcialmente sobre a janela medida; visualmente, o céu aberto entre as nuvens é idêntico nos dois quadros (`D/noite_antes_depois.png`).

## 3. Métricas dos Três Clipes (1920×1080, 30 fps)

- **Clipe 1 (`450` quadros, dia → noite → amanhecer):**
  - `min = 8.92`, `max = 131.21`, `max|dlum| = 4.92`, saltos `|dlum| > 8`: **`0`**.
  - `q001 = 124.80`, meio-dia médio `120.33`, `q150 = 66.95`, `q180 = 27.65`, `q210 = 14.70`, `q240 = 21.94`, `q270 = 27.38`, `q280 = 23.10`, `q300 = 22.53`, `q330 = 14.20`, `q360 = 24.29`, `q390 = 47.98`, `q420 = 104.10`, `q450 = 121.40`.
  - Maior subida vizinha no trecho pôr → noite: `2.73`; maior queda vizinha no amanhecer: `2.38`.
- **Clipe 2 (`450` quadros, 12 meses):**
  - `min = 127.08`, `max = 133.96`, **`max|dlum| = 0.53`** (sem piscar, sombras sazonais visíveis girando ao longo do ano).
- **Clipe 3 (`180` quadros, vento `25 km/h`, rajada `0.35`, câmera parada):**
  - `min = 129.08`, `max = 129.35`, **`max|dlum| = 0.20`**.
  - Movimento por região (`max_mae` / `% px com |dL| > 18` vs `q001`, referência muro estático `3.34` / `4.90%`):
    - Ipê perto (`< 12 m`): `13.12` / `18.17%` (centroide `1.65 px`)
    - Palmeira perto (`< 12 m`): `11.79` / `16.26%` (centroide `2.38 px`)
    - Clúsia esq. perto (`< 12 m`): `10.30` / `16.95%` (centroide `0.90 px`)
    - Clúsia dir. perto (`< 12 m`): `9.95` / `14.61%` (centroide `0.47 px`)
    - Oiti longe (`20–40 m`): `11.78` / `17.43%` (centroide `0.81 px`)
    - Gramado perto: `9.28` / `16.17%`
  - Correlação assinada na borda esquerda entre as duas clúsias: **`-0.781`** (claramente defasadas).

## 4. O que ainda não ficou bom (avaliação honesta)

1. **Dois pequenos mergulhos na borda do crepúsculo do Clipe 1 (`c4_curvas_clipe1.png`)**: embora o vídeo não apague nem acenda bruscamente (`max|dlum| = 4.92`), a luminância média ainda cai para `8.92` perto de `q233` (`19:45h`) antes de estabilizar em `22–28` na noite, e cai para `12.1` perto de `q335` (`04:45h`) antes de subir no amanhecer. Isso ainda impede monotonicidade matemática estrita (`noite < crepúsculo` deu falso pelo mínimo de `11.61` no crepúsculo tardio).
2. **Nuvens noturnas muito escuras**: mesmo elevando `airglow_c` das nuvens em `atmosphere_link.rs`, as nuvens ainda aparecem como silhuetas quase pretas sobre o céu azul-ardósia noturno (e deslocam-se entre a execução completa e o quadro isolado `q280`).
3. **Copa do ipê-amarelo levemente mais aberta**: reduzir `flowerScale` eliminou totalmente as estrelas gigantes e preservou a identidade entre LODs, mas expôs um pouco mais os galhos escuros no interior da copa em comparação à versão anterior superdimensionada.
4. **Serrilhado fino na borda inferior/superior da sombra da varanda**: em `D/clipe1_noite_com_luzes.png`, há uma faixa escura estreita junto ao piso no centro do muro e um contorno discretamente serrilhado logo abaixo do beiral (artefato de resolução/bias da sombra indireta sob o beiral).
5. **Faixa alaranjada residual no horizonte durante o nascer do sol (`q420`)**: suavizou bastante em relação a `C`, mas ainda é visível uma estreita banda quente atrás das árvores perto de `05:30h`.
6. **Pico breve de `130.16` no final do amanhecer (`q440`)**: ligeiramente acima da média de meio-dia (`120.33`), causado pela câmera se afastando para incluir mais céu claro antes do encerramento em `q450 = 121.40`.

## 5. Verificações Executadas

- `vitest run packages/render/src/vegetacao/`: aprovado (`4` arquivos, `17/17` testes).
- `cargo test -p render-core -p render-atmosphere -p render-raster -p render-service --lib`: aprovado (`render-service`: `425 passed; 0 failed; 2 ignored`).
- Testes de GPU sequenciais (`--ignored --test-threads=1`): `clouds_gpu` (`1/1`, `4.89s`) e `nuvens_captura_refinada` (`1/1`, `34.85s`) aprovados.
- Verificação de tipos (`typecheck`): aprovada após ampliar o limite de memória do processo.
