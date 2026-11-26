# W36 — fim das faixas (banding) em sombras e luzes: sRGB + dither no tonemap

**Data:** 2026-11-26 · **Ficha:** W36 · **Arquivos:** `render-post/src/shaders/tonemap.wgsl`,
`render-post/src/{tonemap_cpu.rs,params.rs,encode_png.rs}`, `render-service/src/frame_graph.rs`,
`job/still.rs`, `preview/header.rs`, exemplos de diagnóstico, `apps/web/src/render/present/frame.test.ts`.

## Causa

O `fs_tonemap` gravava a **luz linear** num alvo `Rgba8Unorm` (`LDR_FORMAT`). A quantização em 8 bits
lineares deixa pouca resolução nos escuros: linear 1,2,3/255 viram sRGB 13,22,28 e penumbras de
decaimento de luz caem em 2–3 faixas. A OETF sRGB só era aplicada depois, no `encode_png` (com
dither) — tarde, porque os degraus já existiam — e a prévia apresentava os bytes lineares como se
fossem sRGB (imagem escura, sem dither nenhum).

## Mudança

1. **Shader** (`tonemap.wgsl`): depois do ACES, aplica a OETF sRGB exata por canal
   (`c ≤ 0,0031308 → 12,92·c`, senão `1,055·c^(1/2,4) − 0,055`, a mesma de `linear_to_srgb`) e soma
   um dither Bayer 4×4 de ½ LSB **antes** de quantizar (`floor(oetf·255 + dither + ½)/255`, já no
   passo 1/255). O alvo continua **`Rgba8Unorm`** com os bytes sRGB: nenhum formato novo, nenhuma
   view `Srgb`, nenhuma cópia — a alternativa `Rgba8UnormSrgb` mudaria a semântica de leitura e
   duplicaria o encode no hardware sem ganho.
2. **Dither e captura**: o padrão gira por amostra deslocando a linha do Bayer (`y + s`); as quatro
   colunas do Bayer somam o mesmo total, então 4 amostras já dão média 0 por pixel e o jitter (8) e
   o still padrão (16) são múltiplos do ciclo. O índice vem em `ToneParams.dither.x` (0-based da
   amostra do still). Na prévia o índice é 0: padrão fixo, sem cintilar. O still acumula os bytes
   sRGB e o dither da média desaparece; alvos que não são múltiplos de 4 deixam resíduo < ½ LSB.
3. **Consumidores sem duplo encode**: o still usa `encode_png_srgb_with_alpha` (só empacota);
   `encode_png`/`encode_png_with_alpha` continuam para pixels **lineares** construídos fora do grafo
   (oráculos e máscaras). `UnormSrgb`/LUT no app não entram: o cabeçalho HSPV já declara
   `ColorSpace::Srgb` e `present/frame.ts` só copia (teste novo garante 13/22/28 intactos). Exemplos
   que gravam frames passaram a `write_png_atomic_srgb_overwriting`. EXR/HDR segue linear.

## Custo (antes → depois)

| Etapa | Antes | Depois |
|---|---|---|
| tonemap (GPU, tela cheia) | ACES + escrita | ACES + 3 `pow` + ~10 ALU (dither/gather) + escrita |
| encode do still (CPU) | 6,2 M `powf` + 2,1 M px (1920×1080) | zero: só empacota o PNG |
| prévia | bytes lineares exibidos como sRGB (escura, sem dither) | bytes sRGB com dither, sem LUT |
| memória/passes | — | 0 passe, 0 textura, 0 cópia; LDR segue 4 B/px; uniform 32 → 48 B |

O passe já lê o HDR (16 bpp) e escreve 4 B/px; as poucas instruções extras ficam escondidas na
largura de banda. Estimativa: +0,02–0,05 ms num fullscreen 1080p de GPU de gama média, sem mudar
o número de passes nem o tamanho do quadro da prévia (RGBA8).

## O que conferir na GPU (janela do coordenador)

- **Penumbra**: diag `h1730` e `h22_luzes` — a penumbra/decaimento sem faixas de 2–3 níveis;
  comparar o mesmo recorte antes/depois.
- **Orçamento**: `orcamento` com o tonemap igual dentro de ±0,05 ms (a coluna do passe `tonemap`).
- **PNG determinístico**: dois stills da mesma cena/settings ⇒ mesmo `hash` no `done`.
- **Prévia**: quadro sRGB chega sem LUT (13/22/28 ficam 13/22/28) e sem cintilar parado.
- **Rebaseline pendente**: `render-service/tests/shadows_rt.rs::sem_rt_a_imagem_e_bit_a_bit_a_de_referencia`
  (`HASH_REFERENCIA_SEM_RT`) mede os bytes do LDR; o hash muda **por desenho** com a correção e só
  pode ser recapturado na janela de GPU. Até lá o teste fica vermelho nessa máquina.
