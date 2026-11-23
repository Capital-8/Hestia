# W9e — componentes da biblioteca no render: geometria, cor e acabamento

Auditoria de 2026-11-23. O caminho medido é o mesmo do app: a família da biblioteca entra por `carregarNoProjeto`
(validação da interface + `upsertFamily` das dependências aninhadas) e a instância por `addComponent`, como em
`inserirBloco.ts`/`carregarNoProjeto.ts`; o projeto é salvo e relido por `migrateProject`; a cena é a `ModelScene` de
verdade (caminho padrão, `instanciar: true`) e o contrato sai de `buildSceneContent`. Nenhum valor esperado é calculado
pelo código testado: cores/gloss vêm de `ACABAMENTOS_MOVEIS`/`MATERIAIS_DE_COMPONENTE` e volumes são calculados à mão
pelos parâmetros da família.

Prova: `apps/web/src/plugins/sceneBiblioteca.test.ts` (13 testes).

## O que a prova mostrou (antes da correção)

| Item | Medido |
|---|---|
| Geometria | correta, mas **duplicada**: a lista de lotes do nível tinha `...componentes` duas vezes (`scene3d.ts`); a família `fam_modulo_branco` saía com 360 índices em vez de 180 |
| Grupos por material | todos `materialId: null` — o conjunto de ids válidos em `extractElementMeshes` só tinha `project.materials` |
| Materiais `comp_*` no contrato | nenhum: os acabamentos/bases de `MATERIAIS_DE_COMPONENTE` não são `project.materials` |
| Cor/acabamento | o 3D pintava certo; no contrato o grupo ia sem id (`null`), então o render não tinha como usar a cor do acabamento nem o mapa procedural (fechado na B3.6) |
| Famílias | 93 em `BIBLIOTECA_BASE` (marcenaria 32, mobiliário 30, louças 7, equipamento 11, genérico 5, iluminação 8) |

## Tabela — uma família representativa de cada categoria

| Família (categoria) | Geometria real | Cor por peça | Textura/acabamento | Grupos por material | Estado |
|---|---|---|---|---|---|
| `fam_armario_baixo` (marcenaria) | 396 índices = 132 triângulos | `comp_corpo` `#c9a176` g 0,25; `comp_fundo` `#c2b59f` g 0,15; `comp_porta` `#ede7dc` g 0,4; `comp_rodape` `#3c4046` g 0,3; `comp_tampo` `#e9e5dc` g 0,6 | cor do acabamento + textura PROCEDURAL em PNG pelo armazém (B3.6, `planar-mundo`, `sizeM 0,7407`); material do projeto com catálogo vence | 5 (`comp_corpo`, `comp_fundo`, `comp_porta`, `comp_rodape`, `comp_tampo`) | ok |
| `fam_comoda` (mobiliário) | 1080 índices = 360 triângulos | acrescenta `comp_aluminio` `#b9bec4` g 0,78 | idem | 6 | ok |
| `fam_cuba_inox` (louças) | 216 índices = 72 triângulos | `comp_aluminio` `#b9bec4` g 0,78 | idem | 1 | ok |
| `fam_geladeira` (equipamento) | 216 índices = 72 triângulos | `comp_branco` `#f4f4f1` g 0,42; `comp_grafite` `#3c4046` g 0,3; `comp_aluminio` `#b9bec4` | idem | 3 | ok |
| `fam_modulo_branco` (genérico) | 180 índices = 60 triângulos (5 chapas × 12) | `comp_corpo` `#c9a176`; `comp_fundo` `#c2b59f` | idem | 2 | ok |
| `fam_luz_spot_embutir` (iluminação) | 1512 índices = 504 triângulos | `comp_aluminio` `#b9bec4` | idem | 1 | ok |

Extras provados: acabamento de instância (`values.acabCorpo = comp_nogueira`) troca o grupo para `comp_nogueira`
`#5c3c28`; duas/três instâncias da mesma família usam **um** material por id; a família espelhada e girada 90° mantém
`transform` identidade (a geometria já vem no mundo), volume com sinal positivo (`0,022487328 m³` no M600, igual ao
espelhado e ao girado) e as caixas literais (`x 0..0,6`; espelhada `1,4..2`; girada `x 3,6..4`, `y 1..1,6`). O caminho
`instanciar: false` entrega os mesmos grupos.

Invariante medido no projeto dos seis representantes: **18 grupos** (5+6+1+3+2+1), todos com `materialId` não nulo e
presente em `SceneContent.materials`. A ligação família → peça → cor é literal no teste (ex.: `fam_armario_baixo`
⇒ `comp_corpo #c9a176` g 0,25; `comp_fundo #c2b59f` g 0,15; `comp_porta #ede7dc` g 0,4; `comp_rodape #3c4046` g 0,3;
`comp_tampo #e9e5dc` g 0,6). A textura de catálogo foi provada em dois níveis: na função compartilhada `materialDaCena`
(material de acabamento sintético `#abcdef` → `Cobertura:color`, `scaleMeters` 0,5) e de ponta a ponta no
`buildSceneContent` com um material do projeto de mesmo id de acabamento (`comp_corpo` texturizado): o grupo continua
`comp_corpo`, o `SceneMaterial` ganha `textures`/`textureMapping` planares e o `comp_fundo` do mesmo móvel fica só na cor.

## Enumeração da biblioteca (93 famílias)

`BIBLIOTECA_BASE` não tem id repetido, toda família é encontrada por `familiaDaBiblioteca` e as seis categorias de
`CategoriaFamilia` estão representadas (o teste confere). Lista real:

- **marcenaria** (32): `fam_armario_baixo`, `fam_gaveta`, `fam_base_gavetas`, `fam_base_pia`, `fam_base_cooktop`, `fam_aereo`, `fam_aereo_basculante`, `fam_torre_forno`, `fam_paneleiro`, `fam_canto_l`, `fam_guarda_roupa_modulo`, `fam_guarda_roupa_conjunto`, `fam_rack`, `fam_estante`, `fam_mesa_gaveteiro`, `fam_gabinete_banheiro`, `fam_armario_lavanderia`, `fam_escrivaninha`, `fam_prateleira`, `fam_painel_ripado`, `fam_ilha_gourmet`, `fam_cristaleira_vidro`, `fam_balcao_cava`, `fam_aereo_vidro`, `fam_roupeiro_correr`, `fam_bancada_cuba`, `fam_closet_aberto`, `fam_nicho_embutido`, `fam_home_office`, `fam_bancada_banheiro`, `fam_painel_ripado_fundo`, `fam_painel_ripado_horizontal`
- **mobiliario** (30): `fam_comoda`, `fam_criado_mudo`, `fam_cama_bau`, `fam_painel_tv`, `fam_mesa`, `fam_banco`, `fam_painel_ripado_rack`, `fam_mesa_jantar`, `fam_mesa_jantar_redonda`, `fam_mesa_jantar_oval`, `fam_mesa_jantar_extensivel`, `fam_mesa_centro`, `fam_mesa_lateral`, `fam_bancada_alta`, `fam_mesa_escritorio`, `fam_mesa_escritorio_l`, `fam_mesa_escritorio_gavetas`, `fam_cadeira`, `fam_cadeira_bracos`, `fam_banqueta`, `fam_banco_corrido`, `fam_puff`, `fam_sofa`, `fam_sofa_l`, `fam_poltrona`, `fam_cama`, `fam_beliche`, `fam_conjunto_centro`, `fam_mesa_cadeiras`, `fam_aparador`
- **loucas** (7): `fam_cuba_inox`, `fam_cuba_embutir`, `fam_bancada_recorte_cuba`, `fam_box_reto`, `fam_box_canto`, `fam_prateleira_banheiro`, `fam_espelho_moldura`
- **equipamento** (11): `fam_geladeira`, `fam_fogao`, `fam_cooktop`, `fam_forno_embutido`, `fam_microondas`, `fam_lava_loucas`, `fam_maquina_lavar`, `fam_coifa`, `fam_ar_split`, `fam_tv`, `fam_tv_painel`
- **generico** (5): `fam_modulo_branco`, `fam_bloco_livre`, `fam_bloco_caixa`, `fam_painel_plano`, `fam_perfil_linear`
- **iluminacao** (8): `fam_luz_spot_embutir`, `fam_luz_plafon`, `fam_luz_pendente`, `fam_luz_arandela`, `fam_luz_piso`, `fam_luz_painel_led`, `fam_luz_fita_led`, `fam_luz_lustre`

## O que foi corrigido

1. **Lotes de componentes duplicados** — `packages/render/src/model3d/scene3d.ts`: removida a linha `...componentes`
   repetida na lista de lotes do nível. Efeito: a geometria do componente deixa de sair 2× (metade dos índices).
2. **Materiais de componente no contrato** — `apps/web/src/plugins/sceneExport.ts`:
   - o conjunto de ids válidos de `extractElementMeshes` agora é `project.materials ∪ MATERIAIS_DE_COMPONENTE`, então o
     grupo preserva `comp_corpo`, `comp_tampo`, `comp_carvalho`… em vez de cair em `null`;
   - `buildSceneContent` sintetiza um `SceneMaterial` por id usado, no formato existente (`id`, `name`, `color`, `gloss`,
     `opacity`; `metalness` quando `aparencia.metal > 0`), uma vez por id e em ordem estável;
   - a síntese reusa `materialDaCena`, que já aplica `texturasDoMaterial`: acabamento com `aparencia.textura` usa o mesmo
     caminho de catálogo e o `textureMapping` planar em metros dos materiais do projeto (sem formato novo de contrato);
   - material desconhecido continua caindo no material base (`materialIdOf`), sem lançar.
3. `packages/render/src/index.ts` não precisou de export novo: `MATERIAIS_DE_COMPONENTE` já saía pelo `export *` de
   `model3d/componentSolids.ts` (a exportação explícita chegou a ser adicionada e foi removida por ser redundante).

## Pendências

1. ~~**Textura procedural dos acabamentos** (`texturasMobiliario.ts`): o 3D gera `DataTexture` em memória e o contrato
   proíbe `data:` em `SceneTexture.uri`.~~ **Resolvida na B3.5/B3.6 (2026-11-23).** `gerarRgbaAcabamento`
   (`packages/render/src/model3d/texturasMobiliario.ts`) expõe a MESMA geração pura do `DataTexture`; o armazém único
   (`apps/web/src/render/integracao/armazemTexturas.ts`) a materializa em PNG determinístico (`codificarPngRgba`) e
   grava uma vez por `proc:<receita>@<versão>`. O `resolverMaterial` (B3.6) emite o slot `Color` dos acabamentos `comp_*`
   com receita, dos `proc:brick|tile` e dos `basica:<id>`, sempre `planar-mundo` e `sizeM = 1/1,35 = 0,7407` para os
   acabamentos; `colorSpace: 'srgb'`. `.webp` de `basica:` só decodifica no webview (decodificador injetável); sem ele o
   material fica na cor, com aviso `procedural_falhou`. Prova: `proceduraisParaPng.test.ts` (10 testes; 4 pixels RGBA
   literais de `comp_carvalho`, hash BLAKE3 estável em 3 gerações, tijolo/azulejo nas juntas de 6 px, limites 8192 px/32 MiB,
   `.webp` sem decodificador), `armazemTexturas.test.ts` (18; uma gravação para dois materiais do mesmo acabamento, cor de
   volta, aviso uma vez) e `sceneOuro.test.ts` (3; o ouro ganhou 10 texturas `proc-…` e `cozinha-sem-procedurais.json`
   prova que `procedurais:false` reproduz a saída anterior). Paridade 3D × render APROXIMADA e aceita: o 3D projeta
   triplanar e o render planar em metros; no sucesso o tint vira `#ffffff` (o PNG já traz a cor do acabamento), como o 3D
   faz com o mapa de cor.
2. **Sobrescrita de acabamento por material do projeto**: se o projeto tiver um material com o mesmo id de um acabamento
   (ex.: `comp_carvalho`), o 3D já o prefere (`materialNoProjeto`) e o contrato também; a biblioteca padrão não traz essa
   sobrescrita, então isso fica como comportamento suportado. É por esse caminho que a textura de catálogo chega a um
   componente de ponta a ponta. Ressalva: `metalness` de material **do projeto** continua não sendo emitido (o
   `aparencia.metal` só entra nos materiais sintetizados de `MATERIAIS_DE_COMPONENTE`); mudar isso altera a cena de
   paredes/portas também e pede ficha própria.
3. **Comparação visual lado a lado (Modelo 3D × Render)** com o app/GPU não foi feita nesta ficha (testes de CPU).

## Como reproduzir

```bash
~/hestia-tools/pvitest.sh apps/web/src/plugins/sceneBiblioteca.test.ts
```
