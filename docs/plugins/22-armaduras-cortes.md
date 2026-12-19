# Armaduras em cortes e elevações (projeção 2D pura)

Módulo **novo e isolado** em `packages/render/src/armaduras/` que projeta as barras paramétricas de
`gerarArmaduraEstrutural` (`@hestia/model`) para **cortes e elevações 2D**, em metros no plano da vista. É puro:
sem `THREE`, DOM, canvas, pixels ou dependência de engine em tempo de execução; não altera o projeto e não lança em
plano/elemento inválido (devolve `avisos` e resultado vazio).

Estado: **integrada ao render 2D de cortes e elevações na tela** (o modo global do 3D `off|sobrepor|isolar` vale
também para as vistas 2D; ver a seção "Integração no render 2D"). A prancha/PDF/DXF tem a opção preparada em
`sectionPartsOf` (desligada por padrão). A visualização 3D nativa segue no `armaduraOverlay.ts`, ver
`21-visualizar-armaduras.md`. Consulte também `19-estrutura-armaduras.md` (geração das barras) e
`20-armaduras-ui.md` (edição das regras).

## Arquivos

| Arquivo | Conteúdo |
|---|---|
| `paleta.ts` | Paleta e categorias de cor compartilhadas com o 3D: `CORES_PAPEL_ARMADURA`, `COR_LONGITUDINAL_PILAR = '#2563eb'`, `categoriaCorArmadura`, `corDaCategoriaArmadura`, `corDoPapelArmadura` |
| `tipos.ts` | Tipos públicos, constantes (`EPS_PROJECAO_ARMADURA = 1e-4`, `MAX_BARRAS_PROJECAO_ARMADURA = 20_000`), reexporta a paleta, `corDaPrimitivaArmadura` (considera `elementoKind`) |
| `plano.ts` | `PlanoDeVista`, validação/normalização do quadro, projeção de ponto, recorte de segmento, construtores a partir de linha de corte/`SectionView` |
| `coleta.ts` | `coletarBarrasEstruturais(project, opts)`: filtra elementos estruturais e chama `gerarArmaduraEstrutural` |
| `projecao.ts` | `projetarBarrasArmadura`, `projetarArmaduras`, `projetarArmadurasDeElementos`, `projetarArmadurasDaVista` |
| `resumo.ts` | Montagem do resultado e totais (barras visíveis/ocultas, peso, por papel) |
| `selecao.ts` | `recortarPrimitivas` (detalhe/zoom) e `primitivaNoPonto` (picking) |
| `index.ts` | Reexporta o módulo; a API 2D também sai em `packages/render/src/index.ts` (símbolos sem colisão com o overlay 3D) |
| `../section/armaduras.ts` | Integração no DrawList de corte/elevação: opções, projeção por vista (reta/segmentada), dots/linhas transformados em `FillOp`/`StrokeOp` |
| `../section/armaduras.test.ts` | 10 testes vitest da integração 2D (`off` idêntico, sobrepor, isolar, ocultas, hidden/categoria, recorte, mínimo visual, todos os tipos, vista segmentada, prancha opcional) |
| `projecao.test.ts` | 19 testes vitest (pilar, viga, parede com conectores e abertura, laje/piso, sapata, recorte, ocultas, filtros, determinismo, picking) |

## API

```ts
import {
  // plano / convenção da vista
  validarPlanoDeVista, quadroDaVista, projetarPontoNoPlano,
  pontoNaCaixa, recortarSegmentoNaCaixa,
  planoDaLinhaDeCorte, planoDaSecaoView, planosDaSecaoView,

  // coleta e projeção
  coletarBarrasEstruturais,
  projetarBarrasArmadura,
  projetarArmaduras,
  projetarArmadurasDeElementos,
  projetarArmadurasDaVista,

  // detalhe/zoom, picking e cores
  recortarPrimitivas, primitivaNoPonto,
  CORES_PAPEL_ARMADURA, COR_LONGITUDINAL_PILAR, PAPEIS_ARMADURA,
  categoriaCorArmadura, corDaCategoriaArmadura, corDaBarraArmadura, corDoPapelArmadura, corDaPrimitivaArmadura,

  EPS_PROJECAO_ARMADURA, MAX_BARRAS_PROJECAO_ARMADURA,
  type PlanoDeVista, type PrimitivaArmadura, type ResultadoProjecaoArmaduras,
} from './armaduras/index.ts';
```

### Plano de vista (`PlanoDeVista`)

Descritor neutro, independente de `SectionView` (aceita qualquer plano, inclusive horizontal para uma seção
transversal de pilar):

```ts
interface PlanoDeVista {
  origem: readonly [number, number, number];  // ponto do mundo (m) que vira (u=0, v=0)
  direcao: readonly [number, number, number]; // eixo u (largura/linha de corte); normalizado internamente
  normal: readonly [number, number, number];  // normal do plano apontando para o lado visto (= direção de visão)
  janela: { uMin: number; uMax: number; vMin: number; vMax: number }; // recorte em metros
  modo?: 'corte' | 'elevacao';                // padrão 'corte'
  profundidadeMax?: number;                   // limite (m) além do plano; ausente = sem limite
}
```

Quadro ortonormal usado (com `direcao` e `normal` ortogonalizadas):

- `u = direcao / |direcao|` (horizontal da vista, ao longo da linha de corte/elevação);
- `n = normal` ortogonal a `u` (profundidade: `0` = plano de corte; `> 0` = além do plano, lado visto; `< 0` = aquém);
- `v = u × n` (vertical da vista; para vista vertical de seção, `v = (0, 0, 1)`, ou seja, **cota absoluta**);
- `u(p) = (p - origem)·u`, `v(p) = (p - origem)·v`, `profundidade(p) = (p - origem)·n`.

Convenção do motor de seção (`sectionFrame`/`sectionLineOf`): linha em planta `a → b`, observador olha para a
esquerda de `a→b`, então `d = (b-a)/|b-a|`, `n = (-d.y, d.x)`, `u = t` (distância ao longo da linha) e `v = z`.
`planoDaLinhaDeCorte(a, b, depth, opts)` e `planoDaSecaoView(project, view, opts)` (vista reta) montam exatamente esse
plano; `depth` vira o `profundidadeMax` padrão. `planoDaSecaoView` devolve `null` para vista segmentada
(`view.vertices`); `planosDaSecaoView` devolve um plano por trecho com `u` global acumulado (a origem é deslocada de
`-offset·d`), para o chamador projetar cada trecho e juntar as primitivas.

`opts.janela` é obrigatória nesses construtores: quem integra fornece o recorte da vista (ex.: caixa do corte/crop em
metros). `origemZ` opcional define a cota que vira `v=0` (padrão 0).

### Projeção

- `coletarBarrasEstruturais(project, { hidden?, levelIds?, elementos?, maxBarras? })` → `{ barras: BarraComElemento[],
  avisos, truncado }`. Ordena elementos por id (determinístico), considera Column/Beam/Footing e Wall/Slab/Floor com
  `tipo.estrutural === true`, ignora tipos sem `armadura` e chama `gerarArmaduraEstrutural`. `maxBarras` padrão 20 000.
- `projetarBarrasArmadura(barras, plano, { mostrarOcultas?, hidden?, eps?, maxBarras? })` — nível baixo, para barras já
  coletadas (aceita barras manuais/polilinhas).
- `projetarArmaduras(project, plano, opts)` — coleta do projeto inteiro (filtros em `opts`) e projeta.
- `projetarArmadurasDeElementos(project, ids, plano, opts)` — restringe a uma lista de ids.
- `projetarArmadurasDaVista(project, view, opts)` — atalho para `SectionView` reta: aplica `planoDaSecaoView` (modo
  derivado de `view.kind`: `elevation` → `elevacao`, `section` → `corte`) e projeta. Vista segmentada devolve resultado
  vazio com aviso; use `planosDaSecaoView` por trecho.

Retorno (`ResultadoProjecaoArmaduras`):

```ts
{
  primitivas: PrimitivaArmadura[]; // ordem determinística (elemento, barra, segmento)
  dots: PrimitivaDot[];
  linhas: PrimitivaLinha[];
  caixa: { uMin, uMax, vMin, vMax }; // janela usada (m)
  modo: 'corte' | 'elevacao';
  resumo: {
    barrasProcessadas, barrasComPrimitiva, barrasVisiveis, barrasOcultas,
    pesoVisivelKg, pesoOcultoKg, pesoTotalKg,
    primitivas, dots, linhas, primitivasVisiveis, primitivasOcultas,
    porPapel: Record<papel, { barrasVisiveis, barrasOcultas, pesoVisivelKg, pesoOcultoKg }>
  };
  avisos: string[];
  truncado: boolean;
}
```

Cada primitiva traz `id` determinístico (`${barra.id}:s${segmento}:dot|line`), `barraId`, `elementoId`,
`elementoKind?`, `papel`, `face?`, `bitolaMm`, `material`, `estado: 'visivel' | 'oculta'`, `tracejada`,
`motivo: 'corte' | 'projecao'`, `profundidadeM`, além de:

- **dot**: `u`, `v`, `diametroM = bitolaMm / 1000`;
- **line**: `a: {u,v}`, `b: {u,v}`, `espessuraM = bitolaMm / 1000`.

Tudo em **metros** (escala real); a UI converte para pixels/papel e pode impor largura mínima de papel (ex.: 0,13–0,35 mm)
a partir de `bitolaMm`. As cores são sugestão: `corDaPrimitivaArmadura(primitiva, mapa?)` usa
`CORES_PAPEL_ARMADURA` (mesma paleta do 3D), com o longitudinal de **pilar** (`elementoKind === 'column'`) em azul
`#2563eb` (`COR_LONGITUDINAL_PILAR`) e o de **viga** (`elementoKind === 'beam'`) ou sem tipo em vermelho `#e11d48`;
o `mapa` papel → cor (`#rrggbb`/nome) continua sendo override explícito do chamador e vence a categoria. O módulo
devolve `papel`/`elementoKind`/`face`/`bitolaMm` para a UI decidir.

No resumo cada barra com primitiva conta **uma vez**: se tiver qualquer primitiva visível (mesmo que também tenha
oculta, ex.: polilinha que cruza o plano) entra em `barrasVisiveis`/`pesoVisivelKg`; senão em
`barrasOcultas`/`pesoOcultoKg`. `primitivasVisiveis/Ocultas` contam primitivas individualmente.

## Regras de classificação (dot × linha × oculta)

Tolerância padrão `eps = 1e-4 m` (0,1 mm), configurável em `opts.eps`. Para cada **segmento** da polilinha da barra,
com extremos projetados `(u0,v0,d0)` e `(u1,v1,d1)`:

| Situação | Resultado |
|---|---|
| Ambos os extremos no plano (`|d0|,|d1| <= eps`) | **Linha visível** `motivo:'corte'` (recortada pela janela); se a projeção for degenerada (`|p1-p0| <= max(eps,1e-9)`) vira **dot visível** `motivo:'corte'` |
| Extremos em lados opostos com folga (`d0 > eps && d1 < -eps` ou vice-versa) | **Dot visível** `motivo:'corte'` no ponto de interseção com o plano (só se dentro da janela) |
| Um extremo no plano e outro fora | **Dot visível** no extremo do plano (deduplicado por barra dentro de `eps`) + trecho restante projetado como linha (se o extremo estiver além: visível na elevação, oculta no corte só com `mostrarOcultas`; se aquém: descartado no corte, oculta na elevação só com `mostrarOcultas`) |
| Segmento inteiro além do plano (`d0,d1 > eps`) | **Linha** (ou **dot** se a projeção for degenerada, barra paralela à normal) `motivo:'projecao'`; na **elevação** é sempre `visivel`; no **corte** só aparece com `mostrarOcultas: true` como `oculta` |
| Segmento inteiro aquém do plano (`d0,d1 < -eps`) | No **corte**: descartado (fica entre observador e plano de corte, material cortado); na **elevação**: `oculta` só com `mostrarOcultas: true`, senão descartado |
| Segmento totalmente além de `profundidadeMax + eps` | Descartado (fora da profundidade da vista) |

Observações:

- `mostrarOcultas` tem padrão **`false`**. Primitivas `oculta` têm `estado:'oculta'`, `tracejada:true` e `motivo:'projecao'`;
  a UI desenha com tracejado. Na **elevação** (`modo:'elevacao'`, ou `SectionView.kind === 'elevation'`) tudo que está
  além do plano projetado é `visivel` por padrão; na vista de **corte** o que está além só sai como `oculta` com a flag.
- Segmentos quase paralelos ao plano (variação de profundidade pequena em relação ao comprimento) mas com extremos do
  mesmo lado não cruzam o plano: viram linha projetada (visível/oculta conforme o lado), nunca dot. O dot só ocorre em
  cruzamento estrito ou toque/entrada no plano, ou quando a projeção 2D é degenerada (barra vista de ponta, ex.:
  conector de parede paralelo à normal da vista).
- **Barra com vários segmentos**: cada segmento é tratado independentemente; a mesma barra pode gerar **dot + linha**
  (ex.: polilinha que chega ao plano, corre nele e segue além) e vários dots/linhas. Dots repetidos no mesmo ponto da
  mesma barra (vértice compartilhado) são deduplicados dentro de `eps`.
- **Linhas** são recortadas pela janela (Liang–Barsky); **dots** fora da janela são ignorados. Nada é recortado por
  silhueta/oclusão real de outros elementos do modelo (só plano, profundidade e janela).
- Casos usuais: pilar em seção horizontal → longitudinais cortadas viram dots e estribo no plano vira retângulo de
  linhas (estribos acima/abaixo só com `mostrarOcultas`); pilar em elevação → longitudinais verticais e estribos como
  linhas horizontais + dots de ponta; viga em seção transversal → longitudinais dots + estribo do plano em retângulo;
  viga em elevação → longitudinais em linhas + estribos em linhas verticais/dots; parede em corte vertical na face →
  malha da face em linhas e conectores em dots; parede em elevação → malha nas duas faces em linhas e conectores vistos
  de ponta em dots; parede em corte horizontal → malha vertical em dots, malha horizontal do plano e conector em linhas;
  laje/sapata em corte → malha perpendicular vira dots, malha paralela no plano vira linha (paralelas fora do plano só
  como ocultas), arranque da sapata vira linha no plano; aberturas geram barras de contorno (linhas na elevação).

### Picking / detalhe-zoom

- `recortarPrimitivas(primitivas, caixa)` recorta linhas e filtra dots para uma sub-janela, preservando ids/ordem.
- `primitivaNoPonto(primitivas, {u,v}, { toleranciaM?, incluirOcultas? })` devolve a primitiva mais próxima dentro da
  tolerância (padrão 0,02 m), considerando raio da bitola (dot) e espessura (linha); em empate prefere a visível;
  `incluirOcultas` padrão `true`.
- Detalhe/zoom: as primitivas já estão em metros; basta reprojetar com outra `janela`/`eps` ou usar `recortarPrimitivas`.

## Integração no render 2D

O renderer de corte/elevação (tela, e opcionalmente prancha) consome a projeção pura em
`packages/render/src/armaduras/` através de `packages/render/src/section/armaduras.ts`.

### Arquivos e responsabilidades

| Arquivo | O que faz |
|---|---|
| `packages/render/src/section/armaduras.ts` | `ModoArmaduras2D = 'off' \| 'sobrepor' \| 'isolar'`, `SectionArmadurasOptions`, `janelaPadraoDaSecao(section)` (mesma folga de `sectionBox`), `projetarArmadurasDaSecao` (monta o plano com `planosDaSecaoView` a partir da `SectionView` — reta ou segmentada — ou reconstrói a vista de `section.plano` quando só o `SectionResult` está disponível) e `opsDeArmadurasDaSecao` (primitivas → `fills`/`strokes` com as regras visuais abaixo) |
| `packages/render/src/section/build.ts` | `SectionInput.view` (a `SectionView` desenhada) e `SectionInput.armaduras`. Com `sobrepor`, anexa dots/lines ao fim de `fills`/`strokes` (o desenho normal fica intacto); com `isolar`, limpa `fills`/`strokes`/`labels` e deixa só um contorno tênue da silhueta (`theme.inkSoft`, alpha `ALPHA_CONTORNO_ISOLADO = 0.25`) + as armaduras; `off`/ausente não executa nada (lista idêntica à de antes) |
| `packages/render/src/section/frame.ts` | `SectionFrameInput.armaduras` entra na chave (`keyOf`) e é repassado a `buildSectionDrawList`; a `SectionView` sai de `project.views` pelo `sectionId` |
| `apps/web/src/ui/SectionCanvas.tsx` | Lê `useArmadurasVisiveis.getState().modo` e passa `armaduras: { modo }` quando não é `off`; o `ViewportCanvas` já assina `useArmadurasVisiveis` e agenda o novo quadro (inclui o modo na chave da lista, então alternar o modo refaz o corte/elevação) |
| `apps/web/src/ui/ArmadurasHud.tsx`, `ViewportCanvas.tsx`, `ribbon/actions/structure.ts` e `i18n/areas/structural.ts` | O HUD aparece também na vista de corte/elevação e mostra `arm_hud_2d` ("Também vale para cortes e elevações (2D)"); os hints da faixa Estrutura ▸ Armadura citam 3D e 2D |
| `packages/render/src/sheet/viewports.ts` | `sectionPartsOf(p, sectionId, vp, lang, armaduras?)` aceita `SectionArmadurasOptions` opcional para levar as mesmas primitivas à prancha/PDF (convertidas em mm de papel por `partsOf`); sem a opção o resultado é bit a bit o de antes |

### Regras visuais (decisões)

- **Dots**: polígono regular de 16 lados preenchido (`FillOp`), com o **diâmetro real** da bitola em metros
  (`bitolaMm / 1000`), centrado em `(u, v)` da primitiva. O piso de legibilidade entra **só no zoom distante**: se o
  diâmetro real em tela (`diametroM × zoom`) ficar abaixo de `DIAMETRO_MIN_PX_ARMADURA` (2 px), usa `2 px / zoom` em
  metros; de perto o círculo cresce com a bitola real. `diametroMinPx` sobrescreve o piso em px; `diametroMinMm`
  (legado) é um piso opcional em mm de papel (`DIAMETRO_MIN_ARMADURA_MM`), sem efeito se omitido. A cor vem de
  `corDaPrimitivaArmadura` (`CORES_PAPEL_ARMADURA` por papel, com longitudinal de pilar em azul `#2563eb` e de viga
  em vermelho `#e11d48`, e override opcional em `SectionArmadurasOptions.cores`).
- **Linhas**: `StrokeOp` de `a` a `b` (já em `(t, z)` da vista), com a **espessura real** no papel
  (`bitolaMm / escala` mm; via `espessuraDePapel`/`papel` o shader e o canvas aplicam o piso de 1 px em tela),
  cor por papel/categoria (longitudinal de pilar azul, de viga vermelho) e `role = "armadura:{papel}"` para
  depuração/testes. `larguraMinMm` é um piso opcional em mm de papel
  (padrão nenhum; `LARGURA_MIN_ARMADURA_MM = 0.15` só é fallback para bitola inválida/ausente).
- **Ocultas**: `mostrarOcultas` tem padrão `false`. Quando ligado, primitivas `oculta` saem com `alpha = 0.6`
  (`ALPHA_ARMADURA_OCULTA`), linhas com `dash: [5, 3]` px (`DASH_ARMADURA_OCULTA`) e dots mais transparentes;
  a ordenação da lista coloca todas as ocultas antes das visíveis (`fills` e `strokes` preservam essa ordem), então
  elas ficam atrás das visíveis na mesma camada de desenho.
- **Recorte e visibilidade**: a janela padrão é `sectionBox` em metros (`janelaPadraoDaSecao`), configurável por
  `SectionArmadurasOptions.janela`; barras são recortadas por `projetarArmaduras` (Liang–Barsky para linhas, filtro de
  ponto para dots). `hidden` junta o `hidden` da vista (Hide in View) com os elementos cujas categorias estão ocultas
  no estilo (`paint[cat].visible === false`, inclusive tom `hidden`/apresentações); `mostrarOcultas` é ortogonal.
- **Isolar (`isolar`)**: os arrays normais são limpos; fica um contorno tênue de `section.silhouette` (traço de 1 px,
  `theme.inkSoft`, alpha `0.25`) mais as armaduras. **Sobrepor (`sobrepor`)**: desenho normal íntegro + armaduras por
  cima. **Desligado (`off`)**: nada muda.
- **Vistas segmentadas**: `planosDaSecaoView` gera um plano por trecho com `u` global acumulado; as primitivas dos
  trechos são unidas (a janela é a da vista inteira). Elevações usam `modo: 'elevacao'` derivado de `view.kind`.

### Como ativar e testar na tela

1. Abra um projeto com elemento estrutural (pilar, viga, sapata, parede/laje/piso estrutural) cujo **tipo** tenha
   regras de armadura (Estrutura ▸ tipos) e crie/abra um **corte ou elevação** que o atravesse ou veja.
2. Na aba **Estrutura ▸ Armadura**, clique **Mostrar armaduras** (`sobrepor`) ou **Isolar armaduras** (`isolar`). O
   mesmo store global do 3D alimenta o corte/elevação; alternar o modo redesenha a vista. O HUD no canto inferior
   esquerdo mostra o modo ativo, a nota `arm_hud_2d` e a legenda por categoria de cor (Longitudinal (Pilar) azul vs
   Longitudinal (Viga) vermelho quando ambos existem, além dos demais papéis).
3. Com **Isolar**, o desenho normal (paredes, pisos, cotas, textos) some e ficam as barras + contorno tênue. Com
   **Mostrar**, as barras coloridas por papel aparecem sobre o corte; desligar volta ao desenho de sempre.
4. `mostrarOcultas` não tem botão na UI (padrão `false`); para habilitar, passe `armaduras: { modo, mostrarOcultas: true }`
   em `SectionInput`/`SectionFrameInput`/`sectionPartsOf`.

### Pranchas, PDF e DXF

- O pipeline da prancha (`sheet/build.ts` → `sectionPartsOf` → `buildSectionDrawList`) é o mesmo da tela, então a
  opção está **preparada**: `sectionPartsOf(p, sectionId, vp, lang, { modo: 'sobrepor' })` já devolve fills/paths em mm
  de papel das armaduras (dashes viram `dashMm` ≥ 1 mm). Porém `buildSheetDrawList` e o cache `viewportPartsCached`
  ainda chamam `sectionPartsOf` sem a opção (chave do cache não inclui armaduras): **pranchas/PDF/DXF seguem sem
  armaduras por padrão**. Habilitar exigiria expor a opção no modelo de prancha/vista e incluir no `viewportPartsKey`.
- DXF: o exportador atual (`packages/io/src/dxfSection.ts`) monta a geometria direto do `SectionResult` do motor, não
  do `PlanDrawList`; não há integração de armaduras no DXF. Se for necessário, os círculos/unidades devem ser
  desenhados como polilinhas fechadas de 12–16 lados (ou `CIRCLE`) e linhas como `LINE`/polilinha tracejada a partir
  das mesmas primitivas.

### Filtros e exportação do pacote

- `hidden` recebe os ids ocultos já resolvidos pela vista (Hide in View/categoria da prancha) e a integração ainda
  filtra as categorias ocultas do estilo; `elementos`/`levelIds` continuam disponíveis na API pura
  (`projetarArmaduras`/`projetarArmadurasDaVista`).
- `packages/render/src/index.ts` exporta a API 2D (projeção, tipos, `SectionArmadurasOptions`, `opsDeArmadurasDaSecao`,
  etc.) sem colidir com o overlay 3D: `PAPEIS_ARMADURA`, `CORES_PAPEL_ARMADURA`, `corDoPapelArmadura` e
  `ResumoPapelArmadura` continuam vindo de `model3d/armaduraOverlay.ts`; o resumo 2D sai como
  `ResumoPapelArmaduraProjecao`.

## Limitações atuais

- **Pranchas/PDF/DXF**: a tela (cortes/elevações) está integrada; pranchas/PDF/DXF só têm a opção preparada em
  `sectionPartsOf` (desligada por padrão, fora do cache/`buildSheetDrawList`) e o DXF não consome `PlanDrawList`.
- Sem cotas, legendas, etiquetas de bitola, ganchos/dobras precisos, comprimento de ancoragem, emendas ou detalhamento
  normativo — herda a geração simplificada de `19-estrutura-armaduras.md`.
- Sem exportação/leitura IFC; sem verificação normativa ou dimensionamento.
- Sem oclusão/silhueta 3D real (uma barra não é escondida por paredes/lajes na frente); a classificação usa apenas o
  plano de corte/elevação, o lado (além/aquém), `profundidadeMax` e a janela 2D.
- Dots usam o diâmetro real da bitola (`bitolaMm/1000` m), com piso visual de 2 px só no zoom distante (não há mais
  piso fixo de 1 mm de papel por padrão); linhas usam a espessura real no papel (`bitolaMm / escala` mm), com o piso de
  1 px em tela do próprio shader/canvas. Em escalas muito pequenas o desenho continua sendo uma visualização, não um
  detalhamento de armação.
- Sem representação de raio de dobra, ganchos ou soldas; a barra é sempre polilinha de eixo (no 3D o modelo já densifica
  dobras/ganchos e a camada sólida 3D só desenha tubos contínuos sobre a polilinha recebida).

## Testes

- Integração 2D no render: `npx vitest run packages/render/src/section/armaduras.test.ts` (12 testes) — `off` idêntico,
  sobrepor (dots/linhas/cores/posições), elevação (longitudinal de pilar azul `#2563eb`), isolar (contorno tênue),
  `mostrarOcultas` tracejado, `hidden` e categoria oculta, recorte por janela, diâmetro real do dot/piso em px no zoom
  distante e espessura real das linhas, pilar/viga/parede/laje/piso/sapata no mesmo pipeline, DrawList com pilar
  azul vs viga vermelha, vista segmentada e `sectionPartsOf` opcional.
- Projeção pura: `npx vitest run packages/render/src/armaduras/projecao.test.ts`: pilar (seção horizontal com estribo no
plano, `mostrarOcultas`, elevação, longitudinal azul `#2563eb`), viga (seção transversal em x=2, elevação, longitudinal
vermelha `#e11d48`), parede (corte horizontal, corte vertical
na face com conector em dot, elevação com conectores em dots, abertura com barras de contorno), laje e piso (corte
vertical com dots/linha, `mostrarOcultas`, recorte pela janela, profundidade), sapata (malha/arranque/outline e aviso de
arranque sem pilar), barra multi-segmento gerando dot+linha, plano inválido sem lançar, filtros por nível/hidden/
elementos, determinismo (inclusive ordem de chaves invertida), convenção de `planoDaLinhaDeCorte`/`SectionView`
(inclusive segmentada), cores, picking e recorte de detalhe.


## Faces, camadas e pele

As primitivas 2D são geradas a partir das barras de `gerarArmaduraEstrutural`, portanto pilares com 4 faces/cantos/camadas, vigas com camadas explícitas e armadura de pele (laterais) aparecem automaticamente nos cortes e elevações com as posições reais do modelo.
