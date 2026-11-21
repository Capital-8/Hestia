# Auditoria mecânica de citações `Arquivo.ext:linha` — F0.40

> **Data:** 2026-11-21 11:12:51 · **Docs varridos:** `docs/render/**/*.md` (45 arquivos) · **Dump:** `enscape-artifacts/shaders/` (430 arquivos) e `enscape-artifacts/strings/` (2) · **Total de citações:** 3746
>
> Varredura 100 % mecânica (script ad hoc fora do repo; nenhum documento foi alterado; nenhuma dependência adicionada). Verificação de existência/faixa — **sem** julgamento semântico, exceto onde indicado (convenção de numeração, §8).

**Escopo:** citações no formato `Nome.ext:linha` / `Nome.ext:linha–linha2` em `docs/render/**/*.md`, mais as variantes inequívocas listadas no §1.

## 1. Método e padrões capturados

| Padrão | Exemplo | Qtde |
|---|---|---|
| `Nome.ext:linha[-linha2]` (com listas `N,N`) | `FogUpsample.glsl:2249–2252` | 1971 |
| `` `Nome.ext` linha N `` / `` `Nome` linha N `` | `` `Fog.glsl` linha 2 `` | 2 |
| `` `NOME:linha` `` (documento/shader **sem extensão**; sigla resolvida por igualdade ou prefixo único, p. ex. `SPEC-POST` → `SPEC-POST-AA-LENTE.md`) | `` `UI:6` ``, `` `FLUXO §5.2:427` ``, `` `ToneMapping:1291` `` | 137 |
| `` `:linha` `` (shorthand: herda a última citação nomeada anterior no mesmo documento) | `` `:2341` `` | 1472 |
| `` `strings:linha` `` (alias sem extensão → `renderer.strings.txt`) | `` `strings:259158` `` | 140 |
| `` `Nome.ext` NNNN–NNNN `` (fora das crases, **só com faixa**) | `` `renderer.strings.txt` 252893–252894 `` | 6 |
| prosa `linha(s) N` (sem arquivo) | `linha 172` | 18 |
| variante `Nome.ext l.N` | — (não ocorre no corpus) | 0 |

Regras de verificação:

1. **Arquivo:** casamento por nome base no dump (exato → por caixa → sugestão difflib); para `.md`/código, busca no repo (sem `node_modules`) e nos artefatos; para siglas sem extensão, `NOME.md` → prefixo único (preferindo `docs/render/`) → `NOME.glsl`.
2. **Linhas:** `1 ≤ linha ≤ total de linhas` (fim da faixa também conferido).
3. **Shaders com diretiva `#line`:** além do total físico, calcula-se a **cobertura em numeração lógica** (próxima linha = N da diretiva; lacunas = linhas em branco removidas na descompilação) — citação que só cabe aí é marcada `OK_LOGICO` (§8.1).
4. **Shorthand `:N`:** (a) se `N` é maior que qualquer shader/doc do projeto (> 20,867 linhas), o alvo só pode ser um **dump de strings** (convenção dos próprios documentos) → conferido contra `renderer.strings.txt` atual (§8.3); (b) senão, se um arquivo (com extensão) é nomeado **na mesma linha antes do shorthand** e a linha cabe nele, esse é o alvo; (c) senão herda a última citação nomeada anterior no mesmo documento — se a linha o excede, o contexto provavelmente aponta para outro arquivo → **ambígua** (não se inventa alvo).
5. Falsos positivos eliminados na extração: `` `curl.png` 128×128 ``, `` `still.4x.json` 7680×4320 ``, `` `.glsl` 421 `` (dimensões/contagens, não linhas — a variante com espaço exige faixa `N–N`) e `` `samples: 32` `` (anotação campo:valor — a variante sem extensão exige `NOME:NNN` colado).
6. O próprio `AUDITORIA-CITACOES.md` é **excluído** da varredura (não auditar o relatório). Os `docs/` são editados por outras tasks em paralelo — os números valem para o snapshot da data do cabeçalho.

## 2. Totais

| Métrica | Valor |
|---|---|
| **Citações encontradas** | **3746** |
| — `full` | 1971 |
| — `docnoext` | 137 |
| — `short` | 1472 |
| — `stringsnoext` | 140 |
| — `spacevar` | 6 |
| — `prosafile` | 2 |
| — `prosa` | 18 |
| **Arquivos distintos citados (shaders)** | **169** de 430 |
| Arquivos shader **existentes** | 169 (100 % — 0 inexistentes, 0 placeholder) |
| Arquivos shader **inexistentes** | 0 |
| Arquivos do dump **nunca citados** | 261 |
| Citações com **arquivo de shader nomeado** | 1375 (em faixa física: 1366; só na lógica: 8; fora de faixa: 1) |
| Citações **verificadas** (OK + lógicas + fora de faixa = alvo conferido) | **3482** (93,0 %) |
| — `OK` (arquivo existe e linha em faixa) | 2773 |
| — `OK_LOGICO` (só na numeração lógica `#line`) | 8 |
| — `OK_STRINGS` (em faixa no dump de strings atual) | 5 |
| — `FORA_FAIXA` (arquivo existe, linha fora) | 190 |
| — `FORA_FAIXA_STRINGS` (fora do dump atual de strings) | 506 |
| Citações **ambíguas** (alvo não determinável) | 163 (4,4 %) |
| Citações para **arquivo inexistente** | 101 (2,7 %) |

Por família de alvo:

| Família | Total | OK | Lógico | Fora de faixa | Inexistente | Ambígua |
|---|---|---|---|---|---|---|
| shader | 2266 | 2129 | 8 | 1 | 0 | 128 |
| md | 430 | 411 | 0 | 0 | 0 | 19 |
| strings | 889 | 196 | 0 | 693 | 0 | 0 |
| repo | 51 | 42 | 0 | 2 | 0 | 7 |
| js | 5 | 0 | 0 | 0 | 5 | 0 |
| json | 3 | 0 | 0 | 0 | 3 | 0 |
| xml | 61 | 0 | 0 | 0 | 61 | 0 |
| txt | 32 | 0 | 0 | 0 | 32 | 0 |
| indeterminada (sem contexto) | 9 | 0 | 0 | 0 | 0 | 9 |

## 3. Problemas — citações com arquivo de shader nomeado (escopo principal)

9 de 1375 citações nomeadas de shader não conferem na numeração **física** do dump atual:

| Documento:citação | Arquivo citado | Total físico | Motivo |
|---|---|---|---|
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:71` | `VirtualReality.glsl:5–37` | 33 | linha final 37 > total 33; válido só na numeração lógica (#line) — cabe na região original de VirtualReality.glsl |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:261` | `VirtualReality.glsl:5–37` | 33 | linha final 37 > total 33; válido só na numeração lógica (#line) — cabe na região original de VirtualReality.glsl |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:523` | `VirtualReality.glsl:5–37` | 33 | linha final 37 > total 33; válido só na numeração lógica (#line) — cabe na região original de VirtualReality.glsl |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:58` | `Maplets.glsl:1–78` | 70 | linha final 78 > total 70; válido só na numeração lógica (#line) — cabe na região original de Maplets.glsl |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:308` | `Maplets.glsl:5–78` | 70 | linha final 78 > total 70; válido só na numeração lógica (#line) — cabe na região original de Maplets.glsl |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:495` | `TemporalUpscaleCommon.glsl:35–45` | 42 | linha final 45 > total 42; válido só na numeração lógica (#line) — cabe na região original de TemporalUpscaleCommon.glsl |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:800` | `Maplets.glsl:5–78` | 70 | linha final 78 > total 70; válido só na numeração lógica (#line) — cabe na região original de Maplets.glsl |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:331` | `WaterCommon.glsl:14–27` | 20 | linha final 27 > total 20; válido só na numeração lógica (#line) — cabe na região original de WaterCommon.glsl |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:343` | `FillGBuffer.glsl:4360–4460` | 4456 | linha final 4460 > total 4456 |

Nenhuma citação nomeada de shader aponta para arquivo inexistente (165/165 existem; nenhum placeholder tipo `Arquivo.glsl`; nenhum nome divergente de caixa).

## 4. Citações ambíguas (alvo não determinável)

**163** citações — shorthand/prosa cujo arquivo-alvo não pode ser resolvido mecanicamente. Causas observadas:

1. **Contexto herdado excedido** (a linha citada é maior que o arquivo da última citação nomeada anterior): o arquivo real costuma estar em **outra coluna/linha da tabela** — a herança falha. É o caso dos shorthands de tabela (ex.: `:929` logo após `SkyCache_Interface.glsl:…`, quando a linha pertence a outro shader da mesma tabela; `:5790` após `SPEC-CPU-MAPPINGS.md`, quando é `Gi.glsl:5790`). A regra "arquivo nomeado na mesma linha" confirma só quando a linha cabe no arquivo mencionado (senão cairia em alvo errado).
2. **Sem nenhuma citação nomeada anterior** no documento: 9 ocorrências — 6 são **prosa que não é citação de arquivo** (linhas da HUD em `UI.md`, «Linha 1/2/3») e 3 são shorthand isolado em `SPEC-TERRENO-VEGETACAO-AGUA.md:32` (o arquivo do G-buffer só aparece depois, com número).
3. ~~Nome de documento abreviado~~ — **resolvido**: as 137 citações `` `NOME:linha` `` sem extensão (`UI:6`, `FLUXO §5.2:427`, `CONTRATO §9.1:844–847`, `ToneMapping:1291`…) foram casadas por igualdade/prefixo único e **todas conferem** (§2).

| Documento | Ambíguas |
|---|---|
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md` | 36 |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md` | 26 |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md` | 20 |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md` | 19 |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md` | 16 |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md` | 13 |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md` | 12 |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md` | 9 |
| `docs/render/UI.md` | 6 |
| `docs/render/AUDITORIA-F0.28.md` | 3 |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md` | 2 |
| `docs/render/enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md` | 1 |

<details><summary>Lista completa (163)</summary>

| Documento:citação | Número | Contexto herdado (total) | Trecho |
|---|---|---|---|
| `docs/render/AUDITORIA-F0.28.md:119` | `361` | `schemas/render-settings.schema.json` (164) | Correção: `medium` → `balanced` na linha 361. |
| `docs/render/AUDITORIA-F0.28.md:161` | `471–474` | `apps/web/src/ui/render/LiveRenderOverlay.tsx` (347) | - O script **parseia** os fixtures de `docs/` (`:471–474`) mas **não os valida contra os JSON Schemas**; confe |
| `docs/render/AUDITORIA-F0.28.md:199` | `411` | `docs/render/ESTADO-ATUAL.md` (97) | \| F0.30 — `DECISOES-TECNICAS-F1` \| **em andamento** — arquivo termina com `<!-- F0.30:CONTINUA -->` (`:411`) |
| `docs/render/UI.md:240` | `1` | `—` (None) | - **Linha 1 (estado):** modo, resolução da prévia, fps (média móvel de 1 s), backend. |
| `docs/render/UI.md:241` | `2` | `—` (None) | - **Linha 2 (dica contextual):** muda com o modo: |
| `docs/render/UI.md:244` | `3` | `—` (None) | - **Linha 3 (atalhos gerais):** `1/2` modo · `F` enquadrar · `Home` repor · `?` ajuda. |
| `docs/render/UI.md:245` | `2–3` | `—` (None) | - Em repouso por 6 s, as linhas 2–3 somem e fica só a linha 1; qualquer movimento/tecla volta. Preferência "se |
| `docs/render/UI.md:245` | `1` | `—` (None) | - Em repouso por 6 s, as linhas 2–3 somem e fica só a linha 1; qualquer movimento/tecla volta. Preferência "se |
| `docs/render/UI.md:248` | `1` | `—` (None) | - Em modo Voo, um pequeno indicador de velocidade (m/s) aparece na linha 1. |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:170` | `885` | `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md` (494) | \| Taps PCSS 8 (HQ) / 4 (default) em `SunShadow.glsl:885/897` \| `SPEC-QUALIDADE-PRESETS:33,437` \| `:885` = 8 |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:170` | `897` | `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md` (494) | \| Taps PCSS 8 (HQ) / 4 (default) em `SunShadow.glsl:885/897` \| `SPEC-QUALIDADE-PRESETS:33,437` \| `:885` = 8 |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:172` | `5790` | `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md` (492) | \| `MAX_INTERSECTIONS` 32/64 (DEFAULT) e 128 (HQ) \| `SPEC-QUALIDADE-PRESETS:87-88`, `SPEC-CPU-MAPPINGS:251` \ |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:172` | `5793` | `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md` (492) | \| `MAX_INTERSECTIONS` 32/64 (DEFAULT) e 128 (HQ) \| `SPEC-QUALIDADE-PRESETS:87-88`, `SPEC-CPU-MAPPINGS:251` \ |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:172` | `5804` | `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md` (492) | \| `MAX_INTERSECTIONS` 32/64 (DEFAULT) e 128 (HQ) \| `SPEC-QUALIDADE-PRESETS:87-88`, `SPEC-CPU-MAPPINGS:251` \ |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:172` | `5809` | `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md` (492) | \| `MAX_INTERSECTIONS` 32/64 (DEFAULT) e 128 (HQ) \| `SPEC-QUALIDADE-PRESETS:87-88`, `SPEC-CPU-MAPPINGS:251` \ |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:228` | `3228–3299` | `BRDFlib.glsl` (478) | - **Correção sugerida:** `F0`/roughness de clearcoat → `BRDFlib.glsl:221,224,225`; `:3228-3299` só para o pass |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:264` | `1826` | `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md` (550) | `GATHER4_BLOCKER_SEARCH` em `:1826` físico; `:99-101` (lógica) = `SAMPLE_ARRAY`/`MAX_SAMPLES` em `:1877-1878`  |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:264` | `1877–1878` | `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md` (550) | `GATHER4_BLOCKER_SEARCH` em `:1826` físico; `:99-101` (lógica) = `SAMPLE_ARRAY`/`MAX_SAMPLES` em `:1877-1878`  |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:265` | `885` | `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md` (550) | Já `:885`/`:897` (taps) e `:884-897` são **físicas**. Os dois sistemas aparecem em documentos diferentes para  |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:265` | `897` | `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md` (550) | Já `:885`/`:897` (taps) e `:884-897` são **físicas**. Os dois sistemas aparecem em documentos diferentes para  |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:265` | `884–897` | `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md` (550) | Já `:885`/`:897` (taps) e `:884-897` são **físicas**. Os dois sistemas aparecem em documentos diferentes para  |
| `docs/render/enscape-like/AUDITORIA-SHADERS.md:268` | `1792` | `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md` (550) | da Poisson disk e pode concluir que a spec está errada, quando o valor existe em `:1792`. É exatamente o tipo  |
| `docs/render/enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md:343` | `120–178` | `packages/io/src/texturasCatalogo.ts` (174) | \| Esquema do catálogo \| `packages/io/src/texturasCatalogo.ts:15`, `:120-178` \| itens com `mapas.{cor,normal |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:181` | `929–931` | `SkyCache_Interface.glsl` (63) | \| `mat4` \| **view-proj do frame anterior**, aplicada a uma **direção** (`w=0`) \| `:929-931` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:182` | `948` | `SkyCache_Interface.glsl` (63) | \| `vec2` \| tamanho do `LastSkyCache` (usado para clampar e escalar UV) \| `:948` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:183` | `903–904` | `SkyCache_Interface.glsl` (63) | \| `ivec2` \| `offset` corrente; `(−1,−1)` = atualização cheia \| `:903-904` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:185` | `900–951` | `SkyCache_Interface.glsl` (63) | Fluxo (`:900-951`): |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:187` | `904–909` | `SkyCache_Interface.glsl` (63) | 1. **`offset == (−1,−1)`** → cópia direta de `SkyScreenTex` (caminho de `FULL_SKY_UPDATE`), `alpha = 1`. `:904 |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:188` | `912–919` | `SkyCache_Interface.glsl` (63) | 2. **Cubemap:** `skybox = textureLod(Skybox, −dir, 0)`. Sem `HORIZONPLATE`, **hemisfério superior sempre usa o |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:189` | `922–926` | `SkyCache_Interface.glsl` (63) | 3. **`DOMINANT_FRAME`:** se `depth == FAR` **e** `coord % 4 == offset`, copia o pixel fresco de `SkyScreenTex[ |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:192` | `929–944` | `SkyCache_Interface.glsl` (63) | - com `DOMINANT_FRAME` → busca `SkyScreenTex` deslocado de `0,25·(offset−1)/T`, **divide por alpha** (un-premu |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:193` | `948–949` | `SkyCache_Interface.glsl` (63) | 5. **Caso normal:** amostra `LastSkyCache` em `size·uv`, com clamp de meio texel. `:948-949` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:291` | `2712` | `ToneMapping.glsl` (1335) | \| Difusa \| `mix(LOD6(bentN), LOD6(−bentN), 0,25)` \| `:2712` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:292` | `2080–2086` | `ToneMapping.glsl` (1335) | \| Normal "dobrada" \| `mix(N, V, clamp((NdotV·a + b)·ρ, 0, 1))`, `a = 1,02341ρ − 1,51174`, `b = −0,511705ρ +  |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:293` | `2713` | `ToneMapping.glsl` (1335) | \| Ambiente do UBO \| `params.vec3 · (N.y + 1,5)` (0,5 embaixo → 2,5 em cima) \| `:2713` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:294` | `2714` | `ToneMapping.glsl` (1335) | \| Difusa final \| `(1−metal)·AO·albedo·kD·(irrad + ambiente)` \| `:2714` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:295` | `2717–2718` | `ToneMapping.glsl` (1335) | \| Especular \| `LOD(sqrt(ρ)·5)(dir dominante)` \| `:2717-2718`, `:1850-1852` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:295` | `1850–1852` | `ToneMapping.glsl` (1335) | \| Especular \| `LOD(sqrt(ρ)·5)(dir dominante)` \| `:2717-2718`, `:1850-1852` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:296` | `2074–2078` | `ToneMapping.glsl` (1335) | \| Direção dominante \| `mix(N, R, clamp(1−ρ,0,1)·(sqrt(1−ρ)+ρ))` \| `:2074-2078` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:297` | `2107–2109` | `ToneMapping.glsl` (1335) | \| AO especular \| `saturate(pow(NdotV + AO, 2^(−16ρ−1)) − 1 + AO)` \| `:2107-2109` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:298` | `2723–2726` | `ToneMapping.glsl` (1335) | \| Clearcoat \| ramo próprio com `F0 = 1` e `mix` por `smoothstep(0,04; NdotV)` \| `:2723-2726` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:299` | `2733` | `ToneMapping.glsl` (1335) | \| Saída \| `× params.float` (intensidade/exposição) \| `:2733` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:301` | `1828` | `ToneMapping.glsl` (1335) | **Cubemap:** 7 mips (LOD 0…6, `:1828`). Difusa = **mip 6** (o último; com base 512² são 8×8 texels por face).  |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:215` | `1489` | `AtmosphereLib.glsl` (780) | \| limiar de horizonte \| `sunDir.y > 0,01` \| `:1489`, `:2651` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:215` | `2651` | `AtmosphereLib.glsl` (780) | \| limiar de horizonte \| `sunDir.y > 0,01` \| `:1489`, `:2651` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:216` | `2714–2719` | `AtmosphereLib.glsl` (780) | \| *hack* de transparência \| `pow(smoothstep(0,61; 0,01; y), 5)` mistura o céu pré-nuvem \| `:2714-2719` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:217` | `2558–2562` | `AtmosphereLib.glsl` (780) | \| atenuação por nuvem \| `exp(−τ·(0,8; 0,1; 0,002)) · (2; 0,8; 0,4)` \| `:2558-2562` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:218` | `2565–2567` | `AtmosphereLib.glsl` (780) | \| powder \| `mix(0,5+0,5·sat(1−2e^{−80·dC}), 1, sat(τ·0,2))` \| `:2565-2567` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:219` | `1488` | `AtmosphereLib.glsl` (780) | \| ambiente \| `0,2 · LUT_irr(cloud)` \| `:1488`, `:2650` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:219` | `2650` | `AtmosphereLib.glsl` (780) | \| ambiente \| `0,2 · LUT_irr(cloud)` \| `:1488`, `:2650` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:220` | `1491` | `AtmosphereLib.glsl` (780) | \| múltiplo espalhamento \| `15e−8 · MOON · (0,3;0,375;0,45) · I_sol · Y_rgb · (0,8+1,5·max(0,h−0,1))` \| `:14 |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:220` | `2655` | `AtmosphereLib.glsl` (780) | \| múltiplo espalhamento \| `15e−8 · MOON · (0,3;0,375;0,45) · I_sol · Y_rgb · (0,8+1,5·max(0,h−0,1))` \| `:14 |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:220` | `2664` | `AtmosphereLib.glsl` (780) | \| múltiplo espalhamento \| `15e−8 · MOON · (0,3;0,375;0,45) · I_sol · Y_rgb · (0,8+1,5·max(0,h−0,1))` \| `:14 |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:221` | `2630` | `AtmosphereLib.glsl` (780) | \| lua nas nuvens \| fase em `−μ`, `2,902e−6 = 0,26/(128 km·0,7)` \| `:2630`, `:2671` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:221` | `2671` | `AtmosphereLib.glsl` (780) | \| lua nas nuvens \| fase em `−μ`, `2,902e−6 = 0,26/(128 km·0,7)` \| `:2630`, `:2671` \| |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:440` | `1115–1118` | `AtmosphereLib.glsl` (780) | - **Horizon plate:** `uv.x = rotação + atan2(x,z)/2π` (0…1 = 2π, confirmado por `:1115-1118`), `uv.y = 0,455 − |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:440` | `2286–2295` | `AtmosphereLib.glsl` (780) | - **Horizon plate:** `uv.x = rotação + atan2(x,z)/2π` (0…1 = 2π, confirmado por `:1115-1118`), `uv.y = 0,455 − |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:440` | `2596–2608` | `AtmosphereLib.glsl` (780) | - **Horizon plate:** `uv.x = rotação + atan2(x,z)/2π` (0…1 = 2π, confirmado por `:1115-1118`), `uv.y = 0,455 − |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:489` | `1464–1481` | `ToneMapping.glsl` (1335) | \| Qualidade \| `atmosphere_quality` \| draft / medium / high / ultra \| 80–120 segmentos de nuvem; 5–14 passo |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:172` | `1281` | `RestirLightsCombine.glsl` (1193) | \| 0 \| Entrada \| `Scene` (HDR, unidades de buffer, `textureLod(...,0)`) \| `:1281` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:173` | `1263–1281` | `RestirLightsCombine.glsl` (1193) | \| 1 \| Aberração (opcional) \| 5 taps radiais, pesos `(0,4;0;0)…(0;0;0,4)` via `.zyx`, soma 1 por canal \| `: |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:174` | `1290–1292` | `RestirLightsCombine.glsl` (1193) | \| 2 \| Bloom (opcional) \| `c ← c·(1−k) + Bloom`, `k = params.bloomIntensity` \| `:1290-1292` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:175` | `1294` | `RestirLightsCombine.glsl` (1193) | \| 3 \| Escala \| `c ← c · 30,6` (sem clamp aqui) \| `:1294` (chamada; produto em `:728-738`) \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:176` | `1295` | `RestirLightsCombine.glsl` (1193) | \| 4 \| Para XYZ \| `XYZ = M_sRGB→XYZ · c` (D65: 0,4124564… ) \| `:1295`; `Color.glsl:134-138` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:177` | `1296` | `Color.glsl` (228) | \| 5 \| Compressão de croma \| `XYZ.xy ← XYZ.xy · (0,6 + 0,4·smoothstep(−0,15; 0,2; XYZ.xy))` \| `:1296` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:178` | `1297` | `Color.glsl` (228) | \| 6 \| Volta \| `c = M_XYZ→sRGB · XYZ` \| `:1297`; `Color.glsl:139-143` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:179` | `1298` | `Color.glsl` (228) | \| 7 \| Exposição \| `c ← exposure · c` (`exposure = exposureLevels.x` ou override) \| `:1298`; `:1208-1212` \ |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:179` | `1208–1212` | `Color.glsl` (228) | \| 7 \| Exposição \| `c ← exposure · c` (`exposure = exposureLevels.x` ou override) \| `:1298`; `:1208-1212` \ |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:180` | `1299–1302` | `Color.glsl` (228) | \| 8 \| Vinheta (opcional) \| `c ← c · (1 − smoothstep(inner, outer, \\|2(uv−½)·aspecto\\|))` \| `:1299-1302`; |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:180` | `1190–1194` | `Color.glsl` (228) | \| 8 \| Vinheta (opcional) \| `c ← c · (1 − smoothstep(inner, outer, \\|2(uv−½)·aspecto\\|))` \| `:1299-1302`; |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:181` | `1196–1205` | `Color.glsl` (228) | \| 9 \| Sombras/highlights (se **não** `AUTO_CONTRAST`) \| `g = mix(c, luma(c), 0,75)`; `r = 1 − s·0,7·(1−e^{− |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:181` | `1304–1306` | `Color.glsl` (228) | \| 9 \| Sombras/highlights (se **não** `AUTO_CONTRAST`) \| `g = mix(c, luma(c), 0,75)`; `r = 1 − s·0,7·(1−e^{− |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:182` | `1171–1189` | `Color.glsl` (228) | \| 10 \| ACES (Hill) \| `v = 2,0·c`; `v = M_in·v`; `f(v) = (v(v+0,0245786)−0,000090537)/(v(0,983729v+0,432951) |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:183` | `1309` | `Color.glsl` (228) | \| 11 \| HSV (tint + saturação) \| `c' = mix(c, c·tint.rgb, tint.w)`; `S ← saturate(sat·S)`; volta a RGB \| `: |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:184` | `1310–1312` | `Color.glsl` (228) | \| 12 \| sRGB (se **não** `KEEP_LINEAR_COLOR_SPACE`) \| curva exata (12,92 / 0,0031308 / 1,055 / 2,4) \| `:131 |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:185` | `1314–1321` | `Color.glsl` (228) | \| 13 \| Auto-contraste (se `AUTO_CONTRAST`) \| remapeia por luminância entre os percentis, em valores **já co |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:186` | `1159–1169` | `Color.glsl` (228) | \| 14 \| Dither \| `floor(c·256 + n)·(1/255)`, `n ∈ [−1,1]³` por hash de pixel \| `:1159-1169` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:190` | `1171–1178` | `Color.glsl` (228) | - **`M_in` é a matriz sRGB→ACEScg** de Hill (0,59719 / 0,35458 / 0,04823 na primeira coluna) e `M_out` a inver |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:192` | `1187` | `node_modules/three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js` (200) | - **O `×2,0` está dentro do ACES** (`:1187`), depois da exposição. Não é um segundo exposure; é parte do fit ( |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:193` | `1187` | `node_modules/three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js` (200) | - **`saturate` no fim do ACES corta tudo acima de 1,0** (`:1187`) — não há rolloff além do branco; o "ombro" t |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:195` | `1304` | `node_modules/three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js` (200) | - **Sombras/highlights e auto-contraste são mutuamente exclusivos em tempo de compilação** (`:1304` vs `:1314` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:195` | `1314` | `node_modules/three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js` (200) | - **Sombras/highlights e auto-contraste são mutuamente exclusivos em tempo de compilação** (`:1304` vs `:1314` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:210` | `818` | `AutoExposureCommon.glsl` (27) | \| Boost noturno \| `+4·smoothstep(2, −1, EV)` \| `:818` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:211` | `830` | `AutoExposureCommon.glsl` (27) | \| Exposição \| `1/(1,2·2^EV)`, teto **1,5** \| `:830`; `AutoExposureCommon.glsl:15-18,24` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:212` | `823–830` | `AutoExposureCommon.glsl` (27) | \| Adaptação \| `mix` em `log2(exposição)`; `a ← a^3,75` quando o alvo escurece \| `:823-830` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:213` | `845` | `AutoExposureCommon.glsl` (27) | \| Manual \| `EV = log2(B²·100/(p·q))` ⇒ mesma `1/(1,2·2^EV)`; `B` = brilho-alvo, `p`/`q` = parâmetros de câme |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:214` | `853–854` | `AutoExposureCommon.glsl` (27) | \| Saídas \| `ExposureLevelsTex` (RGBA32F) e `LinearExposureTex` (R16F = `0,5/exposição`) \| `:853-854` \| |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:223` | `1309` | `docs/render/enscape-like/SPEC-POST-AA-LENTE.md` (838) | - **Não faz white balance adaptativo**: o tint é um `vec4` autorado por parâmetro, não derivado da cena (`:130 |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:268` | `1311` | `Color.glsl` (228) | \| **I8** \| Auto-contraste opera em valores **já codificados em sRGB** e depois o dither quantiza \| `:1311`  |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:268` | `1314` | `Color.glsl` (228) | \| **I8** \| Auto-contraste opera em valores **já codificados em sRGB** e depois o dither quantiza \| `:1311`  |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:268` | `1161` | `Color.glsl` (228) | \| **I8** \| Auto-contraste opera em valores **já codificados em sRGB** e depois o dither quantiza \| `:1311`  |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:269` | `1159–1169` | `Color.glsl` (228) | \| **I9** \| Dither é **±1 LSB** (`n ∈ [−1,1]` × 1/255), não ±½ LSB, e `floor` permite 257 níveis \| `:1159-11 |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:270` | `1296` | `Color.glsl` (228) | \| **I10** \| Compressão de croma com limiar **absoluto pré-exposição** \| `:1296` \| baixa/média \| Dessatura |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:275` | `1187` | `docs/render/enscape-like/SPEC-POST-AA-LENTE.md` (838) | \| **I15** \| `saturate` dentro do ACES + HSV depois \| `:1187,1309` \| baixa \| Realces > 1 perdem matiz ante |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:275` | `1309` | `docs/render/enscape-like/SPEC-POST-AA-LENTE.md` (838) | \| **I15** \| `saturate` dentro do ACES + HSV depois \| `:1187,1309` \| baixa \| Realces > 1 perdem matiz ante |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:215` | `605–619` | `INVENTARIO.md` (589) | \| Meia-res / checkerboard \| `HALF_RES`, `DENOISER == DENOISER_*_CHECKER_BOARD` \| `samplePos` remapeado (`:6 |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:238` | `495–514` | `GiIndirect.glsl` (123) | 6. empacota o resultado para o denoiser conforme `DENOISER_TYPE` (`:495–514`): RELAX recebe |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:298` | `3346–3351` | `ReSTIRLightCommon.inl` (102) | dump `:3346–3351`). |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:326` | `131–133` | `PathTrace.inl` (116) | em `PathTrace.inl:42` (terceiro `out` do shade) e é somado em `:131–133`. |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:497` | `215–220` | `TemporalUpscaleCommon.glsl` (42) | \| Histórico \| Catmull-Rom (`CATMULL_HISTORY 1`) ou bilinear \| `:38–41`, `:215–220` \| |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:498` | `178–186` | `TemporalUpscaleCommon.glsl` (42) | \| Reprojeção \| por `VelocityTex` se disponível, senão por matriz + profundidade máxima do 3×3 \| `:178–186`, |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:498` | `154–173` | `TemporalUpscaleCommon.glsl` (42) | \| Reprojeção \| por `VelocityTex` se disponível, senão por matriz + profundidade máxima do 3×3 \| `:178–186`, |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:499` | `207` | `TemporalUpscaleCommon.glsl` (42) | \| Feedback \| `params.feedback · (1 + (0.905x − 1.9)x)` com `x = saturate(distScale·\|d\|²)` \| `:207`, `Temp |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:500` | `239–241` | `TemporalUpscaleCommon.glsl` (42) | \| Feedback por luma \| piso `1e-4·luma(hist)/\|luma(cur)−luma(hist)\|` \| `:239–241` \| |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:501` | `231` | `TemporalUpscaleCommon.glsl` (42) | \| Máscara de vídeo-textura \| reduz sigma em 25% e soma `0.1` ao feedback \| `:231`, `:246` \| |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:501` | `246` | `TemporalUpscaleCommon.glsl` (42) | \| Máscara de vídeo-textura \| reduz sigma em 25% e soma `0.1` ao feedback \| `:231`, `:246` \| |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:502` | `188–192` | `TemporalUpscaleCommon.glsl` (42) | \| Fora da tela \| devolve o frame atual (sem histórico) \| `:188–192` \| |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:76` | `4790` | `LightsTiledCommon.glsl` (897) | por tile em `shared` (`:4790`, `LightsTiledShading.glsl:5500–5506`), `local_size 16×16` (`:5455`) e **quatro |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:500` | `5700–5701` | `LightsTiledShading_Interface.glsl` (72) | `:5700–5701`). Arrays em `shared`: posições+raio (`vec4`), cor, dims, matriz 3×3 e shadow id |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:501` | `5500–5506` | `LightsTiledShading_Interface.glsl` (72) | (`:5500–5506`), com `barrier()` antes e depois do carregamento (`:5513`, `:5537`). |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:501` | `5513` | `LightsTiledShading_Interface.glsl` (72) | (`:5500–5506`), com `barrier()` antes e depois do carregamento (`:5513`, `:5537`). |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:501` | `5537` | `LightsTiledShading_Interface.glsl` (72) | (`:5500–5506`), com `barrier()` antes e depois do carregamento (`:5513`, `:5537`). |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:503` | `5544–5693` | `LightsTiledShading_Interface.glsl` (72) | O laço por luz (`:5544–5693`): |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:505` | `5546–5551` | `LightsTiledShading_Interface.glsl` (72) | 1. `L`, `d`, `N·L` (`:5546–5551`); |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:506` | `5552–5561` | `LightsTiledShading_Interface.glsl` (72) | 2. dims + eixo + `cosOuter` (`:5552–5561`); |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:508` | `5564` | `LightsTiledCommon.glsl` (897) | `d < R && cos > cosOuter`) em `:5564`; |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:509` | `5568–5569` | `LightsTiledCommon.glsl` (897) | 4. teste de "luz atrás da superfície" `dot(N, lightPos + N·maxHalf − p) > 0` (`:5568–5569`); |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:510` | `5611–5646` | `LightsTiledCommon.glsl` (897) | 5. **shadow map** (4 taps) + **SS shadows** opcionais (`:5611–5646`); |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:511` | `5600–5605` | `LightsTiledCommon.glsl` (897) | 6. IES + cone (`:5600–5605` e `:5582–5598`); |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:511` | `5582–5598` | `LightsTiledCommon.glsl` (897) | 6. IES + cone (`:5600–5605` e `:5582–5598`); |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:512` | `5608` | `LightsTiledCommon.glsl` (897) | 7. janela `(1−(d/R)⁴)²` (`:5608`); |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:513` | `5655–5690` | `LightsTiledCommon.glsl` (897) | 8. shading por forma (LTC/nearest), `1/π`, `+=` (`:5655–5690`). |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:515` | `5768–5769` | `LightsTiledCommon.glsl` (897) | `imageStore` **aditivo** no `LightBuffer` com `clampToMaxHalfFloat` (`:5768–5769`) — o passe roda **4 vezes**, |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:516` | `5655–5671` | `LightsTiledCommon.glsl` (897) | uma por `EMIT_SHAPE` (`:5655–5671`), cada uma com sua contagem e seu offset inicial (`:5736–5753`). |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:516` | `5736–5753` | `LightsTiledCommon.glsl` (897) | uma por `EMIT_SHAPE` (`:5655–5671`), cada uma com sua contagem e seu offset inicial (`:5736–5753`). |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:521` | `5757–5760` | `LightsTiledCommon.glsl` (897) | lotes** (`for (offset = MAX_LIGHTS; offset < count; offset += MAX_LIGHTS)`, `:5757–5760`). Cada lote |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:175` | `997` | `DofCommon.glsl` (67) | - `TILE = 16` (`DofCommon.glsl:1`), tile com stride `16×gl_FragCoord` (`:997`). |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:176` | `1002–1011` | `DofCommon.glsl` (67) | - 20 amostras em padrão blue-noise (`:1002–1011`), profundidade linearizada (`:1006`), `CoC` por amostra (`:10 |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:176` | `1006` | `DofCommon.glsl` (67) | - 20 amostras em padrão blue-noise (`:1002–1011`), profundidade linearizada (`:1006`), `CoC` por amostra (`:10 |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:176` | `1007` | `DofCommon.glsl` (67) | - 20 amostras em padrão blue-noise (`:1002–1011`), profundidade linearizada (`:1006`), `CoC` por amostra (`:10 |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:177` | `1013` | `DofCommon.glsl` (67) | - Saída `vec4(maxZ, maxCoC, minZ, 1)` (`:1013`), com `minZ = max(minZ, 5·focalDepth)` (`:1012`) — impede que u |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:177` | `1012` | `DofCommon.glsl` (67) | - Saída `vec4(maxZ, maxCoC, minZ, 1)` (`:1013`), com `minZ = max(minZ, 5·focalDepth)` (`:1012`) — impede que u |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:195` | `1379` | `DofCommon.glsl` (67) | - Raio de amostragem: `offset = CoC · kernelMatrix · tap.xy` em pixels (`:1379`), então o kernel cresce com o  |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:196` | `1377` | `DofCommon.glsl` (67) | - O fator `3,0/CoC` (`:1377`) normaliza a **cobertura** do tap: `saturate(\|CoC_amostra\| · 3/CoC − anel + 1)` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:196` | `1384` | `DofCommon.glsl` (67) | - O fator `3,0/CoC` (`:1377`) normaliza a **cobertura** do tap: `saturate(\|CoC_amostra\| · 3/CoC − anel + 1)` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:196` | `1385–1388` | `DofCommon.glsl` (67) | - O fator `3,0/CoC` (`:1377`) normaliza a **cobertura** do tap: `saturate(\|CoC_amostra\| · 3/CoC − anel + 1)` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:197` | `1391` | `DofCommon.glsl` (67) | - Separação near/far: o acumulador `near` recebe `×2` quando a amostra é far (`signedCoC ≥ 0`, `:1391`); a cob |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:197` | `1346–1354` | `DofCommon.glsl` (67) | - Separação near/far: o acumulador `near` recebe `×2` quando a amostra é far (`signedCoC ≥ 0`, `:1391`); a cob |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:198` | `1398` | `DofCommon.glsl` (67) | - **Cobertura alfa**: `alphaOut = saturate(accNear.a / (psf(CoC) · 49))` (`:1398`) — mede quanto do disco foi  |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:198` | `1399` | `DofCommon.glsl` (67) | - **Cobertura alfa**: `alphaOut = saturate(accNear.a / (psf(CoC) · 49))` (`:1398`) — mede quanto do disco foi  |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:199` | `1394–1395` | `DofCommon.glsl` (67) | - `1e-6` de bias cruzado entre os acumuladores para nunca dividir por zero (`:1394–1395`). |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:272` | `1562–1589` | `Color.glsl` (228) | 3. **Estatísticas de 8 vizinhos + centro** de cor e cor² (`:1562–1589`); com `DOF_DEPTH_DISCARD` cada vizinho  |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:273` | `1626` | `Color.glsl` (228) | 4. **Reprojeção**: `uv − velocity` (`:1626`); sem vetor, reprojeta por `invViewProj·(NDC, z)` (`:1628–1634`).  |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:273` | `1628–1634` | `Color.glsl` (228) | 4. **Reprojeção**: `uv − velocity` (`:1626`); sem vetor, reprojeta por `invViewProj·(NDC, z)` (`:1628–1634`).  |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:273` | `1636–1639` | `Color.glsl` (228) | 4. **Reprojeção**: `uv − velocity` (`:1626`); sem vetor, reprojeta por `invViewProj·(NDC, z)` (`:1628–1634`).  |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:274` | `1646` | `Color.glsl` (228) | 5. **Histórico**: Catmull-Rom 9 taps com pesos cúbicos e `max(0, …)` (`:1646`; função em `:974–1002`). |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:274` | `974–1002` | `Color.glsl` (228) | 5. **Histórico**: Catmull-Rom 9 taps com pesos cúbicos e `max(0, …)` (`:1646`; função em `:974–1002`). |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:277` | `1666–1669` | `TemporalUpscaleCommon.glsl` (42) | 8. **Feedback por luminância** (`LUMABASED_FEEDBACK`): se a diferença de luma entre histórico clampado e atual |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:365` | `2839–2862` | `ArtModeFilterSBuffer.glsl` (886) | 2. `ArtModeContour` (linhas de contorno com `GLASS_TRANSPARENT`, `:2839–2862`), `DownsampleContourLines`, `Acc |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:365` | `1637` | `ArtModeFilterSBuffer.glsl` (886) | 2. `ArtModeContour` (linhas de contorno com `GLASS_TRANSPARENT`, `:2839–2862`), `DownsampleContourLines`, `Acc |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:365` | `1707` | `ArtModeFilterSBuffer.glsl` (886) | 2. `ArtModeContour` (linhas de contorno com `GLASS_TRANSPARENT`, `:2839–2862`), `DownsampleContourLines`, `Acc |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:366` | `2832–2912` | `ArtModeFilterSBuffer.glsl` (886) | 3. `ArtModeDrawHatching` (aquarela/hatching; 3 camadas, `SBuffer`, `HATCHED_SHADOWS`, supressão de flicker, `: |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:343` | `849` | `SPEC-ATMOSFERA-V2.md` (753) | \| `ExposureBrightness` \| 50 \| `r_exposureBrightness` `:252877` \| Entra como **escala** ou como **EV fotogr |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:343` | `845` | `SPEC-ATMOSFERA-V2.md` (753) | \| `ExposureBrightness` \| 50 \| `r_exposureBrightness` `:252877` \| Entra como **escala** ou como **EV fotogr |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:32` | `3296–3300` | `—` (None) | G-buffer (`:3296-3300`, `:3320`, `:3415-3436`). Os dois usos de `UNITS_PER_METER = 45` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:32` | `3320` | `—` (None) | G-buffer (`:3296-3300`, `:3320`, `:3415-3436`). Os dois usos de `UNITS_PER_METER = 45` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:32` | `3415–3436` | `—` (None) | G-buffer (`:3296-3300`, `:3320`, `:3415-3436`). Os dois usos de `UNITS_PER_METER = 45` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:65` | `733–776` | `HorizonPlate.glsl` (16) | `HeightmapGenQuadTree` (pirâmide de mínimos 2×2 + 8 diagonais — `:733-776`), |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:66` | `720–737` | `HorizonPlate.glsl` (16) | `HeightmapGenNormalmap` (Sobel 3×3 sobre o canal **A** = altura — `:720-737`) e `HeightmapCopyNormalmap` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:67` | `707–720` | `HorizonPlate.glsl` (16) | (cópia de tile RGB com `A=1` — `:707-720`). **Não há shader de malha de terreno, nem splat/blend de |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:140` | `3334` | `GrassCommon.glsl` (115) | da borda do modelo em pixels (`:3334`). O tufo **só nasce se `birth > 0` e se o teste de borda da tela passar* |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:141` | `3271–3278` | `GrassCommon.glsl` (115) | (`EX_12692540511406048165`, um teste de 6 planos contra o frustum — `:3271-3278`, `:3363`). |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:141` | `3363` | `GrassCommon.glsl` (115) | (`EX_12692540511406048165`, um teste de 6 planos contra o frustum — `:3271-3278`, `:3363`). |

</details>

## 5. Citações de dumps de strings (fora do escopo shader, mesma varredura)

Dump atual: `renderer.strings.txt` = **91,492 linhas** · `settings-ascii.txt` = **7,517 linhas**. Citações conferidas: 196 em faixa, **693 fora de faixa** (as specs citam uma extração anterior — §8.3).

| Arquivo citado | Fora de faixa | Observação |
|---|---|---|
| `renderer.strings.txt` | 619 | extração anterior (~270 mil linhas); atual = 91.492 |
| `settings-ascii.txt` | 74 | extração anterior (≥22.702 linhas); atual = 7.517 |

<details><summary>Lista completa (693)</summary>

| Documento:citação | Número | Alvo |
|---|---|---|
| `docs/render/enscape-like/INVENTARIO.md:19` | `252695–253782` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:204` | `247027–247035` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:204` | `247036` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:246` | `247553–247555` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:257` | `252695–253782` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:306` | `247553–247580` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:343` | `252893` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:343` | `252889` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:343` | `252815` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:403` | `245049` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:415` | `246885–246913` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:416` | `269003` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:424` | `246890–246925` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:465` | `269009` | `strings` |
| `docs/render/enscape-like/INVENTARIO.md:541` | `246885–246925` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:542` | `245049` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:543` | `247027–247038` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:544` | `247553–247580` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:545` | `252695–253782` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:546` | `271088` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:547` | `269003–269005` | `renderer.strings.txt` |
| `docs/render/enscape-like/INVENTARIO.md:548` | `269009` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:203` | `253105` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:203` | `253104` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:204` | `253139` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:204` | `253130` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:205` | `253128` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:273` | `253628` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:273` | `253627` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:321` | `252840–252846` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:355` | `253537–253540` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:355` | `253536` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:355` | `253539` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:355` | `253541` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:363` | `252845–252945` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:367` | `252869–252870` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:368` | `252867–252868` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:369` | `252857–252858` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:370` | `252941–252942` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:371` | `252939–252940` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:372` | `252927–252928` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:373` | `252933–252934` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:374` | `252929–252930` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:375` | `252925–252926` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:376` | `252921–252924` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:377` | `252919–252920` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:378` | `252923–252924` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:379` | `252977–252978` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:380` | `253628` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:380` | `253627` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:381` | `252975–252976` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:382` | `252807–252808` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:383` | `252981–252982` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:384` | `252999–253000` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:385` | `253139` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:385` | `253130` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:386` | `253105` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:386` | `253104` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:387` | `253097` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:387` | `253096` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:388` | `253107` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:388` | `253098` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:389` | `253141` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:389` | `253140` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:555` | `252840–252846` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:559` | `253537–253540` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:559` | `253536` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:559` | `253539` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:559` | `253541` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md:602` | `253139` | `SunGlare.glsl` |
| `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md:494` | `252845–252945` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:38` | `259158` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:39` | `20478–20479` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:39` | `21560` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:43` | `20632` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:43` | `20645` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:43` | `20650` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:43` | `20665` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:43` | `20473` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:44` | `21505–21521` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:48` | `253031` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:48` | `253038` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:49` | `21168` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:67` | `253619–253620` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:68` | `253621–253622` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:69` | `253607–253608` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:74` | `254091–254105` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:76` | `22505` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:78` | `269124–269125` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:79` | `252871–252878` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:82` | `259343` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:100` | `259158` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:100` | `259228` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:101` | `242742–242743` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:101` | `247500–247501` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:102` | `259009` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:102` | `259202` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:102` | `259307` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:115` | `20647` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:115` | `21505` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:116` | `20644` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:116` | `21521` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:117` | `20623` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:118` | `20645` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:118` | `21168` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:119` | `20650` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:120` | `20632` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:120` | `20977` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:121` | `20665` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:122` | `20473–20483` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:125` | `22005` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:125` | `21563` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:125` | `21188` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:130` | `252949–252950` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:130` | `252947–252948` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:160` | `22626` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:160` | `20716` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:161` | `22452` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:162` | `20405` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:162` | `20444` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:162` | `20396` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:163` | `252155–252157` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:168` | `253060–253061` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:172` | `253062–253063` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:213` | `253050–253059` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:215` | `253048–253049` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:215` | `254023–254024` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:216` | `254025–254026` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:216` | `254035–254036` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:218` | `20665` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:225` | `253062` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:226` | `20632` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:226` | `22505` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:227` | `250691–250692` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:227` | `250718` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:227` | `247781` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:227` | `247800` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:248` | `253619–253620` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:249` | `253621–253622` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:251` | `253607–253608` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:256` | `20408–20409` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:281` | `22499` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:281` | `247610` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:281` | `22058` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:282` | `253032–253033` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:283` | `253031` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:283` | `253038` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:284` | `20623` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:284` | `20645` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:302` | `252791` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:305` | `252873–252874` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:317` | `20650` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:318` | `17007` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:318` | `17069` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:318` | `252861–252862` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:334` | `253036–253037` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:337` | `252997–252998` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:421` | `253029` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:421` | `253977` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:476` | `259202` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:477` | `259307` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:478` | `259343` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:478` | `268958` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:478` | `270807` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:479` | `270806` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:479` | `272521` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:480` | `259201` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:480` | `259256` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:480` | `259306` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:480` | `251694` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:481` | `269877` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:482` | `259158` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:482` | `259228` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:488` | `20572` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:488` | `21625` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:488` | `21984` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:488` | `20570` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:499` | `252915–252916` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:502` | `21182–21184` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:521` | `253619–253622` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:526` | `245880–245893` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:526` | `253972–253973` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:527` | `253937–253970` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:527` | `253977–253987` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:528` | `253607` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:551` | `254091–254105` | `strings` |
| `docs/render/enscape-like/SPEC-CAMERA-LENTE.md:778` | `253039–253040` | `strings` |
| `docs/render/enscape-like/SPEC-CENA-E-CAPTURA.md:115` | `242288–242303` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CENA-E-CAPTURA.md:140` | `248884–248924` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CENA-E-CAPTURA.md:157` | `242269–242276` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CENA-E-CAPTURA.md:272` | `252893–252894` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CENA-E-CAPTURA.md:457` | `254090–254105` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CENA-E-CAPTURA.md:524` | `254038–254069` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:25` | `246481–246482` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:26` | `251517` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:26` | `252232` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:26` | `252889` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:26` | `252897` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:27` | `252030–252042` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:78` | `228138` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:78` | `228168` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:86` | `249219–249227` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:138` | `246561` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:138` | `247221` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:195` | `252863` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:195` | `252865` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:234` | `251517` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:234` | `252232` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:235` | `252889` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:236` | `252897` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:238` | `252030–252042` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:242` | `270005–270006` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:246` | `246422` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:247` | `246471–246482` | `strings` |
| `docs/render/enscape-like/SPEC-COLOR-MANAGEMENT.md:272` | `249219–249227` | `strings` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:11` | `252695–253782` | `renderer.strings.txt (implícito)` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252869` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252867` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252941` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252939` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252929` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252925` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252931` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252921` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252626` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252923` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252977` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `253587` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252599` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252605` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `253639` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252807` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252975` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252981` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `252999` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `253090` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `253102` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `253233` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `253140` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `253539` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:96` | `254134` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:108` | `252814` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:162` | `259223` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:162` | `259331` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:191` | `252572` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:191` | `252573` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:192` | `252580` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:192` | `252581` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:193` | `252579` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:193` | `252570` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:193` | `252569` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:194` | `252567` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:194` | `252568` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:195` | `252628` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:196` | `252630` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:196` | `252623` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:197` | `252571` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:197` | `252626` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:198` | `252624` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:198` | `252625` | `CONTRATO-CENA.md` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:224` | `247604–247607` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:239` | `252857–252858` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:240` | `253201` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:241` | `253495` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:241` | `253497` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:242` | `253503` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:242` | `253505` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:243` | `253511` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:243` | `253513` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:244` | `253501` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:245` | `248470` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:257` | `253179` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:257` | `253552` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:257` | `253482` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:320` | `254133` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:321` | `253666` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:322` | `252857` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:323` | `253709` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:323` | `253697` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:325` | `252625` | `SkyAtmosphere.glsl` |
| `docs/render/enscape-like/SPEC-CPU-MAPPINGS.md:329` | `253141` | `SkyAtmosphere.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:38` | `253463–253470` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:59` | `253239–253301` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:71` | `254134` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:85` | `253024` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:85` | `253028` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:85` | `253018` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:86` | `253003` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:86` | `253082` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:86` | `253080` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:87` | `252997` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:87` | `253005` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:87` | `252991` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:88` | `252983` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:88` | `252987` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:89` | `252989` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:111` | `253595` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:111` | `253597` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:112` | `253653` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:175` | `253474` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:175` | `253478` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:189` | `253518` | `NRDWrapper.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:190` | `253512` | `NRDWrapper.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:190` | `253496` | `NRDWrapper.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:190` | `253502` | `NRDWrapper.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:192` | `253508` | `PathTrace.inl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:196` | `253045` | `PathTrace.inl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:196` | `253639` | `PathTrace.inl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:197` | `253041` | `PathTrace.inl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:197` | `253011` | `PathTrace.inl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:273` | `253291` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:274` | `253293` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:299` | `253761` | `ReSTIRLightCommon.inl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:302` | `253556` | `RestirPresample.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:312` | `253295` | `MapletFormat.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:312` | `253297` | `MapletFormat.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:313` | `253249` | `MapletFormat.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:313` | `253301` | `MapletFormat.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:314` | `253247` | `MapletFormat.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:318` | `253245` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:318` | `253241` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:319` | `253239` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:319` | `253267` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:319` | `253255` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:320` | `253261` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:320` | `253263` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:321` | `253257` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:322` | `253243` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:339` | `253233` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:370` | `253319` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:441` | `253436` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:441` | `253444` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:441` | `253490` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:442` | `253432` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:484` | `253734` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:484` | `253727` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:485` | `253732` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:485` | `253733` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:486` | `253780` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:486` | `253781` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:486` | `253759` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:509` | `253709` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:511` | `253697` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:515` | `253593` | `FsrReactiveMask.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:515` | `241065` | `FsrReactiveMask.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:516` | `252771` | `FsrReactiveMask.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:516` | `252761` | `FsrReactiveMask.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:517` | `252765` | `FsrReactiveMask.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:517` | `252773` | `FsrReactiveMask.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:517` | `252779` | `FsrReactiveMask.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:517` | `252781` | `FsrReactiveMask.glsl` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:583` | `254134` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:584` | `253501` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:585` | `253495` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:585` | `253503` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:586` | `253511` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:589` | `253078` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:589` | `253732` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:590` | `253771` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:590` | `253773` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:773` | `253767` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-GI-RT-SOMBRAS.md:773` | `253778` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:26` | `252851–252854` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:40` | `253561` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:41` | `253563` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:41` | `253565` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:41` | `253567–253581` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:44` | `253686` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:49` | `242801–242802` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:60` | `251849–251870` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:87` | `253556` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:91` | `253068` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:109` | `252852` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:130` | `251422` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:130` | `251427` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:131` | `248578` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:173` | `251851–251852` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:182` | `253587` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:185` | `253095` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:188` | `252935–252936` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:194` | `253561` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:195` | `253563` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:196` | `253565` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:197` | `253559` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:198` | `253567` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:199` | `253569` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:200` | `253571` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:201` | `253573` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:202` | `253575` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:203` | `253577` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:204` | `253579` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:205` | `253581` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:232` | `251385–251386` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:239` | `253637` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:253` | `246296` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:257` | `252937–252938` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:258` | `253136` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:258` | `253138` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:258` | `253086` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:267` | `253686` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:294` | `242801–242802` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:374` | `251849–251870` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:376` | `242803–242810` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:380` | `242811–242812` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:382` | `246331` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:419` | `251812` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:419` | `251769` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:425` | `246452` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:432` | `253556` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:433` | `253348–253350` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:433` | `253307–253310` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:436` | `253068–253069` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:455` | `246292–246350` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:479` | `253629` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:527` | `253625–253626` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:528` | `253623–253624` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:576` | `253581` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:576` | `253580–253584` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:605` | `253011` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:606` | `253092–253093` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:607` | `253136–253137` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:608` | `253138` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:609` | `253082` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:609` | `253091` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:610` | `253086` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:610` | `253083` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:611` | `253084–253085` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:612` | `253080–253081` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:613` | `252937–252938` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:614` | `253617–253618` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:615` | `253613` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:616` | `252841–252842` | `Light.glsl` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:809` | `242801` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:823` | `242803–242810` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:835` | `252935` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:879` | `251849–251870` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:885` | `253559–253581` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:886` | `253686` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:888` | `253052–253054` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md:910` | `242801–242802` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:203` | `253094` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:203` | `253677` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:268` | `253068` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:285` | `252973` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:311` | `252959–252960` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:326` | `253187–253188` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:333` | `253056` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:333` | `252951–252952` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:377` | `254134` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:377` | `253681` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:377` | `253495–253513` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:377` | `252963–252973` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-MATERIAIS-PBR.md:377` | `253007–253013` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:21` | `247438` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:27` | `253551` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:39` | `247083–247095` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:40` | `247116–247137` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:41` | `247099–247109` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:42` | `247039–247050` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:43` | `253709` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:44` | `247144–247145` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:45` | `246568` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:45` | `253594` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:46` | `246422` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:47` | `247110–247114` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:48` | `246421` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:52` | `253594` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:55` | `247134` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:62` | `252809` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:62` | `252887` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:63` | `252889` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:65` | `247112` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:90` | `252807` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:120` | `247150` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:120` | `247050` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:164` | `252813` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:165` | `252791` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:166` | `252795` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:168` | `252797` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:168` | `252849` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:227` | `252873` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:227` | `252883` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:250` | `252883` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:250` | `252885` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:251` | `252873` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:264` | `252811` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:264` | `252801` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:264` | `252805` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:264` | `252799` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:278` | `252793` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:299` | `247438` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:310` | `253594` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:328` | `252863` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:358` | `253058` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:435` | `252791` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:435` | `252807` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:435` | `252811` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:435` | `252779` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:435` | `253016` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:435` | `253710` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:435` | `253551` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:435` | `247622–247631` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:523` | `247122–247135` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:712` | `252761` | `strings` |
| `docs/render/enscape-like/SPEC-POST-AA-LENTE.md:720` | `271112` | `strings` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:17` | `252695–253782` | `renderer.strings.txt (implícito)` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:23` | `253090` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:23` | `253091` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:23` | `253099` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:31` | `247604–247607` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:31` | `22667` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:31` | `247611` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:31` | `247628–247631` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:31` | `247563` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:32` | `253078` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:32` | `253079` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `252763` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `252817` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `252809` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `252779` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `252771` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `252761` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `253709` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `253697` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:34` | `252811` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:35` | `253666` | `Gi.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:36` | `22641–22722` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:37` | `22104` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:48` | `247604–247607` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:48` | `247611` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:48` | `247628–247631` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:49` | `247563` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:50` | `254134` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:50` | `22667` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:50` | `22583` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:51` | `253078` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:54` | `22665–22668` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:60` | `253551` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:60` | `253078` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:60` | `253558` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:61` | `254075–254079` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:61` | `254074` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:62` | `253071` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:62` | `253070` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:72` | `252857–252858` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:73` | `253201` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:74` | `253495` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:74` | `253497` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:75` | `253503` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:75` | `253505` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:76` | `253511` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:76` | `253513` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:77` | `253501` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:78` | `248470` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:106` | `253104` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:106` | `253105` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:106` | `253130` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:108` | `253179–253180` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:108` | `253552–253553` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:108` | `253319–253320` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:108` | `253494` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:114` | `252893` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:115` | `252887` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:116` | `252889` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:117` | `252759` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:118` | `252767` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:119` | `252823` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:127` | `22104` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:166` | `247559` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:166` | `22387` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:166` | `22537` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:166` | `22668` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:166` | `247618` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:166` | `22536` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:183` | `252587` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:186` | `251669–251671` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:202` | `253666` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:203` | `253676` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:204` | `253664` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:205` | `253674` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:207` | `252692` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:208` | `252688` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:209` | `252676` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:244` | `253195` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:245` | `253142` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:245` | `253186` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:267` | `253588` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:282` | `253137` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:283` | `253083` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:303` | `22641–22722` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:310` | `252941` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:311` | `252939` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:312` | `252929` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:313` | `253099` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:314` | `22685` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:314` | `252626` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:314` | `252571` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:315` | `252923` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:315` | `252624` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:315` | `252625` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:316` | `252977` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:317` | `253587` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:318` | `252599` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:319` | `253639` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:320` | `253233` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:320` | `253234` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:321` | `252885` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:322` | `252975` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:323` | `252807` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:324` | `252981` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:325` | `252999` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:326` | `252605` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:327` | `252925` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:328` | `252931` | `SkyAtmosphere.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:328` | `252921` | `SkyAtmosphere.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:329` | `253539` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:329` | `253540` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:330` | `253095` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:331` | `253060` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:332` | `253064` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:333` | `252871` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:334` | `254067` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:335` | `254069` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:341` | `252867` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:342` | `22500–22501` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:342` | `22677–22678` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:342` | `252869` | `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:343` | `252877` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:344` | `252865` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:344` | `252863` | `SPEC-ATMOSFERA-V2.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:345` | `252791` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:345` | `252813` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:345` | `252792` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:345` | `252814` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:346` | `253032` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:347` | `253140` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:348` | `254134` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:349` | `252893` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:350` | `22702` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:350` | `254105` | `ToneMapping.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:351` | `22657–22666` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:364` | `22104` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:364` | `21610` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:364` | `21040` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:364` | `20697` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:370` | `253666` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:371` | `253709` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:371` | `253697` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:372` | `252725` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:373` | `252781` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:374` | `252857` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:375` | `253319` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:376` | `253172` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:377` | `253685` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:378` | `253005` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:385` | `254133` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:386` | `254075–254079` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:405` | `247604–247607` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:406` | `22667` | `settings-ascii.txt` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:409` | `252779` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:410` | `252771` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:410` | `252761` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:412` | `253709` | `FLUXO.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:412` | `253697` | `FLUXO.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:412` | `252811` | `FLUXO.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:413` | `252893` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:413` | `252887` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:417` | `253552` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:417` | `253482` | `UI.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:432` | `253495–253513` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:439` | `253045` | `SunShadow.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:442` | `252857` | `SunShadow.glsl` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:443` | `253666` | `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:445` | `252779` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:470` | `253551` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:470` | `254075` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:472` | `253551` | `BENCHMARK.md` |
| `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md:477` | `253079` | `INVENTARIO.md` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:90` | `246574` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:91` | `246583` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:151` | `253168` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:209` | `252599` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:209` | `252605` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:209` | `252603` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:296` | `251806–251808` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:323` | `246837` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:400` | `251878` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:406` | `251808` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:407` | `253187` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:440` | `253536–253542` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:442` | `245613` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:442` | `245628` | `renderer.strings.txt` |
| `docs/render/enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md:579` | `253168` | `renderer.strings.txt` |

</details>

## 6. Arquivos citados que não existem

**101 citações** para **10 arquivos** inexistentes (nenhum deles é shader — todos os 165 arquivos de shader citados existem):

| Arquivo citado | Citações | Provável causa |
|---|---|---|
| `install.xml` | 45 | artefato da extração original (ver `ARTEFATOS-EXTRACAO.md`); **não reextraído** — o dump atual só tem `shaders/`, `strings/`, `solid_full.bin`, `MANIFEST.md` |
| `settings-u16.txt` | 29 | extração anterior em UTF-16; não reextraída (só `settings-ascii.txt`) |
| `sunGlare.xml` | 15 | artefato XML da extração original, não reextraído |
| `TextureSets.json` | 3 | arquivo de exemplo do three.js (não faz parte do repo) |
| `Enscape.AssetDeployment.Adapter.strings.txt` | 3 | strings de outro DLL; não reextraído |
| `math/ColorManagement.js` | 2 | three.js — caminho de exemplo (`examples/jsm/math/…`) |
| `Enscape.Installer.xml` | 1 | provável sinônimo/variante de `install.xml`; mesmo artefato ausente |
| `webgl/WebGLTextures.js` | 1 | three.js — caminho de exemplo (`examples/jsm/webgl/…`) |
| `WebGLRenderer.js` | 1 | three.js (exemplo/CDN; fora do repo e de `node_modules/three`) |
| `tonemapping_pars_fragment.glsl.js` | 1 | shader de exemplo do three.js (build antigo) |

## 7. Arquivos do dump nunca citados (informativo)

**261 de 430** arquivos de `shaders/` nunca aparecem em citação `Nome.ext:linha` (165 são citados). Não é erro — apenas inventário.

<details><summary>Lista completa (261)</summary>

`AlphaClearCoatPass_Interface.glsl` · `AlphaDebugDepth.glsl` · `AlphaOcclusionDebugDraw.glsl` · `AlphaOcclusionDebugDraw_Interface.glsl` · `Alphapass_Interface.glsl` · `AreaLightIntegrationClosestPoint.glsl`
`ArtModeBlendContourLines.glsl` · `ArtModeContour.glsl` · `ArtModeContourCommon.glsl` · `ArtModeDownsampleContourLines.glsl` · `ArtModeDrawHatching.glsl` · `ArtModeDrawWatercolor.glsl`
`ArtModeDrawWatercolorBleeding.glsl` · `ArtModeExtractSurfaces.glsl` · `ArtModeFillSBuffer.glsl` · `ArtModeGlassCommon.glsl` · `ArtModeNormalizeExtendedLines.glsl` · `ArtModeNormalizeSurfaces.glsl`
`ArtModeShadingCommon.glsl` · `AssetCanvasBlitToTile.glsl` · `AssetCanvasBlitToTile_Interface.glsl` · `AssetCanvasClearSampleState.glsl` · `AssetCanvasClearSampleState_Interface.glsl` · `AssetCanvasClearStencil.glsl`
`AssetCanvasClearStencil_Interface.glsl` · `AssetCanvasCommon.glsl` · `AssetCanvasDisplay_Interface.glsl` · `AssetCanvasErase.glsl` · `AssetCanvasErase_Interface.glsl` · `AssetCanvasSampling.glsl`
`AssetCanvasSampling_Interface.glsl` · `AssetSamplesDebugDraw.glsl` · `Atmosphere_Interface.glsl` · `AutoExposure_Interface.glsl` · `AuxRenderablesCommon_Interface.glsl` · `AuxRenderablesOnScreen.glsl`
`AuxRenderablesOnScreen_Interface.glsl` · `AxisDebugDraw.glsl` · `BindingPoints.glsl` · `BlueNoiseSampler.glsl` · `BlurDownsample_Interface.glsl` · `BlurUpsample_Interface.glsl`
`BoxFilter.glsl` · `BoxFilter_Interface.glsl` · `BrdfLut_Interface.glsl` · `BrushCanvasPaint.glsl` · `BrushCanvasPaint_Interface.glsl` · `BrushClearStencil.glsl`
`BrushHeadDisplay.glsl` · `BrushHeadDisplay_Interface.glsl` · `BrushHeadSpot_Interface.glsl` · `BufferReferenceCommon.glsl` · `BuildDepthHierarchy.glsl` · `BuildDepthHierarchy_Interface.glsl`
`BuildingPerformanceAssembleLayers.glsl` · `BuildingPerformanceComposite.glsl` · `BuildingPerformanceRayCaster_Interface.glsl` · `BuildingPerformanceSortRoomFaces.glsl` · `BvhAttributeAddressing.glsl` · `BvhDebugDrawCommon.glsl`
`BvhDebugDrawGI.glsl` · `BvhDebugDrawRTShadow.glsl` · `BvhDebugDraw_Interface.glsl` · `BvhHWRT_Interface.glsl` · `BvhRayTraversal.glsl` · `CacheDepthNormals.glsl`
`CameraData.glsl` · `CanvasFillPaint.glsl` · `CanvasFillPaint_Interface.glsl` · `CanvasPatchPaintCommon.glsl` · `ClearMaplet.glsl` · `Composite_Interface.glsl`
`ComputeShaderBoilerplate.glsl` · `CopyDepth.glsl` · `CopyDepth_Interface.glsl` · `CopyMaplet.glsl` · `CubeFilter_Interface.glsl` · `CubeFxaa_Interface.glsl`
`CubePreprocess_Interface.glsl` · `CullTriangleClusters.glsl` · `CullTriangleMipEstimation_Interface.glsl` · `CullingCompact.glsl` · `CullingCopyInstanceCounts.glsl` · `CullingDebugDepthPyramid.glsl`
`CullingDebugDepthPyramid_Interface.glsl` · `CullingResolve.glsl` · `CullingTriangleClustersResolve.glsl` · `CustomRGBE.glsl` · `DebugColors.glsl` · `DebugDepthNormalCache.glsl`
`DebugDrawModels.glsl` · `DebugGeom.glsl` · `DebugGeom_Interface.glsl` · `DebugPrintfSelection_Interface.glsl` · `DefaultAnyHitShader.glsl` · `DefaultMissShader.glsl`
`DepthMacros.glsl` · `DepthReduce.glsl` · `DepthReduce_Interface.glsl` · `DeviceLoss_DestroyedBuffer.glsl` · `DeviceLoss_InfiniteLoop.glsl` · `DeviceLoss_Null.glsl`
`DofIndicator_Interface.glsl` · `DrawLightMap_Interface.glsl` · `EntitiesOnScreen_Interface.glsl` · `FbShowRt.glsl` · `FbShowRt_Interface.glsl` · `FillMouseData_Interface.glsl`
`Font.glsl` · `Font_Interface.glsl` · `Footprint.glsl` · `Footprint_Interface.glsl` · `GPUTypes.glsl` · `GenerateAlphaOcclusionData.glsl`
`GenerateAlphaOcclusion_Interface.glsl` · `GiAlphaTracingHitShader.glsl` · `GiAttributes.glsl` · `GiAttributes_Interface.glsl` · `GiCombinedTexProcIntersector.glsl` · `GiIndirect_Interface.glsl`
`GiInvalidate.glsl` · `GiInvalidate_Interface.glsl` · `GiMaskTextureIntersector.glsl` · `GiMaskedTracing.glsl` · `GiMaskedTracingHitShader.glsl` · `GiMaskedTracingMode.glsl`
`GiOverlay_Interface.glsl` · `GiProceduralMaskIntersector.glsl` · `Gi_Interface.glsl` · `GrassInstanceBufferFilling_Interface.glsl` · `GrassOffsetCalculation_Interface.glsl` · `HWRTTransparentAnyHit.glsl`
`HWRTTransparentAnyHitWithoutOpacity.glsl` · `HeightmapCopyNormalmap_Interface.glsl` · `HeightmapGenNormalmap_Interface.glsl` · `HeightmapGenQuadTree_Interface.glsl` · `ImGui.glsl` · `ImageRGBAToBufferRGB.glsl`
`IndirectDrawCommand_Interface.glsl` · `Interface_Common.glsl` · `InvalidValueDetector.glsl` · `InvalidValueDetector_Interface.glsl` · `LayeredAccumulatorComp_Interface.glsl` · `LightCountDebug_Interface.glsl`
`LightCullCamIntersections_Interface.glsl` · `LightFillTiles_Interface.glsl` · `LightViewLegend_Interface.glsl` · `LightVisibility.glsl` · `LightVisibility_Interface.glsl` · `Light_Interface.glsl`
`LightmapAccess.glsl` · `LightsRasterizeToTiles_Interface.glsl` · `LightsWriteDrawCommands_Interface.glsl` · `MapletCopyAfterDilation.glsl` · `MapletDilation.glsl` · `MapletRendererVertexShader.glsl`
`MapletShader_Interface.glsl` · `MaterialTextureCount.glsl` · `MeshletBBDebugTrace.glsl` · `MeshletBBDebugTrace_Interface.glsl` · `MeshletBBRayQueriesCommon_Interface.glsl` · `MeshletBBRayQueriesTracing_Interface.glsl`
`Min16FloatDecl.glsl` · `Min16IntDecl.glsl` · `MiniMap.glsl` · `MiniMap_Interface.glsl` · `ModelEntityData_Interface.glsl` · `ModelVertexFetch.glsl`
`ModelVertexFetch_Interface.glsl` · `MotionBlurClassify_Interface.glsl` · `MotionBlurFilter_Interface.glsl` · `Noesis.glsl` · `Noesis_Interface.glsl` · `Outlines_Interface.glsl`
`PanoramaNormalize.glsl` · `PanoramaStitch_Interface.glsl` · `PathSpaceFiltering.glsl` · `PathSpaceFilteringDebug_Interface.glsl` · `PathSpaceFilteringLib.glsl` · `PathSpaceFilteringTransitionFrame.glsl`
`PathSpaceFiltering_Interface.glsl` · `PieChart.glsl` · `PieChart_Interface.glsl` · `Poisson.glsl` · `PrepareNvDenoiserInputs.glsl` · `PrepareUnbiasedReSTIRInputs.glsl`
`RTShadowsAttributes.glsl` · `RTShadowsAttributes_Interface.glsl` · `RTShadowsMaskTextureIntersector.glsl` · `RTShadowsMaskedTracing.glsl` · `RTShadowsMaskedTracingHitShader.glsl` · `RTSunLightLib.glsl`
`RTSunLight_Interface.glsl` · `Random.glsl` · `ReSTIRBRDFImportanceSample.rgen` · `ReSTIRFiltering.glsl` · `ReSTIRFiltering_Interface.glsl` · `ReSTIRIntersectShapes.rint`
`ReSTIRLightIndexSampling.glsl` · `ReblurTransform_Interface.glsl` · `ResolveAlphaOcclusionData.glsl` · `ResolveAlphaOcclusionData_Interface.glsl` · `RestirBrdfDownsample.glsl` · `RestirBrdfDownsample_Interface.glsl`
`RestirLightsPrepare_Interface.glsl` · `RestirPresample_Interface.glsl` · `SSAO_Interface.glsl` · `ScreenSpaceMouse.glsl` · `SectionBoxPreview_Interface.glsl` · `SectionBoxShading.glsl`
`SectionPlanesCommon.glsl` · `SectionPlanes_Interface.glsl` · `SelectionHighlight.glsl` · `SelectionHighlightBlending.glsl` · `SelectionHighlightBlending_Interface.glsl` · `SelectionHighlight_Interface.glsl`
`SelectionOutline.glsl` · `SelectionOutlines_Interface.glsl` · `SelectionRectangle.glsl` · `SelectionRectangle_Interface.glsl` · `ShaderDebugMessages.glsl` · `ShaderLib.glsl`
`ShadowMapDebug_Interface.glsl` · `Simple2D.glsl` · `Simple2D_Interface.glsl` · `SimplexNoise.glsl` · `SkyboxLighting_Interface.glsl` · `SsCommon.glsl`
`SsaoSpatial_Interface.glsl` · `StereoRecycler_Interface.glsl` · `Stereo_Interface.glsl` · `SunGlareVisibility_Interface.glsl` · `SunGlare_Interface.glsl` · `SunLightLib.glsl`
`SunLight_Interface.glsl` · `SunShadowFilter_Interface.glsl` · `SunShadowMultiply_Interface.glsl` · `SunShadowTotalVariance.glsl` · `SunShadowTotalVariance_Interface.glsl` · `SunmapsDebug.glsl`
`SunmapsDebug_Interface.glsl` · `SurfaceAreaEstimation_Interface.glsl` · `SwrtUpdateAnimation_Interface.glsl` · `SwrtUpdateBillboards.glsl` · `Swrt_Interface.glsl` · `TemporalAA_Interface.glsl`
`TexturingDecl.glsl` · `ThreadGroupTiling.glsl` · `ToneMapping_Interface.glsl` · `TriangleClusterCullingCommon_Interface.glsl` · `UI.glsl` · `VegetationTransform_Interface.glsl`
`Vegetation_Defines.inl` · `VelocityWriteBack.glsl` · `VideoColorConversion_Interface.glsl` · `VirtualCameraRenderer_Interface.glsl` · `WriteCheckpoint.glsl` · `WriteCheckpoint_Interface.glsl`
`copyCubemap.glsl` · `ffx_a.h` · `ffx_spd.h`

</details>

## 8. Erros sistemáticos e correção sugerida

### 8.1 Convenção **lógica × física** (`#line`) — 8 citações em 4 arquivos

Os shaders descompilados trazem diretivas `#line N` (a **próxima linha física** passa a ser a linha **N** do original). As specs citam, nesses casos, a **numeração original (lógica)**; o total físico do dump é menor. Todas as 8 citações abaixo **só existem na numeração lógica**:

| Citação | Arquivo (físico) | Correspondência no dump físico |
|---|---|---|
| `VirtualReality.glsl:5–37` (3×) | 33 linhas | físico **5–31** (lógico 37 = física 31; `#line` nas físicas 12/18/24/32) |
| `Maplets.glsl:1–78` e `:5–78` (3×) | 70 linhas | físico **1–69** (69 = `#line 79`; lógicos 69–78 = blanks ausentes) |
| `WaterCommon.glsl:14–27` | 20 linhas | físico **14–17 e 19–20** (18 = `#line 26`; lógicos 18–25 = blanks ausentes) |
| `TemporalUpscaleCommon.glsl:35–45` | 42 linhas | físico **32–40** (lógicos 44–45 = blanks antes de `#line 47`) |

**Correção sugerida:** normalizar essas 8 citações para a **linha física** do dump (coluna da tabela acima) **ou** documentar no `PROTOCOLO`/`INVENTARIO` que citações de shaders com `#line` usam a numeração original e que a conferência deve expandir as diretivas. Atenção: 427 dos 430 shaders têm `#line` — para citações **dentro** do total físico não é possível distinguir as duas convenções, então a normalização preventiva é a saída robusta.

### 8.2 `FillGBuffer.glsl:4360-4460` — fora em **ambas** as convenções

`SPEC-MATERIAIS-PBR.md:343` cita o fim 4460; o dump atual tem **4456** linhas e o máximo da numeração lógica do arquivo é 738 (directivas `#line` de funções). Provável causa: a citação veio de uma versão do arquivo com ≥4460 linhas (extração anterior/reextração). **Correção sugerida:** reconfere no dump atual e ajusta o fim para ≤4460 → 4456, ou marca `[?]` até reextração estável.

### 8.3 Dumps de strings — a specs citam uma **extração anterior**

Evidências (âncoras conferidas por conteúdo no dump atual):

| Onde a specs cita | Conteúdo | Linha no dump atual | Δ |
|---|---|---|---|
| `renderer.strings.txt:64292` | `TextureDataManager::ErrorTexture` | 64292 | **0** |
| `renderer.strings.txt:73125–73127` | `TextureLoader::GetFullPathOrErrorTexture` | 73127 | **0** |
| `renderer.strings.txt:242269` | `SectionPlanes` | 64031 | 178.238 |
| `renderer.strings.txt:248884` | `lodRequestValidationBuffer` | 70383 | 178.501 |
| `renderer.strings.txt:252893` | `r_captureResolution` | 74280 | 178.613 |
| `renderer.strings.txt:253045` | `r_sunShadowResolution` | 74432 | 178.613 |
| `renderer.strings.txt:254134` | `sys_spec` | 75520 | 178.614 |
| `strings:259158` (alias) | `EnscapeAPI_AddView` | 78081 | 181.077 |

Ou seja: a extração usada nas specs tinha **≈270 mil linhas**; a atual tem 91.492, com granularidade diferente (bloco de ~178 mil linhas ausente e espaçamentos internos distintos). Citações `≤ 91.492` conferem (números idênticos); as `> 91.492` — **a maioria do bloco de CVars (`252.695–254.134`)** — estão fora de faixa e não são reproduzíveis no dump atual. `settings-ascii.txt` idem (specs ≥22.702; atual 7.517; `settings-u16.txt` não foi reextraído).

**Correção sugerida:** escolher UMA convenção e fixá-la no `MANIFEST.md`/`ARTEFATOS-EXTRACAO.md` — (a) re-extrair `strings/` com o procedimento original e congelar o artefato; ou (b) recitar tudo contra o dump atual usando o mapeamento por conteúdo (ex.: `r_captureResolution` hoje é a linha 74.280). A variante `strings:NNNN` (140 ocorrências) e o shorthand implícito de CVars devem ser expandidos para `renderer.strings.txt:NNNN` explícito.

### 8.4 Shorthand em tabelas — arquivo do alvo em outra coluna

154 das 163 ambíguas herdaram um arquivo que **não** é o alvo (a linha citada o excede). Em tabelas `| arquivo | … | :linha |` a herança funciona; quando o arquivo só aparece na primeira linha de um bloco, falha.

**Correção sugerida:** (a) repetir o `Nome.ext:` em cada citação de tabela (custa ~30 caracteres) — torna a citação auto-contida e auditável mecanicamente; ou (b) padronizar no `PROTOCOLO` que toda citação shorthand deve ser precedida, na mesma linha, pelo `Nome.ext` do alvo. As 137 citações `` `NOME:linha` `` sem extensão já resolvidas mostram que a convenção `sigla` + `:` funciona quando o prefixo é único — vale explicitá-la também no `PROTOCOLO` (e evitar siglas ambíguas, p. ex. `PLANO` hoje bate em `PLANO-EXECUCAO.md` e `PLANO-F1.md`).

## 9. Conclusão

- **3746 citações** varridas em 45 documentos; **169** arquivos de shader distintos citados (169/430 = 39,3% do dump); **261 nunca citados**.
- **Existência:** 165/165 arquivos de shader citados existem no dump (**0 inexistentes, 0 placeholders, 0 divergências de caixa**). Fora dos shaders, **101 citações** apontam para 10 arquivos ausentes (artefatos não reextraídos + exemplos do three.js).
- **Faixa:** 2778 citações em faixa; 696 fora de faixa (das quais 506 são o problema sistemático de strings §8.3 e 1 é o `FillGBuffer` §8.2); 8 válidas só na numeração lógica (§8.1).
- **Ambiguidade:** 163 citações (4,4%) com alvo não determinável mecanicamente (shorthand sem contexto/incorreto, §8.4).
- **Verificabilidade: 3482/3746 = 93,0% das citações são verificáveis (arquivo determinado e faixa conferida)** — no escopo exclusivamente de shader: 2138/2266 = 94,4% (restantes: 128 ambíguas por contexto herdado, 0 arquivos inexistentes).
- Não há erros de extração nos specs para shader: a varredura mecânica de existência **passa em 100%**; os problemas restantes são de **convenção de numeração** (§8.1/§8.3) e de **autossuficiência das citações shorthand** (§8.4).

---

*Gerado pela F0.40 (varredura mecânica completa). Nenhum outro documento foi alterado; scripts ad hoc em `/tmp/opencode/f040/` (não versionados).*
