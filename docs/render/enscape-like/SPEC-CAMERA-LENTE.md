# SPEC — Câmera, lente e projeção (Enscape → Hestia)

**Task:** F0.20 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Escopo:** mapear o modelo de câmera do Enscape 4.21.0.1088 — pose, projeções (perspectiva, ortográfica,
two-point, estéreo), FOV/aspect/near/far, matrizes e convenções, jitter, transições, presets, VR e panorama — e
definir o contrato de câmera do renderer Rust do Hestia. DOF e exposição já foram cobertos em
`SPEC-POST-AA-LENTE.md`; aqui só se registra **quem é o dono** desses parâmetros.
**Nada de código de produção foi criado ou alterado.** Este documento é a única saída.

Convenções de citação:

- Shaders: `Arquivo.glsl:linha` em `/tmp/opencode/f09/all/` (430 arquivos já decodificados; nomes de função
  ofuscados como `EX_…` — o mapeamento está na tabela §4.1).
- CVars e RTTI: `strings:linha` em `/tmp/opencode/enscape/renderer.strings.txt` (272.835 linhas).
- Camada gerenciada (`.NET`, `Enscape.EnscapeSettings` / `Enscape.Settings`): `settings-ascii.txt:linha`
  em `/tmp/opencode/f09/settings-ascii.txt` (24.942 linhas — dump de `#Strings`/`#US` de um assembly gerenciado do
  Enscape, como indicam os namespaces `Enscape.EnscapeSettings`, `Enscape.Settings` e `Enscape.ViewModels`).
- Legenda de confiança (igual às outras specs da série):

| Marca | Significado |
|---|---|
| **CONFIRMADO** | Lido diretamente no shader, na string ou na assinatura exportada. |
| **INFERIDO** | Consequência técnica de duas ou mais evidências; não observado em execução. |
| **DESCONHECIDO** | Sem evidência estática suficiente. |

**Conteúdo:** [Resumo executivo](#resumo-executivo) · [1. Modelo de câmera](#1-modelo-de-câmera) ·
[2. Projeções](#2-projeções) · [3. FOV/sensor/aspect/near/far](#3-fovsensoraspectnearfar) ·
[4. Matrizes e convenções](#4-matrizes-e-convenções) · [5. Transições/VR/panorama](#5-transições-presets-vr-e-panorama) ·
[6. Mapa Enscape → Hestia](#6-mapa-enscape--hestia-v1v2) · [7. Proposta Rust/WGSL](#7-proposta-original-rustwgsl) ·
[8. Confiança e lacunas](#8-confiança-e-lacunas) · [9. O que NÃO copiar](#9-o-que-não-copiar) ·
[Apêndice A](#apêndice-a--evidências-reproduzíveis)

---

## Resumo executivo

1. **A câmera é um objeto de cena, não um parâmetro de render.** No lado nativo ela é um `ViewEntity` do mundo
   (`EnscapeAPI_AddView`/`UpdateView`, `strings:259158`), no lado gerenciado um `CameraData` serializável
   (`settings-ascii.txt:20478–20479,21560`). O renderer recebe pose + FOV e devolve matrizes; o *host* é o dono da
   navegação (como já decidido em `ARQUITETURA-RUST.md:55`).
2. **O modelo de dados é `{Position, Orientation, FovAngle, FovOrientation, AspectRatio, IsTwoPointPerspective,
   OrthoWindow}`**, com duas subclasses polimórficas `PerspectiveCameraData` e `OrthogonalCameraData`
   (`settings-ascii.txt:20632,20645,20650,20665,20473–20483`). **Orientação é quaternion** e os conversores de cena
   são `DVec3Converter`/`DQuatConverter`/`DVec4Converter` (`settings-ascii.txt:21505–21521`) ⇒ **pose em `f64` na
   CPU**, matrizes em `f32` na GPU.
3. **Não existe lente física.** Não há distância focal, tamanho de sensor, abertura ou ISO no modelo: FOV é um
   **ângulo** (`FovAngle`) com **eixo configurável** (`r_fovType` = "Field of view kind: 0 for horizontal,
   1 for vertical", `strings:253031,253038`; `FieldOfViewOrientation` na camada gerenciada,
   `settings-ascii.txt:21168`). O "bokeh" é um pós-processo com CoC sintética (§3.2).
4. **O shader só conhece duas projeções:** `PROJECTION_TYPE_PERSPECTIVE 0` e `PROJECTION_TYPE_ORTHO 1`
   (`AlphaClearCoat.glsl:212–213`, bloco `ShaderLib.glsl` embutido em todos os passes). **Two-point não é um tipo de
   projeção no shader** — é uma matriz de perspectiva assimétrica (lens shift) montada na CPU (§2.4).
5. **A câmera GPU é um único UBO `CameraDataUbo`/`CameraDataStruct`** com 9 `mat4`, 6 planos de frustum, 3 planos
   auxiliares, resolução, params de profundidade, **duas afins de reconstrução de raio** (atual/anterior) e o
   **jitter do TAA** (`AlphaClearCoat.glsl:748–779`). Layout completo em §4.1.
6. **Convenções: mundo Y-up, mão direita, espaço de visão canônico olhando para −Z, profundidade reverse-Z
   [0,1]**. Provas: `dir.y = sin(pitch)` no panorama (`PanoramaStitch.glsl:717–722`), `up = vec3(0,1,0)` na grama
   (`GrassPosition.glsl:3326`), `DEPTHBUFFER_FAR_PLANE 0.0` sob `REVERSE_Z` (`AlphaClearCoat.glsl:175`), e a
   linearização `z = a/(d−b)` que só fecha com `a = −n·f`, `b = −n/(f−n)` (§4.3).
7. **A reconstrução de raio não usa `inverse(projection)`**: usa uma **afim `uv → NDC·tan`** empacotada em `vec4`
   (`uv*xy + zw`) mais um par `(a,b)` para profundidade (`AlphaClearCoat.glsl:354–389`). Isso é o que permite
   frustum assimétrico (two-point), viewport de captura e olho de estéreo sem mudar o shader.
8. **Ortográfico é uma permutação de compilação**, não só uma matriz: `#ifdef ORTHO` muda LOD/culling (projeção de
   tamanho independe da distância, ex. `FrustumCulling.glsl:921–926`), e `PROJECTION_TYPE` é define por câmera
   (`LightCullCamIntersections.glsl:2601–2607`).
9. **Estéreo é side-by-side com IPD em metros**: `r_stereoMode` = "0=Off, 1=Side by Side Stereo in half-width
   resolution, 2=Side by Side Stereo in full width resolution" (`strings:253619–253620`), `r_stereoDist` = "Sets the
   distance between the eyes in meters" (`strings:253621–253622`). **Estéreo é desligado automaticamente em
   captura**, salvo override (`r_stereoModeNoCapture`, `strings:253607–253608`).
10. **VR é um caminho separado**: `Stereo.glsl` compõe L/R (half ou full width) e `VirtualReality.glsl` aplica a
    máscara/warp de lente (`VirtualReality.glsl:5–37`); em VR os passes trocam `CameraData` por um UBO de câmera por
    olho (`water.glsl:4145–4149`). `StereoRecycler.glsl` faz *late-latch*/reprojeção.
11. **Panorama é equirretangular montado a partir de um cross de cubemap 4×2**, com yaw offset e 3 camadas
    (`PanoramaStitch.glsl:636–758`); controle por `pa_*` (`strings:254091–254105`).
12. **Jitter do TAA mora no UBO da câmera** (`upsampleFactorSubpixelOffset.zw`, `TemporalAA.glsl:1555`), **não** num
    CVar. O setting chamado `Jitter` (`settings-ascii.txt:22505`) é *line jitter* do art mode (`am_lineJitter`),
    armadilha de nomenclatura.
13. **Exposição não é da câmera**: é `ExposureControl` de pós (`strings:269124–269125`) com `r_autoExposure`,
    `r_exposureBrightness`, `r_exposureAdaptionSpeed` (`strings:252871–252878`). Só o **ponto focal do DOF** é
    relativo à câmera.
14. **Transições existem, animação de câmera não.** `EnscapeAPI_TransitionCameraTo(Transformation,
    CameraTransitionFlags, cb(CameraTransitionEnded))` (`strings:259343`, `268958`) interpola pose; não há
    keyframe/timeline nas settings — o único caminho animado é o `VideoPath` (spline Catmull-Rom) da captura de
    vídeo (`SPEC-CENA-E-CAPTURA.md:503–521`).
15. **Para o Hestia:** v1 mantém `perspective + fovY + near/far` do `CONTRATO-CENA.md:361–385`, mas o **aspect e o
    eixo do FOV precisam virar campos explícitos** (o Enscape prova que FOV horizontal vs vertical muda o
    enquadramento); ortho e two-point são v2; estéreo/panorama são F5. A conversão **Y-up → Z-up** é obrigatória na
    fronteira do contrato.

---

## 1. Modelo de câmera

### 1.1 Duas câmeras: a da cena e a do espectador

**CONFIRMADO** — existem dois objetos distintos:

| Objeto | Papel | Evidência |
|---|---|---|
| `ViewEntity` + `FavoriteViews` | vistas salvas dentro do mundo (presets) | `EnscapeAPI_AddView`/`UpdateView`/`GetViewData` (`strings:259158,259228`); canal `FavoriteViews` no mundo serializado (`SPEC-CENA-E-CAPTURA.md:155–158`) |
| `enscape::renderer::world::Spectator` | avatar de navegação em tempo real (walk/fly) | RTTI `Spectator::initialize::<lambda_2>`, `Spectator::setFlyToCluster` (`strings:242742–242743`); settings `SpectatorPosition`/`SpectatorOrientation` (`strings:247500–247501`) |
| `CameraParamsAPI` | struct C++ de parâmetros vivos, trafega por `Get/SetCameraParameters` | `strings:259009,259202,259307`; layout **DESCONHECIDO** (§8, L1) |

**INFERIDO (alta)** — a câmera que o renderer usa por frame é a do **Spectator/vista ativa**, e as `FavoriteViews`
são aplicadas por transição (`EnscapeAPI_TransitionCameraTo`). O Hestia já segue esse desenho: `camera` no snapshot é
pose inicial e `camera.update` é a pose viva (`CONTRATO-CENA.md:383`).

### 1.2 Modelo de dados na CPU

**CONFIRMADO** — o `CameraData` serializável tem exatamente estes campos (nomes dos backing fields no dump
gerenciado):

| Campo | Tipo (inferido) | Evidência |
|---|---|---|
| `Position` | `DVec3` (f64) | `settings-ascii.txt:20647`, conversor `DVec3Converter` (`:21505`) |
| `Orientation` | `DQuat` (f64) | `settings-ascii.txt:20644`, `DQuatConverter` (`:21521`) |
| `FovAngle` | escalar (rad, ver §3.1) | `settings-ascii.txt:20623`; ctor grava `1,57 rad` (`SPEC-CENA-E-CAPTURA.md:181`) |
| `FovOrientation` | enum/flag horizontal vs vertical | `settings-ascii.txt:20645`; `FieldOfViewOrientation` (`:21168`) |
| `AspectRatio` | escalar | `settings-ascii.txt:20650` |
| `IsTwoPointPerspective` | `bool` | `settings-ascii.txt:20632,20977` |
| `OrthoWindow` | escalar (altura da janela, unidades de cena) | `settings-ascii.txt:20665` |
| `PerspectiveCameraData` / `OrthogonalCameraData` | subtipos polimórficos (discriminadores `PerspectiveCamera`/`OrthogonalCamera`) | `settings-ascii.txt:20473–20483` |

**CONFIRMADO** — o `ViewData` (preset) carrega `Name`, `Position`, `Rotation`, `FovAngle` e é serializado junto com
`SettingsProjection` num `Dictionary<Guid, SettingsProjection>` (`settings-ascii.txt:22005,21563,21188–21189`), ou
seja **cada vista salva tem sua própria projeção** (perspectiva *ou* two-point *ou* ortográfica).

**CONFIRMADO** — existe um caminho textual de câmera para scripts:
`r_camera` = "Sets the camera position and direction. Format: x_y_z or x_y_z_x_y_z_x_y_z (position, up, view)"
(`strings:252949–252950`), e `r_cameraCopy` copia a pose atual nesse formato (`strings:252947–252948`). Isso prova
que a pose **também** é expressável como `(position, up, forward)` — útil para o nosso `SceneCamera`.

### 1.3 Pose: quaternion na CPU, bases na GPU

**INFERIDO (alta)** — a CPU guarda `Position + Orientation(quat)` porque precisa interpolar (transições, spline de
vídeo) e porque `Transformation` é o tipo do `TransitionCameraTo`; a GPU só vê matrizes prontas. Não há
`viewMatrix` como campo de câmera na camada gerenciada — coerente com "matriz é derivada de pose+FOV" (nada de
câmera "pré-multiplicada" no JSON).

### 1.4 Quem calcula o quê

| Etapa | CPU | GPU |
|---|---|---|
| Pose (posição/orientação), FOV, aspect, near/far | **sim** (`CameraData`) | — |
| Projeção (matriz, frustum, planos) | **sim** (o shader nunca monta matriz) | só consome |
| View/InvView/Proj/ViewProj | **sim** | consome (`DrawRenderables.glsl:2032,2038`) |
| Afim de raio `(sx,sy,ox,oy)` e `(a,b)` de profundidade | **sim** | consome (`AlphaClearCoat.glsl:354–389`) |
| Frustum/planos (6) · resolução · jitter · seed do frame | **sim** | consome (`GrassPosition.glsl:3363`, `TemporalAA.glsl:1555`) |
| Navegação/colisão/step | **sim** (`Spectator`) | — |
| Estéreo: offsets de olho e viewport | **sim** | `Stereo.glsl` compõe |
| Cubemap→equirretangular | **não** | `PanoramaStitch.glsl` (compute) |

---

## 2. Projeções

### 2.1 O enum de modos e a redução no shader

**CONFIRMADO** — o modo de projeção é um setting de cena (`Setting+ProjectionMode`,
`settings-ascii.txt:22626,20716`) e um enum de API (`Enscape.BasicTypes.ProjectionModes`,
`settings-ascii.txt:22452`). Os nomes de valor presentes no bloco de strings do assembly são `PERSPECTIVE`,
`TWO_POINT`, `ORTHOGRAPHIC` (`settings-ascii.txt:20405,20444,20396`) — o bloco também contém `HEMISPHERICAL`, mas
esse é o nome de **forma de luz** (`strings:252155–252157`, "Spot / Hemispherical / Point"), não de projeção
(por isso não entra no contrato).

**CONFIRMADO** — no shader só chegam **dois** valores, vindos de um CVar explícito:
`r_projectionType` = "Set projection type used in camera. Values must have same meanings as in shaderlib.
0 = Perspective, 1 = Orthographic" (`strings:253060–253061`), e
`PROJECTION_TYPE_PERSPECTIVE 0` / `PROJECTION_TYPE_ORTHO 1` (`AlphaClearCoat.glsl:212–213`).

**Consequência (INFERIDO, alta):** *two-point* → `PROJECTION_TYPE = 0` (perspectiva) + matriz assimétrica; existe
`r_twoPointProj` = "Use a two point projection for architecture" (`strings:253062–253063`).

### 2.2 Perspectiva

**CONFIRMADO** — a projeção é aplicada sobre a posição de visão, em duas multiplicações separadas:

```glsl
outData.viewPos = view * vec4(posWS, 1.0);        // DrawRenderables.glsl:2032
gl_Position     = proj * outData.viewPos;         // DrawRenderables.glsl:2038
```

**CONFIRMADO** — a reconstrução inversa é analítica, sem `inverse(P)`:

```glsl
// AlphaClearCoat.glsl:354–364
z = (projType == ORTHO) ? a*depth + b : a / (depth - b);
// AlphaClearCoat.glsl:369–377
xy = (uv * (sx,sy) + (ox,oy)) * z;   // só multiplica por z em PERSPECTIVE
// AlphaClearCoat.glsl:392–395
dirToEye = (projType == PERSPECTIVE) ? -normalize(xyz) : vec3(0,0,1);
```

Isto fixa três fatos: (a) espaço de visão com **frente em −Z** (`dirToEye = −normalize(pos)` e, em ortho,
`+Z`); (b) a direção do raio é **afim em uv** (suporta frustum assimétrico); (c) em perspectiva a posição de visão é
exatamente `(ndc·tan, z)` — ou seja `(sx,sy,ox,oy) = (±2·tanX, ±2·tanY, ∓tanX, ∓tanY)` no caso centrado, com o
sinal determinado pelo sinal de `P00/P11` (**INFERIDO**, deduzido da fórmula; a derivação sem ambiguidade está
em §7.2).

### 2.3 Ortográfica

**CONFIRMADO** — três mecanismos distintos, e nenhum é "só matriz":

1. **Profundidade afim**: `z = a*depth + b`, sem divisão (`AlphaClearCoat.glsl:356–359`).
2. **Direção de visão constante**: `dirToEye = vec3(0,0,1)` (`:394`) e `(cameraToWorld * vec4(0,0,1,0)).xyz`
   (`:402`) — em ortho não existe ponto de fuga.
3. **Permutação de shader `#ifdef ORTHO`** (21 ocorrências): o LOD/culling deixa de dividir pela distância —
   `size/ d` (perspectiva) vs `size` (ortho) em `FrustumCulling.glsl:921–926`, idem `FillGBuffer.glsl:2473–2477`,
   `GrassPosition.glsl:2321–2326`, `BoundingBoxCullTest.glsl:944–951`, `Culling_Interface.glsl:211`,
   `ShadowMapShader.glsl:2748`. **Ortográfico muda o custo e o LOD, não só a imagem.**

**CONFIRMADO** — a "janela" ortográfica é um tamanho de mundo, não um FOV:
`r_orthoWindow` = "Sets the active ortho window" (`strings:253050–253059`),
`r_orthoWindowZoomMinimumSize` = "Minimum size a dimension of the ortho window can have when zooming via the mouse
wheel." (`strings:253048–253049`), `sp_orthoWindowZoomSpeedFactor` (`strings:254023–254024`),
`sp_orthoMaxRotationSpeedWindowSize` (`:254025–254026`), `sp_orthoMinRotationSpeed` (`:254035–254036`) ⇒ o zoom em
ortho muda a **altura da janela**, e a velocidade de navegação é função dela. O campo gerenciado é `OrthoWindow`
(`settings-ascii.txt:20665`).

**INFERIDO** — a largura é derivada de `OrthoWindow × aspect` (só a altura é configurada; é o padrão do setor e o
único campo existente).

### 2.4 Two-point (perspectiva de arquitetura)

**CONFIRMADO** — existe (`r_twoPointProj`, `strings:253062`; `IsTwoPointPerspective` por câmera,
`settings-ascii.txt:20632`; setting legado `TwoPointPerspectiveEnabled`, `:22505`; UI `TwoPointText`,
`ID_TWO_POINT`, "Switch to two-point projection." — `strings:250691–250692,250718,247781,247800`), e **não** tem
permutação de shader própria (§2.1).

**INFERIDO (alta)** — implementação = **frustum assimétrico (lens shift vertical)**, com a orientação forçada a
não ter pitch:

- Manter retas verticais paralelas exige plano de imagem vertical, isto é `up ∥ +Y` do mundo **ou** um shift que
  substitua o pitch. Como o Enscape permite "olhar para cima" em two-point (senão a ferramenta não serviria para
  fachadas altas), o pitch é convertido em deslocamento vertical da imagem.
- A afim de raio tem **offset explícito** (`zw` em `AlphaClearCoat.glsl:371`), exatamente o que um frustum
  assimétrico precisa; nenhum outro campo do UBO carrega "shift".
- A matriz de projeção assimétrica é montada na CPU (o shader nunca monta matriz, §1.4).

**DESCONHECIDO** — a fórmula exata do shift, se há clamp, e se o Enscape também corrige o *corte* do near plane.
Ver §8 (L3).

### 2.5 Estéreo (SBS / IPD)

**CONFIRMADO** — o modo é um CVar com semântica exata:

> `r_stereoMode` — "0=Off, 1=Side by Side Stereo in half-width resolution, 2=Side by Side Stereo in full width
> resolution" (`strings:253619–253620`)
> `r_stereoDist` — "Sets the distance between the eyes in meters" (`strings:253621–253622`)
> `r_stereoModeNoCapture` — "By default, stereoMode is turned off when starting a capture. This behavior can be
> turned off to export the results of the eyes for testing." (`strings:253607–253608`)

**CONFIRMADO** — os defines de compilação correspondentes existem no compositor: `DUAL_RENDERING` (L/R lado a lado,
`Stereo.glsl:813–825`) e `DUAL_RENDERING_HMD` (escala `0.85` + letterbox para HMD, `Stereo.glsl:831–852`,
constante `EX_15512774932377749649 = 0.85f` em `:770`); os nomes `DUAL_RENDERING_HALF_WIDTH` e
`DUAL_RENDERING_FULL_WIDTH` aparecem no bloco de strings (`settings-ascii.txt:20408–20409`) e casam com os valores
1 e 2 do CVar.

**CONFIRMADO** — em VR os passes **não** usam `CameraData` para o raio: existe um uniform de câmera por olho com
`clipFromWorld`, `clipFromUv` e params de profundidade próprios (`water.glsl:4145–4149`, `:4246`), escolhido por
`#ifdef VR`. O HUD/overlay tem máscara elíptica e warp de lente (`VirtualReality.glsl:5–37`:
`LEFT_EYE 1`/`RIGHT_EYE 2`, escala `(0.75, 0.93)`, fator `0.995`).

**INFERIDO (alta)** — "half-width" = cada olho renderizado em metade da largura do alvo e depois esticado pelo
compositor (economiza ~50% de shading); "full width" = cada olho na resolução cheia, imagem final com o dobro da
largura. O `renderResolution` do `StereoParams` (`Stereo.glsl:780–783`) existe para calcular o letterbox.

### 2.6 Cubemap / panorama (projeção de captura)

Panorama não é um modo de câmera: é **6 vistas** (12 em estéreo) montadas depois (§5.5). Não há projeção
equirretangular no pipeline de raster — ela é sintetizada em compute a partir do cross (`PanoramaStitch.glsl:711–724`).

---

## 3. FOV/sensor/aspect/near/far

### 3.1 FOV: ângulo + eixo, em graus na UI e radianos no dado

| Item | Evidência | Leitura |
|---|---|---|
| Setting | `Setting+FieldOfView` (`settings-ascii.txt:22499`), `FieldOfView` (`:22058`), UI `renderer.settings.visual.fov` (`strings:247610`) | usuário escolhe um ângulo |
| CVar | `r_fov` — "The camera's field of view" (`strings:253032–253033`) | valor do renderer |
| Eixo | `r_fovType` — "Field of view kind: 0 for horizontal, 1 for vertical." (`strings:253031,253038`) | **o FOV tem eixo** |
| Dado | `CameraData.FovAngle` (`settings-ascii.txt:20623`) + `FovOrientation` (`:20645`) | ângulo e eixo persistidos juntos |
| Unidade | ctor de `CameraParamsAPI` grava `1,57 rad` (`SPEC-CENA-E-CAPTURA.md:181`); contrato Hestia usa `rad` (`CONTRATO-CENA.md:79`) | **radianos no dado, graus na UI** |

> Nota de precisão: o par `r_fov`/`r_fovType` está deslocado no dump de strings (a descrição de `r_fovType` sai 7
> linhas antes do nome). O pareamento aqui é semântico e inequívoco; o `INVENTARIO.md:337` registrava esses dois
> como "sem descrição confiável" — **esta spec corrige isso**.

**INFERIDO (alta)** — `FovAngle` é guardado **no eixo escolhido** e o outro eixo é derivado do aspect
(`tanY = tanX / aspect` ou `tanX = tanY · aspect`). É a única leitura compatível com existir um único escalar +
uma flag de eixo + um aspect.

**DESCONHECIDO** — limites de clamp (a UI do Hestia usa 20°…120°, `CONTRATO-CENA.md:380`) e o valor **default**
(o `1,57 rad` do ctor é o único número observado — §8, L1).

### 3.2 "Lente": o que existe e o que é fingido

**CONFIRMADO** — não há modelo de lente:
- Nenhum campo de distância focal, sensor, abertura, ISO, shutter "físico" em `CameraData` (§1.2).
- O DOF é sintético: `r_dof` = "depth of field strength" (`strings:252791`), CoC de lente fina com `COC_FACTOR`
  (`SPEC-POST-AA-LENTE.md:157–168`).
- O "shutter" do motion blur é um CVar de pós: `r_motionblurShutterAngle` = "Percentage of the rotation shutter
  contributing to motion blur" (`strings:252873–252874`).
- Aberração cromática, vinheta e glare também são de pós (`SPEC-POST-AA-LENTE.md:88–90,269`).

**Para o contrato:** "lente" no Hestia v1 = `fov + near/far + aspect`; qualquer coisa fotográfica é *preset de
pós*, nunca um parâmetro de câmera (§9).

### 3.3 Aspect: campo da câmera **e** da captura

**CONFIRMADO** — existem três fontes de aspect, e elas são independentes:

| Fonte | Evidência | Uso |
|---|---|---|
| `CameraData.AspectRatio` | `settings-ascii.txt:20650` | aspect "de autoria" da vista |
| `ScreenshotViewportAspectRatio` | `settings-ascii.txt:17007,17069`; UI `r_showCaptureSafeFrame` = "Render with the aspect ratio of configured capture resolution" (`strings:252861–252862`) | enquadramento da captura |
| resolução do alvo | `CameraData` GPU `EX_12171813700868361.xy` = resolução, `.zw` = 1/res (`TemporalAA.glsl:1552`) | aspect efetivo do frame |

**INFERIDO (alta)** — ao capturar, a projeção é **recalculada** para o aspect da captura (não é crop): o CVar diz
que o viewport *renderiza* com o aspect configurado, e o frame de vídeo precisa bater exatamente com a resolução
(`SPEC-CENA-E-CAPTURA.md:288`). O `ViewFinderGrid.glsl:1–75` desenha só a guia de composição (terços + cantos),
não altera projeção.

**Consequência para o Hestia:** aspect **não pode** ser implícito na resolução do alvo se o eixo do FOV é
configurável — precisa ser campo do job (o `CameraSpec` do F0.2 já recebe a câmera, mas não o aspect;
`SPEC-CENA-E-CAPTURA.md:619–626`).

### 3.4 Near/far e clipping

| Item | Evidência | Leitura |
|---|---|---|
| Far | `r_farClippingDistance` — "The far clipping plane distance. Increases view range but decreases Z precision." (`strings:253036–253037`) | **far é CVar, com aviso explícito de precisão de Z** |
| Near | sem CVar; não há `r_near*` em `renderer.strings.txt` | **DESCONHECIDO** (fixo na CPU ou derivado da cena) |
| Intervalo usado em ray tracing | `CameraData.(near,far)` = `vec2` usado como intervalo `[t0,t1]` do raio de visão e recortado por section planes (`BuildingPerformanceRaycastLayers.glsl:1076–1089`, `LightCullCamIntersections.glsl:2603`) | near/far são grandezas de **distância** no espaço de visão |
| Cascatas de sombra | `r_cascadeRange` = "The absolute maximum view distance of the cascades" (`strings:252997–252998`) | o far do sol é independente do far da câmera |
| Precisão | usa `REVERSE_Z` quando disponível (`AlphaClearCoat.glsl:170–188`) | reverse-Z é o que segura o Z com far grande |

**INFERIDO (alta)** — com `a = −n·f/(f−n)` e `b = −n/(f−n)` (§4.3) o renderer **conhece n e f exatos** e os envia
separados do resto; logo eles são valores de câmera (não constantes de shader).

**Recomendação Hestia:** `near = 0.1 m`, `far = 1000 m` (já é o default do contrato, `CONTRATO-CENA.md:385`) com
reverse-Z; para cenas externas grandes, deixar o host pedir `far` maior **e** avisar sobre precisão (§7.3).

---

## 4. Matrizes e convenções

### 4.1 O UBO da câmera (`CameraDataStruct`)

**CONFIRMADO** — declarado em `AlphaClearCoat.glsl:748–783` (idêntico nos 88 shaders que incluem
`INTERFACE_CAMERADATA_GLSL`), `layout(std140)` com `binding = auto`:

```glsl
struct CameraDataStruct {
    mat4  m00; mat4 m01; mat4 m02; mat4 m03; mat4 m04;
    mat4  m05; mat4 m06; mat4 m07; mat4 m08;
    vec4  planes6[6];
    vec4  planes3[3];
    vec4  res_and_invres;            // EX_12171813700868618361
    vec4  upsampleFactorSubpixelOffset;
    vec4  ray_current;               // EX_4408527726981964255
    vec4  ray_fullres;               // EX_14393685925327975751
    vec4  ray_prev;                  // EX_12934769798859901555
    vec2  depth;                     // EX_8627037184859492399 (a,b)
    vec2  near_far;                  // EX_12922652982339876994
    vec3  cam_pos_world;             // EX_1140668612658395220
    int   projection_type;           // EX_15014548343901658664
    vec2  pixel_offset;              // EX_5152093996660905100 / EX_15478481995017222969
    uint  frame_seed;
    uint  frame_idx;
    vec2  depth_prev;                // EX_5460555056693617843
    vec2  pad;
};
```

Identificação campo a campo (o dump ofusca nomes, não semântica):

| # | Campo (ofuscado) | Nome proposto | Evidência |
|---|---|---|---|
| 1 | `EX_5343232886444618401` | **View** (world→view) | `viewPos = M * posWS` (`DrawRenderables.glsl:2032`); `gl_Position = Proj * M * posWS` (`FillGBufferZ.glsl:1821`) |
| 2 | `EX_760193383803839676` | **InvView** (view→world) | `M * vec4(viewPos,1)` = mundo (`AlphaPass.glsl:5211`); `mat3(M) * dirView` = dir mundo (`:5203`); `M*vec4(0,0,1,0)` = "para o olho" em ortho (`AlphaClearCoat.glsl:402`) |
| 3 | `EX_1297841262207506540` | **Proj** (principal) | `gl_Position = M * viewPos` (`DrawRenderables.glsl:2038`) |
| 4 | `EX_7336446348101128427` | **ViewProj** | `gl_Position = M * vec4(posWS,1)` (`AlphaPass.glsl:3705`, `EntitiesOnScreen.glsl:2130`) |
| 5 | `EX_7013693141854589843` | **Proj auxiliar** | `M * viewPos` em passes analíticos: água (`water.glsl:4281`), névoa (`FogAlphaBlend.glsl:1382`), tiles de luz (`LightsRasterizeToTiles.glsl:1734`), art mode (`ArtModeAccumulateExtendedLines.glsl:1310`); escolhido por `#ifdef DEBUG_DRAW` em `LightsWriteDrawCommands.glsl:2261–2266` |
| 6 | `EX_8251145733577922831` | **View→clip anterior** (motion) | `M * vec4(viewPos,1)` → UV anterior em `FillStaticVelocities.glsl:1027`; reprojeção VR `StereoRecycler.glsl:1171` |
| 7 | `EX_6377654198072064044` | **ViewProj** (2º sítio) | `M * vec4(worldPos,1)` no trace de sombra (`LightsTiledShading.glsl:4050,4056`) |
| 8 | `EX_17928592644167636436` | **InvView anterior** | `M * vec4(viewPosPrev,1)` (`StereoRecycler.glsl:1182`) |
| 9 | `EX_14771830753864590308` | **ViewProj** (3º sítio) | único uso (`Light.glsl:4882`) |
| 10 | `EX_9660899020012196612[6]` | **6 planos de frustum** (mundo) | `dot(plane.xyz, p) + plane.w < 0` descarta (`LightCullCamIntersections.glsl:2638`); AABB vs frustum (`GrassPosition.glsl:3363`) |
| 11 | `EX_11521787542800448372[3]` | **3 planos auxiliares** | teste rápido de AABB em perspectiva (`LightCullCamIntersections.glsl:2603`) |
| 12 | `EX_12171813700868618361` | **(w, h, 1/w, 1/h)** | `ivec2(xy)` = resolução (`:2606`); `zw` = 1/res (`TemporalAA.glsl:1552`) |
| 13 | `upsampleFactorSubpixelOffset` | **(fatorX, fatorY, jitterX, jitterY)** | `SPEC-POST-AA-LENTE.md:261`; `DistScale *= xy` e `uv*size − zw` (`TemporalAA.glsl:1110,1555`) |
| 14 | `EX_4408527726981964255` | **afim de raio (shading)** | `uv*xy+zw` → posição de visão (`AlphaClearCoat.glsl:371`); usada com `upsample.xy` (`SunLight.glsl:7580`) |
| 15 | `EX_14393685925327975751` | **afim de raio (full-res)** | picking/UI: `FillMouseData.glsl:1199`, `AssetCanvasDisplay.glsl:1231`, `BrushHeadSpot.glsl:1130` |
| 16 | `EX_12934769798859901555` | **afim de raio anterior** | `StereoRecycler.glsl:1182,1199` |
| 17 | `EX_8627037184859492399` | **(a, b) de profundidade** | `AlphaClearCoat.glsl:354–364` |
| 18 | `EX_12922652982339876994` | **(near, far)** | intervalo de raio: `t ∈ [near, far]` (`BuildingPerformanceRaycastLayers.glsl:1076–1089`) |
| 19 | `EX_1140668612658395220` | **posição da câmera (mundo)** | `r.o = CameraData.pos` (`BuildingPerformanceCommon.glsl:127`); `length(pos − p)` (`AssetCanvasDisplay.glsl:1262`) |
| 20 | `EX_15014548343901658664` | **projection type (int)** | comparado com `PROJECTION_TYPE_ORTHO` em todo lugar (`AlphaClearCoat.glsl:356`) |
| 21 | `EX_5152093996660905100` / `EX_15478481995017222969` | **offset de pixel / 1-res** | `uv = (fragCoord + off) * invRes` (`Light.glsl:4846`, `ReSTIRCommon.glsl:5002`) |
| 22 | `EX_16840189546685240159` | **seed do frame** | `randomState = hash(fragCoord, seed)` (`Dof.glsl:1357`) |
| 23 | `EX_3332815198429942410` | **índice do frame** | `frame % 4` (`AlphaPass.glsl:5523`), amostragem de blue-noise (`:5382`) |
| 24 | `EX_5460555056693617843` | **(a,b) anterior** | `StereoRecycler.glsl:1182` |

**Tamanho**: 576 + 96 + 48 + 5×16 + 2×8 + 12 + 4 + 8 + 2×4 + 2×8 = **864 bytes** em `std140`. O Hestia não
precisa copiar esse layout (§9).

### 4.2 Convenções (o que importa para o Hestia)

| Convenção | Valor no Enscape | Evidência | Impacto |
|---|---|---|---|
| Up do mundo | **+Y** | `dir.y = sin(pitch)` (`PanoramaStitch.glsl:717,721`); `up = vec3(0,1,0)` (`GrassPosition.glsl:3326`); `dot(n, vec3(0,1,0))` (`FillGBuffer.glsl:4170`); blend por altura usa `−invView[2].y` (`water.glsl:4279`) | **Hestia é Z-up** (`CONTRATO-CENA.md:366`) ⇒ conversão obrigatória na importação |
| Mão | direita (RH) | `dirToEye = −normalize(posView)` (`AlphaClearCoat.glsl:394`) + colunas de `InvView` = (right, up, −forward) | manter RH |
| Frente no espaço de visão | **−Z** | `toEye = vec3(0,0,1)` em ortho; `−normalize` em perspectiva (`:394,402`) | manter |
| Profundidade | **reverse-Z, [0,1]**, far = 0 | `DEPTHBUFFER_FAR_PLANE 0.0` sob `REVERSE_Z` (`AlphaClearCoat.glsl:170–178`); `a/(d−b)` fecha com far=0 (§4.3) | usar reverse-Z no wgpu (clip space já é [0,1]) |
| Espaço das normais no G-buffer | **mundo** | `mat3(View) * decodeNormal(...)` → espaço de visão (`SSAO.glsl:1173`) | facilita GI/SSR em mundo |
| Ordem de matriz | column-major (GLSL) | `M[3].xyz` = translação (`AlphaPass.glsl:3699`), `M[2].y` = −forward.y (`water.glsl:4279`) | `bytemuck` com `[[f32;4];4]` em ordem de coluna |
| NDC | x,y ∈ [−1,1]; z = 0 (far) … 1 (near) | derivado de `DEPTHBUFFER_FAR_PLANE` | wgpu: idem |
| Unidades | unidades da cena CAD (Enscape é agnóstico) | `r_farClippingDistance` e `sp_maxVRGroundTestDistance` falam em "m"/"scene units" (`strings:253029,253977`) | Hestia fixa **metros** |

### 4.3 Reconstrução de profundidade — derivação que fecha

Assumindo reverse-Z [0,1] com `d=1` no near e `d=0` no far e `d = A + B/z_view` (z_view < 0 na frente):

```
A = −n/(f−n)        B = −n·f/(f−n)
z_view = −n·f / ((f−n)·d + n)      ⇒  z_view = a/(d − b)
                                       a = −n·f/(f−n)   b = −n/(f−n)      (a = b·f)
```

Conferência: `d=1 → −n`; `d=0 → −f`. **Isso é exatamente** a forma de `AlphaClearCoat.glsl:362`, o que (a) prova
reverse-Z com far=0 e (b) dá os coeficientes para qualquer câmera. Para ortográfico, a mesma assinatura `a·d + b`
(por isso o CPU envia `(a,b)` diferentes conforme a projeção — **INFERIDO**, alta):
`z_view = (f−n)·d − f`.

O caso "pixel é céu" é detectado comparando com `DEPTHBUFFER_FAR_PLANE` e devolvendo o far
(`AlphaClearCoat.glsl:365–367`).

### 4.4 Três projeções e duas afins — jitter

**CONFIRMADO** — existem **três** `mat4` que projetam posição de visão (`#3`, `#5`, `#6` na tabela §4.1) e **duas**
afins de raio (`#14`, `#15`). Nenhuma delas é "outra câmera": todas produzem o mesmo enquadramento.

**INFERIDO (média)** — a diferença é **jitter de TAA / viewport de passe**:

- O TAA precisa de subpixel offset (`upsampleFactorSubpixelOffset.zw`, `TemporalAA.glsl:1555`) e o frame é
  renderizado nesse grid ⇒ alguma projeção é jitterada.
- A variante usada em **picking/UI/velocidade** (`FillMouseData`, `AssetCanvasDisplay`, `FillStaticVelocities`)
  é a não-jitterada.
- `#ifdef DEBUG_DRAW` alternar entre `Proj` e `ProjAux` (`LightsWriteDrawCommands.glsl:2261–2266`) é compatível com
  "debug desenha na grade não-jitterada".

**Não decidível estaticamente** qual dos três é qual. **DESCONHECIDO** (L5). Para o Hestia a decisão é limpa:
**um par explícito** `proj` (jitterada, usada no shading) + `proj_unjittered` (ray/picking/reprojeção).

### 4.5 O que o shader **não** tem

- **Nenhum** campo de "shift", "skew", "fov" ou "sensor": FOV/aspect/shift estão **compilados dentro** da matriz e
  da afim. Consequência: para o Hestia, expor `tan_half_x`/`tan_half_y`/`shift` no UBO é *mais* útil que esconder
  tudo na matriz (permite debug, picking e DOF sem `inverse`).
- **Nenhum** campo de exposição (§9).
- **Nenhum** índice de olho: estéreo troca o UBO inteiro (`water.glsl:4145–4149`).

---

## 5. Transições, presets, VR e panorama

### 5.1 API de câmera e transição

**CONFIRMADO** — superfície nativa (assinaturas de export/RTTI):

| Export | Assinatura | Evidência |
|---|---|---|
| `EnscapeAPI_GetCameraParameters` | `(IEnscape&, CameraParamsAPI*)` | `strings:259202` |
| `EnscapeAPI_SetCameraParameters` | `(IEnscape&, CameraParamsAPI const&)` | `strings:259307` |
| `EnscapeAPI_TransitionCameraTo` | `(IEnscape&, Transformation const&, CameraTransitionFlags, cb(CameraTransitionEnded))` | `strings:259343,268958,270807` |
| `EnscapeAPI_RegisterCameraParametersChangedCallback` | `cb(CameraParamsAPI const&)` | `strings:270806,272521` |
| `EnscapeAPI_Get/SetCameraMovementMode` + register | `MovementMode` | `strings:259201,259256,259306`; callback `m_onMovementModeChangedCallback` (`strings:251694`) |
| `Enscape_GetCameraFocusedOnEntities` | `(..., CameraChangeMode, ids…)` | `strings:269877` |
| `EnscapeAPI_AddView` / `GetViewData` | vistas | `strings:259158,259228` |

**INFERIDO (alta)** — a transição é **interpolação de pose** (posição + orientação) com flags de opção e um
**resultado** (`CameraTransitionEnded` é enum, não bool: `W4CameraTransitionEnded`). Duração/easing vivem do lado do
renderer e não têm CVar ⇒ **DESCONHECIDO** (L4). A camada gerenciada reforça: `CameraTransitionFlags`,
`CameraTransitionResult`, `AggregatedCameraChanges`/`transitionFlags`
(`settings-ascii.txt:20572,21625,21984,20570–20574,21624–21627`).

**Consequência para o Hestia:** transição é do **host** (ARQUITETURA §55: "a câmera é do host; o backend só aplica
pose"). O renderer não deve ter estado de animação — só recebe poses a ≤30 Hz (`ARQUITETURA-RUST.md:559`).
Isso é *melhor* que o Enscape: não precisamos de `CameraTransitionFlags` no protocolo.

### 5.2 Presets (vistas)

**CONFIRMADO** — `FavoriteViews` é canal do mundo salvo (`SPEC-CENA-E-CAPTURA.md:155–158`), cada vista tem
`Name/Position/Rotation/FovAngle` + `SettingsProjection` próprio (§1.2), há API de lote
(`EnscapeAPI_CaptureFavoriteViews`, `SPEC-CENA-E-CAPTURA.md:210`) e batch por `r_screenshotBatch`
(`r_screenshotBatch` + "replacing * with the view name", `strings:252915–252916`).

**CONFIRMADO** — existem thumbnails de vista: `r_viewThumb*` (categoria "Câmera" em `INVENTARIO.md:268`) — o
`GetPartialProjection`/`originalProjection` (`settings-ascii.txt:21182–21184`) é consistente com projetar uma
**sub-região** da vista num thumbnail (**INFERIDO**, baixa).

### 5.3 Animação: só no vídeo

**CONFIRMADO** — não há keyframe/timeline nas settings (busca por `Keyframe|Easing|Timeline|CameraPath` em
`settings-ascii.txt` → 0 ocorrências). O caminho animado é o `VideoPath` XML da captura:
`durationSeconds`, `shakyCam`, `Keyframes{Position, LookAt, fieldOfViewRad, focalPoint, hour, timestampSeconds,
easingInOut, smoothStartStop}`, spline `Spline<glm::vec3>` com `catmullRom`/`nonuniformCatmullRom`
(citado em `SPEC-CENA-E-CAPTURA.md:503–521`).

**INFERIDO (alta)** — logo: interpolação de **posição/look-at/fov/foco**, não de quaternion; `shakyCam` é ruído de
câmera aplicado por frame. `fieldOfViewRad` por keyframe ⇒ **FOV é animável na captura**, e não há garantia de
continuidade do eixo do FOV.

### 5.4 VR

| Peça | Evidência |
|---|---|
| Modo/estéreo | `r_stereoMode` 0/1/2, `r_stereoDist` em metros (`strings:253619–253622`) |
| Compositor | `Stereo.glsl` (`DUAL_RENDERING`, `DUAL_RENDERING_HMD`, escala 0.85, `:770–852`) |
| Máscara/warp de lente | `VirtualReality.glsl:5–37` (`LEFT_EYE`/`RIGHT_EYE`, elipse `(0.75,0.93)`, warp `0.995`) |
| Câmera por olho | UBO próprio com `clipFromWorld`/`clipFromUv` usado sob `#ifdef VR` (`water.glsl:4145–4149,4246,4283–4285`) |
| Reprojeção/late-latch | `StereoRecycler.glsl` (depth + frame anteriores, `:1160–1200`) |
| Runtime | OpenXR: `xrCreateAction`, `XR_OBJECT_TYPE_ACTION`, `OpenXRControllerAction::SPECTATOR_MOVEMENT_*` (`strings:245880–245893`); extensões Vulkan `VK_KHR_get_physical_device_properties2;XR_KHR_vulkan_enable` (`strings:253972–253973`) |
| CVars VR | `vr_virtualCamSmoothing`, `vr_virtualCamPitchOffset`, `vr_interactionProfileFallbackFrames`, `vr_transformSmoothing` (`strings:253937–253970`); `sp_maxVRGroundTestDistance`, `sp_maxVRTeleportationDistance` (`:253977–253987`) |
| Captura | estéreo **desligado** em captura por default (`r_stereoModeNoCapture`, `:253607`) |

**INFERIDO (média)** — o `VirtualCameraRenderer`/`vr_virtualCam*` é o **preview de um segundo ponto de vista**
(monitor dentro do VR), não um tipo de câmera do frame principal. O `VirtualCameraRenderer.glsl` que sobrou no dump
é um debug de normais com máscara circular (`VirtualCameraRenderer.glsl:1240–1262`) — não confundir com câmera virtual
de produto.

### 5.5 Panorama

**CONFIRMADO** — `PanoramaStitch` é um compute que converte o **cross de cubemap 4×2** em equirretangular:

```glsl
vec2 cubeTex = vec2(textureSize(sceneTexture,0)) * vec2(4.0, 2.0);   // PanoramaStitch.glsl:713
float pitch = uv.y * PI - 0.5*PI;                                     // :717
float yaw   = 2.0*PI*uv.x - yawOffset - 0.5*PI;                       // :718
dir = vec3(cos(yaw)*cos(pitch), sin(pitch), sin(yaw)*cos(pitch));     // :719–722
cubeUV = (params.cubeFromDir * vec4(dir,0)).xy / .w;                  // :723–724
```

Parâmetros (`PanoramaStitch.glsl:690–696`): `mat4 cubeFromDir`, `vec4 destRect`, `float feather`, `float
edgeFeather`, `float yawOffset`. Camadas: `PANORAMA_STITCH_SCENE_LAYER 0` (alpha com feather),
`DEPTH_LAYER 1` (max), `OTHER_LAYER 2` (só metade inferior — avatares) (`:636–638,726–752`).

Controle por CVar (`strings:254091–254105`): `pa_start` ("at the current position"), `pa_stop`, `pa_resolution`
("Google recommends 2048 or 4096"), `pa_stereo` ("If true, Enscape will write a stereo panorama"),
`pa_yawOffsetDegrees`, `pa_pixelCopyRatio`.

**INFERIDO (alta)** — `dir.y = sin(pitch)` confirma **Y-up** e a convenção de equirretangular com pitch em ±90°
(colatitude); o yaw offset existe para alinhar o norte do projeto. `pa_resolution` é a **largura** (o cross é
montado para bater `4×2` faces) — **DESCONHECIDO** se é largura final ou por face (F0.2 já marca isso, `:479`).

### 5.6 Navegação (o "Spectator")

**CONFIRMADO** — o modelo de navegação é um avatar com altura, diâmetro, massa e offset de olho:

| CVar | Descrição | `strings` |
|---|---|---|
| `sp_fly` | "Enable Flymode" | 253943–253944 |
| `sp_height` | "The height of the spectator in walk mode" | 253947–253948 |
| `sp_stepHeight` | "Height the spectator can step up (for walking stairs etc.)" | 253949–253950 |
| `sp_diameter` | "The diameter of the spectator in walk mode" | 254001–254002 |
| `sp_mass` | "The mass of the spectator." | 253999–254000 |
| `sp_eyeOffset` | "The offset from the top of the spectator to the 'eyes'." | 254005–254006 |
| `sp_movementSmoothingMode` | "0 = no smoothing, 1 = exponential (desktop PC), 2 = kinetic (mobile)" | 254003–254004 |
| `sp_flySmoothing` / `sp_mouseSmoothing` / `sp_touchSmoothing` | fatores de suavização | 253991–253998 |
| `sp_maxNavigationFrameTime` | "Maximum frame time … credited to camera navigation" | 253995–253996 |
| `sp_lockedRotationAxes` / `sp_lockedTranslationAxes` | trava eixos | 253979–253982 |
| `sp_viewSync` | "Whether CAD view sync is enabled" | 254037–254038 |
| `sp_disableLookaround` / `sp_disableTeleport` | desabilita | 254031–254034 |
| `sp_ortho*` | velocidade de rotação/zoom em ortho | 254023–254036 |

**INFERIDO (alta)** — "walk mode" tem colisão/capsule (massa, diâmetro, step height) e a câmera é posicionada em
`topo − eyeOffset`; "fly mode" ignora gravidade. **O Hestia v1 não tem isso** (`ARQUITETURA-RUST.md:55`,
`CONTRATO-CENA.md:385`: "sem órbita automática, sem colisão na v1") — é matéria de UI/host, não do contrato.

---

## 6. Mapa Enscape → Hestia (v1/v2)

| Capacidade do Enscape | Evidência | Hestia v1 | Hestia v2/F5 |
|---|---|---|---|
| Pose por `Position + Orientation(quat)`, f64 | §1.2 | `position/target/up` (f32 no transporte, f64 na matemática de cena — `ARQUITETURA-RUST.md:444`) | aceitar quaternion como alternativa ao target |
| `FovAngle` + `FovOrientation` | §3.1 | **só `fovY`** (`CONTRATO-CENA.md:369`) → **adicionar `fovAxis`** | presets com eixo horizontal |
| `AspectRatio` na câmera | §3.3 | implícito na resolução do alvo | **`aspect` explícito no job de captura** |
| `near/far` (far por CVar) | §3.4 | `near=0.1`, `far=1000` | `far` por job + aviso de precisão |
| Perspectiva | §2.2 | **sim** | — |
| Ortográfica (`OrthoWindow`) | §2.3 | `orthoHeight` ignorado (v2) | `orthoHeight` em metros + permutação de LOD |
| Two-point | §2.4 | — | `lensShift` + `projection: "two_point"` |
| Estéreo SBS (half/full width), IPD | §2.5 | — | F5 (captura/frame estéreo) |
| VR/OpenXR | §5.4 | — | fora do escopo (aplicação, não backend) |
| Panorama equirretangular | §5.5 | job `render.panorama.request{width, stereo}` (F0.2) | HDR/EXR + costura em camadas |
| Presets de vista | §5.2 | presets **no host** (projeto) | lote de captura por preset |
| Transição de câmera | §5.1 | **host** interpola e envia poses | curva/easing no host |
| Animação (VideoPath) | §5.3 | `render.video.request{path}` (F0.2) | keyframes com foco/hora |
| Jitter de TAA na câmera | §4.4 | interno do backend (Halton) — nunca no protocolo | — |
| Espectador/colisão | §5.6 | não (host decide) | opcional, no host |
| Exposição | §3.2/§9 | `settings.exposure` (pós) | — |

**Regra de fronteira (proposta):** o protocolo transporta **pose + projeção declarativa** (`fovY`/`orthoHeight`/
`lensShift`/`aspect`/`near`/`far`), **nunca matrizes, quaternions de câmera ou nomes de CVar**. Matrizes e afins são
derivadas no backend, com hash canônico para determinismo (`CONTRATO-CENA.md:651`).

---

## 7. Proposta original Rust/WGSL

### 7.1 Tipos (crate `render-core`)

```rust
// render-core/src/camera.rs  — proposta original, não derivada de código do Enscape

/// Pose expressa em unidades do mundo Hestia (metros), Z-up, mão direita.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub position: [f64; 3],
    /// Base ortonormal (right, up, back) — "back" é -forward (frente = -Z da view).
    pub basis: [[f64; 3]; 3],
}

/// Eixo em que `angle` é medido. O outro eixo sai do aspect.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FovAxis { Horizontal, Vertical }

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Projection {
    /// `angle` no eixo `axis`; `lens_shift` em fração da meia-extensão (two-point em v2).
    Perspective { angle: f32, axis: FovAxis, lens_shift: [f32; 2] },
    /// `height_m` é a altura da janela ortográfica; largura = height * aspect.
    Orthographic { height_m: f32 },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Clip { pub near: f32, pub far: f32 }

/// Câmera declarativa — o que o protocolo transporta.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Camera {
    pub pose: Pose,
    pub projection: Projection,
    pub aspect: f32,          // largura/altura do alvo efetivo
    pub clip: Clip,
}
```

Regras de validação (erro de protocolo, não clamp silencioso):

- `aspect > 0`, `clip.near > 0`, `clip.near < clip.far`, `far <= 1e6`.
- `Perspective.angle ∈ (1°, 170°)`; `|lens_shift| <= 1` (senão o frustum degenera).
- `Orthographic.height_m > 0`.
- `pose.basis` ortonormal (tolerância 1e-6) e `det = +1`.
- `Orthographic` e `lens_shift≠0` são exclusivos.

### 7.2 Derivados por frame (`CameraFrame`)

```rust
// render-core/src/camera_frame.rs
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct CameraUbo {
    pub view:            [[f32; 4]; 4], // world -> view
    pub inv_view:        [[f32; 4]; 4], // view  -> world
    pub proj:            [[f32; 4]; 4], // jitterada (usada no shading)
    pub proj_unjittered: [[f32; 4]; 4], // raios, picking, reprojeção
    pub view_proj:       [[f32; 4]; 4],
    pub prev_view_proj:  [[f32; 4]; 4], // matriz de movimento: view_atual -> clip_anterior
    pub ray:             [f32; 4],      // afim uv -> view (ver fórmula abaixo)
    pub depth:           [f32; 4],      // (a, b, near, far)
    pub viewport:        [f32; 4],      // (w, h, 1/w, 1/h)
    pub jitter_px:       [f32; 2],      // offset subpixel do frame, em pixels
    pub projection_type: u32,           // 0 = perspective, 1 = orthographic
    pub _pad:            u32,
    pub planes:          [[f32; 4]; 6], // frustum em mundo, normais para dentro
}
```

`ray` é a peça central (substitui `inverse(proj)` para raios). Para evitar ambiguidade de handedness, ele é
definido **a partir dos elementos diagonais da própria projeção** (`P00`, `P11`), não de `tan`:

```
// perspectiva (z_view < 0, w = -z_view):
ray = (-2/P00, -2/P11,  (1 - shift.x)/P00,  (1 - shift.y)/P11)
//   ⇒ xy = (ray.xy*uv + ray.zw) * z_view ; com P00 = 1/tanX, P11 = 1/tanY
//   ⇒ x_view = |z_view| * (ndc.x + shift.x) * tanX

// ortográfica (w = 1, xy sem multiplicar por z):
ray = ( 2/P00,  2/P11, (-1 + shift.x)/P00, (-1 + shift.y)/P11)
//   ⇒ com P00 = 2/width, P11 = 2/height  ⇒  x_view = (ndc.x + shift.x) * width/2
```

`shift = 0` no modo normal; `shift.y ≠ 0` é o two-point (lens shift vertical).

Profundidade (reverse-Z, [0,1], como o Enscape — §4.3):

```
perspectiva:  a = -near*far/(far-near),   b = -near/(far-near)
ortográfica:  a =  far-near,             b = -far
```

### 7.3 WGSL

```wgsl
// shaders/camera.wgsl — proposta original

struct Camera {
    view: mat4x4<f32>,
    inv_view: mat4x4<f32>,
    proj: mat4x4<f32>,
    proj_unjittered: mat4x4<f32>,
    view_proj: mat4x4<f32>,
    prev_view_proj: mat4x4<f32>,
    ray: vec4<f32>,        // (sx, sy, ox, oy)
    depth: vec4<f32>,      // (a, b, near, far)
    viewport: vec4<f32>,   // (w, h, 1/w, 1/h)
    jitter_px: vec2<f32>,
    projection_type: u32,
    _pad: u32,
    planes: array<vec4<f32>, 6>,
};
@group(0) @binding(0) var<uniform> cam: Camera;

// z de view (negativo na frente) a partir do depth buffer (reverse-Z)
fn view_z(d: f32) -> f32 {
    if (cam.projection_type == 1u) { return cam.depth.x * d + cam.depth.y; }
    return cam.depth.x / (d - cam.depth.y);
}

// posição no espaço de visão (x,y em metros) a partir de uv [0,1] e depth
fn view_pos(uv: vec2<f32>, d: f32) -> vec3<f32> {
    let z = view_z(d);
    var xy = cam.ray.xy * uv + cam.ray.zw;
    if (cam.projection_type == 0u) { xy = xy * z; }
    return vec3<f32>(xy, z);
}

fn world_pos(uv: vec2<f32>, d: f32) -> vec3<f32> {
    return (cam.inv_view * vec4<f32>(view_pos(uv, d), 1.0)).xyz;
}

// direção do raio de câmera (unitária, em mundo) — substitui inverse(view_proj)
fn world_ray(uv: vec2<f32>) -> vec3<f32> {
    var v: vec3<f32>;
    if (cam.projection_type == 1u) {
        v = vec3<f32>(0.0, 0.0, -1.0);            // ortho: direção constante
    } else {
        let p = view_pos(uv, 0.0);                // plano distante (depth = 0)
        v = normalize(vec3<f32>(p.xy, p.z));      // frente = -Z
    }
    return normalize((cam.inv_view * vec4<f32>(v, 0.0)).xyz);
}
```

Notas de implementação:

- **Reverse-Z**: `wgpu` já usa clip `z ∈ [0,1]`. Basta montar `P` com a linha de profundidade
  `P22 = n/(f−n)`, `P23 = n·f/(f−n)` e `P32 = −1` (w = −z_view), que resulta em `d=1` no near e `d=0` no far —
  o `depth_compare: Less` continua correto porque o valor **já nasce invertido**. Se o backend preferir depth
  normal (`0` = near), troca-se só `(a,b)` e `P`; **o contrato não depende da escolha** (§8, L6).
- **Jitter**: `jitter_px = halton2(frame_idx) − 0.5` em pixels; `proj = jitter(proj_unjittered, jitter_px/viewport.xy)`.
  Só `proj` e `ray` acompanham o jitter; `proj_unjittered` alimenta picking, reprojeção, motion vectors e DOF
  (o Enscape separa exatamente esses dois mundos — §4.4).
- **Two-point**: `shift.y = -tan(pitch)/tanY` e a base é re-ortonormalizada com `up = +Z` do mundo (Hestia),
  garantindo verticais paralelas; `shift.x` fica 0 no v1 do recurso.
- **Ortográfico**: `orthoHeight` em metros; **não** usar `fovY`. LOD/culling precisam de um caminho sem divisão por
  distância (como `FrustumCulling.glsl:921–926`), implementado como especialização de pipeline ou `if` uniforme.
- **Y-up → Z-up** acontece **antes** do backend (no importador): `(x, y, z)_enscape → (x, −z, y)_hestia`
  (rotação −90° em X). Nenhum shader deve conhecer Y-up.
- **Sem matriz no protocolo**: `CameraUbo` é derivado de `Camera` e nunca serializado.

### 7.4 Determinismo e captura

- `frame_idx` e `seed` são explícitos (`r_fixFrameSampleIndex`, `strings:253039–253040`: "sets the frame index and
  seed to the specific value. This disables stochastic processes"). O Hestia deve expor o mesmo em
  `RenderSettings { frame_index, seed }` para still reproduzível.
- A captura **pina** a câmera (`CONTRATO-CENA.md:565,574`) e ignora `camera.update` — no Enscape é o oposto de
  risco (a câmera é lida do estado vivo; `SPEC-CENA-E-CAPTURA.md:178–179`).
- Estéreo **não** deve vazar para captura por default (lição de `r_stereoModeNoCapture`).

### 7.5 Testes (golden, sem GPU)

1. `ray` ⇔ `inverse(proj_unjittered)`: para 100 uv/depth aleatórios, `unproject(P⁻¹·ndc) ≈ view_pos` (erro < 1e-5).
2. `view_z(d=1) ≈ -near`, `view_z(d=0) ≈ -far` nas duas projeções.
3. Two-point: verticais do mundo (arestas verticais) projetadas devem ficar **paralelas** em NDC (Δx < 1e-4) — o
   teste que prova a feature.
4. Ortográfico: tamanho projetado de uma esfera independe da distância (usar o mesmo critério do LOD).
5. Jitter: média de 16 frames com `proj` jitterada = `proj_unjittered` (erro < 1e-6) e reprojeção usa a versão não
   jitterada.
6. Ida-e-volta de conversão Y-up/Z-up para 6 poses canônicas.

---

## 8. Confiança e lacunas

| ID | Lacuna | Impacto | Como fechar |
|---|---|---|---|
| **L1** | Layout de `CameraParamsAPI` (≈0x58 bytes) e valor default de FOV/near | baixo (Hestia define o seu) | decompilar getters de `EnscapeAPI_GetCameraParameters` (fora do escopo: sem Ghidra aqui) |
| **L2** | Qual das 3 matrizes de projeção é a jitterada; idem as 2 afins | médio (não copiamos o layout) | capturar frame com TAA on/off e comparar; ou dump do UBO em runtime |
| **L3** | Fórmula exata do two-point (shift, clamp, correção de near) | médio (v2) | teste visual: retas verticais em NDC com `r_twoPointProj` 0/1 |
| **L4** | Duração/easing/flags de `CameraTransitionTo` | baixo (host interpola) | observar `CameraTransitionFlags` no host gerenciado |
| **L5** | Ortográfica: largura derivada do aspect? política de zoom? | baixo | `sp_ortho*` + `r_orthoWindow` em runtime |
| **L6** | Reverse-Z ativo no backend D3D11 (vs GL/Metal) | baixo | `r_...` de debug de depth ou `RenderDoc` |
| **L7** | `pa_resolution` = largura final ou por face; bit depth do panorama | baixo (F0.2 já sinaliza) | executar `pa_start` e ler o header |
| **L8** | IPD default e se `r_stereoDist` é aplicado simétrico | baixo (F5) | runtime |
| **L9** | Se `FovAngle` é guardado sempre em radianos e se o clamp é por eixo | baixo | JSON de vista exportado |
| **L10** | Unidade de cena do Enscape (agnóstica) vs metro do Hestia | **alto** | já resolvido: contrato fixa metros (`CONTRATO-CENA.md:372`) e o importador converte |

Nada nesta spec é "achismo": as afirmações sem `arquivo:linha` estão marcadas **INFERIDO** ou **DESCONHECIDO**.

---

## 9. O que NÃO copiar

1. **O layout do `CameraDataStruct`.** 864 bytes com 9 matrizes, planos duplicados e três projeções é dívida
   histórica (multi-backend + passes legados). O Hestia precisa de ~8 campos (§7.2).
2. **Três matrizes de projeção / duas afins sem contrato.** Nós declaramos o par (jitterada, não-jitterada) e pronto.
3. **`inverse(projection)` implícito / FOV escondido na matriz.** Expor `tan_half`, `shift` e `(a,b)` dá debug,
   picking e DOF grátis — e é o que o próprio Enscape faz no shader, só que sem nome.
4. **Y-up.** Não propagar a convenção do Enscape: converter na importação e manter Z-up em todo o Hestia.
5. **Reverse-Z como obrigação do contrato.** É detalhe de backend; o contrato fala `near/far`, o backend escolhe a
   codificação (recomendado reverse-Z).
6. **`r_camera` / comando de console como API de câmera.** O Hestia tem `camera.update` tipado; nada de string.
7. **`CameraTransitionFlags`/`CameraTransitionResult` no protocolo.** Transição é do host; o backend só recebe poses.
8. **Estéreo acoplado ao estado global do app** (`r_stereoMode` global + desligar em captura por default). No Hestia
   estéreo é **campo do job**, explícito.
9. **`ProjectionModes` com valor "Hemispherical"** ou qualquer enum que misture projeção com forma de luz.
10. **DOF/exposição como parâmetro de câmera.** No Enscape estão em pós (e é o certo); no Hestia ficam em
    `settings`, com `camera` só fornecendo o que é intrinsecamente dela (o ponto focal é do job/DOF, não da câmera).
11. **`VirtualCameraRenderer`, light view e fisheye de HMD** — específicos de VR/estúdio de luz, sem lugar na v1.
12. **Qualquer shader, LUT, ícone (`Enscape/Standard/SpaceMouse/*.png`) ou nome de CVar** do produto.

---

## Apêndice A — evidências reproduzíveis

```bash
# 1) UBO da câmera (88 shaders) — estrutura e uso
grep -n -A40 "struct CameraDataStruct" /tmp/opencode/f09/all/AlphaClearCoat.glsl
grep -rn "CameraData\.EX_5343232886444618401" /tmp/opencode/f09/all/*.glsl   # View
grep -rn "CameraData\.EX_760193383803839676" /tmp/opencode/f09/all/*.glsl   # InvView

# 2) Convenções
grep -n "DEPTHBUFFER_FAR_PLANE\|PROJECTION_TYPE_" /tmp/opencode/f09/all/AlphaClearCoat.glsl
grep -n "sin(EX_6028620492700434865)" /tmp/opencode/f09/all/PanoramaStitch.glsl   # Y-up
grep -n "vec3(0.0, 1.0, 0.0)" /tmp/opencode/f09/all/GrassPosition.glsl            # up

# 3) CVars de câmera/lente
grep -n -x "r_fov\|r_fovType\|r_projectionType\|r_twoPointProj\|r_farClippingDistance\|r_orthoWindow" \
  /tmp/opencode/enscape/renderer.strings.txt
grep -n "0=Off, 1=Side by Side\|distance between the eyes" /tmp/opencode/enscape/renderer.strings.txt
grep -n "^sp_" /tmp/opencode/enscape/renderer.strings.txt

# 4) Camada gerenciada (modelo de dados e transições)
grep -n "CameraDataPropsInit\|<FovAngle>\|<Orientation>\|<OrthoWindow>\|<IsTwoPointPerspective>" \
  /tmp/opencode/f09/settings-ascii.txt
grep -n "DVec3Converter\|DQuatConverter\|CameraTransitionFlags\|CameraTransitionResult" \
  /tmp/opencode/f09/settings-ascii.txt

# 5) Estéreo / VR / panorama
grep -n "DUAL_RENDERING" /tmp/opencode/f09/all/Stereo.glsl
sed -n '1,40p' /tmp/opencode/f09/all/VirtualReality.glsl
grep -n "PANORAMA_STITCH_\|cubeFromDir" /tmp/opencode/f09/all/PanoramaStitch.glsl
```

**Artefatos irmãos:** `SPEC-CENA-E-CAPTURA.md` (§1.5 câmera/vistas, §3 panorama, §4 vídeo),
`SPEC-POST-AA-LENTE.md` (§3 DOF, §4 TAA/jitter, §9 exposição), `CONTRATO-CENA.md` §3.7 (`SceneCamera`),
`ARQUITETURA-RUST.md` §4 (câmera no host, `f32` na GPU).
