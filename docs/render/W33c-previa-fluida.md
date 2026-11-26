# W33c — prévia fluida: leitura em anel e resize sem recriar a atmosfera

**Data:** 2026-11-26 · **Frente:** Rust/WGSL da prévia · **Ficha:** W33c · **Coordenação:** roda a GPU.

## 1. Causa medida no app

Prévia 1920×1080 com média ~18 fps, caindo a 7–8 e 2–3 fps ao mover a câmera:

1. **Leitura síncrona a cada quadro.** `frame_graph::read_ldr` fazia `map_async` + `poll(wait_indefinitely)`:
   a GPU renderizava o quadro, a CPU esperava a cópia de 8,3 MB terminar, publicava e só então submetia o
   próximo. A auto-exposição também lia 16 B de forma síncrona no mesmo caminho. GPU e CPU ficavam em série.
2. **Resize destrutivo.** `FrameGraph::resize` descartava a `AtmosphereLink` inteira (tabelas do céu,
   ruído 128³/32³ e cache das nuvens por direção), o IBL e o histórico da exposição. A W33a trocava 0,5↔1,0
   a cada início/fim de interação; a atmosfera era recriada toda vez → nuvens somem/voltam, exposição pisca,
   quadros de 2–3 fps. Por isso `PREVIEW_ADAPTIVE_RESOLUTION` estava `false`.

## 2. O que mudou

### Leitura em anel (2–3 buffers, só na prévia)

- `frame_graph::ReadbackRing` é o agendador puro (testável sem GPU): submetido (`Pending`) → pronto
  (`Ready`) → publicado (`last_published`). Nunca publica fora de ordem; descarta o quadro velho quando um
  mais novo fica pronto; só espera quando **todos** os buffers estão ocupados.
- `FrameGraph::run_preview_frame` renderiza o quadro N e **enfileira** a cópia do `ldr` e das 16 B da
  auto-exposição em buffers próprios (`preview_readback`, 3 buffers). `poll_preview_readback` usa
  `Device::poll(PollType::Poll)` (não bloqueante) e devolve o quadro pronto mais novo.
- `PreviewRenderer::tick` publica o quadro N−1 no começo do tique e submete o N no fim. Latência de +1
  quadro (aceitável na prévia). O quadro publicado leva a própria geometria (no `ws` o `payloadLen`
  carrega a escala; no `shm` a geometria é fixa por sessão).
- A captura (still) continua síncrona e determinística: `run_capture_frame` usa `Readback::Sync` e o buffer
  `readback` de sempre. Nada muda no arquivo final nem na acumulação.
- O anel é alocado no maior tamanho já visto; 0,5↔1,0 na prévia não recria os buffers de leitura.

### Resize preservando o que não depende da tela

- `AtmosphereLink::resize` recria **só** o céu bruto, a névoa e a cópia do HDR. Tabelas do Bruneton,
  ruído, cache de nuvens por direção, transição/vento e relógio da prévia continuam os mesmos.
  `SkyGpu::resize` só atualiza o tamanho do uniforme; as tabelas e a irradiância 1×1 não são refeitas.
- `FrameGraph::resize` mantém a `AtmosphereLink`, `atmosphere_key`, `atmosphere_tried`, o pré-filtro do IBL
  (`ibl_key`/`ibl_sun`/`ibl_stable_frames`) e o histórico da exposição automática; só os alvos de tela
  (G-buffer, HDR/LDR, TAA, pós, GI, denoise, readback síncrono) são recriados.
- `ResourceGenerations` registra a decisão: `screen` muda no resize; `atmosphere`, `ibl` e `exposure`
  mantêm a geração.
- `PREVIEW_ADAPTIVE_RESOLUTION = true` de novo.

## 3. Como medir

Exemplo que usa a GPU (roda **só na janela de validação do coordenador**):

```text
cargo run --release -p render-service --example previa_ritmo
```

Ele simula o laço da prévia em 1920×1080: 60 quadros de aquecimento + 240 medidos com a câmera orbitando,
4 paradas alternando 0,5↔1,0, leitura em anel e serialização `ws` do quadro. Não aplica o gate de 30 Hz:
mede o teto do laço (a prévia real limita a cadência; o que importa é não travar e não piscar). Imprime:

- fps mediano, p50, p95 e pior quadro (ms);
- luminância média do céu por quadro e o maior salto entre quadros consecutivos. Com nuvens ligadas
  (densidade 0,4) o salto deve ficar ≤ 3/255; acima disso o exemplo sai com código 2.

Critério da ficha: prévia estável (sem as quedas para 7–8/2–3 fps), nuvens e exposição sem piscar na troca
de resolução. A decisão final do checkpoint visual continua com o coordenador/Haiku/Sonnet.

## 4. Testes (CPU, `--lib`)

- `frame_graph::tests::anel_de_leitura_nunca_publica_fora_de_ordem` — literais: seq 1 publicado, seq 0
  descartado; depois seq 2; `last_published` só cresce.
- `frame_graph::tests::anel_nunca_bloqueia_com_buffer_livre` — com 2 buffers, `try_acquire` só falha com
  ambos ocupados; liberar um volta a reservar sem esperar.
- `frame_graph::tests::anel_descarta_quadro_velho_quando_chega_um_mais_novo` — prontos 0 e 1 → publica 1,
  descarta 0, `dropped = 1`.
- `frame_graph::tests::resize_preserva_geracoes_independentes_e_renova_as_de_tela` — gerações literais:
  início `(screen 1, atmosphere 0, ibl 1, exposure 1)`; atmosfera criada → `1`; dois resizes → `screen 3`,
  atmosfera/IBL/exposição continuam em `1`.
- `preview_render::tests::escala_literal_da_ficha_e_meia_com_um_pixel_nunca_zera` — confirma
  `PREVIEW_ADAPTIVE_RESOLUTION = true`; os testes da W33a seguem valendo.
