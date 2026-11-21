# Parecer independente — F1.3 (`render-core`)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada `feat/render-enscape-like`.
- **Data do parecer:** 2026-11-21. Snapshot lido diretamente do disco (sem `git`).
- **Escopo:** card F1.3 de `docs/render/PLANO-F1.md`; `CONTRATO-CENA §2/§3/§5/§7`, `SCHEMAS §1` e
  `SPEC-PROJETO-RENDER`; arquivos de `crates/render/render-core/src/{lib,math,scene,settings,camera,hash,validate,limits,cache,params}.rs`
  e `tests/{camera,hash,settings_canonical,validate}.rs`.
- **Limitação:** `git` não existe no `PATH` deste ambiente (`/bin/bash: git: comando não encontrado`). Não foi possível
  provar a branch, diffar contra a base nem garantir “specs intocadas”; a revisão foi feita por leitura, execução dos
  gates e oráculos independentes. **Nenhum código ou spec foi editado e nenhum commit foi feito**; este arquivo é a
  única escrita.
- **Veredito:** **REPROVADO** (1 bloqueante de matemática de câmera, 2 altos, 7 médios).

## 1. Evidência executada

| Verificação | Resultado |
|---|---|
| `cargo fmt --check` (em `crates/render`) | **verde** (sem saída) |
| `cargo clippy -p render-core --all-targets -- -D warnings` | **verde** |
| `cargo test -p render-core` | **verde**: 39 testes (10 unit + 4 câmera + 7 hash + 7 settings + 11 validação), 0 falhas |
| `cargo check --workspace --all-targets` | **verde** |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**: 0 erros, 1 aviso isento (`LiveRenderOverlay.tsx`), 1 pendente (`apps/web/src/render`) |
| Oráculo do hash de malha | fluxo `HSM1` montado **à mão** (100 B) e hasheado fora do crate ⇒ `5990ca18…afec`, igual ao pino do teste |
| Oráculo do settings canônico | canonicalizador **JS** (`Number::toString` + chaves ordenadas) e canônico Rust **byte a byte iguais**; BLAKE3 do texto JS = `59aec544…18f7`, igual ao pino |
| `Number::toString` × `canonical_number` | 20.096 doubles aleatórios (todo o range f64): **1 divergência** em 1.059.438.285.926.254,2 (`…4.3` no Rust × `…4.2` no JS); 70.000 doubles na faixa dos settings (0…180 / 0…12.000 / ±180): **0 divergências** |
| Sensibilidade a 1 bit | `settingsHash` e `sceneHash` mudam ao trocar 1 bit de um `f64`/`f32` |
| Sonda de câmera | `view_projection` de um ponto à frente dá `w = 0`; `P·V` correto dá `w = 2` (ver B1) |

## 2. Achados

### BLOQUEANTE

**B1. `Camera::view_projection` compõe na ordem errada (`V·P` em vez de `P·V`) e devolve matriz inválida.**
`crates/render/render-core/src/camera.rs:252-254` faz `view.mul_mat4(&projection)`. Como `Mat4::mul_vec4` é `M·v`
(coluna) e o doc de `mul_mat4` fixa `(a*b)*v == a*(b*v)` (`math.rs:152-163`), `V·P` aplica a projeção **antes** da
vista. Consequência medida: para a câmera em `(0,0,0)` olhando `(0,1,0)` com `up = +Z`, o ponto de mundo `(0,2,0)`
produz `clip = [0, 0.1, -3.46, 0]` ⇒ `w = 0` e NDC `NaN/inf`; a composição correta `P·V` produz `w = 2` e
`ndc.z = 0,0499`. Em geral `w = −z_world` (a linha 3 vira a linha 3 de `P`), não a profundidade de câmera. Nenhum
teste toca `view_projection` (T-V1-033 usa só `P⁻¹` e espaço de visão), por isso o gate fica verde.
**Correção:** `Some(self.projection_matrix(aspect, reverse_z)?.mul_mat4(&self.view_matrix()?))` e teste com um ponto
de mundo conhecido (`VP·p` com `w > 0`, `ndc.z ∈ [0,1]`, alvo no centro em `ndc.xy ≈ 0`).

### ALTO

**A1. `Camera::default()` é inválida pela própria `validate()`.**
`camera.rs:65-78`: `target = (0,0,-1)` com `up = (0,0,1)` ⇒ `forward` antiparalelo a `up`; `basis()`/`view_matrix()`
devolvem `None` e `validate()` devolve `Err("camera.up é paralelo à direção de visão")` (sondado). `look_at` herda
esses defaults, então qualquer construção que não sobrescreva `target`/`up` nasce inutilizável. O contrato exige
`position ≠ target` e `up` não paralelo (`§3.7`), e o mundo é +Z cima (`§2.2`).
**Correção:** default coerente com Z-up (ex.: `target = (0,1,0)`) e teste `Camera::default().validate().is_ok()` +
`view_matrix().is_some()`.

**A2. `taa_grid_jitter` devolve deslocamento em pixels rotulado como NDC.**
`camera.rs:362-373` produz `±0,375`, documentado como “unidades NDC”, mas `jittered_projection_matrix`
(`camera.rs:235-248`) soma o valor direto em `m[8]/m[9]` (clip/NDC). Usado como documentado, um jitter de `0,375`
NDC desloca a projeção em **18,75% da largura** (≈ 360 px em 1920), não em meio pixel. O teste `T-V1-035`
(`tests/camera.rs:68-98`) só verifica média zero — propriedade invariante à escala — e que “mudou”, então não pega
a magnitude. `SPEC-CAMERA §4.4` e o card falam de jitter subpixel.
**Correção:** declarar a unidade (px) e converter na borda (`ndc = 2·px/viewport`), ou fazer `taa_grid_jitter`
receber o viewport e devolver NDC; adicionar asserção de magnitude (ex.: `jitter(0) = (-0,375 px, -0,375 px)` e
`ndc.x = -0,75/width`).
