# Matriz de casos de textura e cor — o que o render tem de mostrar (Onda D)

Documento de 2026-11-23, **só de papel**: nada aqui altera código, testes ou `crates/`. Objetivo: uma linha por caso
visível que o render precisa reproduzir, com o que esperar na tela e como aprovar. O roteiro que executa e mede cada
linha está em `VALIDACAO-GPU.md` (mesmos ids na §5 daquele arquivo).

**Estado de todas as linhas: `pendente-gpu`.** Nenhuma foi conferida em tela ainda. A coluna "prova em CPU" indica o
teste que já fecha a parte estrutural; quando não existe teste daquele caso, está escrito **FALTA** com o que falta.

Convenções usadas nas linhas (ratificadas em `REGRAS-RENDER.md` e `CONTRATO-CENA.md`):

- cor de texto = `#rrggbb` sRGB; o render decodifica com a EOTF exata, multiplica o tint em linear e reencoda uma vez;
- UV de malha: origem no **canto superior esquerdo** do PNG, `v` para baixo (`UV-CONVENCAO.md`);
- mapa normal: o shader é **OpenGL** (`+Y = +v`); o catálogo entrega `NormalDX.jpg` e o sidecar inverte o verde por
  `normalConvention: 'dx'` (`C1`), de modo que o relevo tem de bater com o 3D e com o arquivo;
- rugosidade = `1 − gloss` com piso; o canal lido é o **G** do mapa; metal é escalar (slot de metal é v2);
- alfa do PNG/opacidade **não transparenta** no render (E9 pendente): vidro sai opaco. Isso é limitação declarada, não
  reprovação — mas tem de estar escrito no relato;
- "ΔE" = ΔE2000 do `render-compare`; "± n/255" = diferença por canal em sRGB.

## Contagem

| Grupo | Casos |
|---|---:|
| A — superfícies e aberturas do projeto com textura de catálogo | 13 |
| B — blocos importados por formato | 7 |
| C — biblioteca: uma família por categoria + procedurais | 9 |
| D — vidro tingido | 4 |
| E — piso do projeto × chão do mundo | 6 |
| F — instância espelhada e girada | 3 |
| G — asset legado × asset novo | 3 |
| H — rugosidade e metal explícitos | 2 |
| I — textura inválida/ausente | 7 |
| **Total** | **54** |

## A — Superfícies e aberturas do projeto com textura de catálogo

Caminho comum: ferramenta da superfície ▸ desenhar ▸ selecionar ▸ **Propriedades ▸ Editar tipo ▸ camada(s) ▸ botão do material da camada** (na parede, a lista de camadas fica na aba **Estrutura**) ▸ **+**
(novo material) ▸ **Texturas online…** ▸ escolher ▸ **Aplicar ao material selecionado** ▸ fechar as texturas ▸ **Usar**. A textura do catálogo traz cor +
normal + rugosidade no mesmo material; o mapeamento é **planar em metros** (`escalaMetros`, rotação, deslocamento,
repetir). O diálogo de texturas grava **`escalaMetros: 1`, `rotacao: 0`, `deslocamento: [0,0]`, `repetir: true`**
(`apps/web/src/ui/dialogs/materials/texturasLogic.ts`) e **não** oferece esses campos na UI: os casos abaixo usam
esses valores, e levar escala/rotação/repetição para a tela é a lacuna `F14`. Nos seletores que só **listam**
materiais existentes (terreno e escada), crie o material com textura uma vez num tipo de parede e escolha-o ali.
As linhas A-12 e A-13 cobrem as aberturas, que entram pelo mesmo caminho de material por grupo (`W9-COBERTURA.md`).

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| A-01 | Parede, cor de catálogo | Parede ▸ retângulo 4×3 m ▸ Editar tipo ▸ Estrutura ▸ material da camada ▸ `mat_tijolo` ▸ Texturas online… ▸ Bricks003 ▸ Aplicar ▸ fechar ▸ **Usar** (mapeamento padrão: escala 1 m, repetir ligado) | `apps/web/src/plugins/sceneCoberturaAberturas.test.ts` ("textura do catálogo chega no material do grupo…"); `apps/web/src/plugins/sceneTexturas.test.ts` (`colorSpace: 'srgb'`, URI); **FALTA** teste específico de parede (o mecanismo é o mesmo de batente/caixilho/escada) | Parede inteira com o desenho do Bricks003, fiadas horizontais, repetindo a cada 1 m (escala padrão); sem faixa lisa, sem espelho; tint `#ffffff` não altera a cor | Roteiro `C01–C08` + `V03`/`V15`. Cobertura = 100 % da face; distância entre repetições 1 m ±2 %; 3 amostras (baixo-esquerda, centro, alto-direita) iguais às do 3D; nenhum pixel `#ffffff` chapado vindo do material | pendente-gpu |
| A-02 | Parede, mapa normal (DX→GL) | Mesmo material de A-01 (Bricks003 já traz `NormalDX.jpg`); sol a 20° acima do horizonte vindo de −Y; câmera frontal | `crates/render/render-raster/src/texture_cpu.rs::dx_inverte_so_o_verde`, `::dx_em_textura_2x2_inverte_cada_verde_e_preserva_r_b_a`, `::dx_antes_dos_mips_gera_o_mesmo_mip_que_gl_e_renormaliza`; `crates/render/render-service/src/textures.rs::mudar_so_a_convencao_relê_o_arquivo`; `crates/render/render-core/tests/validate.rs::normal_convention_dx_fora_do_slot_normal_avisa_sem_recusar`; `apps/web/src/plugins/sceneTexturas.test.ts` (emite `normalConvention: 'dx'`); GPU: `materials.rs::normal_dx_convertido_bate_com_o_gl_e_o_cru_inverte_o_relevo` (V34) | Cada tijolo parece **saliente**: aresta superior iluminada e inferior sombreada com a luz vindo de cima; o sombreado **não** é o inverso (que seria DX cru num shader GL) | Roteiro `A-02` (sol rasante) + `V17`. Sentido do relevo igual ao 3D e ao arquivo no topo e na base de 3 tijolos; normais finitas; nenhum "relevo invertido" na revisão de imagem | pendente-gpu |
| A-03 | Parede, rugosidade | Mesmo material de A-01 com **Rugosidade = 0** no fator (gloss 1) para o mapa mandar; manter o `Roughness` do catálogo | `apps/web/src/plugins/sceneTexturas.test.ts` (slot `roughness` com `colorSpace: 'linear'`); `texture_cpu.rs::mip_linear_usa_media_simples` (mips de dado linear); GPU: `materials.rs::roughness_slot_g_controla_o_realce_e_rb_nao_influencia` (V33: só o canal G é lido) | Brilho especular varia entre argamassa e tijolo (não uniforme); a variação acompanha o mapa e não o R/B | Roteiro `A-03` + `V24`/`V25`. ΔE > 1 em ≥ 5 % da parede contra a mesma parede **sem** o slot de rugosidade (gloss fixo 1); nenhum brilho azulado/avermelhado introduzido | pendente-gpu |
| A-04 | Piso, cor + normal | Piso ▸ contorno 5×5 m no nível 0 ▸ Editar tipo ▸ camada ▸ botão do material ▸ madeira do catálogo (escala padrão 1 m) | `apps/web/src/plugins/sceneExport.projeto.test.ts` ("todos os elementos do projeto saem com um grupo por material (paredes, porta, janela, piso)"); **FALTA** teste do piso com textura de catálogo | Tábuas alinhadas ao eixo do mundo (não à tela), repetição de 1 m, juntas com relevo e luz de cima | Roteiro `A-04` + `V26`. Repetição 1 m ±2 %; sem costura visível; orientação igual ao 3D; chão não vaza | pendente-gpu |
| A-05 | Laje, cor + normal | Laje ▸ contorno 5×5 m ▸ espessura 0,2 m ▸ Editar tipo ▸ camada ▸ botão do material ▸ cerâmica do catálogo (escala padrão 1 m) | **FALTA** teste de laje com textura; o grupo por material é o mesmo caminho de `sceneExport.projeto.test.ts` | Topo texturizado, repetição 1 m; face lateral com o material de corte (ou cor do material), sem a textura esticada pela espessura | Roteiro `A-05` + `V29`. Topo e borda com materiais distintos; nenhuma faixa esticada > 1 texel na aresta; máscara do chão esconde o plano onde a laje é coplanar | pendente-gpu |
| A-06 | Escada, cor + normal | Escada por croqui ▸ 10 degraus ▸ Editar tipo ▸ Material (estrutura) `#8a8f94`; Acabamento do piso do degrau = material com textura de catálogo (criado antes num tipo de parede; escala padrão 1 m); espelho do degrau `#c0c0c0` | `apps/web/src/plugins/sceneCoberturaAberturas.test.ts` ("escada: estrutura…, piso… e espelho…, com geometria real e grupo por material"; "textura do catálogo chega no material do grupo (… e escada)") | Cada piso de degrau texturizado no plano horizontal; espelho liso `#c0c0c0`; textura não sangra de um grupo para o outro | Roteiro `A-06`. 10 degraus com textura e 10 espelhos lisos; ΔE ≤ 12 no espelho contra `#c0c0c0`; nada esticado no espelho | pendente-gpu |
| A-07 | Telhado, cor | Telhado ▸ contorno 6×8 m ▸ 2 águas ▸ Editar tipo ▸ camada ▸ botão do material ▸ telha do catálogo (escala padrão 1 m) | **FALTA** teste de telhado com textura (mesmo mecanismo de grupo/material) | Textura acompanha a inclinação das águas; fiadas paralelas ao beiral; sem esticar na cumeeira | Roteiro `A-07`. Fiadas paralelas ao beiral ±2°; sem costura na cumeeira; projeção não é "de tela" (não muda ao orbitar) | pendente-gpu |
| A-08 | Terreno, cor + normal | Topografia ▸ 4 pontos formando 20×20 m com 1 m de desnível ▸ Propriedades ▸ Material = grama com textura de catálogo (criada antes num tipo de parede; escala padrão 1 m); Render ▸ Terreno e contexto ▸ Terreno = **Projeto** | **FALTA** teste do terreno com textura de catálogo; o modo do chão está em `crates/render/render-service/src/ground.rs` e `render-core` | Terreno texturizado acompanhando a rampa, repetição 1 m; nenhum plano neutro por cima | Roteiro `A-08` + `V28`. Nenhum pixel `#9d9c96` (chão) sobre o terreno; textura sem esticar na rampa; em modo Projeto o quadro é idêntico a "Nenhum" | pendente-gpu |
| A-09 | Textura com `repeat = false` (`uvSource = world`) | Parede 4×3 m com material do catálogo; **não há controle de “Repetir” na UI**: copie o `.hestia.json`, troque `"repetir": true` por `false` no material (fora do app) e reabra | GPU (a correção do shader só se prova na GPU): `materials.rs::w9_repeat_falso_nao_grampeia_a_uv_da_malha` (V31, malha) e `materials.rs::w9_repeat_falso_grampeia_a_uv_do_mundo` (V32, planar: só o planar grampeia); ver `W9-RUST.md` §"Pendente de GPU" | A textura aparece **uma vez** em 1×1 m a partir da origem do mapeamento; o resto da parede repete a cor do texel da borda (grampeada), sem padrão e sem espelho | `F01` (V31, V32) + `F14` + roteiro `A-09`. Nenhum padrão além do primeiro metro; borda esticada, não repetida; sem inversão de V | pendente-gpu |
| A-10 | Tint × textura | Parede com material de catálogo e **Cor do sombreamento** `#808080` | `apps/web/src/plugins/texturasSlots.lacunas.test.ts` (cor do material com textura); irmão de GPU `crates/render/render-raster/tests/materials.rs::w9_cor_do_material_multiplica_a_textura_embutida` | A textura escurece para ~metade: onde a textura é branca o albedo é `#808080`; 3D e render iguais | `V21` + roteiro `A-10`. Pixel de textura branca = `#808080` ±2; nenhum caminho entrega a textura em cor cheia | pendente-gpu |
| A-11 | Pintar face (duas cores na mesma parede) | Parede com material `#808080` ▸ faixa ▸ **Pintar face (3D)** ▸ face externa `#ff0000`; orbitar para dentro e pintar a face interna `#0000ff` | `packages/model/src/facePaint.test.ts`; `packages/render/src/model3d/facePaintSolids.test.ts`; `apps/web/src/plugins/sceneExport.projeto.test.ts` (um grupo por material) | Face externa `#ff0000` e interna `#0000ff`; nenhuma face herda a cor da outra; o cinza base não aparece nas duas faces pintadas | Roteiro `A-11` + `F13` (V38). Face externa `#ff0000` e interna `#0000ff` (±2, plana e iluminada); a face oposta não muda; as duas cores em `SceneContent.materials` | pendente-gpu |
| A-12 | Porta: folha, batente com textura e ferragens | Porta ▸ inserir na parede ▸ Editar tipo ▸ camada/peça: folha `#a0522d`, batente `#6b4a2f` com material de catálogo (criado antes), maçaneta `#7b8189` | `apps/web/src/plugins/sceneCoberturaAberturas.test.ts` ("porta: folha (#a0522d), batente (#6b4a2f, com textura) e maçaneta (#7b8189) em grupos distintos, com geometria real") | Batente texturizado e folha/ferragens lisas nas suas cores; 3 grupos; a textura não passa para a folha | Roteiro `A-12` + `V03` (mecanismo de grupos). Falha se a folha sair texturizada, se o batente sair liso ou se houver menos de 3 grupos; **FALTA** teste de GPU da abertura | pendente-gpu |
| A-13 | Janela: caixilho com textura e folha | Janela ▸ inserir na parede ▸ Editar tipo ▸ caixilho `#d4d4d4` com material de catálogo (criado antes), folha `#9aa7b0`; vidro em D-04 | `sceneCoberturaAberturas.test.ts` ("janela: caixilho (#d4d4d4), folha (#9aa7b0) e vidro (#88ccdd) com opacidade 0,3 em grupos próprios") | Caixilho com a textura plana, folha lisa `#9aa7b0`, vidro em D-04; 4 grupos no contrato (caixilho, folha, trilhos, vidro), sem textura vazando | Roteiro `A-13` + `V03`. Caixilho texturizado, folha lisa; sem grupo ausente; **FALTA** teste de GPU da abertura | pendente-gpu |

## B — Blocos importados por formato (PNG 2×2 assimétrico)

O PNG de prova é **2×2 assimétrico** (`apps/web/src/plugins/uvBlocosFixture.ts`): linha 0 = **`#ff0000` `#00ff00`**,
linha 1 = **`#0000ff` `#ffffff`**. Um PNG simétrico esconderia o espelho vertical. O quad de prova tem 1×1 m e UV
`0..1` do arquivo; exporte o mesmo quad em cada formato com a mesma imagem. Caminho no app: **Biblioteca** (faixa) ▸ **Importar móvel** ▸ arquivo ▸ nomear ▸ soltar na planta ▸ **Propriedades** ▸ Rotação 0 ▸ face da frente paralela à tela.

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| B-01 | glTF | Importar `quad.gltf` + `xadrez-2x2.png` (PNG em `data:` ou vizinho) ▸ soltar | `apps/web/src/plugins/sceneUvBlocos.test.ts` ("gltf: TEXCOORD_0 já é topo-esquerda"); `apps/web/src/plugins/sceneCoberturaBlocos.test.ts` ("gltf…") | Topo-esquerda `#ff0000`, topo-direita `#00ff00`, base-esquerda `#0000ff`, base-direita `#ffffff` | Roteiro `B-01` + `V19` (mecanismo). As 4 amostras ±2/255; nenhuma troca de linha (vermelho↔azul indica V invertido); proporção 1×1 | pendente-gpu |
| B-02 | GLB | Importar `quad.glb` (PNG em `bufferView`) ▸ soltar | `sceneUvBlocos.test.ts` ("glb: TEXCOORD_0 no BIN…"); `sceneCoberturaBlocos.test.ts` ("glb…") | Idêntico a B-01 nas 4 casas | Roteiro `B-02`; 4 amostras ±2/255; sem espelho | pendente-gpu |
| B-03 | OBJ | Importar `quad.obj` + `quad.mtl` + `map_Kd xadrez-2x2.png` ▸ soltar | `sceneUvBlocos.test.ts` ("obj: vt com V para cima é normalizado…"); `sceneCoberturaBlocos.test.ts` ("obj…") | Idêntico a B-01 (o leitor normaliza `v' = 1 − v`) | Roteiro `B-03`; 4 amostras ±2/255; se vermelho aparecer na base, o V foi invertido duas vezes | pendente-gpu |
| B-04 | DAE (COLLADA) | Importar `quad.dae` + `<image>` da mesma PNG (vizinha ou embutida) ▸ soltar | `sceneUvBlocos.test.ts` ("dae: TEXCOORD com V para cima…"); `sceneCoberturaBlocos.test.ts` ("dae…") | Idêntico a B-01 | Roteiro `B-04`; 4 amostras ±2/255; sem espelho | pendente-gpu |
| B-05 | FBX | Importar `quad.fbx` (FBX 7.4 binário com a PNG embutida em `Video.Content`, V para cima) ▸ soltar | `packages/io/src/furniture/fbx.test.ts` ("ASCII com PNG 2×2 embutido…", "binário com Content cru…"); V normalizado no leitor pela W9g | Idêntico a B-01 (o leitor aplica `v' = 1 − v`; o 3D/contrato já são topo-esquerda) | Roteiro `B-05`; 4 amostras ±2/255; sem espelho | pendente-gpu |
| B-06 | SKP | Importar um `.skp` que contenha o quad 1×1 m com a PNG 2×2 (autorar no SketchUp e salvar) ▸ soltar | **FALTA** fixture autoral de SKP binário; a convenção é provada só no código (`packages/io/src/furniture/skp.ts` repassa `uvs` do OpenSKP) e em `sceneCoberturaBlocos.test.ts` ("skp…", com `ImportedModel` sintético) | Mesmas 4 casas de B-01. Se o SKP comercial não tiver o quad: usar um asset com a palavra **TOPO** na parte de cima; ela tem de aparecer em cima e não espelhada | Roteiro `B-06`; 4 amostras ±2/255 (quad) **ou** texto "TOPO" legível, em cima, não espelhado (asset comercial); sem esticar | pendente-gpu |
| B-07 | ZIP | Importar `quad.zip` (OBJ+MTL+PNG dentro do pacote) ▸ soltar | `sceneUvBlocos.test.ts` ("zip com OBJ…", "zip com glTF…"); `sceneCoberturaBlocos.test.ts` ("zip…") | Idêntico a B-01 | Roteiro `B-07`; 4 amostras ±2/255; sem espelho | pendente-gpu |

## C — Biblioteca: uma família de cada categoria

Caminho no app: ferramenta **Componente** ▸ escolher a família na barra de opções ▸ clique no piso ▸
**Propriedades**. As cores são as de `MATERIAIS_DE_COMPONENTE` (`packages/render/src/model3d/componentSolids.ts`) e
`ACABAMENTOS_MOVEIS` (`packages/model/src/familia/acabamentos.ts`); a prova de CPU é
`apps/web/src/plugins/sceneBiblioteca.test.ts` (14 testes, com as cores literais).

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| C-01 | Marcenaria: `fam_armario_baixo` (Armário baixo) | Componente ▸ Armário baixo ▸ tipo **Armário 60 (1 porta)** ▸ clique no piso | `sceneBiblioteca.test.ts` ("família/peça ⇒ cor literal no material do grupo (armário baixo…)") | 5 peças com as cores do acabamento: corpo `#c9a176`, fundo `#c2b59f`, porta `#ede7dc`, rodapé `#3c4046`, tampo `#e9e5dc` | Roteiro `C-01`. 5 grupos no contrato; na face iluminada de cada peça ΔE ≤ 12 contra o literal; nenhuma peça com a cor de outra | pendente-gpu |
| C-02 | Mobiliário: `fam_comoda` (Cômoda) | Componente ▸ Cômoda ▸ clique no piso | `sceneBiblioteca.test.ts` (6 grupos, cores literais) | 6 peças: as 5 de C-01 + `comp_aluminio` `#b9bec4` com brilho alto (gloss 0,78) | Roteiro `C-02`. 6 grupos; alumínio com realce especular visível e ΔE ≤ 12; nenhum grupo sem material | pendente-gpu |
| C-03 | Louças: `fam_cuba_inox` (Cuba de inox quadrada) | Componente ▸ Cuba de inox quadrada ▸ clique no piso | `sceneBiblioteca.test.ts` (1 grupo, `comp_aluminio #b9bec4`) | Cuba em `#b9bec4` metálico, com reflexo do sol e faces internas sombreadas | Roteiro `C-03`. 1 grupo; ΔE ≤ 12; metal aparente (realce estreito), não laca | pendente-gpu |
| C-04 | Equipamento: `fam_geladeira` (Geladeira) | Componente ▸ Geladeira ▸ tipo duplex ▸ clique no piso | `sceneBiblioteca.test.ts` (3 grupos: `#f4f4f1`, `#3c4046`, `#b9bec4`) | Corpo branco `#f4f4f1`, frisos/visores grafite `#3c4046`, puxadores alumínio `#b9bec4` | Roteiro `C-04`. 3 grupos; ΔE ≤ 12 por face; branco não sai cinza-azulado | pendente-gpu |
| C-05 | Genérico: `fam_modulo_branco` (Módulo em branco) | Componente ▸ Módulo em branco ▸ tipo **Módulo 600** ▸ clique no piso | `sceneBiblioteca.test.ts` (2 grupos: `comp_corpo`, `comp_fundo`) | 5 chapas com corpo `#c9a176` e fundo `#c2b59f`; sem peça invisível | Roteiro `C-05`. 2 grupos; volume 0,022487328 m³ (CPU) e forma fechada; ΔE ≤ 12 | pendente-gpu |
| C-06 | Iluminação: `fam_luz_spot_embutir` (Spot de embutir) | Componente ▸ Spot de embutir ▸ clique no teto/laje | `sceneBiblioteca.test.ts` (1 grupo, `#b9bec4`) | Spot pequeno em alumínio `#b9bec4`, com realce; geometria anelar fechada | Roteiro `C-06`. 1 grupo; objeto visível no tamanho da família (não some nem vira caixa); ΔE ≤ 12 | pendente-gpu |
| C-07 | Troca de acabamento na instância | Componente ▸ Armário baixo ▸ tipo **Armário 80 (2 portas)** ▸ selecionar ▸ Propriedades ▸ **Corpo** = MDF Nogueira Escura | `sceneBiblioteca.test.ts` ("acabamento escolhido na instância (acabCorpo) troca a cor do grupo, sem duplicar material") | Todas as peças de corpo passam a `#5c3c28`; porta, tampo, fundo e rodapé mantêm as cores de C-01; um só material por id | Roteiro `C-07`. Corpo `#5c3c28` ΔE ≤ 12; demais peças com as cores originais; nenhum material duplicado | pendente-gpu |
| C-08 | Madeira procedural (depois da B3.6) | Armário baixo com acabamento **MDF Carvalho Natural** (`comp_carvalho`) ▸ render | `packages/render/src/model3d/texturasMobiliario.ts` (receita 101: base `#c9a176`, escuro `#a17548`, claro `#deb98e`, seed fixa); **FALTA** prova de CPU do PNG determinístico no armazém (B3.6) e teste GPU | Veios de madeira visíveis e contínuos no sentido da peça, variando entre `#c9a176`, `#a17548` e `#deb98e`; **não** cor chapada; sem costura entre peças | Roteiro `C-08`. Exigir ≥ 3 % dos pixels da face fora de ±2/255 da cor base e dentro da faixa dos três tons; nenhuma costura repetida em grade; **bloqueado até a B3.6** (hoje a cor chapada é o esperado) | pendente-gpu |
| C-09 | Mármore procedural (depois da B3.6) | Armário baixo com tampo `comp_calacatta` (Quartzo Calacatta) ▸ render | `texturasMobiliario.ts` (receita 701: base `#f2efe8`, veio `#8b8378`, ouro `#b89a6a`, seed fixa); **FALTA** prova de CPU do PNG e teste GPU | Tampo claro `#f2efe8` com veios `#8b8378` (e traços `#b89a6a`), sem padrão de grade; veios não se repetem em espelho | Roteiro `C-09`. Veios presentes (≥ 2 % dos pixels com ΔE > 5 do fundo) e dentro dos três tons; sem espelho/costura; **bloqueado até a B3.6** | pendente-gpu |

## D — Vidro tingido

Caminho no app: **Janela** ▸ inserir na parede ▸ selecionar ▸ **Editar tipo** ▸ painel **Caixilho e vidro** ▸ **Tipo de vidro**.
As cores/opacidades são `APARENCIA_VIDRO` (`packages/render/src/model3d/glassAppearance.ts`). **A opacidade não
transparenta no render (E9)**: o vidro sai opaco com a cor certa — registrar como limitação, não como defeito.

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| D-01 | Vidro fumê | Janela 1,2×1,2 m ▸ Editar tipo ▸ **Caixilho e vidro** ▸ Tipo de vidro = **Fumê** | `apps/web/src/plugins/sceneCoberturaAberturas.test.ts` ("janela com vidro fumê usa a variante `mat_vidro_azul#smoke`, com `#5f6368` e opacidade 0,55"); `apps/web/src/plugins/sceneExport.pbr.test.ts` (vidro); GPU: V37 (cor literal e alfa 1,0; vale para D-01 a D-04) | Vidro cinza-escuro `#5f6368`; **opaco** (limitação E9), sem transparência; um só material para duas janelas fumê | Roteiro `D-01`. ΔE ≤ 8 contra `#5f6368` na face do vidro; opaco aceito e anotado; nenhuma janela com a cor do material base | pendente-gpu |
| D-02 | Vidro bronze | Idem D-01 com **Bronze** | `sceneCoberturaAberturas.test.ts` ("…bronze (`#a0724a`, 0,5) e verde…") | Vidro marrom-bronze `#a0724a`; opaco | Roteiro `D-02`. ΔE ≤ 8 contra `#a0724a`; opaco anotado | pendente-gpu |
| D-03 | Vidro verde | Idem D-01 com **Verde** | `sceneCoberturaAberturas.test.ts` (verde `#7fbf9a`, 0,4) | Vidro verde `#7fbf9a`; opaco | Roteiro `D-03`. ΔE ≤ 8 contra `#7fbf9a`; opaco anotado | pendente-gpu |
| D-04 | Vidro incolor (material do projeto) | Janela com tipo **Liso/cristal** e material `mat_vidro_azul` `#88ccdd`, opacidade 0,3 | `sceneCoberturaAberturas.test.ts` ("janela: … vidro (`#88ccdd`) com opacidade 0,3…") | Vidro azul-claro `#88ccdd`; opaco | Roteiro `D-04`. ΔE ≤ 8 contra `#88ccdd`; opaco anotado; sem variante `#…` no id do grupo | pendente-gpu |

## E — Piso do projeto × chão do mundo (máscara por profundidade)

Base: `docs/render/PISO-MASCARA.md`. Piso de prova `#c04030` com topo em z = 0; chão do mundo no modo **Plano
neutro** `#9d9c96`, rugosidade 0,95 (padrões de `settings.default.json`). Os casos abaixo são medidos pelos testes de
GPU com câmeras numéricas; a captura no app serve de confirmação visual e de evidência.

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| E-01 | Piso perto (6 m), TAA desligado e ligado | Piso 40×40 m `#c04030` em z = 0 ▸ Render ▸ Terreno = **Plano neutro** ▸ câmera ~6 m do centro, ~30° acima | `crates/render/render-service/src/ground.rs` (plano, `gloss = 1 − roughness`); `crates/render/render-service/tests/piso_sobre_chao.rs` (GPU) | Piso avermelhado liso, sem mancha nem cintilação do chão; 3 quadros com jitter idênticos | `V26`. Pixel central = referência sem chão ±2/255 (nos 3 canais); janela 9×9 ≤ 2/255; TAA off e on. O teste usa `Project` sem terreno (cai no plano de fallback); a captura usa Plano neutro `#9d9c96` — o que se mede é o pixel do piso | pendente-gpu |
| E-02 | Piso longe (280 m, 700 m, 1,6 km) com `far` grande | Mesmo piso de 800 m ▸ câmeras de cima a ~280/700/1600 m; `far` 3000/5000 | `piso_sobre_chao.rs::piso_na_cota_do_chao_com_camera_distante_e_far_grande` (GPU) | Nenhum zigue-zague/faixa do chão sobre o piso mesmo com a precisão de profundidade baixa | `V27`. Janela central ≤ 2/255 da referência sem chão, 4 jitters, TAA off e on, 3 distâncias | pendente-gpu |
| E-03 | Câmera rasante | Piso 40×40 ▸ duas poses rasantes: 2,5 m de altura a 40 m e 30 m de altura a 85 m | `piso_sobre_chao.rs` (câmera `(2, −40, 2.5)` no teste da borda; câmera `(0, −85, 30)` no do piso) | Horizonte do piso limpo: nenhuma linha do chão atravessando o piso; borda do piso nítida | `V26` (3ª câmera) + `V29` (3ª câmera). Nenhum pixel de chão `#9d9c96` dentro do piso; sem cintilação em 3–4 jitters | pendente-gpu |
| E-04 | Borda de laje | Laje 10×10 m, topo em z = 0, espessura 0,3 m ▸ chão em Plano neutro ▸ 3 câmeras (de cima na quina, oblíqua, rasante) + sombras on/off | `piso_sobre_chao.rs::borda_de_laje_sem_vao_nem_vazamento_e_com_sombra_de_contato` (GPU) | Sem vão/céu entre a laje e o chão; chão não vaza sobre o topo; sombra de contato presente com sombras ligadas | `V29`. ≤ 0,1 % dos pixels (320×180 = 57 px) diferem > 3/255 da referência com o chão como entidade comum; 3 câmeras × sombras on/off | pendente-gpu |
| E-05 | Terreno/rampa cruzando a cota do chão | Topografia ▸ rampa 60 m, z = 0,05·y ▸ Render ▸ Terreno = **Projeto** e depois **Plano neutro** | `piso_sobre_chao.rs::terreno_project_com_entity_id_cobre_o_chao_so_onde_esta_acima_ou_coplanar` (GPU) | Em **Projeto** com terreno: nenhum plano sintético (quadro idêntico a "Nenhum"). Em **Plano neutro**: chão cobre a rampa abaixo do nível, some atrás dela acima do nível e a rampa aparece a menos de 2 cm do chão | `V28`. Modo Projeto = 0 pixels de diferença de "Nenhum"; abaixo: ≤ 2/255 da referência com chão comum e > 8/255 da rampa; acima: rampa visível; faixa coplanar: rampa visível ±2/255 | pendente-gpu |
| E-06 | Piso a milímetros do chão | Piso 40×40 com topo em +1,5 cm e depois em −2,5 cm (chão em −1 cm) ▸ câmera a 12 m, TAA ligado | `piso_sobre_chao.rs::piso_a_poucos_milimetros_do_chao_aparece_estavel_com_taa` (GPU) | Nos dois casos o piso aparece (o de −2,5 cm está a 1,5 cm do chão, dentro da tolerância de 2 cm) e não cintila entre quadros | `V30`. Centro e janela 9×9 ≤ 2/255 da referência sem chão, 4 jitters, nos dois offsets | pendente-gpu |

## F — Instância espelhada e girada

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| F-01 | Bloco espelhado | Importar `quad.glb` (PNG 2×2) ▸ selecionar ▸ Propriedades ▸ **Espelhar** | `apps/web/src/plugins/sceneExport.projeto.test.ts` ("espelho/winding: com det < 0…"); `apps/web/src/plugins/sceneBiblioteca.test.ts` ("transform é a identidade… também espelhado/girado") | O bloco **aparece** (não é descartado por enrolamento), iluminado por fora; a textura fica espelhada em X: `#ff0000` no topo-**direita**, `#00ff00` no topo-esquerda | `V23` + roteiro `F-01`. 4 amostras na ordem espelhada ±2/255; nenhuma face preta/"buraco"; sólido de fora para dentro | pendente-gpu |
| F-02 | Bloco girado 90° | Mesmo bloco ▸ Propriedades ▸ Rotação 90° | `sceneBiblioteca.test.ts` (girado 90° mantém volume positivo e `transform` identidade); `sceneExport.projeto.test.ts` (transform literal girado) | O quad aparece girado 90° com a textura girando junto (o `#ff0000` sai do topo-esquerda e vai para o topo-direita); sem esticar | `F04` (V35) + roteiro `F-02`. Quadrado na tela; 4 amostras na ordem girada ±2/255; proporção 1×1 preservada | pendente-gpu |
| F-03 | Espelhado + girado | Bloco ▸ Espelhar ▸ Rotação 90° | `sceneBiblioteca.test.ts` (espelhado e girado); `sceneExport.projeto.test.ts` (winding) | Textura espelhada e girada ao mesmo tempo; sólido fechado, sem normais invertidas | `F04` (V35) + roteiro `F-03`. Ordem das 4 cores = espelho da ordem girada, ±2/255; sem face escura/ausente | pendente-gpu |

## G — Asset LEGADO (sem `uvConvention`) × asset novo

Base: `docs/render/UV-CONVENCAO.md`. LEGADO = asset importado antes da W9f, **sem** o campo `uvConvention`; a
exportação aplica `v' = 1 − v` e o 3D decodifica com `imageOrientation: 'flipY'`, reproduzindo o comportamento antigo.
NOVO = `uvConvention: 'top-left'`, sem inversão em nenhum lado. O requisito é **não haver salto visual** entre os dois.
(Nota de leitura: a pendência 1 do `UV-CONVENCAO.md` — FBX sem normalizar — está **desatualizada**; o `fbx.ts` atual
aplica `v' = 1 − v` no leitor, como a W9g descreve.)

Como obter um LEGADO sem inventar projeto: copiar o `.hestia.json` de prova e apagar a linha
`"uvConvention": "top-left"` de cada asset (fora do app), depois reabrir a cópia. O asset novo é o mesmo arquivo
reimportado.

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| G-01 | Asset LEGADO de OBJ | Copiar o projeto de prova; remover `uvConvention` do asset `quad.obj`; reabrir a cópia | `apps/web/src/plugins/sceneUvCompatibilidade.test.ts` ("(a) asset LEGADO de OBJ: exportação aplica `v' = 1 − v` e o 3D espelha o bitmap, como antes da W9f"; "(d) o cache separa a mesma imagem…"; "(e) serializar/ler preserva…") | Topo-esquerda `#ff0000`, topo-direita `#00ff00`, base-esquerda `#0000ff`, base-direita `#ffffff`; igual ao asset novo (sem espelho vertical) | Roteiro `G-01`. 4 amostras ±2/255; nenhuma troca vermelho↔azul; 3D e render iguais entre si | pendente-gpu |
| G-02 | Asset NOVO de OBJ | Importar `quad.obj` de novo (o leitor normaliza `v' = 1 − v` e grava `top-left`) | `sceneUvCompatibilidade.test.ts` ("(b) asset NOVO de OBJ…"); `sceneUvBlocos.test.ts` ("obj…") | As mesmas 4 cores de G-01 | Roteiro `G-02`. 4 amostras ±2/255; iguais a G-01 | pendente-gpu |
| G-03 | Asset NOVO de GLB | Importar `quad.glb` | `sceneUvCompatibilidade.test.ts` ("(c) asset NOVO de GLB…"); `sceneUvBlocos.test.ts` ("glb…") | As mesmas 4 cores de G-01 | Roteiro `G-03`. 4 amostras ±2/255; iguais a G-01 | pendente-gpu |

## H — Material com rugosidade e metal explícitos

Caminho: **Editar tipo ▸ camada ▸ material** (ou **+** para criar) ▸ aba **Aparência** ▸ **Rugosidade** e **Metálico**
(`dlt_mat_fld_roughness`, `dlt_mat_fld_metal`). O contrato recebe `gloss = 1 − rugosidade` e `metalness = metal`
(`propriedadesPbr`, W9j).

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| H-01 | Rugosidade explícita 0,2 × 0,8 | Duas paredes 2×2 lado a lado, materiais `#b0b0b0`, **rugosidade 0,2** e **0,8** (metal 0), mesmo sol lateral | `apps/web/src/plugins/sceneExport.pbr.test.ts` ("aparencia.rugosidade = 0,2 vira gloss 0,8"); `apps/web/src/plugins/texturasSlots.lacunas.test.ts` ("…a rugosidade da aparência vira gloss (1 − 0,2 = 0,8)"); GPU `materials.rs::cinco_degraus_de_roughness_alargam_o_realce` (0,1…0,9) | Realce especular do sol **estreito** em 0,2 e **largo** em 0,8; nenhum dos dois vira espelho perfeito | `V24` + roteiro `H-01`. Largura do realce (pixels com luminância ≥ 50 % do pico) cresce de 0,2 para 0,8; `gloss` = 0,8/0,2 e `params[0]` (roughness) = 0,2/0,8 no contrato (CPU) | pendente-gpu |
| H-02 | Metal explícito 0 × 0,9 | Mesmas duas paredes `#b0b0b0`, rugosidade 0,3, **metal 0** e **0,9** | `sceneExport.pbr.test.ts` ("aparencia.metal = 0,9 vira metalness 0,9"); `texturasSlots.lacunas.test.ts` (metal 0,9); `sceneBiblioteca.test.ts` (componente com `aparencia.metal`) | Com metal 0: difuso cinza uniforme. Com metal 0,9: difuso escuro, realce/reflexo do sol forte e tingido pelo albedo | `F07` (V36) + roteiro `H-02`. Luminância média da parede metal 0,9 **fora** do realce < 60 % da de metal 0; realce do metal 0,9 ≥ 1,5× o pico do metal 0 | pendente-gpu |

## I — Textura inválida/ausente (cai na cor, aviso, sessão não cai)

Regra do contrato: textura ausente/ilegível ⇒ o slot cai no fator e sai **um** aviso `texture_fallback` por par
`id+hash`; nada derruba a sessão (`crates/render/render-service/src/textures.rs`). No TS, textura de bloco reprovada
(grande, formato, orçamento) volta à cor com aviso estruturado (`W9-TS.md`).

| id | caso | como criar no app (passo a passo curto) | prova em CPU (arquivo de teste) | esperado na tela (objetivo) | critério de aprovação | estado |
|---|---|---|---|---|---|---|
| I-01 | Arquivo de textura ausente | Material `#808080` com textura do catálogo; apagar/renomear o arquivo na pasta de texturas do projeto; reabrir o render | `crates/render/render-service/src/textures.rs::caminho_inexistente_vira_aviso_e_fator`; `texturas.rs::textura_ausente_cai_para_o_fator_com_um_aviso_e_nao_derruba_o_frame` (GPU) | Superfície lisa `#808080` (sem padrão); **um** aviso `texture_fallback` na sessão; a prévia continua e a cena seguinte não repete o aviso | `V13` + roteiro `I-01`. 4 quadrantes `#808080` ±1/255; exatamente 1 aviso; sessão viva (frame seguinte renderiza) | pendente-gpu |
| I-02 | PNG corrompido | Truncar o arquivo da textura (metade dos bytes) ▸ reabrir o render | `textures.rs::png_corrompido_e_erro_tratado_nao_panic`; `textures.rs::hash_divergente_e_recusado_com_aviso` | Igual a I-01: cor `#808080`, aviso, nenhum pânico | Roteiro `I-02` + `V13`/`V18`. Cor `#808080` ±1; 1 aviso; processo do sidecar vivo (PID o mesmo) | pendente-gpu |
| I-03 | Material sem textura | Material `#808080` sem nenhum slot de textura | `textures.rs::sem_textura_a_cor_e_a_do_fator` (GPU); `apps/web/src/plugins/texturasSlots.lacunas.test.ts` (material sem textura) | Superfície lisa `#808080`; **nenhum** aviso | `V12` + roteiro `I-03`. 4 quadrantes `#808080` ±1; 0 avisos | pendente-gpu |
| I-04 | Textura acima dos limites (32 MiB / 8192 px) | PNG de 9000 px de lado (ou > 32 MiB) num material de bloco ▸ reabrir | `crates/render/render-service/src/textures.rs::arquivo_acima_de_32_mib_e_recusado_antes_de_ler`; `apps/web/src/render/integracao/texturasBlocos.test.ts` ("textura acima de 32 MiB não é enviada"; "aviso estruturado…") | Material na cor do bloco/asset, sem textura; aviso `acima_do_limite`/`dimensao_acima_do_limite` uma vez; sessão viva | Roteiro `I-04`. Cor do material/asset; 1 aviso estruturado; nenhuma tentativa de upload no log do sidecar | pendente-gpu |
| I-05 | Slot v2 (`metalness`, `ao`, `emissive`, `displacement`) | Enviar à sessão uma cena com `textures[].slot: 'metalness'` (cópia de cena de prova ou delta manual) | `crates/render/render-core/tests/validate.rs` (`unsupported_feature` para slot de metalness — v2); `validate.rs::normal_convention_dx_fora_do_slot_normal_avisa_sem_recusar` (aviso, não recusa, no caso do DX) | A cena é **recusada** com `unsupported_feature`; a UI mostra o erro; a sessão não morre e o último quadro válido permanece | Roteiro `I-05`. Erro `unsupported_feature` visível; processo vivo; nenhum frame corrompido (último quadro ainda desenha) | pendente-gpu |
| I-06 | Malha sem UV com `uvSource = 'mesh'` | Bloco cujo grupo não tem UVs (ex.: OBJ sem `vt`) com material `#00ff00` e textura embutida | `crates/render/render-raster/tests/materials.rs::w9_material_de_malha_sem_uvs_cai_no_fator_de_cor` (GPU); `sceneBlocos.ts` variante `#nu` | Bloco **verde** `#00ff00` (fator), sem textura esticada; contador de fallback de UV = 1 | `V22` + roteiro `I-06`. Duas amostras `#00ff00` ±1; nenhum padrão da textura; 1 grupo em fallback | pendente-gpu |
| I-07 | Formato de imagem inválido (WebP/KTX2) | Trocar a textura de um bloco por `.webp` ▸ reabrir | `textures.rs::formato_desconhecido_e_unsupported`; `apps/web/src/render/integracao/texturasBlocos.test.ts` ("textura que não está mais no projeto cai na cor"); leitor recusa na origem (`sniffImage`) | Bloco na cor do asset; aviso `formato_invalido`; sessão viva; nenhuma imagem cinza/roxa de "formato não suportado" | Roteiro `I-07`. Cor do asset ±12; 1 aviso; sem erro fatal | pendente-gpu |

## Como usar esta matriz

1. A ordem de execução e os comandos exatos estão em `docs/render/VALIDACAO-GPU.md` §2 (`V01`–`V30`).
2. Cada linha tem um roteiro de captura com o **mesmo id** na §5 do roteiro; a evidência vai para
   `tests/render/out/texturas/<id>/`.
3. O `estado` só muda de `pendente-gpu` para `aprovado`/`reprovado` com: (a) a execução do teste de GPU quando
   existir, (b) `render.png` + `3d.png` arquivados, (c) `metrics.json` quando houver comparação e (d) a linha
   preenchida na tabela de resultados.
4. `FALTA` na coluna de CPU **não** bloqueia a captura: significa que só a GPU (ou um teste a escrever) pode provar
   aquele ponto; os ids `F01`–`F14` da §3 do roteiro listam o que falta escrever.
