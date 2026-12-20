# Cache de nuvens entre capturas

Auditoria da chave, da decisão de cache atual e do tempo de vida do cache direcional das nuvens
(`CloudsGpu` dentro de `AtmosphereLink`, em `crates/render/render-atmosphere` e
`crates/render/render-service`). O cache é independente da resolução da captura e do quadro
inteiro: guarda o mapa direcional octaédrico (radiância/transmitância para ambiente e reflexos) e o
mapa 2D da sombra de nuvem no chão.

## O que o cache considera

| Campo / entrada | Onde entra | Muda a chave? | Muda a decisão de cache atual? | Observação |
|---|---|---|---|---|
| Hora do dia (`atmosphere.timeOfDay`) | `project_seconds` → `evolution` dos parâmetros; direção/cor do Sol | Sim | Sim | Segundos desde 00:00 também evoluem a forma das nuvens. |
| Data (`atmosphere.date`) | Posição solar, clima automático quando ligado, evolução | Sim | Sim | A data ancora o dia e o relógio solar. |
| Fuso, latitude, longitude, norte verdadeiro | Posição solar/lunar e iluminação das nuvens | Sim | Sim | Entram pelo resultado físico (direção e irradiâncias), não como texto. |
| Intensidade do Sol (`sun.intensity`) e da Lua (`moonIntensity`) | `CloudLighting` (sol direto, lua à noite, eclipse) | Sim | Sim | `moonSize`, `sunSize` e `starBrightness` não alteram a iluminação das nuvens. |
| Cobertura, variedade, cirros (`clouds.density`, `variety`, `cirrus`) | `CloudsParams` efetivos | Sim | Sim | Com `clouds.auto = true` valem os valores efetivos do clima (hora/data/latitude). |
| Base, espessura, deslocamento horizontal (`baseHeight`, `thickness`, `offsetX/Z`) | `CloudsParams` | Sim | Sim | Offset fixo do clima somado ao vento. |
| Vento (`wind.strength`, `wind.direction`) e tempo simulado | Deslocamento em metros e em domínios (`offset`, `wind_offset`) | Sim | Sim | Em `timeOfDay = 0` o deslocamento é nulo e a chave é a mesma, pois o resultado é o mesmo. |
| Qualidade/preset | Passos de marcha (`steps.cloud`, `steps.cloud_light`) | Sim, quando os passos mudam | Sim | A captura usa os passos máximos; presets de captura que compartilham os mesmos passos e mapas geram o mesmo cache. O preset de prévia usa os passos do preset. |
| Modo em camadas e altocúmulos (`clouds.style = layered`, `altocumulus`) | `CloudsParams.layers` | Sim | Sim | Desligado, os campos de camadas não entram. |
| Haze, realce do céu, preset informativo, `contrails`, `sunSize`, `starBrightness`, `moonSize` | Fora da geometria/iluminação das nuvens | Não | Não | `contrails` não é desenhado; haze/realce/preset só afetam composição de céu. `skyIntensity` escala a composição/IBL, não a textura do cache. |
| Câmera — posição | Centro do mapa de sombra encaixado em célula de 256 m (`shadow_center`) | Só ao cruzar a célula | Só ao cruzar a célula | Mexer a câmera dentro da mesma célula mantém a chave e o cache. |
| Câmera — orientação/frustum | Máscara de blocos visíveis (marcha reduzida nos blocos fora do quadro; margem de 1 bloco e 30 % do quadro) | Não | Não | O mapa direcional é do mundo e o céu visível da captura usa as nuvens por pixel; a orientação não muda a chave. A máscara só acelera a geração fria dos blocos ocultos. |
| Centro do mapa de sombra | `shadow_center` (grade de 256 m) | Sim | Sim | O mapa cobre ±2 km em torno da câmera; mudar de célula reassa. |
| Instantâneo da prévia (`project_seconds`, `time_seconds`, `wind_m`) | `resolve_cloud_clock` no still | Sim, se o instante exibido mudar | Sim | Só vale quando o `project_seconds` do instantâneo está a até 1 s do projeto; caso contrário o relógio/vento do projeto é usado. |
| Mapas necessários (`radiance`, `shadow`) | `CaptureCloudWork` / `CloudCacheFeatures` | Sim (marcador no hash quando um mapa é pulado) | Sim | Pular um mapa não muda a imagem; gerações de mapas diferentes não se confundem. |
| Semente do ruído das nuvens | Constantes fixas de geração procedural | Não | Não | Não existe semente de nuvem editável no projeto; todas as execuções usam as mesmas constantes. |
| Resolução da captura, formatos, semente da amostragem de pixels, tipo de saída | — | Não | Não | Fora da assinatura da chave: `StillRequest.seed`, `width/height`, `formats` e o tipo de saída não regeneram nuvens. |
| Expansão/tonemap/exposição/grade/denoise | Pós-processamento | Não | Não | Não alteram os mapas de nuvens. |

A decisão "cache atual" exige, além da chave igual: número de passadas pedido
(`CLOUD_CACHE_ACCUM_SAMPLES = 4`), mesmos mapas (`radiance`/`shadow`) e nenhuma geração em
andamento (`job_active = false`). `ready()` sozinho só diz que não há geração em curso; por isso o
preparo da captura usa `still_cloud_cache_current`/`cache_is_current` para não servir nuvens de
outra hora, densidade, vento ou qualidade.

## Funções puras e testes

- `render_atmosphere::clouds_cache::cache_key` / `cache_key_with_features` / `cache_is_current`:
  chave e decisão sem GPU (testes unitários no próprio módulo).
- `render_service::atmosphere_link::still_cloud_cache_key`: chave de uma captura a partir de
  settings, plano da atmosfera, iluminação, posição da câmera, instantâneos e mapas necessários.
- `render_service::atmosphere_link::capture_cloud_work`: decide quais mapas a captura usa.
- Testes puros em `atmosphere_link.rs` cobrem estabilidade, sensibilidade a cada campo relevante,
  campos irrelevantes que não mudam a chave, câmera na mesma célula de sombra e mapas pulados.

## Sobrevivência entre capturas

- `GpuStillRenderer` reaproveita o próprio grafo (`self.graph`) quando a captura seguinte não
  recebeu handoff nem grafo pré-aquecido; antes ele criava um `FrameGraph` novo a cada
  `prepare_capture` e descartava o cache de nuvens/DDGI. Ao terminar, `take_graph` devolve o
  grafo quente à sessão/prévia, que o empresta de volta na próxima captura.
- Com a mesma chave, o próximo `prepare_capture_clouds` retorna cedo sem dispatch e a etapa
  `nuvens` do perfil registra ~0 ms (além da chamada já quente do Pass 0).
- Teste de GPU ignorado: `tests/captura_nuvens_reuso.rs` captura duas vezes com o mesmo renderer,
  confere `nuvens` da 2ª < 5 % da 1ª e o mesmo hash da imagem.

## Redução do custo da geração fria

- Blocos visíveis com margem: já existente; blocos fora do quadro usam marcha reduzida apenas
  para ambiente/reflexos, o resto da captura usa as nuvens por pixel.
- `CaptureCloudWork` pula mapas cujo resultado não entra na captura: radiância em `Draft` sem
  traçado de caminhos (IBL/reflexos desligados) e sombra quando `shadows.cloudShadow = false`;
  com o mapa 360 iluminando (`useAsLighting`), o preparo inteiro do cache é pulado. Nenhum texel
  do outro mapa muda.
- O preparo continua dividido em 16 blocos de nuvem e 4 de sombra por passo, 4 passadas de
  acumulação para o mapa direcional e 1 passada para a sombra, preservando bit a bit o resultado
  da mesma semente.
