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

### MÉDIO

**M1. `indexCount` não múltiplo de 3 é aceito; triângulos são contados por truncamento.**
`validate.rs:617-668` confere `indices.len() == indexCount` e índices `< vertexCount`, mas não
`index_count % 3 == 0`; `validate.rs:306-317` soma `index_count / 3` (floor). Sondado: malha inline com
`indexCount = 2` e `indices = [0,1]` passa como válida. `CONTRATO-CENA §2.3` diz “índices em grupos de 3” e
`§3.3` exige contagem coerente. Correção: recusar `index_count % 3 != 0` e `indices.len() % 3 != 0` (inline e
blob), com teste.

**M2. `is_safe_texture_uri` é denylist e aceita esquema desconhecido (`file:` etc.).**
`validate.rs:231-243` só bloqueia `data/http/https/blob/javascript/ftp`. Sondado: `file:///etc/passwd`,
`smb://host/x` e `C:\Windows\x.png` retornam `true`. `CONTRATO-CENA §3.5/§7.2` exige recusar “esquema
desconhecido”; o renderer lê arquivo local, então o erro é fail-open. Correção: se houver `scheme:` antes do
primeiro `/` (e não for unidade Windows tratada como caminho), recusar; manter a allowlist de raízes no host
(F1.7). Ampliar `helpers_de_hash_e_uri` (`tests/validate.rs`) com `file:`/`smb:`/UNC.

**M3. `entity.materialIds` com material inexistente não é recusado.**
`validate.rs:512-558` passa `material_ids` a `validate_mesh` só para checar `groups[].materialId`; não valida a
lista da entidade. Sondado: `materialIds = ["m_inexistente"]` (sem grupo, sem material na coleção) passa.
`CONTRATO-CENA §3.4` é explícito: “Material referenciado por grupo/entidade e ausente na coleção é
`invalid_scene`”. Correção: checar cada `entity.material_ids` contra o conjunto de materiais.

**M4. Manifesto `HSC1` é delimitado por `\n` sem escape — colisão de `sceneHash` por `\n` em `id`/`kind`.**
`hash.rs:257-307` escreve `id`, `kind`, `levelId` e `materialIds` crus, um por linha; `validate.rs:514-521` só
limita o **tamanho** do id, sem recusar controles. Sondado: entidade `(id="a", kind="b\nc")` e entidade
`(id="a\nb", kind="c")` produzem o **mesmo** `sceneHash`. `kind` é “texto livre” (`§3.2`), então é entrada
plausível. Correção: recusar `\n`/`\r`/controles em `id`/`kind`/`levelId`/`materialIds`, ou trocar o manifesto
por campos com prefixo de tamanho/JSON canônico (como o `HSM1` já faz).

**M5. Gramática textual do `HSC1` não está fixada no contrato e não tem fixture-oráculo.**
`hash.rs:309-392` define separadores e ordem de `canonicalMaterial`/`canonicalTerrain`/`canonicalLight` que o
`CONTRATO-CENA §5.3` só descreve por pseudocódigo (`canonicalMaterial(m)` etc.), sem separadores nem ordem de
campos; `canonical16` junta com `,` (`hash.rs:309-315`), escolha não documentada. A fixture
`tests/render/fixtures/scene-snapshot.small.json:13` traz `sceneHash` **todo zero**, então nenhum teste pina o
hash de cena (T-V1-004 só prova permutação/exclusões). Risco direto para F1.5/T-V1-007: o TS pode produzir outro
texto e outro SHA-256. Correção: fixar o texto (ou o algoritmo) em `CONTRATO-CENA §5.3` e criar fixture com
`sceneSha256` conhecido, gerado fora do crate (como o do triângulo).

**M6. `DeltaOp` desconhecida derruba o delta inteiro em vez de “ignorar com aviso”.**
`scene.rs:836-864` é enum internamente etiquetado sem variante de fallback; sondado: `{"op":"visibility.update"}`
falha no `serde` (`unknown variant`), então o chamador perde o delta. `CONTRATO-CENA §4.1` manda ignorar com
aviso quando a feature não foi anunciada (só `unsupported_contract` quando o major muda). Correção: variante
`#[serde(other)] Unknown` (ou decodificar as ops uma a uma) + warning; teste com op fictícia.

**M7. Código de erro `unsupported_feature` onde o contrato pede `unsupported`.**
`validate.rs:19-46` não tem `Unsupported`; `validate.rs:835-842` devolve `UnsupportedFeature` para `mime` fora da
allowlist e `validate.rs:570-577` idem para `topology` ≠ `triangles`. `CONTRATO-CENA §3.3/§7.3` diz
“`unsupported`” (formato), distinto de `unsupported_feature` (campo de feature não anunciada,
`PROTOCOLO §3.13`). A UI/host classifica diferente. Correção: acrescentar `IssueCode::Unsupported` (= 
`"unsupported"`) e usá-lo nesses dois casos; `mask`/`slot`/ortho continuam `unsupported_feature`.
