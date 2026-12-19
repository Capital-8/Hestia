# Armaduras em cortes e elevações (projeção 2D pura)

Módulo **novo e isolado** em `packages/render/src/armaduras/` que projeta as barras paramétricas de
`gerarArmaduraEstrutural` (`@hestia/model`) para **cortes e elevações 2D**, em metros no plano da vista. É puro:
sem `THREE`, DOM, canvas, pixels ou dependência de engine em tempo de execução; não altera o projeto e não lança em
plano/elemento inválido (devolve `avisos` e resultado vazio).

Estado: **biblioteca pronta e testada**; a **integração visual** no renderer de cortes/pranchas ainda não foi feita
(o orquestrador exporta em `packages/render/src/index.ts` e liga em `section/build.ts`/`sheet/viewports.ts`; a
visualização 3D nativa segue no `armaduraOverlay.ts`, ver `21-visualizar-armaduras.md`). Consulte também
`19-estrutura-armaduras.md` (geração das barras) e `20-armaduras-ui.md` (edição das regras).

## Arquivos

| Arquivo | Conteúdo |
|---|---|
| `tipos.ts` | Tipos públicos, constantes (`EPS_PROJECAO_ARMADURA = 1e-4`, `MAX_BARRAS_PROJECAO_ARMADURA = 20_000`), `CORES_PAPEL_ARMADURA`, helpers de cor |
| `plano.ts` | `PlanoDeVista`, validação/normalização do quadro, projeção de ponto, recorte de segmento, construtores a partir de linha de corte/`SectionView` |
| `coleta.ts` | `coletarBarrasEstruturais(project, opts)`: filtra elementos estruturais e chama `gerarArmaduraEstrutural` |
| `projecao.ts` | `projetarBarrasArmadura`, `projetarArmaduras`, `projetarArmadurasDeElementos`, `projetarArmadurasDaVista` |
| `resumo.ts` | Montagem do resultado e totais (barras visíveis/ocultas, peso, por papel) |
| `selecao.ts` | `recortarPrimitivas` (detalhe/zoom) e `primitivaNoPonto` (picking) |
| `index.ts` | Reexporta o módulo (importe por `packages/render/src/armaduras/index.ts`, não pelo índice do pacote ainda) |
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
  CORES_PAPEL_ARMADURA, PAPEIS_ARMADURA, corDoPapelArmadura, corDaPrimitivaArmadura,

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
a partir de `bitolaMm`. As cores são sugestão: `corDaPrimitivaArmadura(primitiva, mapa?)` usa `CORES_PAPEL_ARMADURA`
(mesma paleta do 3D) ou o `mapa` papel → cor (`#rrggbb`/nome); o módulo devolve `papel`/`face`/`bitolaMm` para a UI decidir.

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

## Integração futura (renderer 2D, prancha/PDF e DXF)

1. **Corte/elevação na tela e na prancha** (`packages/render/src/section/build.ts`, `sheet/viewports.ts`):
   - já existem `SectionResult` e `SectionLine`/`SectionView` (`sectionLineOf(p, view)`); use a caixa do corte/crop
     (`section.zMin..zMax`, largura `section.length` ou o recorte da vista) para montar `janela` em metros;
   - chame `planoDaSecaoView(pp, view, { janela })` (ou `planosDaSecaoView` por trecho) —
     `pp` é o projeto com escala/gráficos se necessário; a projeção das armaduras não depende da escala;
   - `projetarArmaduras(p, plano, { hidden: input.hidden, mostrarOcultas: opcaoUI })`;
   - converta cada `PrimitivaDot` em pequeno polígono/círculo (`diametroM`, centrado em `(u,v)`) e cada `PrimitivaLinha`
     em `StrokeOp`/`Path`: largura visual derivada de `espessuraM`/`bitolaMm` (com mínimo de papel), cor sugerida ou
     substituta da categoria/visão, `dash` quando `estado === 'oculta'`; a lista já está em `(t,z)` da vista (para
     `planoDaSecaoView`, `u=t`, `v=z`), então encaixa direto na coordenada do `buildSectionDrawList` e no
     `SheetDrawList` (mm de papel via `toPaper`/escala da prancha). Desenhe antes/depois da geometria conforme a
     hierarquia desejada (sugestão: barras visíveis após os contornos do corte, ocultas atrás/destacadas).
   - Para PDF/DXF, use as mesmas primitivas no pipeline atual de `SheetDrawList`/`plan` (círculos como polilinhas
     fechadas de 12–16 lados ou entidades CIRCLE no DXF; linhas como `paths`/`LINE`, tracejado para ocultas).
2. **Filtros**: `hidden` recebe os ids ocultos já resolvidos pela vista (Hide in View/categoria da prancha);
   `levelIds` restringe níveis; `elementos` restringe ids específicos. Não há estado global nem cache neste módulo.
3. **Exportação `packages/render/src/index.ts`**: reexportar `./armaduras/index.ts` no mesmo ponto da integração;
   o módulo não importa `three`, DOM ou `model3d/`.
4. **UI/3D**: a visualização 3D (`model3d/armaduraOverlay.ts`) continua independente; a legenda/HUD pode reutilizar
   `CORES_PAPEL_ARMADURA`/`corDaPrimitivaArmadura` para manter a mesma paleta em 2D e 3D.

## Limitações atuais

- **Sem integração visual ainda**: este módulo apenas devolve primitivas; o renderer de cortes/pranchas, PDF e DXF
  ainda não as consome (integração pendente do orquestrador; o 3D está sendo trabalhado em paralelo por E3).
- Sem cotas, legendas, etiquetas de bitola, ganchos/dobras precisos, comprimento de ancoragem, emendas ou detalhamento
  normativo — herda a geração simplificada de `19-estrutura-armaduras.md`.
- Sem exportação/leitura IFC; sem verificação normativa ou dimensionamento.
- Sem oclusão/silhueta 3D real (uma barra não é escondida por paredes/lajes na frente); a classificação usa apenas o
  plano de corte/elevação, o lado (além/aquém), `profundidadeMax` e a janela 2D.
- Vista de corte **segmentada** (`SectionView.vertices`) não é combinada automaticamente por
  `projetarArmadurasDaVista`; use `planosDaSecaoView` e junte as primitivas dos trechos (o `u` já vem global).
- Dots usam o diâmetro real da bitola (`bitolaMm/1000` m); em escalas pequenas (1:100) podem ficar minúsculos — a UI
  deve aplicar um tamanho mínimo de papel/tela, se desejado.
- Sem representação de raio de dobra, ganchos ou soldas; a barra é sempre polilinha de eixo.

## Testes

`npx vitest run packages/render/src/armaduras/projecao.test.ts` (19 testes): pilar (seção horizontal com estribo no
plano, `mostrarOcultas`, elevação), viga (seção transversal em x=2, elevação), parede (corte horizontal, corte vertical
na face com conector em dot, elevação com conectores em dots, abertura com barras de contorno), laje e piso (corte
vertical com dots/linha, `mostrarOcultas`, recorte pela janela, profundidade), sapata (malha/arranque/outline e aviso de
arranque sem pilar), barra multi-segmento gerando dot+linha, plano inválido sem lançar, filtros por nível/hidden/
elementos, determinismo (inclusive ordem de chaves invertida), convenção de `planoDaLinhaDeCorte`/`SectionView`
(inclusive segmentada), cores, picking e recorte de detalhe.
