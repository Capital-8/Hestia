# Texturas: matriz dos slots da fonte ao shader (W9h)

Auditoria de 2026-11-23. **Não altera código de produção nem `crates/`**: documento + um teste de CPU
(`apps/web/src/plugins/texturasSlots.lacunas.test.ts`). Caminho auditado = o do app no desktop: leitor do formato
(`@hestia/io`) → modelo do bloco (`FurnitureAsset`) → exportação TS (`sceneExport`/`sceneTexturas`/`sceneBlocos`) →
`SceneContent`/`SceneSnapshot` → pontes de textura (`texturasLocais`/`texturasBlocos`) → validação (`render-core`) →
upload (`render-service`/`render-raster`) → GBuffer (`gbuffer.wgsl`).

Status: **ok** (ponta a ponta), **parcial** (existe, com perda declarada abaixo), **ausente** (não existe) e **n/a**
(fora do escopo da v1 por decisão).

## Veredito

- Ponta a ponta hoje: **cor** (albedo), e **rugosidade** (canal G) e **normal** só pelo **catálogo** — o normal com a
  convenção errada (DirectX entregue a um shader OpenGL). **Metal** só como escalar; o `aparencia.metal` e a
  `aparencia.rugosidade` do material do projeto agora chegam ao render (W9j).
- Perdidos na origem: normal/ORM/AO/emissivo de **todos** os leitores de bloco; emissivo, AO e altura em qualquer
  caminho; **alfa do PNG** (recorte) em todos.
- Duas decisões de v1 (CONTRATO-CENA §3.4) explicam boa parte: `textures[].slot` só aceita `color|normal|roughness`
  e `alphaMode: mask` é v2.

---

## 1. Matriz por formato (etapa "leitor do formato")

| Formato | cor (albedo) | normal | rugosidade | metal | AO | emissivo | alfa / recorte | altura/bump |
|---|---|---|---|---|---|---|---|---|
| **gltf** | ok `packages/io/src/furniture/gltf.ts:280-283` | ausente: só aviso em texto, nenhum slot `gltf.ts:284` | ausente: ORM descartado com aviso `gltf.ts:285` | parcial: `metallicFactor` como fator `gltf.ts:291` | ausente | ausente (`emissiveFactor`/`emissiveTexture` ignorados) | parcial: só `alphaMode: BLEND`→`opacity` `gltf.ts:290`; `MASK` e o alfa da imagem ignorados | ausente |
| **glb** | ok (mesmo leitor; imagem em `bufferView` `gltf.ts:236-242`) | idem gltf | idem gltf | idem gltf | idem | idem | idem | idem |
| **obj** | ok `packages/io/src/furniture/obj.ts:102-111` (`map_Kd`) | ausente e **silencioso**: `map_Bump`/`norm`/`map_Kn` não são lidos (`obj.ts:84-105`) | parcial: `Ns`→fator `obj.ts:99-101`; nenhum mapa | ausente | ausente | ausente | parcial: `d`/`Tr` `obj.ts:93-98` | ausente |
| **dae** | ok `packages/io/src/furniture/dae.ts:227-232` (difusa) | ausente | parcial: `<shininess>`→fator `dae.ts:228` | ausente | ausente | ausente | parcial: `<transparency>` `dae.ts:154-156`; `<transparent>` ignorado | ausente |
| **fbx** | **ausente**: textura embutida não é extraída `packages/io/src/furniture/fbx.ts:7,139`; fica a cor difusa | ausente | ausente | ausente | ausente | ausente | ausente | ausente |
| **skp** | ok `packages/io/src/furniture/skp.ts:228-235` (baseColor do glTF do OpenSKP) | ausente (leitor só lê `baseColorTexture`) | ausente: fator fixo 0,8 `skp.ts:257` | ausente: 0 fixo `skp.ts:256` | ausente | ausente | parcial `skp.ts:242-247` (alfa 0 com textura vira opaco) | ausente |
| **zip** | herda o leitor interno `packages/io/src/furniture/zip.ts:22,25` | herda | herda | herda | herda | herda | herda | herda |

Nenhum leitor entrega mais de UMA textura por material: `ImportedMaterial.textureIndex` é único
(`packages/io/src/furniture/types.ts:55`) e o `FurnitureMaterial` do modelo também (`packages/model/src/furniture/types.ts:57-63`).
Ou seja, **a perda de normal/ORM/AO/emissivo é estrutural no modelo**, não só no parser.

## 2. Matriz por etapa (catálogo → shader)

| Slot | Catálogo (`mapasDaTextura`) | Exportação TS | Contrato TS | Validação Rust | Upload (sidecar) | Shader |
|---|---|---|---|---|---|---|
| **cor** (albedo) | ok `packages/io/src/texturasCatalogo.ts:18-22,165-174` (`Color.jpg`) | ok `apps/web/src/plugins/sceneTexturas.ts:12-20`; blocos em `sceneBlocos.ts:323-329` (fator branco) | ok `packages/plugin-api/src/scene.ts:72` | ok `crates/render/render-core/src/scene.rs:497-502`; id inexistente = `invalid_scene` `validate.rs:951-956` | ok: `MipKind::SrgbColor` + `Rgba8UnormSrgb` `crates/render/render-raster/src/upload.rs:201-206` | ok: `textureSample(color_tex)` × tint linear `gbuffer.wgsl:148,179` |
| **normal** | ok `texturasCatalogo.ts:20` — **mas `NormalDX.jpg` (DirectX)** | ok, slot emitido `sceneTexturas.ts:16` | ok `scene.ts:72` | ok (aceita; `normalScale` só precisa ser finito `validate.rs:918`) | ok: `MipKind::Normal`, `Rgba8Unorm` e mips renormalizados `upload.rs:204`, `texture_cpu.rs:27-34,192-225` | ok, **convenção OpenGL** `material.rs:13`, `gbuffer.wgsl:152-166` |
| **rugosidade** | ok `texturasCatalogo.ts:21` (`Roughness.jpg`) | ok `sceneTexturas.ts:16` | ok `scene.ts:72` | ok | ok: `MipKind::LinearData`, `Rgba8Unorm` `upload.rs:205` | ok: lê **G**, multiplica o fator e aplica piso `gbuffer.wgsl:170-176` |
| **metal** | ausente (não há `Metal.jpg`) | parcial: só blocos (`sceneBlocos.ts:317`, `fm.metallic`); **material do projeto leva `aparencia.metal`** como escalar (`propriedadesPbr`, `sceneExport.ts:158`, W9j) | parcial: só o escalar `metalness` (`scene.ts:63`); `slot: 'metalness'` é v2 (`CONTRATO-CENA §3.4`) | parcial: escalar ok; slot `metalness` = `unsupported_feature` `validate.rs:941-948` | n/a (sem textura; escalar em `params.y` `material.rs:72`) | ok para o escalar `screen.wgsl:392,420`; **B do ORM nunca é lido** |
| **oclusão (AO)** | ausente | ausente | ausente (v2) | v2: slot desconhecido = `unsupported_feature` `validate.rs:941-948` | n/a | n/a (o AO do render é GTAO de tela, outro caminho) |
| **emissivo** | ausente | ausente | ausente: `SceneMaterial` TS não tem `emissive` (`scene.ts:54-83`); o Rust aceita e ignora | não recusa: sai **aviso** `unsupported_material_field` `validate.rs:928-936` | n/a (nunca chega) | n/a (nenhum shader lê emissivo) |
| **opacidade / alfa** | n/a (é canal do PNG, não um mapa) | parcial: `opacity` escalar (`propriedadesPbr`, `sceneExport.ts:164`; `sceneBlocos.ts:214`); sem `alphaMode`/`alphaCutoff` no tipo TS | parcial: `opacity` sim (`scene.ts:61`); `alphaMode` não exposto no TS (existe no Rust, `scene.rs:630`); `mask` = v2 | `mask` = `unsupported_feature` `validate.rs:919-927`; `opacity` 0..1 `validate.rs:916` | o alfa é decodificado e preservado (`texture_cpu.rs:94-140`) | **alfa descartado**: `albedo.a = 1,0` `gbuffer.wgsl:179`; o recorte (`mask`) existe `gbuffer.wgsl:191-195` mas é inalcançável na v1; `alpha-pass` é no-op `frame_graph.rs:823-824` |
| **altura/bump** | ausente | ausente | ausente (v2) | v2 (`displacement`) | n/a | n/a (o 3D tem `bumpMap` só para os mapas procedurais do mobiliário, `materiais3d.ts:130`) |

### O que acontece quando o slot falta

- **Slot simplesmente não referenciado no material**: vale o fator do próprio campo, sem aviso (não houve pedido):
  `roughness = 1 − gloss` com piso (`material.rs:104-106`), `metalness = 0` (`scene.rs:660`), `normalScale = 1`
  (`scene.rs:663`), cor = `color` do material.
- **Textura ausente/ilegível** (arquivo, hash, decode, limite): o slot cai no fator e sai **um aviso
  `texture_fallback` por par id+hash** — `crates/render/render-service/src/textures.rs:224-257`. Nada derruba a sessão.
- **Bloco com textura reprovada no TS** (formato, 32 MiB, 8192 px, orçamento 256 MiB): o material volta à cor do
  bloco e o aviso estruturado (`codigo`) é emitido uma vez por sessão — `sceneBlocos.ts:123-134,262-307`,
  `texturasBlocos.ts:35-56,143-160`.
- **Material `uvSource: 'mesh'` em malha sem `uvs`**: cai no fator de cor (`CONTRATO-CENA §3.4`); no TS o grupo usa a
  variante `#nu`, que não leva a textura embutida (`sceneBlocos.ts:190,331-335`).
- **Mime fora de PNG/JPEG**: `unsupported` (`validate.rs:972-976`); o leitor já recusa WebP/KTX2 na origem
  (`sniffImage`), então na prática não chega.
- **Slot v2** (`metalness`, `ao`, `emissive`, `displacement`): `unsupported_feature` e a cena é recusada
  (`validate.rs:941-948`). Não há degradação silenciosa.

## 3. Correções de qualidade (checagem item a item)

| Item | Veredito | Prova / efeito |
|---|---|---|
| Cor em sRGB | **ok** | `Rgba8UnormSrgb` (o hardware decodifica) + `srgb_hex_to_linear` com a EOTF exata (`upload.rs:503-525`); mips reduzidos em linear e reencodados (`texture_cpu.rs:27-34`) |
| Normal e rugosidade em LINEAR | **errado no fio, inócuo no pixel** | O contrato pede `colorSpace: linear` (`CONTRATO-CENA §3.5`), mas o `SceneTexture` do TS **não tem o campo** (`scene.ts:85-92`) e o Rust usa `#[serde(default)]` = `srgb` (`scene.rs:704-705`). O upload **ignora** `color_space`: o formato vem do **slot** (`upload.rs:201-206`), então o pixel sai certo; o `colorSpace` só entra no hash da cena (`hash.rs:331`). Nenhuma validação de `colorSpace` existe (`validate.rs:960-1030`). |
| Convenção do mapa normal (GL × DX, verde) | **errado (catálogo)** | O bucket publica `NormalDX.jpg` (`texturasCatalogo.ts:20`, decisão 0056 §4) e o 3D **inverte o verde** de propósito (`packages/render/src/model3d/texturas3d.ts:142-146`). O WGSL assume **OpenGL (+Y = +v)** e não inverte nada (`material.rs:13`, `gbuffer.wgsl:154`). Resultado: relevo iluminado ao contrário no render, e diferente do 3D. |
| Canal da rugosidade (G do ORM) | **ok** | Shader lê `rough_s.g` (`gbuffer.wgsl:170`); o 3D também (`texturas3d.ts:130-132`). A imagem do catálogo é cinza, então G é a rugosidade certa. Fator = `1 − gloss` com piso (`material.rs:104-106`). |
| Metal no B do ORM | **ausente** | Não há slot de metal e o shader nunca amostra o B; só o escalar `metalness` (`gbuffer.wgsl:181`, `screen.wgsl:392`). ORM de glTF é descartado no leitor (`gltf.ts:285`). |
| `sizeM` / escala física | **parcial** | Catálogo: ok — `textureMapping.scaleMeters` vem da `escalaMetros` do material e o planar é em metros (`material.rs:111-127`, `gbuffer.wgsl:104-117`). Blocos: `sizeM` vira `textureMapping.scaleMeters` (`sceneBlocos.ts:327`) mas, com `uvSource: 'mesh'`, o shader **usa as UVs cruas e ignora o mapeamento** (`gbuffer.wgsl:145-147`): a escala física é a do arquivo (SKP traz em repetições; glTF/OBJ trazem UV arbitrária). |
| Repetição (wrap), filtro, mips, anisotropia | **ok com ressalva** | Sampler único: `Repeat` em U/V, linear, `mipmap_filter: Linear`, `anisotropy_clamp = 8` (`pipeline.rs:201-211`, `params.rs:64-66`). `repeat: false` **não** troca o wrap: grampeia a UV no shader (`gbuffer.wgsl:147`), o que estica a borda (comportamento declarado em `material.rs:14-15`, equivalente a ClampToEdge). UV de malha nunca é grampeada (`gbuffer.wgsl:143-147`). Mips são gerados na CPU por tipo (cor em linear, normal renormalizada, dado linear) e cabem no orçamento LRU de 256 MiB (`params.rs:61`). |
| Alfa do PNG (cutout?) | **ausente** | O alfa é preservado no decode (`texture_cpu.rs:94-140`) e no upload, mas o GBuffer escreve `albedo.a = 1,0` (`gbuffer.wgsl:179`); o recorte só existe no caminho `mask`, que a validação recusa na v1 (`validate.rs:919-927`); `blend` é desenhado como opaco e o `alpha-pass` é no-op (`frame_graph.rs:823-824`). Consequência visível: `opacity < 1` (vidro) **não** transparenta no render, embora transparente no 3D (`materiais3d.ts:119-120`). |
| UV/V invertido nos blocos | **parcial (paridade ok, spec não)** | O padrão glTF/SKP é V para baixo; o 3D carrega a imagem com `imageOrientation: 'flipY'` + `flipY = false` (`furnitureTexturas.ts:27-31`) e o TS exporta `v' = 1 − v` (`sceneBlocos.ts:199`). Os dois ficam iguais entre si e **espelhados em relação ao arquivo** (pendência 2 da W9-COBERTURA). OBJ/DAE (V para cima) saem corretos. |
| Cor da textura × tint | **divergente (paridade)** | Blocos: o TS zera o fator (`color: '#ffffff'`, `sceneBlocos.ts:325`) e o 3D faz o mesmo com qualquer mapa de cor (`texturas3d.ts:260`). Catálogo: o TS mantém a cor do material e o contrato multiplica (`gbuffer.wgsl:179`), então o render tinge a textura e o 3D não. O contrato manda multiplicar (`CONTRATO-CENA §3.4`), logo **o 3D é que diverge**; falta escolher um lado. |
| Rugosidade/metal do material do projeto | **ok (W9j + W9r)** | `glossDoContrato` (`resolverMaterial.ts`, W9r) é a função única dos três caminhos (projeto, componente/acabamento e vidro; o bloco chega pelo mesmo resolvedor): com `aparencia.rugosidade`, `gloss = 1 − rugosidade` (o complemento do `roughness` do 3D, `materiais3d.ts:135`); sem ela, `gloss = 0,75 × gloss`, porque o 3D usa `roughness = 1 − gloss·0,75` (`materialEfetivo`, `materialBlocks.ts:125`) e o sidecar `roughness = 1 − gloss` (`material.rs:104-106`). O piso não entra: `gloss ≤ 0,75` dá `roughness ≥ 0,25`. `metalness = aparencia.metal`; tudo grampeado em 0..1. Prova: `sceneExport.pbr.test.ts` (15 testes; 0,8 → 0,6; 0 → 0; 1 → 0,75; rugosidade 0,2 → 0,8; bloco `roughness 0,5` → 0,375; `comp_corpo` 0,25 → 0,1875; vidro `frosted` 0,2 → 0,15). Ouro regerado só nos 24 `gloss` afetados. |
| Hash no fio | **ok só depois das pontes** | A validação exige `blake3:<64 hex>` (`validate.rs:978-985`) e recusa qualquer esquema em `uri` (`validate.rs:986-991`); o catálogo entrega ETag + `https://` e os blocos, `sha256:` provisório. As pontes `texturasLocais.ts:118-166,173-210` e `texturasBlocos.ts:85-160` reescrevem para BLAKE3 + nome relativo. Quem montar cena **sem** as pontes (ex.: `buildSceneContent` cru no plugin, `appPorts.ts:37`) emite cena que o sidecar recusa. |
| Web/WASM | **ausente (congelado)** | `crates/render/render-wasm/src/lib.rs` é só a casca (7 linhas, nenhuma textura); o loader lê do disco e fixa `Limits::desktop()` (`textures.rs:160`), então o "downscale anunciado" de §7.1.1 não existe. Congelado por `DV-76`; o 3D segue com textura e o render no navegador não. |

## 4. Correções priorizadas

| # | Prioridade | Arquivo | Mudança proposta | Esforço | Rust? | GPU p/ validar? | Muda o CONTRATO? |
|---|---|---|---|---|---|---|---|
| 1 | **P1** | bucket do catálogo + `packages/io/src/texturasCatalogo.ts:18-22` | Publicar `NormalGL.jpg` (verde = +Y) e aceitar `NormalGL`/`NormalDX` no `MAPAS`, convertendo/clarando a convenção; alternativa: campo `normalConvention` na textura e inversão no upload | M | Sim (alternativa) | Sim (olho/ΔE num plano inclinado) | Não (alternativa: sim, v2) |
| 2 | **P1** | `apps/web/src/plugins/sceneExport.ts:158` | Montar o material com `materialEfetivo` (cor, `1 − rugosidade` → `gloss`, `metal` → `metalness`, `opacidade`) — **feito na W9j**: `propriedadesPbr` centraliza os três caminhos (projeto, componentes e vidro), e a **W9r** leva a regra da rugosidade padrão do 3D (`gloss = 0,75 × gloss` quando não há `aparencia.rugosidade`) para a função única `glossDoContrato` do resolvedor; a prova está em `sceneExport.pbr.test.ts` | P | Não | Não (CPU prova; 1 frame confirma) | Não |
| 3 | **P1** | `packages/io/src/furniture/gltf.ts:274-309` + `packages/model/src/furniture/types.ts:45-77` + `sceneBlocos.ts:323-329` | Extrair normal e ORM do glTF (e do SKP, se o OpenSKP expuser) e emitir `slot: 'normal'|'roughness'`; ORM usa G para rugosidade (B fica para o metal da v2) | G | Não | não p/ CPU; sim p/ aceite visual | Não p/ normal/roughness; sim p/ metal/AO/emissivo |
| 4 | **P2** | `sceneTexturas.ts:12-20` (ou `sceneExport.ts:185`) | Alinhar a cor do material com textura ao 3D: fator branco quando há slot `color` (ou o contrário, e corrigir o 3D) | P | Não | Sim (comparação lado a lado) | Não |
| 5 | **P2** | `crates/render/render-raster/src/shaders/gbuffer.wgsl:179` + `render-service/src/textures.rs` | Curto prazo: `albedo.a = color_s.a * m.color.a` para o GBuffer carregar a cobertura. Depois, o passe transparente (E9) e `alphaMode: mask` na v1 (hoje v2) | G | Sim | Sim | Sim (mask v1→v2; o passe alfa é a E9) |
| 6 | **P2** | `packages/plugin-api/src/scene.ts:85-92` + `render-core/src/validate.rs:960-1030` | Emitir `colorSpace` (`srgb` para cor, `linear` para normal/roughness) e validar slot × `colorSpace` (aviso quando incoerente) | P | Sim (validação) | Não | Não (campo já existe no contrato) |
| 7 | **P3** | `packages/plugin-api/src/scene.ts:54-83` | Expor `alphaMode`/`alphaCutoff`/`normalScale` no tipo TS (o Rust já aceita) e preencher `normalScale` a partir de glTF/OBJ | P | Não | Não | Não (aditivo, o fio já tem) |
| 8 | **P3** | `apps/web/src/plugins/sceneTexturas.ts:7-13` | Materializar `proc:`/`basica:` em PNG para o render (hoje só o 3D os vê; `basica:` é `.webp`, fora da allowlist) | M | Não | Sim | Sim se liberar WebP (v2) |
| 9 | **P3** | `crates/render/render-service/src/textures.rs:160-167` | Usar o limite efetivo do `hello` e implementar o downscale determinístico de §7.1.1 | M | Sim | Não (unit) | Não |

Fora do escopo desta ficha: AO de textura, emissivo, deslocamento (todos v2) e o passe transparente completo (E9).

## 5. Lacunas provadas em CPU

`apps/web/src/plugins/texturasSlots.lacunas.test.ts` (8 testes; `pvitest.sh` → exit 0). Três `it.fails`
documentam a lacuna com o comportamento correto escrito:

1. **glTF descarta normal/ORM/AO/emissivo**: material com cinco mapas → hoje só `cor.png` em `model.textures`
   (esperado: `cor.png`, `normal.png`, `orm.png`, `ao.png`, `emissivo.png`).
2. **Catálogo entrega normal DirectX**: `mapasDaTextura` devolve `textures/Bricks003/NormalDX.jpg`, e o shader é OpenGL.
3. **`colorSpace` ausente no fio**: o `SceneTexture` de `texturasDoMaterial` não tem `colorSpace` (esperado `linear`
   no mapa de normal).

Os testes de metal/rugosidade do material do projeto, que eram `it.fails` na W9h, viraram `it` normais na W9j (a
lacuna foi corrigida por `propriedadesPbr`, `sceneExport.ts:158`); a prova completa está em `sceneExport.pbr.test.ts`:

4. **Metal do projeto chega**: `aparencia.metal = 0,9` → `metalness` = 0,9 no `SceneMaterial`;
5. **Rugosidade do projeto chega**: `aparencia.rugosidade = 0,2` → `gloss` = 0,8.

A W9r fechou a rugosidade PADRÃO (sem `aparencia`): `gloss = 0,75 × gloss`, com provas literais para projeto, vidro
tingido, componente/acabamento e bloco (0,8 → 0,6; 1 → 0,75; bloco `roughness 0,5` → 0,375), e regerou o ouro só nos
24 `gloss` afetados: `fm_armario_0` e `mat_pvc` 0,4 → 0,3; `fm_armario_1` 0,8 → 0,6; `fm_sofa_0`/`fm_sofa_1`/`fm_sofa_1#ds`
0,3 → 0,225; `mat_aco`/`mat_ceramica`/`mat_telha_metalica` 0,6 → 0,45; `mat_aluminio` 0,7 → 0,525; `mat_vidro` 0,9 → 0,675;
e 13 de brilho 0,1 → 0,075 (`mat_argamassa`, `mat_bloco9/14/19`, `mat_concreto`, `mat_fibrocimento`, `mat_gesso`, `mat_la`,
`mat_madeira`, `mat_perfil`, `mat_reboco`, `mat_telha_ceramica`, `mat_tinta`). Os 21 com `aparencia.rugosidade` não mudaram
(entre eles `mat_areia`, `mat_espelho_prata`, `mat_granito_sao_gabriel`, `mat_marmore_carrara`, `mat_vidro_fume`).

E os `it` que passam travam o estado atual (o que o código faz hoje, com valores literais):

6. o glTF só extrai a cor e o descarte é só aviso em texto (as duas mensagens exatas);
7. o catálogo só tem `cor`/`normal`/`rugosidade` (nenhum metal, AO, emissivo ou altura);
8. bloco com PNG de alfa 0: a textura ocupa só `slot: 'color'`, `color` = `#ffffff`, `opacity` = 1 e o material
   **não tem** chave de alfa (`alphaMode`/`alphaCutoff`).

## 6. O que não é verificável em CPU

- Se o relevo do mapa de normal realmente fica invertido na imagem: precisa de GPU e de um plano inclinado com luz
  rasante (a prova em CPU é estrutural: DX no arquivo × GL no shader × flip só no 3D).
- `opacity`/`blend` sem o passe transparente: o efeito só se vê no frame (o `alpha-pass` é no-op por código).
- Escala física de uma textura de `.skp` (depende das UVs que o OpenSKP gera de um binário real).
- Filtro/anisotropia/`maxTextureDimension2D` reais: dependem da GPU e do `hello`.
