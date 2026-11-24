# W13d — nitidez, vinheta e grade (módulo `grade` do `render-post`)

**Ficha:** W13d · **Data:** 2026-11-24 · **Status:** módulos novos e isolados; **nada ligado no frame graph**
(o coordenador liga depois). Referências: `SPEC-POST-AA-LENTE §5.5` (nitidez), `§6.1` (cadeia de cor e
vinheta) e `§9` (proposta); `SPEC-COLOR-MANAGEMENT §7.2/§7.3 item 9` (grade em linear antes do ACES).

## 1. Arquivos
| Arquivo | Conteúdo |
|---|---|
| `crates/render/render-post/src/grade.rs` | `GradeParams` (96 B), `GradePass::new/set_params/encode`, `GRADE_FORMAT`, constantes com `// spec:`. |
| `crates/render/render-post/src/grade_cpu.rs` | Referência em CPU (mesma matemática e ordem do shader) + testes literais. |
| `crates/render/render-post/src/shaders/grade.wgsl` | `vs_grade`, `fs_sharpen`, `fs_grade`, `fs_vignette`. |
| `crates/render/render-post/tests/nitidez-vinheta-grade_naga.rs` | Parse + validação naga, contrato do uniform, grupos de bind. |
| `crates/render/render-post/tests/nitidez-vinheta-grade_gpu.rs` | Testes de GPU `#[ignore]` contra a referência em CPU. |

Em `lib.rs`: só as linhas `pub mod grade;` e `pub mod grade_cpu;`. `params.rs` não foi tocado.

## 2. Entradas, saídas e formatos
- **Entrada** (`GradeInputs::color`): cor HDR linear do frame depois do TAA/bloom, `Rgba16Float`
  (`GRADE_FORMAT`, teto 65504 da spec §9.3), view `TEXTURE_BINDING`; só `rgb` é corrigido, `a` passa.
- **Saída** (`GradeOutputs::color`): mesma cor corrigida em `Rgba16Float` linear, view
  `RENDER_ATTACHMENT` (+`TEXTURE_BINDING`/`COPY_SRC` se preciso), pronta para o `tonemap`.
- Entrada e saída precisam ser **views distintas** (o `encode` nunca lê e escreve o mesmo recurso).
- Interno: duas texturas de trabalho `Rgba16Float` do tamanho de `new(width, height)`.

## 3. Ordem (bloom → nitidez → tonemap, C14)
1. **Nitidez** (`fs_sharpen`): `out = max(0, c·(1+k) − k·blur4)`, `blur4` = média dos 4 vizinhos
   com borda replicada; `k = 0` devolve `c` e o passe é **pulado** no `encode`.
2. **Cor** (`fs_grade`), em linear-sRGB: ganho de balanço de branco → lift/gamma/gain
   `c' = (c·gain + lift)^(1/gamma)` (clamp em 0 antes da potência) → contraste no pivô de 18 %
   (`0,18·(c/0,18)^k`) → saturação Rec.709 (`mix(luma, c, s)`) → vibrance
   (`f = 1 + v·(1 − (máx−mín)/máx)`). Cada controle no neutro é pulado.
3. **Vinheta** (`fs_vignette`): `v = 1 − smoothstep(inner, outer, |2·(uv−0,5)·aspecto|)` com
   `aspecto = largura/altura`; multiplica em linear; força `0` devolve a entrada e o passe é pulado.

Neutros: `k = 0`, ganho `(1,1,1)`, `lift = 0`, `gamma = 1`, contraste `1`, saturação `1`,
vibrance `0`, força da vinheta `0` (`GradeParams::neutral`). Com tudo no neutro a saída é
**idêntica à entrada, bit a bit** (testado em CPU; o caso neutro de GPU também exige bits iguais).

## 4. API da ligação
```rust
let mut grade = GradePass::new(&device, width, height);   // Rgba16Float
grade.set_params(&queue, GradeParams::neutral());          // ou os controles do painel
grade.encode(&mut encoder, &GradeInputs { color: &hdr_view }, &GradeOutputs { color: &out_view });
```
Formato fixo `GRADE_FORMAT = Rgba16Float`; redimensionar = `GradePass` novo (como no denoiser).
Trocar a textura de entrada entre frames é permitido; o bind group é criado no `encode`.

## 5. Testes e pendências
- Testes literais em `grade_cpu.rs` (valores à mão, sem passar pelo código testado): neutro bit a
  bit, unsharp (`0,75` e `0,625`), energia/limite (`0,7`; `0`), WB/gama/lift, contraste
  (`0,18` fixo, `0,36`, `0,09`, `1/0,18`), saturação (`0,34934`), vibrance (`0,859055`),
  vinheta (`1`, `0,5`, `0`), borda numérica e determinismo (3 execuções, mesmo hash).
- **Fica para a ligação:** criar o nó no grafo entre bloom e tonemap, mapear o painel (7 idiomas) e
  decidir se o `vignette` do `ToneParams` migra para cá (hoje o `tonemap` ainda aplica o dele).
- **Fica para a janela de GPU:** rodar `--test nitidez-vinheta-grade_gpu -- --ignored` e comparar
  com a referência em CPU.
- **Riscos:** contraste e CDL são potências em HDR (realces > 1 crescem depressa, por desenho);
  `gamma ≤ 0` não é tratado (faixa válida é `> 0`, validar na UI); o `pow` da GPU pode divergir da
  CPU em 1–2 ULP, coberto pela tolerância do teste de GPU.
