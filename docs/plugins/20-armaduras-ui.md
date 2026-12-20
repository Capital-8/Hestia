# Armaduras na interface (diálogos de tipo)

Seção nativa **Armadura** nos diálogos **Editar tipo** dos elementos estruturais, sem depender de plugin. O dado
persistido é o mesmo contrato de `@hestia/model` (`ArmaduraDef` em `packages/model/src/armadura.ts`; ver também
`docs/plugins/19-estrutura-armaduras.md`):

- `ColumnType.armadura`
- `BeamType.armadura`
- `FootingType.armadura`
- `WallType.estrutural` + `WallType.armadura`
- `FloorType.estrutural` + `FloorType.armadura`
- `SlabType.estrutural` + `SlabType.armadura`

## Onde fica

- Componente reutilizável: `apps/web/src/ui/SecaoArmadura.tsx`, prévia `apps/web/src/ui/ArmaduraPrevia.tsx` e estilos
  `apps/web/src/ui/secacaoArmadura.css`.
- Diálogos:
  - `ColumnTypeDialog.tsx`, `BeamTypeDialog.tsx`, `FootingTypeDialog.tsx`: a seção aparece depois dos campos
    existentes (pilar, viga e sapata já são estruturais por natureza) e recebe a geometria do rascunho
    (`shape/width/depth`, `width/length/thickness`) e, na sapata, os níveis do projeto (`niveis`). O diálogo de sapata
    oferece o seletor **Modelo da sapata** (`Retangular`/`Piramidal`/`Bloco sob estaca`), campos do topo/base reta na
    piramidal e, no bloco sob estaca, a seção `SecaoEstacas` (estacas reutilizáveis + posicionamento).
  - `WallTypeDialog.tsx` (aba **Estrutura**), `FloorTypeDialog.tsx` e `SlabTypeDialog.tsx`: a seção aparece quando a
    caixa **Elemento estrutural** (`estrutural`) está marcada; sem a marcação, um texto curto explica como ativá-la.
    Recebem a espessura real do tipo (`wallThicknessOf`/`floorTypeThickness`/`slabTypeThickness`). Sem geometria (por
    exemplo em testes antigos), a prévia usa proporções didáticas de fallback.
- Textos: bloco `arm_*` em `apps/web/src/editor/i18n/areas/structural.ts` (pt, en, es, de, fr, it, pl).

## Como usar (editor interativo)

1. Abra **Editar tipo** do elemento. A seção **Armadura** mostra a **prévia interativa** à esquerda e o editor compacto
   à direita (em telas estreitas empilha):
   - **cartões agrupados por papel** (na ordem de `PAPEIS_POR_TIPO` do tipo), com cabeçalho e contagem em cada grupo:
     pilar (`Longitudinal`, `Estribo`), viga (`Longitudinal`, `Estribo`, `Pele`), sapata retangular/piramidal (`Malha`,
     `Arranque`, `Estribo perimetral`), sapata em bloco sob estaca (`Malha`, `Arranque`, `Estribo horizontal`,
     `Estribo vertical`, `Diagonal`), parede (`Malha`, `Conector`, `Borda`, `Abertura`), piso/laje (`Malha`,
     `Borda`). Regras
     antigas de sapata com `papel: 'borda'` continuam abrindo no seletor e equivalem ao estribo perimetral. Só as
     regras do grupo aparecem nele; ids (`${baseId}-${indice}-...`) e seleção usam sempre o índice original da regra;
   - **prévia fiel à seção do 3D**: usa a geometria real do tipo (escala uniforme, cobrimento e bitola dos estribos);
     cada camada é posicionada pelo Δ real do modelo (espessura da camada anterior = maior bitola da camada + folga
     `folgaCamadaMm`, padrão 10 mm), sem inset fixo exagerado. Pilar/estaca circular (`shape: 'round'`) desenha concreto
     circular; com `secaoArmadura: 'circular'` (padrão) mostra o **estribo circular** com **anel circular completo**
     (raio constante, sem curva para dentro antes do gancho) e um **gancho em U igual ao do estribo retangular**
     (mesma silhueta local de arcos e pontas retas paralelas separadas por `2·R`, com as pontas afastadas, sem se
     tocar), ligado tangencialmente ao anel no ponto `T = (Rc, 0)` — o caminho sobe pelo U até `T`, percorre o anel
     completo e retorna por `T` para a outra metade do U; dobra/raio/trecho e ângulo (90/135/180°) configurados, e
     longitudinais distribuídos no círculo interno (faces, cantos ou perímetro); com `secaoArmadura: 'quadrada'` (estaca com armadura quadrada) mostra
     o mesmo concreto circular com **estribo quadrado arredondado** de 4 cantos e 4 barras nos cantos. No pilar
     retangular, `ambas` distribui de forma simétrica/perimetral pelo contorno interno
     arredondado (cantos para quantidade múltipla de 4/4 cantos); na viga, `ambas` repete a quantidade em superior e
     inferior e a pele fica nas laterais na posição real da camada; a armadura longitudinal de **pilar** aparece em
     **azul** (classe `.arm-previa--column` + token `--reveal`), distinta do vermelho das vigas;
   - **sapata**: malha inferior e superior (conforme `face`) com marcas de gancho nas pontas quando configuradas,
     **estribo perimetral** desenhado como laços horizontais fechados distribuídos ao longo da altura/espessura
     (quantidade ou espaçamento — um por estação; sem distribuição, fallback legado por face), sempre no offset mais
     externo em relação às malhas/ganchos/arranques, com dois ganchos no canto quando `gancho > 0`
     (`gancho: 0` fecha o laço sem ganchos); e arranque com término desenhado conforme o modo (topo do pilar legado,
     nível + deslocamento ou altura fixa, usando `geometria`/`niveis`); paredes, pisos e lajes usam a espessura real
     para posicionar as camadas das faces e também mostram os ganchos de malha quando configurados. Na **sapata
     piramidal**, a prévia desenha a elevação trapezoidal real (prisma base + tronco): malha superior limitada ao
     retângulo do topo, malha inferior na base e estribo perimetral com largura interpolada em cada estação de altura.
     No **bloco sob estaca**, a prévia mostra as estacas penetrando no bloco (fustes cilíndricos nas posições configuradas,
     entrando pela penetração)
     e desenha a gaiola: `estribo` horizontal em linhas/laços por estação, `estriboVertical` `x` como laço vertical XZ
     e `y` como estações verticais YZ, e `Diagonal` como estribo vertical fechado em plano diagonal que atravessa o
     eixo (nas duas direções por padrão, um laço por direção; retângulo vertical com ganchos no canto; clicável como
     as demais);
   - **clicar numa barra/desenho** seleciona a regra correspondente e abre os campos dela (as demais regras ficam em
     cartões compactos). O desenho também respeita cores e ordem por papel;
   - **rótulos de face** no desenho e botões de face abaixo da prévia trocam a face da regra selecionada;
   - **camadas** (`1`, `2`, `3`…) aparecem abaixo da prévia somente para papéis cuja camada é usada e também no
     **Avançado**; o desenho desloca as barras conforme a camada.
2. Clique em um **modelo pronto** (cartão com miniatura do desenho) ou em **+ Adicionar** para criar uma regra
   inicial. O modelo é aplicado como cópia independente.
3. No cartão ativo (campos compactos), as opções são **contextuais por tipo + papel** e não mostram campos que o
   gerador ignora:

| Tipo | Papel | Direção | Faces | Gancho | Camada | Folga | Distribuição |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pilar | Longitudinal | `vertical` (fixa) | `A/B/C/D`, `cantos`, `ambas` (= todas as faces/perímetro) | topo (`ganchoFim`) e pé (`ganchoInicio`): auto/herda, reta, 90/135/180° | sim | sim | sim |
| Pilar | Estribo | `horizontal` (fixa) | — | auto/reta/90/135/180° | — | — | sim |
| Viga | Longitudinal | `axial` (fixa) | `superior`, `inferior`, `ambas` | extremidade A (`ganchoInicio`) e B (`ganchoFim`): auto/herda, reta, 90/135/180° | sim | sim | sim |
| Viga | Estribo | `transversal` (fixa) | — | auto/reta/90/135/180° | — | — | sim |
| Viga | Pele | `vertical` (fixa) | `laterais`, `lateralA`, `lateralB` | — (reta) | sim | sim | sim |
| Sapata | Malha | `x`, `y` | `inferior`, `superior`, `ambas` | auto/reta/90/135/180° (ambas as pontas) | sim | — | sim |
| Sapata | Arranque | `vertical` (fixa) | — | auto (90°)/reta | — | — | sim + término |
| Sapata | Estribo perimetral / horizontal | — | — (ignorada com distribuição; fallback legado inferior/superior/ambas sem distribuição) | auto (135°)/reta/90/135/180° (`0` = laço fechado) | — | — | sim (ao longo da altura/espessura: quantidade ou espaçamento) |
| Sapata | Borda (legado) | — | — | equivalente ao estribo perimetral | — | — | sim (igual ao estribo perimetral) |
| Bloco sob estaca | Estribo vertical (gaiola) | `x` (plano XZ) / `y` (plano YZ) | — | auto/reta/90/135/180° | — | — | sim (quantidade ou espaçamento no eixo perpendicular) |
| Bloco sob estaca | Diagonal | `diagonalAmbas` (padrão), `diagonalA`, `diagonalB` | — | auto/reta/90/135/180° (estribo vertical fechado em plano diagonal pelo eixo; 2 ganchos no canto) | — | — | sim (um laço central por direção por padrão; quantidade/espaçamento geram laços paralelos na perpendicular de cada diagonal) |
| Parede | Malha | `vertical`, `horizontal` | `A`, `B`, `ambas`, `faces` | auto/reta/90/135/180° | sim | — | sim |
| Parede | Conector | `normal` (fixa) | — | auto/reta/90° | — | — | sim |
| Parede | Borda | `vertical` (fixa) | `A`, `B`, `ambas`, `faces` | auto/reta/90/135/180° | — | — | — |
| Parede | Abertura | `vertical` (fixa) | `A`, `B`, `ambas`, `faces` | auto/reta/90/135/180° | — | — | — |
| Piso/Laje | Malha | `x`, `y` | `inferior`, `superior`, `ambas` | auto/reta/90/135/180° (ambas as pontas) | sim | — | sim |
| Piso/Laje | Borda | — | `inferior`, `superior`, `ambas` | — | — | — | — |

   - **Papel**: opções do tipo (`mudarPapel` normaliza direção/face/gancho/`ganchoInicio`/`ganchoFim`/camada/folga e
     campos de término para os valores válidos do novo papel, evitando gravar campos inertes e preservando os ganchos
     de extremidade entre papéis longitudinais). Regras antigas carregadas com campos inertes abrem normalmente (a UI e
     a prévia os ignoram; o objeto salvo só muda quando o usuário interage). Regras antigas com `gancho` continuam
     funcionando: os dois seletores de extremidade mostram o valor herdado enquanto o campo específico estiver ausente,
     e alterar um lado grava apenas `ganchoFim`/`ganchoInicio`.
   - **Direção**: lista apenas quando há mais de um valor válido; direção fixa aparece como valor estático e direção
     inexistente é omitida.
   - **Face**: só aparece quando é usada; no pilar longitudinal `ambas` é rotulado “todas as faces (perímetro)”.
   - **Bitola**: chips de 5, 6,3, 8, 10, 12,5, 16, 20, 25 e 32 mm + campo numérico para outro valor;
   - **Distribuição**: seletor segmentado **Espaçamento**/**Quantidade**, campo com botões **− / +** e atalhos de
     espaçamento (10/15/20/30 cm), oculto para bordas/abertura que são geradas por aresta/vão;
   - **Recobrimento** (mm);
   - **Modo do arranque** (somente sapata + arranque, seletor segmentado `data-modo-arranque`): **Personalizado
     (regra)** (padrão, usa bitola/distribuição/recobrimento/aço da própria regra) ou **Igual ao pilar**
     (`arranqueIgualPilar: true`, gera uma barra por longitudinal do pilar associado com mesma bitola/aço/cobrimento/
     posição). No modo igual ao pilar os campos inertes (bitola, distribuição, recobrimento e aço) são ocultados e
     aparece a dica `data-arranque-igual-pilar-dica`; término e gancho continuam editáveis e o resumo da regra mostra
     “Igual ao pilar”;
   - **Término do arranque** (somente sapata + arranque): **Topo do pilar (legado)** (sem campos extras),
     **Nível + deslocamento** (`arranqueNivelId` via lista de níveis do projeto + campo `arranqueDeslocamentoM` em m)
     ou **Altura fixa** (`arranqueAlturaM` em m acima do topo da sapata). Trocar de modo limpa os campos dos outros
     modos;
   - **Avançado** (recolhível): **Gancho** (somente quando suportado, com opções contextuais; no pilar longitudinal e na
     viga longitudinal são dois seletores independentes — topo/pé e extremidade A/B — com opções automático/herda,
     reta 0°, 90°, 135° e 180°; nas malhas de sapata/piso/laje/parede e no estribo perimetral da sapata é um seletor
     único que aplica o gancho às duas pontas, padrão automático = 135° no estribo perimetral), **Dobra** (somente onde
     o gerador suporta: longitudinal de pilar/viga e malhas de sapata/piso/laje): por ponta (`dobraInicio`/`dobraFim`
     nos longitudinais; um controle único nas malhas que grava início e fim juntos) com opções **Automático (norma)**,
     **Até a face/malha oposta** e **Trecho reto fixo** (campo em mm, 0..100000; ao escolher um modo que exige gancho
     ele é fixado em 90° se ainda não houver ângulo; ao voltar para automático os campos de comprimento são limpos),
     **Aço** (CA-50/CA-60), **Camada** (índice 0 = mais externa; somente quando aplicável) e **Folga entre camadas**
     (mm, padrão 10; somente pilar/viga longitudinal/viga pele). Para malhas de sapata o modo “até a malha oposta” para
     a ponta junto da malha da face oposta (ou da face de concreto/altura local no tronco piramidal, se não houver
     malha oposta no ponto); nos longitudinais vai até a face de concreto oposta. O trecho fixo é sempre depois da
     dobra (o arco/raio continua sendo o da bitola/aço).
4. O resumo no topo de cada cartão acompanha a edição (ex.: `Longitudinal vertical · Ø12,5 · 4 barras · face A`). O
   rodapé da prévia mostra a contagem de regras e o material usado (`aço CA-50` por padrão).
5. **Aplicar** / **OK** ficam desabilitados enquanto `validarArmadura` apontar algum problema; os erros aparecem no
   cartão da regra e resumidos sob a prévia; valores fora de faixa são avisados no campo.

### Modelos prontos

| Tipo | Modelos |
| --- | --- |
| Pilar | Longitudinal vertical (Ø12,5 · 4 barras · ambas as faces/perímetro), Estribo horizontal (Ø5 · c/15 cm) |
| Viga | Longitudinal superior (Ø10 · 2 barras), Longitudinal inferior (Ø10 · 2 barras), Estribos (Ø5 · c/15 cm), Armadura de pele (Ø6,3 · c/20 cm nas laterais) |
| Parede | Malha vertical/horizontal faces A e B (Ø8 · c/15 cm), Conector entre faces (Ø6 · c/30 cm), Barra de borda (Ø10 · 2 barras) |
| Piso / Laje | Malha inferior/superior X e Y (Ø8 · c/15 cm) |
| Sapata | Malha inferior X e Y (Ø10 · c/15 cm), Malha superior X e Y (Ø8 · c/15 cm), Arranque do pilar (Ø12,5 · 4 barras), Estribo perimetral (Ø10 · 2 laços ao longo da altura, papel `estribo`, laços fechados com gancho de 135° por padrão) |
| Bloco sob estaca | Modelos de sapata + Gaiola vertical XZ (Ø8 · 2 laços), Gaiola vertical YZ (Ø8 · 2 laços), Diagonal (Ø8 · 1 laço por diagonal, ambas as direções, gancho 135°) — os três novos aparecem só no modelo Bloco sob estaca |

Os limites são os de `ARMADURA_LIMITS` (até 32 regras por tipo, bitola 4–40 mm, espaçamento 5–50 cm, recobrimento
10–100 mm, quantidade 1–1000). Tipos já existentes sem `armadura` continuam abrindo e salvando sem criar a chave; ao
remover todas as regras de um tipo, a chave `armadura` também é omitida.

### Tipos padrão e prévia do bloco (estaca entrando)

- O catálogo padrão já traz 4 modelos: **Sapata Isolada 100×100×40**, **Sapata Isolada 150×150×50**,
  **Sapata Piramidal 150×150×60** (topo 75×75 cm, altura reta 0) e **Bloco de Coroamento 80×80×60** (bloco sob estaca
  com 1 estaca central Ø30 cm, penetração 10 cm e gaiola completa). Projetos antigos recebem o tipo piramidal ausente e
  têm apenas os padrões legados intocados atualizados para o modelo/armadura atuais; tipos editados pelo usuário são
  preservados. Cada tipo já vem com armaduras válidas (malhas inferiores, malhas superiores na piramidal, gaiola do
  bloco e longitudinal/estribos da estaca) e sem avisos de geração.
- No **bloco sob estaca** a prévia desenha o fuste da estaca **entrando no bloco** até a penetração configurada e as
  barras longitudinais da estaca dentro do bloco até o término configurado (topo do bloco menos recobrimento ou altura
  personalizada); o mesmo vale para o sólido 3D da estaca (cilindro de `z0 − trechoAbaixo` a `z0 + penetração`).
- Na seção **Armadura** da estaca (`contextoEstaca`), o longitudinal oferece o bloco **Término do longitudinal da
  estaca**: `Topo do bloco (menos recobrimento)` (default) ou `Altura personalizada`, com campo em m e máximo exibido
  igual à altura do bloco menos recobrimento/raio (`estacaAlturaM`; valores acima do máximo são limitados com aviso no
  gerador). Esse controle só aparece no contexto de estaca, nunca em pilar comum, e é limpo ao trocar para outro papel.
- A malha de sapata/piramidal respeita o cobrimento perpendicular nas faces inclinadas; na prévia, quantidade 1 aparece
  no centro e quantidade/espaçamento 2+ sempre incluem as duas extremidades (a distribuição usa as bordas úteis também
  quando há inclinação/rotação).
- **Estribo diagonal** (`Diagonal`): é um estribo vertical fechado igual aos demais (retângulo arredondado com
  ganchos configuráveis, bitola/recobrimento/aço, quantidade ou espaçamento), mas orientado em plano vertical que cruza
  o eixo do bloco na diagonal em planta. O seletor **Direção** oferece `Diagonal A`, `Diagonal B` e `Ambas as diagonais`
  (padrão): com `Ambas as diagonais` (ou sem direção) são gerados dois estribos, um em cada diagonal, cruzando o eixo e
  formando o X em planta; para ajustar bitola/quantidade/ganchos independentes por direção, use duas regras (uma em
  `Diagonal A` e outra em `Diagonal B`). Sem distribuição definida gera 1 laço central por direção.

### Bloco sob estaca e estacas (diálogo de tipo)

- **Modelo da sapata**: `Retangular` (comportamento histórico), `Piramidal` (campos Topo largura/comprimento e Altura da
  base reta) ou `Bloco sob estaca` (dimensões do bloco + `SecaoEstacas`). A troca de modelo preserva campos opcionais não
  visíveis; ao entrar em piramidal são sugeridos metade da base no topo e base reta 0; ao entrar em bloco sob estaca sem
  estacas é criada uma estaca central de 8 cm de penetração e 4 m abaixo do bloco (editável).
- **Tipo de estaca reutilizável**: lista de tipos do projeto (padrões em memória via `pileTypeMap`, incluindo
  `pt_conc_30`), botões **Nova estaca**, **Duplicar** e **Excluir estaca** (padrões e tipos em uso por blocos ficam
  bloqueados com explicação; a exclusão de tipo personalizado é persistida junto com o bloco ao aplicar). Campos: nome,
  código, **Raio da estaca (m)**, material, **Seção da armadura** (`Circular` ou `Quadrada (4 cantos)`) e a própria
  **Armadura da estaca** editada pelo mesmo `SecaoArmadura` interativo (tipo pilar: longitudinal e estribo; a prévia
  mostra o fuste circular com gaiola circular ou quadrada conforme a escolha). Ao salvar, os tipos tocados são gravados
  por `upsertPileType`, os removidos por `deletePileType` e o tipo de sapata por `upsertFootingType`.
- **Estacas do bloco**: botões de disposição rápida `1 — central`, `2`…`6` estacas (posições calculadas dentro do bloco
  com margem `raio + 5 cm`, clamp no centro se o bloco for pequeno), botão **Adicionar estaca** e lista editável com
  tipo, `x`, `y`, **Penetração no bloco (m)** e **Trecho abaixo do bloco (m)**, além de remover. A validação bloqueia
  salvar com raio/trecho ≤ 0, penetração fora de `[0, espessura]`, estaca fora do bloco (`|x|+raio > largura/2` ou
  `|y|+raio > comprimento/2`) ou estacas sobrepostas (`distância < r1+r2`); a geometria piramidal também é validada.
- **Prévia do tipo** (`TypePreview`): no modelo piramidal o topo é desenhado com a proporção real `topWidth × topLength`;
  no bloco sob estaca aparecem as estacas como círculos nas posições configuradas; o retangular permanece igual. A
  prévia detalhada de armadura mostra a estaca penetrando no bloco com o fuste e a armadura longitudinal visíveis.

## Limitações atuais

- **Zonas** (`zonas`), **id** e **observação** ainda não têm editor próprio nesta seção: continuam editáveis pelo
  modelo/plugin ou por comandos que gravem o tipo. Material, gancho, camada, folga e término de arranque já são
  editáveis.
- A prévia usa a geometria do **tipo** em edição (seção do pilar/viga, espessura da parede/piso/laje, dimensões e
  espessura da sapata, tronco piramidal, estacas do bloco) em escala uniforme, sem cotas nem comprimento/altura do
  elemento: no arranque, os modos **nível + deslocamento** e **altura fixa** são representados por marcador/barra
  proporcional à altura de referência do desenho; as estacas são desenhadas com compressão vertical para caber no
  quadro e os ganchos de malha nos cortes não mudam de comprimento visual (o modo de dobra fica indicado nos dados da
  regra). A geometria/quantitativos oficiais continuam em `gerarArmaduraEstrutural`/`resumoArmaduraProjeto` e a
  visualização 3D/2D real na aba Estrutura (ver `21-visualizar-armaduras.md` e `22-armaduras-cortes.md`).
- Borda (parede/piso/laje) e abertura (parede) são geradas por aresta/vão/face e ignoram quantidade/espaçamento no
  gerador; por isso a seção não oferece o controle de distribuição para esses papéis (regras antigas com esses campos
  continuam válidas e abrem normalmente). Na sapata, o estribo perimetral (`estribo`; `borda` é alias legado) usa
  quantidade/espaçamento para distribuir os laços horizontais ao longo da altura/espessura; sem distribuição, mantém o
  fallback legado por face (`inferior`/`superior`/`ambas`).
- Em paredes, pisos e lajes a geração ignora `armadura` enquanto `estrutural` não estiver marcado; as regras são
  preservadas ao desmarcar, mas a seção fica oculta.
- A seção não substitui o dimensionamento normativo: os modelos são valores iniciais editáveis.
