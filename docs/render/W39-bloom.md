# W39 — bloom mais barato com o mesmo visual

**Ficha:** W39 · **Data:** 2026-11-26 · **Spec:** `enscape-like/SPEC-POST-AA-LENTE.md` §2.2–§2.5 e §9.6 ·
**Crate:** `render-post` (`src/bloom.rs`, `src/bloom_cpu.rs`, `src/shaders/bloom.wgsl`) · **Base:** W13a-bloom.md.

## O que mudou

| Item | W13a | W39 |
|---|---|---|
| Primeiro nível | 13 taps lendo a tela cheia | **prefilter** de 1 busca bilinear (média 2×2) da tela cheia para a metade, com limiar e Karis uma vez |
| Down | 13 taps em todos os níveis | 13 taps (Jimenez/COD) **a partir da metade** |
| Up | tent 3×3 em 9 buscas | tent 3×3 em **4 buscas bilineares** a ±0,5 texel (peso 0,25) |
| Up final | tent 3×3 na resolução cheia | **1 busca bilinear** da metade para a tela |
| Texturas intermediárias | `Rgba16Float` | `Rg11b10Ufloat` **se aceitar `STORAGE_BINDING`**; hoje cai para `Rgba16Float` |
| Bind groups | 12 criados por quadro | todos criados em `BloomPass::new`; só **2 por quadro** (entrada e saída externas) |
| Níveis | 6 | 6 (dentro da faixa 5–6 da ficha) |

O módulo continua isolado do frame graph: `BloomPass::new` + `encode`, saída `Rgba16Float` na
resolução da tela, e o peso `c + bloom·k` continua no tonemap (`§2.4`). O que muda é o custo, não o
contrato externo.

## Conta de custo a 1280×720 (6 níveis)

Tamanhos dos níveis (texels): L0 640×360 = 230.400; L1 320×180 = 57.600; L2 160×90 = 14.400;
L3 80×45 = 3.600; L4 40×22 = 880; L5 20×11 = 220. Cada busca bilinear lê 4 texels.

| Passe | Antes: texels lidos | Depois: texels lidos |
|---|---:|---:|
| Prefilter (tela → L0) | — | 230.400 × 1 × 4 = **921.600** |
| Down (L0 → L1 … L5) | 307.100 × 13 × 4 = **15.969.200** | 76.700 × 13 × 4 = **3.988.400** |
| Up (L4 … L0) | 306.880 × 9 × 4 = **11.047.680** | 306.880 × 4 × 4 = **4.910.080** |
| Up final (L0 → tela) | 921.600 × 9 × 4 = **33.177.600** | 921.600 × 1 × 4 = **3.686.400** |
| **Total lido** | **60.194.480 texels ≈ 481,6 MB** | **13.506.480 texels ≈ 108,1 MB** |
| Escritas (todas as passagens) | 1.535.580 texels ≈ 12,3 MB | 1.535.580 texels ≈ 12,3 MB |
| Bind groups por quadro | 12 | 2 |

Redução de leitura: **4,46×**. Com a medição da RX 580 a 1280×720 (bloom custa 2,7 ms de ~14 ms),
a proporção de banda prevê **≈ 0,61 ms** depois — abaixo da meta de 0,8 ms; o ganho de CPU dos bind
groups só ajuda. Se `Rg11b10Ufloat` fosse formato de storage, as texturas intermediárias cairiam de
8 para 4 B/texel: 54,0 MB de leitura e ≈ 0,30 ms de previsão.

As escritas não mudam de quantidade porque a pirâmide e o rascunho continuam com 6 + 5 texturas; a
memória delas é 613.980 texels × 8 B ≈ 4,9 MB (≈ 2,5 MB com `Rg11b10Ufloat`).

## Formato `Rg11b10Ufloat`

`bloom_storage_format(device.features())` consulta
`TextureFormat::guaranteed_format_features(...).allowed_usages`: o candidato só é usado se aceitar
`STORAGE_BINDING`. No WebGPU/wgpu 30 o `Rg11b10Ufloat` **não** é formato de storage (aceita
`RENDER_ATTACHMENT` com `RG11B10UFLOAT_RENDERABLE`, não storage), então o caminho real é o fallback
`Rgba16Float`, previsto na ficha ("se suportado"). O WGSL é o mesmo com o token do formato trocado em
`shader_source`; a variante compacta é validada por naga na CPU.

## Testes (CPU; literais de C float independente, mesma ordem de operações do WGSL)

`bloom_cpu.rs`:
- prefilter de 4×4 constante 0,5 ⇒ 0,49997503; `downsample13` disso ⇒ 0,49995005 (Karis uma vez);
- cadeia constante ⇒ 0,49996254 e composição 0,5 ⇒ 0,7499813;
- hotspot 4×4 em (1,1): prefilter ⇒ 0,24999374; `downsample13` ⇒ 0,06249721;
- 128×128 com bloco 4×4 claro: centro ⇒ 0,54352254 (os quatro texels centrais iguais), simetria de
  espelho nos anéis 1..8 e energia 47,7655460652 (48,0 ± 2 %; 99,51 % do total);
- tent de 4 buscas preserva constante 0,75; mistura 0,75/0,25 com blend 0,5 ⇒ 0,5; up final
  bilinear preserva 0,75;
- caso neutro, Karis, limiar, NaN/Inf e determinismo (3 execuções, mesmo hash) mantidos.

`tests/bloom_naga.rs`: naga valida o shader padrão e a variante `rg11b10ufloat`; 4 entry points
(`cs_prefilter`, `cs_down`, `cs_up`, `cs_up_final`); `struct Bloom` = 32 B; literais
`KARIS_K`, `W_CENTER`, `W_CORNER`, `W_AXIAL`, `W_DIAGONAL` e `W_TENT` iguais aos de `bloom.rs`.

## O que fica para a janela de GPU

- Tempo de quadro a 1280×720 no `examples/orcamento.rs` (meta ≤ 0,8 ms) e aparência do halo A/B
  contra o W13a (o tent de 4 buscas é um pouco mais estreito que o de 9; a mistura com o downsample
  compensa).
- `tests/bloom_gpu.rs` (roda só com `--ignored`): a referência em CPU já é a cadeia nova.
- Se a janela medir acima da meta, o próximo passo é habilitar `TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES`
  e `RG11B10UFLOAT_RENDERABLE` e trocar os computes por fragmentos com `Rg11b10Ufloat` como alvo.
