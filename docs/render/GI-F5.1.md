# GI F5.1: traço em tela (Hi-Z)

**Estado:** módulo isolado, sem ligação no frame graph (o coordenador liga). Validado só em CPU; o teste de GPU está
escrito e não foi executado. **Spec:** `SPEC-GI-RT-SOMBRAS §2`; **plano:** `PLANO-ONDAS.md`, Onda 6, F5.1.

## Desenho

Dois passes de compute por frame (`crates/render/render-raster/src/gi_trace.rs`, `shaders/gi_trace.wgsl`):

1. **Hi-Z** (`cs_hiz_init`, `cs_hiz_down`): `Rgba32Float` com mips (`Rg32Float` não é formato de armazenamento do
   wgpu; `b`/`a` ficam em zero). `r` = profundidade linear mínima (superfície mais próxima), `g` = máxima. Nível 0
   vem da profundidade bruta reverse-Z (`linear = near / raw`, `0` = céu), tirando o **mín e o máx de cada bloco
   `fator × fator` da resolução cheia** (conservador: um oclusor fino nunca some do máximo). Os níveis seguintes
   descem 2×2. O `fator` e as dimensões cheias vêm no uniform (`hiz`).
2. **Traço** (`cs_trace`): para cada pixel, `rays_per_pixel` raios com distribuição cosseno no hemisfério da normal.
   A reta do raio é projetada na tela (com `1/w` linear na tela, perspectiva correta). A travessia anda célula a célula:
   - trecho do raio sem sobreposição com `[mín, máx + espessura]` da célula: avança e sobe de nível;
   - sobreposição: desce; no nível 0 é acerto, salvo (a) pixel de partida, (b) face que não olha para o raio
     (`dot(dir, n) ≥ 0`), que é auto-interseção rasante e é rejeitada.
   Acerto: a cor do quadro anterior no ponto do acerto (reprojetado com `prev_view_proj`). Sem acerto, saiu da tela,
   passou do alcance ou não reprojeta: conta como erro.

Espelho exato em CPU: `gi_trace_cpu.rs`. Os testes usam cena de caixas analítica (parede fina, piso, degrau, fundo).

### Entradas e saídas

| Entrada | Formato | Conteúdo |
|---|---|---|
| `depth` | `R32Float` | profundidade bruta reverse-Z do GBuffer (0 = céu), já reduzida para a resolução do traço |
| `hiz_depth` | `Depth32Float` | profundidade bruta em **resolução cheia**: nível 0 do Hi-Z por mín/máx do bloco `fator × fator` |
| `normal_rough` | float não filtrável | `xyz` = normal de mundo; `w` = índice do texel cheio escolhido por `cs_pack` (0..15) |
| `history` | `Rgba16Float` | HDR do quadro anterior (`hdr.history`) |
| câmera (`GiCamera`) | matrizes | `view_proj` (com jitter), `inv_view_proj` (sem), `prev_view_proj`, `jitter`, `near` |

| Saída | Formato | Conteúdo |
|---|---|---|
| `radiance` | `Rgba16Float`, `STORAGE` | `rgb` = média das cores dos raios **resolvidos** (dividida pelo número de acertos; o raio que erra não entra), cada amostra limitada por `GI_MAX_RADIANCE`; `a` = **confiança** = fração resolvida na tela |

Pixel de céu ou sem normal: `(0,0,0,1)`, nada a traçar. A cor é radiância **sem albedo**; o albedo entra no passe
de iluminação ambiente.

Uso: `set_frame(queue, camera, seed)` e depois `encode(encoder, inputs, outputs)`. A seed muda por quadro.

## Parâmetros (`params.rs`, bloco F5.1)

`GI_RAYS_HIGH = 2`, `GI_RAYS_ULTRA = 4`, `GI_SCREEN_MAX_STEPS = 64`, `GI_MAX_DISTANCE_M = 8`, nível inicial 2,
nível máximo 5, espessura `0,03 m + 0,005 × z`, deslocamento da origem `0,002 m + 0,0001 × z`. Todos são escolhas
nossas (marcadas em `params.rs`), a calibrar no checkpoint 2. O `GiPlan` é o único ponto de ligação com o `QualityPlan`
(o coordenador mapeia; `render-core` não foi tocado).

## Orçamento alvo

≤ 2 ms em 1080p, preset `high`, RX 580, com 2 raios e 64 passos. **Não medido** (a validação de GPU é janela
própria). Se estourar: meia resolução para o traço (`half`), 1 raio no preset `medium`, ou nível inicial mais alto.

## Limites conhecidos

- **Paredes finas** abaixo de ~3 cm são atravessadas na tela e caem no BVH (F5.2).
- **Sem denoise:** com 2 raios o ruído é alto; o F5.4 (denoise) é que resolve. A saída não é utilizável como GI final.
- **Sem especular:** só difuso (cosseno). Reflexos são F5.6.
- **Histórico:** reprojeção só por posição; não há validação de oclusão do histórico (F5.3 cuida do cache).
- **Fundo não traçado:** pixel de céu sai com confiança 1 (não vai ao BVH); o céu do miss entra no F5.2.
- **Tamanho fixo:** `GiTrace` é criado por tamanho de tela; redimensionar exige um novo.
- **Rasantes:** a regra de face evita o self-hit do piso, mas superfícies curvas muito finas podem gerar
  falsos acertos de borda.

## O que o F5.2 (BVH no miss) precisa receber

1. **Textura de confiança:** o canal `a` de `radiance` (Rgba16Float). `a = 1` é resolvido; `a < 1` tem `(1 − a)·N`
   raios a enviar ao BVH. O BVH **não** precisa de confiança por raio separada.
2. **Fila de raios que erraram:** não implementada nesta frente. A saída agregada não diz *quais* raios `k` erraram,
   então a fila tem de ser gravada pelo próprio traço (append atômico em um buffer de `(x, y, k)` quando o raio `k`
   erra). Isso muda `cs_trace` e é o primeiro item do F5.2. O BVH não precisa das direções: `ray_numbers` +
   `cosine_direction` reproduzem o raio `k` do pixel a partir de `(pixel, k, seed)` e da normal (são determinísticos).
   O tamanho máximo da fila é `largura × altura × rays_per_pixel`.
3. **Origem do raio:** a mesma de `shade_pixel` (posição de mundo do pixel + normal × `GI_ORIGIN_OFFSET_*`). O F5.2
   precisa do mesmo deslocamento para não ter auto-interseção no BVH.
4. **Cor do miss:** `sky.color` na direção do raio (ou, em interior, zero). A soma com `rgb` é feita após dividir por
   `rays_per_pixel`.

## Testes

- CPU (`cargo test -p render-raster --lib gi_trace`): 22 testes com valores literais (acerto do piso na parede no
  pixel (8,4); saída da tela = 0; espessura rejeita parede a 2,0 e aceita a 2,4; raio rasante não acerta o próprio
  piso; hierarquia = força bruta em 1024 raios, com 80 acertos; cosseno; Hi-Z min/max literal; **W29**: nível 0
  por mín/máx do bloco cheio `[1 m, 10 m]`, céu fora do mín/máx (`[3 m, 3 m]` com um texel de céu) e origem no
  texel cheio escolhido).
- CPU do pacote (`cargo test -p render-service --lib gi_link`): a amostra dominante do bloco com 1 m e 10 m, céu
  nunca vence geometria, empate pelo mais próximo/menor índice; constantes do WGSL iguais às de `gi_link.rs`.
- Naga (`cargo test -p render-raster --test shader_validate`): WGSL valida; três computes; `GiFrame` = 320 B
  (= `GiUniform`); constantes batem com `params.rs`.
- GPU (`tests/gi_trace.rs`, `#[ignore]`, **não executado**): mesma cena, comparação com a referência CPU (tolerância
  de f16; até 2 % de divergência). Comando na validação: `~/hestia-tools/pesado.sh cargo test -p render-raster
  --test gi_trace -- --ignored --test-threads=1`, app fechado.

## Ligação em produção (W22b/W25d)

O traço e o denoiser (F5.4) rodam dentro dos nós `gi-trace`/`gi-denoise`; a composição aditiva entra em
`ambient-ibl-ssao`. Resolução por preset (`render-service/src/gi_plan.rs`): `draft` desligado; `medium` em **um
quarto** (`scale = 4`); `high` em **meia** (`2`); `ultra`/`capture` em resolução cheia (`1`), com 2/2/4 raios. O
upscale da composição é bilateral conjunto (3 × 3, guiado pela profundidade e normal empacotadas do traço), sem
vizinho mais próximo.

A **W29** corrigiu os degraus nas bordas curvas: o `cs_pack` escolhe a amostra do cluster dominante do bloco
(céu nunca vence geometria) e a origem do raio sai da posição cheia desse texel; o Hi-Z de nível 0 usa o mín/máx
do bloco cheio. O custo extra é o laço de até 16 amostras no `cs_pack` por texel do traço (a medição de GPU fica
com o coordenador).

A W25d corrigiu o grão: a rejeição de luma do temporal usava o desvio histórico cru (zero no primeiro quadro e nos
reinsícios) e `|Δluma| > 3σ + 0,08` reiniciava o histórico em quase todo quadro; a variância ficava nula e a guia de
luma do à-trous não deixava nenhum vizinho entrar. Com o piso de variância `GI_DENOISE_LUMA_VARIANCE_FLOOR = 0,01`
(σ ≥ 0,1), o histórico acumula e o teste `render-service::gi_cpu` mede a variância do piso caindo 97× (espacial) e
1110× (temporal) após 16 quadros. O preset `medium` foi para um quarto de resolução para caber no orçamento de 3 ms
a 1280×720; a medição de GPU fica com o coordenador.
