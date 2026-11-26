# W13a — bloom (pós-processamento)

> **Atualização W39 (2026-11-26):** a cadeia foi barateada (prefilter 2×2, down de 13 taps a partir
> da metade, tent em 4 buscas bilineares, up final bilinear e bind groups criados uma vez); a API e o
> contrato de saída não mudaram. Ver `W39-bloom.md` para a conta de custo.

**Ficha:** W13a · **Data:** 2026-11-24 · **Spec:** `enscape-like/SPEC-POST-AA-LENTE.md` §2.2–§2.5 e §9.6 ·
**Crate:** `render-post` (`src/bloom.rs`, `src/bloom_cpu.rs`, `src/shaders/bloom.wgsl`).
Módulo **isolado**: não está ligado ao frame graph (o coordenador liga depois).

## Entradas e saídas

| Papel | Formato | Tamanho | Uso |
|---|---|---|---|
| Entrada `BloomInputs::color` | `Rgba16Float` (`HDR_FORMAT`) | tela | cor HDR depois do TAA, só `rgb`; filtro linear com borda `ClampToEdge` |
| Pirâmide (interna) | `Rgba16Float` | nível `i` = metade do anterior | `STORAGE_BINDING` (write-only) + `TEXTURE_BINDING` |
| Rascunhos do upsample (internos) | `Rgba16Float` | tamanho do nível misturado | idem |
| Saída `BloomOutputs::bloom` | `Rgba16Float` (`BLOOM_FORMAT`) | tela | `STORAGE_BINDING` + `TEXTURE_BINDING`; entra no tonemap como `c + bloom·k` |

Uniform `BloomUniform` (32 B): `shape = (limiar, knee, blend, raio)` e `flags = (aplicar limiar, 0, 0, 0)`.
O **peso** `k` é `BloomPlan::intensity` (vem de `atmosphere.grade.bloom`) e **não** é aplicado aqui.

## Algoritmo

1. **Down** (`cs_down`, 8×8): 13 taps com média de Karis por tap (`c/(1 + luma·1e-4)`, peso
   Rec.709): centro 0,125; cantos ±1 texel 0,125; axiais ±2 0,0625; diagonais ±2 0,03125 (soma 1).
   Limiar suave em luminância **só no primeiro nível** (`smoothstep(limiar, limiar+knee, luma)`;
   `knee = 0` ⇒ degrau). Default limiar = 0 (`§2.5`: o Enscape não tem limiar).
2. **Up** (`cs_up`): tent 3×3 (centro 4/16, arestas 2/16, diagonais 1/16, `raio` em texels da
   fonte) e `mix(tent, downsample do nível maior, blend)` (`§2.3`).
3. **Up final** (`cs_up_final`): nível 0 → resolução da tela (não há fonte de mistura).
4. Não finitos saturam em ±65504 (`FIX_INFINITE_FLOATS`, `§2.2`).

## Parâmetros (`BloomPlan`, defaults em `bloom.rs` com `// spec:`)

| Campo | Default | Origem |
|---|---:|---|
| `mips` | 6 | `§2.5` não determina (lacuna L1); 6 níveis ≈ 63 px de raio em 1080p (decisão nossa) |
| `radius` | 1,0 | `§2.5` — `RADIUS = 1,0` fixo no upsample |
| `threshold` / `knee` | 0 / 0 | `§2.5` — sem limiar no Enscape; `§9.6` propõe o limiar suave (desligado) |
| `blend` | 0,5 | `§2.3` — fator de mistura é CVar no Enscape (lacuna); 0,5 é a decisão nossa |
| `intensity` | 0 (`grade.bloom` no projeto) | `§9.6` — composição aditiva `c + bloom·k`, sem a dupla aplicação da `§2.4` |

## Pendências

- **Lens star** (`§2.3`): exige `lensstar.png`/matriz de rotação e texturas de asset que o worktree
  não tem — fica fora desta ficha (parâmetro `lens_flare` do projeto continua sem consumidor).
- **Atenuação do céu a 0,15** (`§2.5`): precisaria da profundidade como segunda entrada; o buffer de
  bloom recebe a cor já composta, então a atenuação fica para a ligação no grafo.
- Ligação no frame graph (entrada/saída e peso no tonemap) é do coordenador; a janela de GPU roda
  `cargo test -p render-post --test bloom_gpu -- --ignored --test-threads=1`.

## Testes (CPU; valores literais de cálculo à mão/Python float32 independente)

`bloom_cpu.rs`: caso neutro (`k = 0` ⇒ entrada bit a bit), `karis` de 1,0 = 0,9999 e de 1e6 =
9900,99; constante 4×4 ⇒ 0,499975 (um down) e 0,49996266 (cadeia de 2 níveis) com composição
0,74998134; hotspot ⇒ 0,062498435 e 0,039061524; limiar degrau/janela (`smoothstep` no meio = 0,5);
NaN/Inf/1e30 finitos e ≤ 65504; determinismo (3 execuções, hash FNV-1a dos bits igual).
`tests/bloom_naga.rs`: parse/validação naga, 3 entry points, `struct Bloom` = 32 B e literais do
kernel iguais aos de `bloom.rs`.
