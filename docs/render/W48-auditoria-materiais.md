# W48 — auditoria da biblioteca de materiais → render

> **Continuação:** a W56 (`W56-texturas-biblioteca.md`) estende esta auditoria para os seis slots de mapa (cor, normal,
> rugosidade, AO, metal e altura), a escala UV em metros e o mapeamento de `basica:<id>` → normal/rugosidade do catálogo.

**Fonte:** `~/hestia-tools/banco/teste/cena.json` (exportado do projeto de teste do dono; contrato `render-scene/1.2`,
50 materiais, 1 luz, 0 texturas). **Caminho do código:** `migrateProject` → `montarCenaDoProjeto` → `buildSceneContent`
→ `snapshotParaOFio` (`apps/web/src/render/integracao/cenaHost.ts`, `apps/web/src/plugins/sceneExport.ts`) e o resolvedor
único `resolverMaterial` → `paraSceneMaterial` (`apps/web/src/plugins/resolverMaterial.ts`,
`packages/model/src/materialUnico.ts`). **Regras:** `apps/web/src/render/integracao/auditoriaMateriais.ts` (+ teste).

Nesta exportação (fora do desktop, DV-76) **nenhum material trouxe textura**: `textures: []` e `textureMapping`
ausente em todos. As texturas procedurais/catálogo entram só no desktop; a escala declarada na biblioteca está na §4.2.
`emissivo` não existe em nenhum material da cena. `metalness` ausente = 0 no contrato. A rugosidade da tabela é a que o
raster usa: `1 − gloss` com piso `2e-4` (`render-raster material.rs`). Números com vírgula decimal.

## 1. Tabela — cada material do fio

| Material (id · nome) | Categoria | Cor | Rugh. | Metal | Opac. / alpha | Emissivo | Textura (escala) | Veredito |
|---|---|---|---:|---:|---|---|---|---|
| `comp_aluminio` · Alumínio Escovado | metal | `#b9bec4` | 0,415 | 0 | 1 / — | — | — | **errado** — metalness 0; o 3D realista usa 0,72 (§4) |
| `comp_branco` · Laca Branca Acetinada | tinta | `#f4f4f1` | 0,685 | 0 | 1 / — | — | — | **errado** — albedo 0,903 > 0,9; rugosidade 0,685 × 0,36 do 3D (§4) |
| `comp_calacatta` · Quartzo Calacatta | cerâmica polida | `#f0ede6` | 0,512 | 0 | 1 / — | — | — | **errado** — rugosidade 0,512 ≥ 0,3 para polido; o 3D usa 0,22 (§4) |
| `comp_corpo` · Componente · corpo | outro (componente) | `#c9a176` | 0,813 | 0 | 1 / — | — | — | OK nas regras; rugosidade 0,813 × 0,62 do 3D (§4) |
| `comp_fundo` · Componente · fundo | outro (componente) | `#c2b59f` | 0,887 | 0 | 1 / — | — | — | OK nas regras; 0,887 × 0,72 do 3D (§4) |
| `comp_grafite` · Laca Grafite Fosca | tinta | `#3c4046` | 0,775 | 0 | 1 / — | — | — | OK nas regras; 0,775 × 0,48 do 3D (§4) |
| `comp_porta` · Componente · porta | outro (componente) | `#ede7dc` | 0,700 | 0 | 1 / — | — | — | OK nas regras; 0,700 × 0,38 do 3D (§4) |
| `comp_rodape` · Componente · rodapé | outro (componente) | `#3c4046` | 0,775 | 0 | 1 / — | — | — | OK nas regras; 0,775 × 0,50 do 3D (§4) |
| `comp_tampo` · Componente · tampo | outro (componente) | `#e9e5dc` | 0,550 | 0 | 1 / — | — | — | OK nas regras; 0,550 × 0,24 do 3D (§4) |
| `comp_vidro_fume` · Vidro Reflecta Fumê | vidro | `#49525c` | 0,325 | 0 | 0,42 / ausente | — | — | **errado** — vidro sem `alphaMode`; corrigido → `blend` |
| `mat_aco` · Aço | metal | `#7b8189` | 0,550 | 0 | 1 / — | — | — | **errado** — metalness 0 (metal) |
| `mat_aluminio` · Alumínio | metal | `#b8bdc2` | 0,475 | 0 | 1 / — | — | — | **errado** — metalness 0; o 3D usa 0,5 |
| `mat_areia` · Tinta Areia | tinta | `#dfd1b8` | 0,850 | 0 | 1 / — | — | — | OK |
| `mat_argamassa` · Argamassa | outro | `#cdbfa9` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_azul_petroleo` · Tinta Azul Petróleo | tinta | `#285966` | 0,850 | 0 | 1 / — | — | — | OK |
| `mat_bloco14` · Bloco cerâmico 14 | cerâmica | `#c0693f` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_bloco19` · Bloco cerâmico 19 | cerâmica | `#b45f38` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_bloco9` · Bloco cerâmico 9 | cerâmica | `#c9784c` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_branco_gelo` · Tinta Branco Gelo | tinta | `#eef2f5` | 0,850 | 0 | 1 / — | — | — | OK |
| `mat_carvalho_claro` · Madeira Carvalho Claro | madeira | `#ceaa74` | 0,550 | 0 | 1 / — | — | — (1,2 m) | OK |
| `mat_ceramica` · Revestimento cerâmico | cerâmica | `#e9e4da` | 0,550 | 0 | 1 / — | — | — | OK (cerâmica não polida) |
| `mat_cinza_chumbo` · Tinta Cinza Chumbo | tinta | `#4a4f55` | 0,850 | 0 | 1 / — | — | — | OK |
| `mat_cinza_claro` · Tinta Cinza Claro | tinta | `#c8ccd0` | 0,850 | 0 | 1 / — | — | — | OK |
| `mat_concreto` · Concreto | concreto | `#8f9296` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_cumaru` · Madeira Cumaru | madeira | `#683817` | 0,480 | 0 | 1 / — | — | — (1,2 m) | OK |
| `mat_espelho_prata` · Espelho Prata | metal | `#d8dde0` | 0,020 | 0,95 | 1 / — | — | — | OK (metal ~1) |
| `mat_fibrocimento` · Fibrocimento | outro | `#9ea3a8` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_freijo` · Madeira Freijó | madeira | `#b09065` | 0,550 | 0 | 1 / — | — | — (1,2 m) | OK |
| `mat_gesso` · Placa de gesso | outro | `#ece9e2` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_granito_sao_gabriel` · Granito Cinza | pedra | `#b4b1ac` | 0,250 | 0 | 1 / — | — | — (1,0 m) | **errado pela regra** — rugosidade 0,25 < 0,4 (pedra polida; plausível) |
| `mat_la` · Lã mineral | outro | `#e5d27a` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_madeira` · Madeira | madeira | `#a9794a` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_marmore_carrara` · Mármore Branco Carrara | pedra | `#dfddd7` | 0,180 | 0 | 1 / — | — | — (1,6 m) | **errado pela regra** — rugosidade 0,18 < 0,4 (pedra polida; plausível) |
| `mat_nogueira` · Madeira Nogueira | madeira | `#41342e` | 0,500 | 0 | 1 / — | — | — (1,2 m) | OK |
| `mat_perfil` · Perfil de aço | metal | `#9aa0a6` | 0,925 | 0 | 1 / — | — | — | **errado** — metalness 0 (metal) |
| `mat_piso_madeira` · Piso de Madeira | madeira | `#9a7a5d` | 0,450 | 0 | 1 / — | — | — (1,5 m) | OK |
| `mat_preto_fosco` · Tinta Preto Fosco | tinta | `#222426` | 0,920 | 0 | 1 / — | — | — | **errado** — albedo 0,017 < 0,02 (não-metal) |
| `mat_pvc` · PVC | outro | `#e8e6df` | 0,700 | 0 | 1 / — | — | — | OK |
| `mat_reboco` · Reboco | outro | `#d9d2c5` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_telha_ceramica` · Telha cerâmica | cerâmica | `#b5522d` | 0,925 | 0 | 1 / — | — | — | OK |
| `mat_telha_metalica` · Telha metálica | metal | `#8e99a3` | 0,550 | 0 | 1 / — | — | — | **errado** — metalness 0 (metal) |
| `mat_terracota` · Tinta Terracota | tinta | `#b85c42` | 0,850 | 0 | 1 / — | — | — | OK |
| `mat_tijolinho_branco` · Tijolinho Branco | cerâmica | `#dbd6d2` | 0,800 | 0 | 1 / — | — | — (1,2 m) | OK |
| `mat_tijolinho_ingles` · Tijolo Aparente Tradicional | cerâmica | `#a7705e` | 0,850 | 0 | 1 / — | — | — (1,2 m) | OK |
| `mat_tijolo_escuro` · Tijolo Aparente Rústico | cerâmica | `#b49174` | 0,850 | 0 | 1 / — | — | — (1,2 m) | OK |
| `mat_tinta` · Tinta branca | tinta | `#f4f1ea` | 0,925 | 0 | 1 / — | — | — | OK (albedo 0,881) |
| `mat_vidro` · Vidro | vidro | `#a9d6e5` | 0,325 | 0 | 0,35 / ausente | — | — | **errado** — vidro sem `alphaMode`; corrigido → `blend` |
| `mat_vidro_bronze` · Vidro Bronze | vidro | `#7a6350` | 0,050 | 0 | 0,45 / ausente | — | — | **errado** — vidro sem `alphaMode`; corrigido → `blend` |
| `mat_vidro_fume` · Vidro Fumê | vidro | `#4f565c` | 0,050 | 0 | 0,45 / ausente | — | — | **errado** — vidro sem `alphaMode`; corrigido → `blend` |
| `mat_vidro_verde` · Vidro Verde | vidro | `#7eb0a0` | 0,050 | 0 | 0,40 / ausente | — | — | **errado** — vidro sem `alphaMode`; corrigido → `blend` |

**Resumo:** 50 materiais, **15 com achado**: 5 vidros sem `alphaMode`, 5 metais sem `metalness`, 2 pedras polidas fora
da faixa 0,4–0,95, 1 cerâmica polida rugosa, 1 albedo acima, 1 albedo abaixo. Os 5 vidros foram corrigidos no
mapeamento (§3); restam **10 abertos** (valores de biblioteca/dados, não de mapeamento).

## 2. Vidro: o que chega hoje

Chega **só** `id`, `name`, `color`, `gloss`, `opacity` (0,35–0,45). Não chega `alphaMode`, e o padrão do contrato é
`opaque`; portanto o sidecar desenha o vidro opaco. Também não existem no contrato `shadingModel`, `ior` nem
`transmission` (lista de features v2, `FEATURES-PENDENTES-HESTIA.md`): o único marcador possível hoje é
`opacity < 1` + `alphaMode: blend`.

## 3. Correção aplicada (mapeamento, sem mudar o contrato)

`paraSceneMaterial` (`packages/model/src/materialUnico.ts`) e `propriedadesPbr` (`apps/web/src/plugins/sceneExport.ts`)
passam a emitir `alphaMode: 'blend'` quando `opacity < 1` (campo aditivo já aceito desde a 1.3; o major da cena continua
1). Efeito na próxima exportação: `comp_vidro_fume`, `mat_vidro`, `mat_vidro_bronze`, `mat_vidro_fume` e
`mat_vidro_verde` deixam o achado `vidro_sem_blend`. O render **ainda desenha opaco** até o passe transparente (E9),
então a correção é de contrato, não visual.

## 4. Pendências de paridade e do render (não corrigidas)

### 4.1 Acabamentos `comp_*`: o 3D realista usa a receita procedural, o fio usa o `Material` base

Em `materiais3d.ts:104-135`, quando o acabamento tem receita procedural e nenhuma textura de catálogo, o 3D usa
`roughness`/`metalness`/`opacity` de `texturasMobiliario.ts` (`SPECS`). O contrato leva a rugosidade do `Material` base
(`1 − gloss`, W9r), então os 10 acabamentos da cena chegam diferentes do 3D:

| Acabamento | Rugosidade no fio | Rugosidade no 3D | Metal no fio | Metal no 3D |
|---|---:|---:|---:|---:|
| `comp_aluminio` | 0,415 | 0,28 | 0 | 0,72 |
| `comp_branco` | 0,685 | 0,36 | 0 | 0 |
| `comp_calacatta` | 0,512 | 0,22 | 0 | 0 |
| `comp_corpo` | 0,813 | 0,62 | 0 | 0 |
| `comp_fundo` | 0,887 | 0,72 | 0 | 0 |
| `comp_grafite` | 0,775 | 0,48 | 0 | 0,04 |
| `comp_porta` | 0,700 | 0,38 | 0 | 0 |
| `comp_rodape` | 0,775 | 0,50 | 0 | 0,04 |
| `comp_tampo` | 0,550 | 0,24 | 0 | 0 |
| `comp_vidro_fume` | 0,325 | 0,08 | 0 | 0,15 |

Não foi corrigido nesta ficha: mudaria o look de todos os móveis e exigiria levar as propriedades da receita pelo
`ContextoMaterial` (novo campo injetado). É um ajuste de paridade claro, mas amplo; decisão do coordenador.

### 4.2 Escalas de textura declaradas (não presentes neste fio)

Madeiras 1,2 m (`Wood022/048/026/051`), piso 1,5 m (`WoodFloor051`), tijolos 1,2 m (`Bricks051/090/060`), mármore 1,6 m
(`Marble001`), granito 1,0 m (`Granite002A`) e acabamentos procedurais `comp_*` a 0,7407 m (`1/1,35`). Todas dentro de
0,05–5 m; a regra `escala_textura_fora` não acusou nada porque a exportação web não trouxe `textureMapping`.

### 4.3 Falta suporte no render

- **Transparência/vidro:** o GBuffer escreve alfa 1,0 e o passe transparente é no-op (`ESTADO-ATUAL.md`, item 3):
  `opacity`/`alphaMode: blend` não produzem vidro até o E9. Sem `ior`/`transmission`/`shadingModel`, não há refração.
- **Reflexo de espelho:** `metalness 0,95` é renderizado, mas não há reflexão planar/probe; o espelho depende do IBL
  ambiente e não reflete a cena.
- **Metal da biblioteca:** os 5 metais chegam com `metalness 0` porque `DEFAULT_MATERIALS`/`ACABAMENTOS_MOVEIS` não
  declaram `aparencia.metal` (o 3D só força 0,5 no `mat_aluminio`). Corrigir é decisão de biblioteca (muda ouro/prints).
- **Albedo:** `mat_preto_fosco` 0,017 (preto absoluto) e `comp_branco` 0,903 (quase branco absoluto) são valores de
  biblioteca; a regra acusa, mas a cor é escolha de produto.
- **Tecido:** não há material de tecido/estofado nesta cena; `sheen`/`subsurface` não foram avaliados.

## 5. Como reproduzir

```bash
~/hestia-tools/pvitest.sh apps/web/src/render/integracao/auditoriaMateriais.test.ts
```

O teste cobre categoria, EOTF/luminância, vidro (opaco × blend), metal, madeira/pedra/concreto, cerâmica polida,
escala de textura, albedo e determinismo (mesma saída com a entrada embaralhada).
