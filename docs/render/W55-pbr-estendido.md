# W55 — PBR estendido: sheen de tecido, metal escovado e relevo (POM)

**Contrato:** `render-scene/1.3` aditivo (`packages/plugin-api/src/scene.ts`, `render-core/src/scene.rs`).
Sem os campos novos, a cena serializa exatamente como antes (nada de `null` novo) e o hash não muda.
Campos opcionais:

| Campo | Faixa validada | Ausente significa |
|---|---|---|
| `sheen.color` (`#rrggbb`), `sheen.roughness`, `sheen.intensity` | rugosidade/peso em `[0, 1]` | sem lóbulo de sheen |
| `anisotropy.strength`, `anisotropy.rotationDeg` | força em `[0, 1]`; rotação em `[−360, 360]` | GGX isotrópico |
| `heightScale` + textura no slot `height` | `(0, 0,2]` m | sem POM |

## Matemática (WGSL e espelho CPU)
- **Sheen** (`material_pbr_ext_cpu::sheen_lobe`): `D_Charlie = (2 + 1/α)·sin²θ^(α/2) / (2π)` com
  `α = r²`, piso `sin²θ = 2⁻⁷` (`SHEEN_SIN2_FLOOR`) e visibilidade de Neubelt
  `V = 1/(4·(N·L + N·V − N·L·N·V))`. Saída `cor · peso · D · V · max(N·L, 0)`.
- **Anisotropia** (`material_pbr_ext_cpu::d_ggx_anisotropic`): `at = α(1 + s)`, `ab = α(1 − s)`, piso
  `α = 10⁻⁴`; `D = (at·ab)³ / (π·d²²)`, `V_SmithGGXCorrelated` anisotrópico (já leva o `1/4`).
  Eixos girados por `rotationDeg` no plano tangente; frame determinístico pela normal.
- **POM** (`material_pbr_ext_cpu::pom_uv`): `Δuv = view.xy / max(view.z, 0,05) · altura`; passos
  adaptativos `8 + ceil(|Δuv|·512)` limitados a `[8, 32]`; o raio desce de 1 e para no primeiro texel
  com `h ≥ raio`.

## G-buffer
O GBuffer v3 não tem bits livres, então o módulo propõe **dois alvos opcionais**, criados só quando
algum material usa sheen/anisotropia:

| Alvo | Formato | B/px | Conteúdo |
|---|---|---:|---|
| `gbuffer.pbr` | `Rgba8Unorm` | 4 | `r` peso do sheen; `g` rugosidade do sheen; `b` força da anisotropia; `a` rotação/360 |
| `gbuffer.sheenColor` | `Rgba8UnormSrgb` | 4 | cor do sheen (encode sRGB pelo hardware) |

Custo **8 B/px**: ≈ 16,6 MB a 1920×1080 e ≈ 66,4 MB a 4K; **zero** quando nenhum material usa. O POM não
ganha alvo (desloca o UV na escrita do GBuffer; custa iterações só no material com mapa de altura).

## Ligação (coordenador)
`render-raster/src/material_pbr_ext.rs` é isolado (como o `material_ext` da W15d): o coordenador
1) liga `fs_material_pbr_ext`/`MaterialPbrExtUniform` no `screen.wgsl` (`fs_direct`) e no `pipeline.rs`;
2) cria os dois alvos extras no `gbuffer.wgsl`/`pipeline.rs` só quando `scene_uses_pbr_ext` for `true`;
3) aplica `pom_uv` no UV da escrita do GBuffer para material com `uses_parallax()`.

## App
`packages/model/src/materialUnico.ts` alimenta o contrato pela categoria (`id`/`name`/`category`):
`tecido`/`fabric`/`veludo`/`cortina`/`couro` → sheen padrão (cor do material, rugosidade 0,5, peso 0,7);
metal com `escovado`/`brushed`/`satinado` → anisotropia 0,7. `aparencia.sheen|anisotropia|altura` vence o
padrão e sobrevive à carga (`materialBlocks.ts::normalizarMaterial`). A biblioteca ainda não tem mapa de
altura, então `heightScale` só sai com `aparencia.altura.escalaMetros` explícita.

## Testes
- `render-core/tests/contrato_w55.rs` — serde aditivo, faixas e hash.
- `render-raster/src/material_pbr_ext{,_cpu}.rs` — D_Charlie (`0,9549297` em `N·H = 0`), Neubelt
  (`0,25` em `1,1`), energia ≤ 1, GGX anisotrópico (`D = 0,588591`, `V = 0,458913`), POM e quantização.
- `render-raster/tests/material_pbr_ext_naga.rs` — parse/validação naga e uniform de 64 B.
- `packages/plugin-api/src/renderPbrExt.test.ts`, `packages/model/src/materialPbrExt.test.ts` — validadores
  e mapeamento do app.
