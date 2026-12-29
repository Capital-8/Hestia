# Exportar para IngeTrazo (.igz)

Suplemento do Hestia (runtime `script`, id `dev.hestia.exportar-ingetrazo`) que exporta a cena
tesselada do projeto para o **formato nativo `.igz` do IngeTrazo 0.6.6** (JSON puro `igz_format: 1`
ou contêiner ZIP `igz_format: 2` quando há texturas de cor embutidas).

## Permissões

| Permissão | Por que é necessária |
|---|---|
| `model.read` | ler níveis, elementos, tipos de abertura e cores/opacidades de `generic` do projeto |
| `scene.read` | ler a cena 3D (`ctx.scene.read()`) e os bytes das texturas de cor (`ctx.scene.texture(id)`) |
| `io.file` | gravar o `.igz` no arquivo que você escolher na janela "Salvar arquivo" |
| `jobs.run` | exportar em segundo plano, com andamento e **Cancelar** na barra de estado |
| `ui.commands`, `ui.ribbon`, `ui.dialogs` | o botão na aba **Suplementos** e a janela de opções |

Nada é escrito no projeto e nenhum arquivo além do escolhido é lido ou gravado.

## Como usar

1. Aba **Suplementos > Exportar para IngeTrazo...**
2. Escolha os pavimentos (vazio = todos; nomes separados por vírgula) e se entram móveis e componentes, terreno e imagens
   de textura.
3. **Exportar...** abre a janela "Salvar arquivo" (no navegador sem essa janela, o arquivo vai para a pasta de downloads).
4. O andamento aparece na barra de estado. No fim, um aviso mostra o nome do arquivo, a quantidade de elementos e o
   tamanho, ou o motivo da falha. Projeto que passa de 20 s continua em segundo plano: o arquivo está pronto quando a
   tarefa chega a 100 %.

Porta e janela seguem o pavimento da parede onde estão. O terreno depende só da própria opção, não do pavimento.

## Versões

- **1.1.0**: janela de opções, escolha do destino, andamento, cancelar e aviso final; cálculo mais rápido com o mesmo
  arquivo. A entrada em **Arquivo > Exportar** saiu, porque ali não há escolha de destino. Pede permissões novas.
- **1.0.0**: primeira versão.

## O que é exportado

- **Geometria em metros**, eixos X leste / Y norte / Z para cima, como no contrato de cena do Hestia.
  Cada entidade com malha vira um grupo clássico (geometria inline) com `edges` e `faces`:
  - vértices soldados em grade de **0,1 mm** (4 casas decimais) dentro de cada entidade;
  - triângulos coplanares do mesmo material fundidos em **polígonos** (contorno externo + furos),
    com orientação anti-horária vista de fora; componentes conexos por aresta são fundidos
    separadamente (faixas de parede que se tocam num vértice viram polígonos próprios) e vários
    contornos externos/furos no mesmo plano são suportados;
  - se a fusão falhar em um componente (face não plana, contorno ramificado, aresta não-manifold),
    só aquele componente recua para **triângulos**;
  - triângulos degenerados, malhas vazias/ausentes e malhas com coordenadas não finitas são ignorados;
    nunca são gravados `NaN`/`Infinity`.
- **Superfícies contínuas**: arestas entre duas faces do mesmo material com ângulo de até ~32° saem com `soft`, sem linha
  visível (terreno e peças curvas); quinas reais continuam desenhadas.
- **Grupos**: **um grupo clássico por elemento, todos na raiz** (`scene.groups` sem aninhamento).
  Assim cada parede/porta/janela/bloco já é selecionável, editável e explodível no IngeTrazo sem
  precisar dissolver contêineres de nível/categoria. Cada grupo leva `uid` de 16 hex determinístico
  (derivado do id do elemento), `layer`, `ifc` e `ext.hestia` com `{ id, kind, category, levelId,
  levelName }` do Hestia.
- **Camadas**: `Layer 0` + uma camada por nível usado (sem nível: por categoria), aplicada nos grupos
  e nas faces. A categoria (`Paredes`, `Lajes`, `Pisos`, …) fica em `ext.hestia.category` e no
  nome/classe IFC.
- **Materiais**: registro `scene.materials` usado na cena (nome, cor `#rrggbb` → RGB 0–1, `opacity`
  quando < 1) e `mat` nas faces. Material ausente cai na cor padrão (ou em `color`/`opacity` do
  `generic`).
- **Tags IFC para o takeoff**: `wall`→`IfcWall`, `slab`/`floor`→`IfcSlab`, `ceiling`→`IfcCovering`,
  `roof`→`IfcRoof`, `door`/`window`→`IfcDoor`/`IfcWindow` (pelo `kind` e `openingTypes`),
  `column`→`IfcColumn`, `beam`→`IfcBeam`, `footing`→`IfcFooting`, `stair`→`IfcStair`,
  `ramp`→`IfcRamp`, `railing`→`IfcRailing`, `component`/`furniture`→`IfcFurniture`,
  `generic`→`sourceClass` normalizada (ex.: `IFCPIPESEGMENT` → `IfcPipeSegment`, senão
  `IfcBuildingElementProxy`). A tag leva `class`, `name`, `id` numérico e `uid`.
- **Texturas de cor**: quando `ctx.scene.texture(textureId)` devolve os bytes de uma textura do slot
  `color`, o `.igz` sai em **formato 2** (ZIP stored com CRC32 próprio): `document.json` +
  `textures/<sha1-16>-<nome>.<ext>` e `texture: { embed, sw, sh }` no material e nas faces
  (`sw`/`sh` = `textureMapping.scaleMeters`, projeção planar padrão do IngeTrazo). Se nenhuma textura
  vier, degrada para **formato 1** (JSON puro) sem quebrar.
- `scene.ifc_namespace` de 32 hex determinístico (hash de `scene.projectId`/projeto), `app_version:
  "0.6.6"`.

## O que não é exportado

- **Vegetação** (plantas, espalhamentos e trepadeiras): não faz parte da cena entregue aos suplementos.
- **Texturas procedurais** (geradas pelo Hestia, sem arquivo de imagem): no IngeTrazo o material aparece só com a cor.

## Empacotar e instalar

```bash
# valida o manifesto e empacota (gera plugins-exemplo/dist/exportar-ingetrazo.hestiapkg)
npm run suplementos:empacotar -- exportar-ingetrazo
# só validar, sem gerar o pacote
npm run suplementos:empacotar -- --validar exportar-ingetrazo
```

No Hestia: **Suplementos > Gerenciar suplementos > Instalar suplemento (.hestiapkg)** (ou **Instalar
de uma pasta** em desenvolvimento), confira o `README.md`, conceda as
permissões e use o botão **Exportar para IngeTrazo...** na aba **Suplementos**.

## Validação

```bash
npx vitest run tests/plugins/ingetrazo-exporter.test.ts tests/plugins/ingetrazo-janela.test.ts
# no repositório do Hestia: gera uma casa de teste e abre no IngeTrazo sem janela (ver scripts/ingetrazo/README.md)
node scripts/ingetrazo/validar-exportador.mjs casa.igz --sem-textura
```

## Limitações

- **Formato 3** (blocos binários `geom/*.bin` para > 20 000 faces+arestas) não é gerado; o IngeTrazo
  abre os formatos 1 e 2 e pode re-salvar em formato 3 por conta própria. Malhas muito grandes ficam
  em JSON puro.
- Só texturas do slot **color** são embutidas; `normal`/`roughness` e mapas de material não são
  levados. `rotationDeg`, `offsetMeters` e `repeat` do `textureMapping` não são aplicados (usa-se a
  projeção planar padrão do IngeTrazo com `sw`/`sh` = `scaleMeters`).
- `gloss` não vira `finish` (o material grava cor/opacidade/textura).
- **Georreferência**: o Hestia guarda `localizacao` em deslocamentos leste/norte/altitude e norte
  verdadeiro, não latitude/longitude WGS84; não há conversão para `scene.georef`. Se o projeto trouxer
  um objeto `project.georef` explícito com `datum.lat`/`lon` (ou `latitude`/`longitude`), ele é
  repassado.
- Componentes e elementos são exportados como **grupos clássicos inline** (sem `protos`/`xform`
  compartilhados), priorizando fidelidade e simplicidade.
- A visibilidade (`entity.visible`) não é filtrada; entidades com malha válida são exportadas.
- O script é autocontido (sem imports), compatível com o Worker do Hestia.
