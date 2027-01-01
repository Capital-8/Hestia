# Hestia: o que melhorar no criador de móveis

31 de dez. de 2026

O criador monta bem a forma do móvel. O que falha é o que vem depois: guardar o trabalho e levar o corte, a compra e a furação para a oficina. São 39 itens, e 20 deles se resolvem em horas cada um.

## Por onde começar

**O erro mais grave é perder móvel salvo.** Depois de reabrir o Hestia, o primeiro móvel novo recebe o mesmo nome interno do primeiro da sessão anterior. Ao guardar, ele apaga o antigo de “Meus modelos” sem avisar.

Os três ajustes mais rápidos com mais efeito:

1. **Nome interno único (item 1):** nenhum móvel novo apaga um salvo.
2. **Lista de peças sem repetição (item 3):** as mesas e cadeiras novas aparecem com o dobro de peças. Vale corrigir antes de as peças novas irem para a main.
3. **Chapa nas portas e nos fundos (item 4):** hoje eles ficam fora do plano de corte e do custo.

Os itens de motor são contas. Hoje elas estão em TypeScript, e não achei versão em Rust do plano de corte, da lista nem da furação. Nesses itens, a sugestão é fazer a conta certa direto em Rust.

## O que já foi corrigido

Os itens 1, 3 e 4 estão prontos no ramo `feat/criador-correcoes`, sem nada na main. A coluna “O que acontece hoje” descreve como era antes.

| Item | Antes | Agora |
| --- | --- | --- |
| 1. Móvel novo | Depois de reabrir, a cadeira nova apagava o sofá salvo | Os dois ficam. Se um móvel bater com outro do projeto, há o botão “Carregar como nova” |
| 3. Lista de peças | Mesa de jantar nova com 18 peças | 9 peças. O custo não muda, porque as repetidas não tinham preço |
| 4. Chapa | Balcão de 80 cm com 2 portas: R$ 172,03 de chapa | R$ 253,70, com todas as peças no plano |

**Móveis já salvos não mudam sozinhos.** A chapa aparece quando você muda cor, medida, divisão, porta ou gaveta no criador. Peça solta do armário precisa ser religada antes. Móvel da biblioteca que já está num projeto precisa ser inserido de novo.

**Falta decidir:** com a chapa certa, duas portas do mesmo tamanho e cores diferentes caem numa linha só da lista, com a primeira cor. Separar por cor é uma linha no motor.

**Fundo grande:** num roupeiro de 2,40 × 2,50 m, o fundo inteiro não cabe na chapa de 2750 × 1850, e agora o plano mostra isso.

## Rápidos: horas cada um

| Nº | O quê | O que acontece hoje | O que seria melhor | Tipo e lugar |
| --- | --- | --- | --- | --- |
| 1 | **✅ Feito: móvel novo apagava o salvo** | Salvei “Sofá da Ana”, reabri e salvei “Cadeira do Beto”: só sobrou a cadeira. Num projeto com 3 sofás há aviso, mas “Substituir” virou os 3 em cadeiras. `familiaNovo.ts:136` | Nome interno único e a opção “Carregar como nova” | Erro, tela |
| 2 | **Diz que salvou sem ter salvo** | Com o espaço do navegador cheio, a tela confirmou e no disco ficou a versão antiga. `meusModelos.ts:33` | Conferir o que foi gravado e oferecer salvar em arquivo | Erro, tela |
| 3 | **✅ Feito: lista repetia as peças** | Mesa de jantar: 9 peças viram 18, com 8 pés e 2 tampos. Na main isso atinge 8 famílias. Com as peças novas são 50, e 26 delas são móveis. `FamiliaLista.tsx:76` | Contar só as peças de corte quando o 3D detalhado as substitui | Erro, tela |
| 4 | **✅ Feito: portas, frentes e fundos sem chapa** | Nos 8 modelos de partida, 42 de 49 ficam fora do plano e do custo. Balcão de 80 cm: R$ 172 de chapa; com tudo, R$ 254. `caixaria.ts:83` | Nascer com chapa, separada da cor. Móvel salvo ganha a chapa quando você edita uma peça dele | Erro, dados |
| 5 | **Espelhar não espelha os furos** | Só a posição muda. O furo e a fita ficam no lado original. `edicaoPecas.ts:132` | Espelhar também furos, rasgos e fita | Erro, dados |
| 6 | **Fechar a janela perde a edição** | O aviso do navegador só olha o projeto, não o criador. Ctrl+S não faz nada no criador. `App.tsx:623` | Salvar sozinho a cada poucos segundos | Erro, tela |
| 7 | **“Meus modelos” pode ser zerado** | Uma lista gravada por versão mais nova é lida como vazia, e o próximo salvar apaga tudo. Desfazer o segundo salvar apaga o modelo. `meusModelos.ts:20` | Nunca gravar por cima do que não conseguiu ler | Erro, tela |
| 8 | **Recuperação do projeto para em silêncio** | O cálculo de tamanho ignora os móveis: estimou 0 num projeto de 8,2 milhões de caracteres. A gravação falha sem aviso. `meshArrays.ts:202` | Contar os móveis e avisar quando não couber | Erro, dados e tela |
| 9 | **Arquivo da cama não reabre** | A cama do gerador sai com 11,0 milhões de caracteres, e o limite é 5. A cortina do gerador sai com 7,6. `arquivo.ts:29` | Gravar sem os recuos: a cama cai para 4,3 e cabe por pouco. Aliviar o lençol resolve de vez | Erro, dados |
| 10 | **Fita descontada da medida errada** | Porta 700 × 400 com fita de 2 mm nos lados compridos sai 696 × 400. O certo é 700 × 396. `planoCorte.ts:430` | Descontar da largura, e mostrar medida final e de corte lado a lado na lista | Erro, motor |
| 11 | **Módulo girado erra fita e veio** | Armário de canto em L: na ala lateral, a fita da base fica no lado curto. `aninhadosGeometria.ts:102` | Girar fita e veio junto com a peça | Erro, motor |
| 12 | **Ferragens somadas errado no projeto** | 4 dobradiças comuns e 4 com amortecedor viram “Dobradiça × 8”. `orcamento.ts:199` | Somar pelo código do produto | Erro, motor |
| 13 | **Dobradiça do tipo errado** | Porta embutida sai com dobradiça reta. Portas empilhadas na lateral de fora saem com curva. `caixariaFrentesCompilar.ts:84` | Reta, curva ou supercurva conforme a montagem | Erro, motor |
| 14 | **Corrediça não segue a medida** | Gaveta feita por espaço: móvel de 56 cm dá caixa de 489 mm; de 45 cm, 379 mm. O código é sempre o da corrediça de 450. `caixariaGavetasVao.ts:69` | Caixa no comprimento de venda e código certo. O catálogo precisa das outras medidas | Erro, motor e dados |
| 15 | **Redividir apaga as gavetas** | Passar de 3 para 4 partes levou o móvel de 31 para 8 peças e deu como certo. `caixaria.ts:311` | Manter o que já existe ou perguntar antes | Erro, dados |
| 16 | **“Preparar” põe uma caixa sobre a outra** | Armário baixo da biblioteca: 11 peças viram 16, com laterais e base repetidas. 35 das 36 famílias de marcenaria estão nesse caso. | Esconder o botão nelas e abrir o modelo de partida parecido | Erro, tela |
| 17 | **Peça nova nasce deitada e sem chapa** | Travessa, divisória e rodapé nascem como um tampo do tamanho do móvel, com custo zero. `familiaPeca.ts:32` | Nascer na posição e na medida de cada uma, já com chapa | Erro, tela |
| 18 | **“Refazer estofado” perde detalhe** | As almofadas dos dois sofás caem de 3.736 para 2.264 triângulos. O botão refaz todos os estofados, não só o escolhido. | Guardar a receita completa e refazer só o escolhido | Erro, dados |
| 19 | **Falta começar do zero** | “Em branco” abre um armário cujas laterais, base e topo não podem ser apagados. | Um começo vazio para mesa, banco e peça livre | Ferramenta que falta, tela |
| 20 | **Lista aberta no Excel** | O arquivo sai sem a marca que o Excel usa para ler acentos. Não abri no Excel. | Pôr a marca, como o Hestia já faz nas tabelas do projeto | Passo a mais, tela |

## Médios: de um a três dias cada um

| Nº | O quê | O que acontece hoje | O que seria melhor | Tipo e lugar |
| --- | --- | --- | --- | --- |
| 21 | **Chapas do móvel num lugar só** | Trocar a espessura pede uns 6 cliques, numa tabela de 12 colunas. Digitar 25 numa lateral deixa a peça de 25 mm na chapa de 18. | Corpo, portas, tampo e fundo, cada um com chapa e cor. Trocar a espessura é trocar a chapa | Ferramenta que falta, tela e dados |
| 22 | **Catálogo some ao fechar** | Chapas, fitas e preços próprios duram só a sessão e não chegam ao orçamento do projeto. | Guardar no projeto e como padrão seu | Erro, dados |
| 23 | **Atualizar da biblioteca** | O projeto guarda a versão antiga da peça, até para inserções novas. Não há botão que atualize. | Botão “Atualizar da biblioteca”, com a lista do que muda | Ferramenta que falta, tela e dados |
| 24 | **Avisos de oficina** | Passam sem aviso: porta única de 1,23 × 2,75 m, prateleira de 18 mm em vão de 1,20 m e 3 portas sem divisória para a do meio. | Avisar antes do corte e apontar a peça. Os limites seriam os seus | Ferramenta que falta, motor |
| 25 | **Duas conferências discordam** | Gaveta embutida: a tela acusa 15 problemas e a da IA aprova. Portas vizinhas geram alarme falso. | Uma conferência só, igual para a tela e a IA | Erro, motor |
| 26 | **Etiqueta por peça** | Há um cartão por linha, sem móvel nem número, e sem botão de imprimir. No plano, a lateral direita sai como “Lateral esquerda #2”. | Uma etiqueta por peça, com o mesmo número na lista, no plano e no arquivo de máquina | Ferramenta que falta, motor e tela |
| 27 | **“Trocar peça” quebra a peça** | 1.320 de 1.584 trocas testadas deixam erro ou somem com a peça, porque a fórmula cita medidas do outro móvel. | Trazer a medida junto ou gravar o número | Erro, dados |
| 28 | **Mexer em várias peças** | Dá para marcar várias, mas apagar, duplicar, material e fita agem só na última. | Aplicar a todas as marcadas, num só desfazer | Ferramenta que falta, tela |
| 29 | **Arquivo sem os módulos de dentro** | Uma cozinha com módulo próprio tinha 10 peças. Aberta em outro lugar, 5, sem aviso. | Levar os módulos no mesmo arquivo | Erro, dados |
| 30 | **Porta de correr e rodapé** | Na fachada, as folhas de correr têm folga zero, e o puxador de trás bate na da frente. O rodapé recuado é uma tábua só, na frente. | Seguir um trilho e um rodapé reais. Antes de desenhar, é preciso uma referência de fabricante | Erro, motor |
| 31 | **Cavilhas automáticas** | Prateleiras na mesma altura furam a divisória dos dois lados, 12 + 12 mm em chapa de 18. Também furam a corrediça de metal. | Até corrigir, avisar que é experimental | Erro, motor |
| 32 | **Peça e ferragem avulsas** | A IA não cria peça de corte, símbolo nem ferragem. A tela também não acrescenta ferragem solta. | Ações para criar peça e ferragem, na tela e na IA | Ferramenta que falta, dados e tela |
| 33 | **Material com decisões demais** | A aba Acabamento tem 8 seletores e mostra nomes internos, como “raiz” e “v1”. Trocar o material não troca a chapa. | Quatro escolhas: corpo, frentes, tampo e fundo | Passo a mais, tela |

## Grandes: uma semana ou mais

| Nº | O quê | O que acontece hoje | O que seria melhor | Tipo e lugar |
| --- | --- | --- | --- | --- |
| 34 | **Furação das ferragens** | Os armários saem sem nenhum furo: nem copo de dobradiça, nem corrediça, pino, minifix ou rasgo do fundo. Os furos de dobradiça e puxador já estavam previstos em `editor-moveis-e10.md`. | Furar conforme a ferragem escolhida, nas duas peças que se encontram | Ferramenta que falta, motor |
| 35 | **Conjuntos e módulos dentro do móvel** | A mesa com cadeiras guarda uma cópia do 3D: mudar a mesa não muda o conjunto. Uma mesa posta dentro de outro móvel perde o 3D detalhado e as 3 linhas de ferragem. | O conjunto usar a peça de verdade | Erro, motor |
| 36 | **Arrastar e encaixar peça solta** | Só as peças de armário se arrastam. Mesa e estante livre pedem fórmula no Avançado. | Arrastar, encostar e alinhar qualquer peça | Ferramenta que falta, tela e motor |
| 37 | **Arquivo para máquina de corte** | O DXF omite os furos de borda sem avisar (54 de 108 no balcão, com as cavilhas ligadas), não traz profundidade e inclui puxadores. | Um arquivo por chapa já arranjada, com diâmetro e profundidade por camada | Erro e ferramenta que falta, motor |
| 38 | **Uniões de madeira** | Não há espiga, minifix com furo, parafuso nem corte a 45°. Meia-madeira só com dois recortes à mão. | Escolher a união e as duas peças saírem prontas | Ferramenta que falta, motor e tela |
| 39 | **Regras da sua oficina** | Espessura, folgas, tipo de fundo e rodapé são escolhidos móvel por móvel. | Salvar um conjunto com nome e aplicar a um móvel ou a todos | Ferramenta que falta, dados e tela |

## Comparação com programas de marcenaria

Só as ideias entram aqui, nada de código. As páginas foram lidas em 31 de dezembro de 2026.

| Ideia | Como os outros fazem | Item |
| --- | --- | --- |
| Fita na medida de corte | O [Mozaik](https://mozaik.support.cyncly.com/hc/en-us/articles/43567545837585) tira a fita da largura: peça de 400 mm com 2 mm em cada lado comprido é cortada com 396 | 10 |
| Regras da oficina | O [Promob](https://suporte.promob.com/hc/articles/31122012014225) guarda configurações de altura, espessura e folgas, e aplica aos próximos, aos escolhidos ou a todos | 39 |
| Etiqueta | O [Cut Pro](https://suporte.promob.com/hc/en-us/articles/31121340266641-Cut-Pro-Label-Editor) põe cliente, projeto, módulo, número da peça e código de barras | 26 |
| Furação em fileira | O [PolyBoard](https://wooddesigner.org/using-the-32mm-system-with-polyboard-cabinet-software/) fura com 5 mm a cada 32 mm, em geral a 37 mm da borda, e desloca a dobradiça que bate na prateleira | 34 |
| Sobras de chapa | O [OpenCutList](https://docs.opencutlist.org/features/parts/parts-list/cutting-diagrams.md) usa as sobras que você informa e marca quais vale guardar | Sem item; fica para depois |
| Medidas de corrediça | A [Hettich KA 4532](https://shop.hettich.com/do_EN/F%C3%BChrungssysteme/Kugelausz%C3%BCge/Seitliche-Montage/Kugelauszug-KA-4532-Silent-System%2C-Seitenmontage%2C-Abmessungen-%28H-x-B%29-46-x-12%2C7-mm%2C-450/p/9114275) vai de 300 a 700 mm, de 50 em 50, com 12,7 mm de cada lado. A de 450 pede 454 mm de fundo livre | 14 |

## Para você conferir na tela

A tela do Hestia não foi aberta nesta análise. Estes pontos só dá para julgar olhando:

- [ ] **Aviso de chapa:** abra um balcão, vá em Montagem, Lista de peças e plano. O aviso de peças sem chapa chama atenção?
- [ ] **Aba Acabamento:** num notebook, quanto é preciso rolar até Fita e Ferragens?
- [ ] **Preparar o móvel:** num armário baixo da biblioteca, o botão mostra peças uma sobre a outra?
- [ ] **Apagar várias:** marque 3 peças e aperte Delete. Some só uma?
- [ ] **Folga quebrada:** digite 2,5 na folga da porta. O campo mostra 3?
- [ ] **Barra de cima:** o nome do móvel e os avisos cabem ou ficam cortados?

## Fora da lista de propósito

- **Já corrigido nos ramos novos:** veio da peça, fórmulas dos painéis, edredom, nomes dos lados da fita, fita na frente dos móveis do criador, travessa da frente e rodapé.
- **Já recusado nas decisões do projeto:** assistente “módulo em 2 minutos”, comandos de alinhar e fechar vãos no projeto, fechamento automático, tirar a lateral repetida e giro fora de 90° nos módulos.
- **Adiado:** orçamento. O custo de hoje cobra chapa por m² mais 15%, não por chapa inteira, e não inclui mão de obra.

A fita em todas as bordas à vista foi feita depois deste estudo, no ramo `feat/biblioteca-marcenaria`.

## O que já funciona bem

- Folga lateral de 13 mm nas gavetas e quantidade de pés conforme o tamanho.
- Plano de corte respeita o veio, a serra e o refilo, e mostra a peça que não cabe na chapa.
- Soma de áreas e de metros de fita bate com a conta feita à parte.
- Desfazer guarda 200 passos. Renomear uma medida corrige as fórmulas que a usam.
- Recusas em português e quase sempre claras.

## Como foi testado

Montei pelo código roupeiro, balcão, gaveteiro, estante, painel de TV, mesa, escrivaninha e banco estofado. Usei o ramo que junta os quatro lotes, no commit `c72cc6d3`, sem mudar nada nele. Repeti os erros principais num segundo teste.

O que não deu para verificar:

- **Na tela:** aparência, cliques reais e o limite de espaço num navegador de verdade, que foi simulado.
- **Na oficina:** se a gaveta interna bate na porta aberta ou na dobradiça.
- **Limite de prateleira:** não achei um vão máximo publicado por fabricante de MDF. O valor do aviso precisa vir de você.
- **Dinabox e Gabster:** não achei manual público que servisse.
- **Prazos:** horas, dias e semanas são estimativas de tamanho, feitas lendo o código.
