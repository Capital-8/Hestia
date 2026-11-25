# W20d — slots avançados no render (metalness, AO e emissivo)

**Ficha:** W20d (lado Rust: sidecar e shader). **Data:** 2026-11-24. **Contrato:** `render-scene/1.3`
(`CONTRATO-CENA §3.4/§3.5`). Nenhum passe de `PASS_ORDER` nem `render-frame-graph.json` mudou.

## 1. O que foi ligado

| Slot | Canal lido | Sem textura (queda) | Onde entra |
|---|---|---|---|
| `metalness` | **B** (ORM: AO=R, roughness=G, metal=B) | fator `material.metalness` | GBuffer `material.r`; PBR direto/ambiente |
| `ao` | **R** | 1,0 (neutro) | GBuffer `albedo.a`; multiplica **só** o ambiente/GTAO, nunca o sol |
| `emissive` | **RGB** (textura sRGB, decodificada pelo formato) | zero | GBuffer `material.g`/`b` + 7 bits de `a`; soma radiância no HDR direto, antes do bloom |

- O emissivo em `cd/m²` é `cor_linear(fator) · intensidade · textura_sRGB`. O fator `emissive`
  (`{color, intensity}`, intensidade 0…1000) é guardado em `MaterialGpu.emissive` (`rgb` linear, `a` = intensidade).
- Carregamento: os três slots usam o **mesmo** caminho/cache da rugosidade (`TextureLoader::sync` +
  `MeshUploader::texture_for`). Falha (arquivo, hash, decode, limite) gera `texture_fallback` uma vez por
  `id + hash` e o slot cai no fator neutro; nada derruba a sessão.
- Mips: metalness/AO = dado linear (`MipKind::LinearData`); emissivo = sRGB (`MipKind::SrgbColor`).

## 2. Por que não houve empacotamento de textura

As três texturas cabem no **grupo 1** do GBuffer sem mudar o limite de 4 grupos de bind nem o número de
texturas por estágio. O grupo 1 passou de 5 para 8 bindings:

| binding | recurso |
|---:|---|
| 0 | storage `array<MaterialGpu>` |
| 1 | sampler do material |
| 2 | cor (sRGB) |
| 3 | normal (linear) |
| 4 | roughness (linear, canal G) |
| 5 | metalness (linear, canal B) — W20d |
| 6 | AO (linear, canal R) — W20d |
| 7 | emissivo (sRGB) — W20d |

Além disso, o cache de texturas da GPU usa como chave o **tipo de mip** (`id#srgb`, `id#normal`,
`id#linear`) em vez do slot. Assim uma única textura ORM referenciada por `roughness`+`metalness`+`ao`
sobe **uma vez** e cada slot lê o seu canal (o mesmo vale para cor/emissivo com o mesmo id).

## 3. GBuffer (5 alvos, 24 B/px — inalterado)

| Alvo | Conteúdo |
|---|---|
| `gbuffer.albedo` (`Rgba8UnormSrgb`) | `rgb` albedo; `a` = AO do material (1,0 sem textura) |
| `gbuffer.normalRough` (`Rgba16Float`) | `xyz` normal; `w` roughness |
| `gbuffer.material` (`Rgba8Unorm`) | `r` metalness; `g`/`b` = emissivo R/G em log1p; `a` = 7 bits do emissivo B + 1 bit de "specular desligado" |
| `gbuffer.geomNormal` / `gbuffer.velocity` | inalterados |

- O specular de 0,5 saiu do canal G (`gbuffer.material.g`): sobra um bit no canal `a` que diz se o
  material pediu specular **0** (os testes de sombra/AO da F2 usam isso para medir só a difusa). O bit
  desligado reconstrói `128/255 = 0,5019608` (`GBUFFER_SPECULAR_UNORM`), exatamente o valor que o
  GBuffer v2 guardava; por isso material sem os slots novos dá a **mesma** radiação especular.
- Emissivo R/G em 8 bits e B em 7 bits: `byte = round(255 · ln(1+rad)/ln(1001))`; o zero é exato
  (`exp(0)−1 = 0`). A quantização relativa é de ~2,7 % por passo (≈0,04 stop) em R/G e ~5,4 % em B,
  adequada a emissivo e bloom.
- Com os três slots ausentes: AO = 1,0, metalness = fator, emissivo = 0 e o `if` do emissivo no
  `fs_direct` não executa. A imagem final é a de hoje.
- **W24:** este layout foi mantido intacto no merge com a W21; o clearcoat/subsurface ganhou um alvo
  próprio (`gbuffer.ext`, 28 B/px no total). Ver `docs/render/W24-material-layout.md`.

## 4. Testes de CPU (valores literais)

- `render-raster/src/material.rs`: canal→campo (ORM `[51,102,153]` ⇒ AO 0,2, roughness 0,4, metal 0,6);
  queda para fator (metal 0,35, AO 1,0, emissivo `#ff0000 × 2 = [2,0,0]`); textura emissiva sRGB
  (128⇒0,21586 · 2 = 0,43172); codificação (`[0,0,0]`⇒0, `[1,0,0]`⇒26, `[0,0,1000]`⇒255) e decodificação
  (26⇒1,02272); bits de `flags.w` (repeat=1, três slots=15); empacotamento do canal `a` do material
  (specular 0,5 + B=26 ⇒ byte 26; specular 0 ⇒ byte 1; B=255 ⇒ 254); `MaterialGpu` = 96 B.
- `render-service/src/textures.rs`: metal/AO/emissivo ausentes ⇒ 3 avisos `texture_fallback` e nenhum
  carregamento; mesmo hash no quadro seguinte não relê nem repete o aviso.
- `render-raster/tests/shader_validate.rs` (naga): `MaterialGpu` do WGSL = 96 B/6 membros; grupo 1 com
  bindings 0…7 e as seis texturas; constantes `EMISSIVE_LOG_MAX` e `GBUFFER_SPECULAR_UNORM` iguais às de
  `params.rs`.

## 5. Para a GPU (teste ignorado)

`tests/materials.rs::w20d_metal_ao_e_emissivo_ligam_os_canais_contra_a_referencia_cpu`
(`#[ignore]`): metalness B=0 vs B=255 muda o difuso; AO R=32 chega ao alfa do albedo; emissivo branco
×1,0 com sol sem incidência dá HDR ≈ 1,01265 (1,02272 da referência CPU de log1p × 0,990099 da névoa a
8 m).

## 6. Riscos / fora do escopo

- A validação da 1.3 ainda emite `feature_parsed_not_rendered` para `material.emissive` e para os slots
  `metalness`/`ao`/`emissive`. O aviso agora está desatualizado, mas a fixture é compartilhada com o TS
  (`scene13.parity.test.ts`) e a mudança pertence ao dono do contrato — não foi feita aqui.
- O passe alfa (vidro) continua sem emissivo; o emissivo entra no HDR opaco. Se o vidro for emissivo no
  futuro, o passe E9 precisa ler os mesmos canais.
