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
- **Concorrência:** F1.4 estava editando `render-core` em paralelo durante esta revisão. `src/delta.rs` (269 linhas)
  e o `pub mod delta` de `lib.rs` apareceram às 11:28/11:29, **depois** do início da leitura; o parecer cobre os
  arquivos de F1.3 (mtimes 11:07–11:22) e apenas registra que `apply_delta_atomic` existe. O build testado incluiu
  `delta.rs` (39 testes na primeira passagem; 43 na re-execução final) e o `cargo fmt --check` do workspace só ficou
  vermelho por causa dos arquivos de F1.4 **na 1ª passagem** (na re-revisão de §5 está verde).
- **Veredito da 1ª revisão:** **REPROVADO** (1 bloqueante, 2 altos, 7 médios).
- **Re-revisão 2026-11-21:** correções verificadas no código; **veredito final: COM RESSALVAS** — ver §5. Não há
  troca de convenção de eixos (a premissa “mundo Y-up” não procede; `CONTRATO-CENA §2.2` fixa **Z-up**).

## 1. Evidência executada

| Verificação | Resultado |
|---|---|
| `cargo fmt --check` (em `crates/render`) | **verde nos arquivos de F1.3** (`rustfmt --check` explícito em `src/{camera,hash,scene,settings,validate,math,limits,params}.rs` + os 4 testes); o `cargo fmt --check` do workspace ficou **vermelho** às 11:36 só por `render-core/src/delta.rs:241` e `render-service/*` — arquivos de F1.4 criados em paralelo (mtime 11:28+), fora deste escopo |
| `cargo clippy -p render-core --all-targets -- -D warnings` | **verde** (inclui `delta.rs`) |
| `cargo test -p render-core` | **verde** na primeira passagem: 39 testes; **verde** na re-execução final: **43** (14 unit + 4 câmera + 7 hash + 7 settings + 11 validação), 0 falhas — o delta de 39→43 é o `delta.rs` de F1.4 |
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
lista da entidade. O novo caminho de F1.4 repete o recorte (`delta.rs:143-156` só olha `mesh.groups`). Sondado:
`materialIds = ["m_inexistente"]` (sem grupo, sem material na coleção) passa. `CONTRATO-CENA §3.4` é explícito:
“Material referenciado por grupo/entidade e ausente na coleção é `invalid_scene`”. Correção: checar cada
`entity.material_ids` contra o conjunto de materiais (snapshot e delta).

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

### BAIXO

**L1. Defaults programáticos divergem da tabela.** `settings.rs:121-139`: `Atmosphere::default()` usa
`time_zone = 0` e `date = "2026-03-21"`, mas `SCHEMAS §1.1` diz default “sistema” e “hoje”. Não afeta o fio
(objeto completo é obrigatório; não há `serde(default)`), só quem criar settings do zero. Correção: documentar a
limitação ou semear no host (como já apontado para F1.16).

**L2. Comentário do teste de malha erra o tamanho do grupo.** `tests/hash.rs:3-5` fala “12 B de grupo” e total
92 B; com `m_concreto` (10 B) o registro é 8+2+10 = 20 B (sem padding) e o fluxo tem **100 B** (confirmado pelo
oráculo manual). O valor pinado está certo; o comentário induz a erro em quem portar para TS.

**L3. Padding do `materialId` é ambíguo e não é exercitado.** `hash.rs:210-220` arredonda o **registro inteiro**
(8+2+len) para múltiplo de 4; `CONTRATO-CENA §5.1` diz apenas “padding até múltiplo de 4” logo após o material,
o que também aceita “padding só do material”. Nenhum teste fixa bytes com `materialId` de comprimento ímpar
(`m_outro`, 7 B, só é usado para provar que o hash *muda*). Correção: escrever a regra no contrato e pinar um
vetor com id ímpar (ex.: `"m"`).

**L4. Grupos com lacuna são aceitos.** `validate.rs:677-729` checa limites e sobreposição, não cobertura de
`[0, indexCount)`. Sondado: `indexCount = 6` com grupos `[0,2)` e `[4,2)` passa, embora `§2.3` diga “particiona”.
Triângulos sem grupo ficam sem material definido (default silencioso). Correção: exigir cobertura contígua ou
declarar explicitamente que lacuna = material default.

**L5. `sceneHash` só é validado na forma, nunca contra o conteúdo.** `validate.rs:273-279` checa `algo`/64 hex;
um hash errado (sondei 64 zeros sobre a fixture) passa. `§5.3` chama o campo de “prova de integridade”. Não é
erro de validação estrutural (o custo é O(cena)), mas falta um ponto dono da conferência — hoje nenhum card de
F1.3 o faz. Correção: documentar que F1.4/F1.7 confere, ou expor `verify_scene_hash` com teste.

**L6. `f64` fora da faixa de `f32` por underflow é aceito como 0.** `§7.3` manda recusar valor não representável;
`1e-50` decodifica para `0.0f32` sem issue (overflow vira `inf` e é pego por `is_finite`). Correção: decodificar
`f64` e conferir `value as f32` finito **e** `value != 0 quando value != 0` (ou usar `serde` com validação).

**L7. `canonical_number` diverge do `Number::toString` em raros doubles de 17 dígitos.**
`hash.rs:128-143`: 1 em 20.096 doubles aleatórios divergiu (1.059.438.285.926.254,2 → Rust `.3`, JS `.2`; ambos
round-trip). Nos 70.000 valores da faixa dos settings não houve divergência, então o risco prático é baixo; mas
`§5.4` exige paridade exata. Correção: formatador com semântica ES (Ryu/Grisu “shortest + closest”) e teste
diferencial contra `node`/vetores fixos.

**L8. Câmera ortográfica retorna `invalid_scene` em vez de `unsupported_feature`.** `camera.rs:334-336` e
`validate.rs:365-367`: ortho é v2/feature `ortho` (`§3.7`, `§6.2`), então o código de recusa deveria distinguir
feature não anunciada de cena inválida.

**L9. O texto de risco da F1.3 contradiz o `§5.3`.** `PLANO-F1.md:313` lista “hash incluir `transform`/`name` por
engano” como risco, mas `CONTRATO-CENA §5.3` **inclui** `canonical16(e.transform)` no manifesto (o código está
certo: inclui `transform`, exclui `name`). O risco deveria citar só `name`/`câmera`/`overrides`.

**L10. Justificativa do `#[allow(clippy::approx_constant)]` continua incorreta.** `params.rs:61-64` afirma que
divergir “na 8ª casa quebraria hash/fixture”, mas `1.0471976_f32` e `std::f32::consts::FRAC_PI_3` têm os mesmos
bits (`0x3f860a92`, conferido). É o L2 já apontado no parecer F1.1/F1.16 e não foi corrigido.

**L11. Fixtures nomeadas na matriz não existem; testes montam em código.** `MATRIZ-TESTES-V1.md:75/77` pede
`mesh.hash-conhecido.json` e `blob.60bytes.json`; `tests/hash.rs` usa um triângulo inline e um blob construído.
O oráculo do hash existe (verifiquei), mas o artefato versionável que F1.5 vai consumir não.

**L12. `SceneMirror::apply_delta` (público) trata `entity.add` sobre id existente como `update`.** `scene.rs:907-909`
insere sem checar; `§4.1` diz “id novo; substituir é erro”. O `apply_delta_atomic` de F1.4 (`delta.rs:110-119`) já
recusa no caminho novo, mas o método antigo continua público e silencioso. Correção: ou torná-lo privado/`pub(crate)`
e deixar só o atômico, ou devolver issue quando `add` já existe.

**L13. `depth_reconstruction` ignora o tipo de projeção.** `camera.rs:184-188` devolve `(-b,-a)` também para
ortho, mas a forma `a/(d−b)` só vale para perspectiva; `view_z_from_ndc` faz o caso ortho separado
(`camera.rs:283-298`). Ortho é v2, mas o parâmetro público fica armado para uso errado. Correção: ramificar ou
documentar “só perspectiva”.

**L14. Malha binária aceita contagens zero.** `validate.rs:617` só exige `vertexCount/indexCount > 0` na forma
inline; com `binary` presente, `§3.3` (“inteiros > 0”) não é aplicado. Correção: exigir > 0 quando não é
`shared`.

## 3. O que está correto (verificado, não tautológico)

- **Reverse-Z**: `depth_coefficients`/`projection_matrix` e a reconstrução `z = a/(d−b)` batem com
  `SPEC-CAMERA §4.3` (`a = −nf/(f−n)`, `b = −n/(f−n)`); `d=1 → near` e `d=0 → far` em ambas as codificações
  (declaradas por parâmetro, sem escolha silenciosa). A sonda numérica e T-V1-036 confirmam.
- **FOV por eixo**: `fovY` é o único escalar, `tan(fovX/2) = tan(fovY/2)·aspect` e `m[0] = 1/(t·aspect)`,
  `m[5] = 1/t` (T-V1-034); `fovAxis = "vertical"` anunciado.
- **Matriz de visão**: RH, frente em −Z, translação `−dot`; conferi numericamente que o alvo da fixture cai em
  `(0,0,−17,69)` e a posição em `(0,0,0)` — sem sinal invertido. `Mat4::inverse` e `determinant` conferem com
  `M·M⁻¹ ≈ I` (erro 1,9e−9) e `det·det⁻¹ = 1`.
- **Hash de malha**: fluxo `HSM1` byte a byte (cabeçalho, flags, posições/normais/uvs/índices, grupo com
  `u16 len` e padding) reproduzido **fora do crate** dá exatamente o pino `5990ca18…afec`; 1 bit muda o hash;
  inline e blob dão o mesmo hash; `transform`/`visible`/`name` não entram.
- **Hash de settings**: o canônico JS e o Rust são idênticos para a fixture, e o BLAKE3 do texto JS bate com o
  pino `59aec544…18f7`. `1.0 → 1`, `1e21 → 1e+21`, `1e-7 → 1e-7`, `-0.0 → 0`. Ordem de chaves é **normalizada**
  (não altera o hash, como manda §5.4), e 1 bit altera o hash de settings e de cena.
- **Settings**: `f64` no núcleo, camelCase no fio via um único `rename_all` (snake_case **não** é aceito —
  sondado), campos/faixas/defaults da tabela `SCHEMAS §1.1` conferem (exceto L1), `version` aceita `1.0`,
  campo desconhecido é ignorado e não entra no hash.
- **Validação**: sem clamp (teste prova que `gloss = 1,5` continua 1,5), `NaN`/`Inf` recusados em transform,
  posições, normais, UVs, AABB, material, câmera, terreno, overrides e settings; AABB errado é aviso +
  recomputo; limites anunciados viram erro com campo/id; textura web tem downscale anunciado e desktop
  `asset_too_large`.
- **`SceneMirror`**: aplica delta só com `baseRevision` exata, atualiza revisão e **cobre `texture.update`**
  (`scene.rs:919-921`; teste `espelho_tipado_reproduz_comportamento_do_state_rs`).
- **Fronteiras**: `render-core` só depende de `blake3`, `sha2`, `serde`, `serde_json`; sem GPU/IO/rede.

## 4. Fechamento

- **Aceite do card:** hashes de malha/settings batem com oráculos independentes; 1 bit muda hash; inline = blob;
  `NaN`/`Inf` recusados; FOV/reverse-Z dentro das tolerâncias. **Parcialmente atendido:** falta oráculo do
  `sceneHash` (M5) e a câmera tem o bloqueante B1.
- **Gate:** clippy, testes (43), workspace e contratos `--strict` verdes; fmt verde nos arquivos de F1.3 (o
  vermelho do workspace é de `delta.rs`/`render-service`, F1.4). Os testes não cobrem `view_projection`, a
  magnitude do jitter nem a câmera default, que é onde estão B1/A1/A2.
- **Recomendação:** corrigir **B1** antes do merge; A1/A2 e M1–M7 no mesmo ciclo; M5 e L3 precisam de decisão de
  contrato (dono de `CONTRATO-CENA §5.1/§5.3`) antes de F1.5.
- **Veredito da 1ª passagem:** **REPROVADO** (superado pela re-revisão do §5).

## 5. Re-revisão 2026-11-21 (correções da F1.3)

**Snapshot:** 2026-11-21 ~11:55 (-03), lido direto do disco (`git` continua ausente). F1.4 seguia mexendo em
`delta.rs`/`render-service`; os gates abaixo foram rodados no estado observado e os arquivos de F1.4 só entram na
conta quando o próprio gate os cobre.

| Gate | Resultado |
|---|---|
| `cargo fmt --check` (workspace `crates/render`) | **verde** (exit 0; sem diffs) |
| `cargo clippy -p render-core --all-targets -- -D warnings` | **verde** |
| `cargo test -p render-core` | **verde**: 52 testes (15 unit + 7 câmera + 9 hash + 7 settings + 14 validação), 0 falhas |
| `cargo check --workspace --all-targets` | **verde** |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**: 0 erros, 1 aviso isento, 1 pendente |
| Oráculo independente do `sceneHash` | manifesto HSC1 reconstruído em **Python** (gramática do cabeçalho de `hash.rs`) = oráculo do teste **byte a byte**; `sha256` = `b9d827…83d4` = `sceneHash` da fixture |
| Oráculo independente do hash de malha | `HSM1` manual (100 B) = `5990ca18…afec` (inalterado) |
| Sondas de câmera | `view_projection`: `w = 2`, `ndc.z = 0,049905`; default: `validate = Ok`, `forward = +Y`, `right = +X`, `up = +Z`; jitter: `±0,375 px` → `±0,00039 NDC` → `0,375 px` medidos |

### 5.1 Convenção de eixos — **não há troca, e a premissa “mundo Y-up” não procede**

O alerta de revisão supõe que o contrato fala mundo Y-up. **O contrato diz o contrário**, e o código novo está
coerente com ele:

- `docs/render/CONTRATO-CENA.md:34` e `:97`: “**+X leste, +Y norte, +Z cima**”; `:102`: “**Sem ‘Y para cima’ em
  nenhum ponto do contrato**. Conversão, se houver, é do importador, não do render.”
- `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:414`: “Up do mundo **+Y**” é a convenção **do Enscape**;
  “**Hestia é Z-up** ⇒ conversão obrigatória na importação”; `:772-773`: `(x,y,z)_enscape → (x,−z,y)_hestia`,
  “nenhum shader deve conhecer Y-up”.
- `camera.rs:65-78`: `target = (0,1,0)` é **direção de mundo** (+Y = norte) com `up = (0,0,1)` (+Z = cima). Isso é
  Z-up correto, não Y-up: a sonda mostra o alvo em espaço de visão `(0,0,−1)` e o ponto `(0,1,5)` em `(0,5,−1)`
  — frente em **−Z** preservada (`camera.rs:8/122-141`), `right = +X` (leste), `up = +Z`.
- O teste `t_v1_036_camera_default_e_valida` (`tests/camera.rs:161`) fixa `forward = +Y` e `right = +X`; o teste
  `t_v1_033_view_projection_do_mundo_para_clip_na_ordem_p_v` (`tests/camera.rs:131`) confirma
  `P·V`, `w > 0`, alvo no centro e `ndc.z ≈ 0,0499`.

**Conclusão:** A1 **corrigido**, sem bloqueante de eixos. Se o time quisesse adotar Y-up, a correção estaria
errada (o `up` teria de ser +Y e o alvo não poderia ser +Y); mas essa mudança exigiria mudar o `CONTRATO-CENA §2.2`
e todo o importador, o que não aconteceu.

### 5.2 Status item a item

| Item | Status | Evidência no código/teste |
|---|---|---|
| **B1** `view_projection` | **CORRIGIDO** | `camera.rs:257-259` faz `P·V`; sonda `w=2`, `ndc.z=0,049905`; teste `t_v1_033_view_projection…` (`tests/camera.rs:131-160`) |
| **A1** default válido | **CORRIGIDO** | `camera.rs:65-78`; `validate=Ok`, `basis`/`view_matrix=Some`; teste `:161-174` |
| **A2** jitter px/NDC | **CORRIGIDO** | `camera.rs:377-399` (`taa_grid_jitter` em px, `taa_grid_jitter_ndc` com `2·px/lado`); teste `:105-129` mede `0,375 px` e rejeita `0,375 NDC` |
| **M1** `indexCount%3` | **CORRIGIDO** | `validate.rs:619-627` + testes inline e blob (`tests/validate.rs:421-477`) |
| **M2** URI fail-closed | **CORRIGIDO** | `validate.rs:242-271`: qualquer `esquema:` e UNC recusados; `C:\` tratado como caminho; sonda `file:`/`smb:` = `false`; teste `:532-562` |
| **M3** `materialIds` órfão | **CORRIGIDO no snapshot** | `validate.rs:560-570`; teste `:480-497`. **Residual (F1.4, fora do escopo):** `delta.rs:143-156` ainda só checa `mesh.groups` |
| **M4** escape do HSC1 | **CORRIGIDO** | `hash.rs:346-362` (`\\`, `\n`, `\r`, `\t`, `\,`, C0/DEL); teste de colisão `tests/hash.rs:258-285`; oráculo Python independente |
| **M5** gramática/oráculo | **ORÁCULO CORRIGIDO; texto normativo pendente** | oráculo real em `tests/hash.rs:19-24` e fixture com hash real; a gramática está no cabeçalho de `hash.rs:21-45`, mas `CONTRATO-CENA §5.3` **não** foi atualizado com escape/separadores |
| **M6** op desconhecida | **PARCIAL — desvio consciente** | `scene.rs:837-841/872-930`: recusa atômica na decodificação, sem aplicação parcial; **mas** `§4.1` manda ignorar com aviso, e `visibility.update` (op v2 conhecida, `§4.1` linha 509) é recusada enquanto `light.*` é ignorada |
| **M7** `unsupported` × `unsupported_feature` | **CORRIGIDO** | `IssueCode::Unsupported` (`validate.rs:26/42`) usado em topology (`:612`) e mime (`:896`); teste `:197-206` |

### 5.3 Ressalvas que impedem “aprovado” pleno

1. **M5 — contrato ainda não é a fonte da gramática.** O oráculo Rust/Python fecha a paridade *se* o TS copiar o
   escape de vírgula/controle. Como `CONTRATO-CENA §5.3` continua com `e.id + "\n" + …` cru, um implementador de
   F1.5 que leia só o contrato erra o hash. **Correção:** levar o bloco de `hash.rs:21-45` para `§5.3` (ou registrar
   a decisão em `DESVIOS.md`) antes de F1.5. Severidade residual: **média** (documentação/paridade).
2. **M6 — política diverge do `§4.1` e é inconsistente.** Recusar é atômico e seguro, mas o contrato manda
   “ignorar com aviso” para op de feature não anunciada; além disso `visibility.update` é uma op **conhecida** v2
   e deveria seguir o mesmo caminho de `light.*` (ignorada com aviso), não virar erro de decode. **Correção:**
   variante `VisibilityUpdate` conhecida + `Unknown` com aviso no planejador, ou atualizar `§4.1`/`DESVIOS` e
   alinhar `light.*`. Severidade residual: **média**.
3. **Baixos ainda abertos (não pedidos nesta rodada):** L3 (padding de `materialId` ambíguo e sem vetor ímpar),
   L4 (grupos com lacuna), L5 (`sceneHash` não reconferido), L8 (ortho devolve `invalid_scene`), L6 (underflow
   `f64→f32`), L7 (tie-break raro do `canonical_number`).

### 5.4 Veredito final

**COM RESSALVAS.** B1, A1, A2 e M1–M4/M7 estão corrigidos e comprovados por teste + sonda independente; não há
troca de convenção de eixos (Hestia permanece Z-up, visão em −Z). Restam M5 (texto normativo) e M6 (política de op
desconhecida), ambos de documentação/decisão, não de matemática — por isso não é “reprovado”, mas também não é
“aprovado” enquanto F1.5 não tiver a gramática no contrato e a política de delta não estiver alinhada.
