# Hestia: montar qualquer móvel do zero no criador

1 de jan. de 2027

> O protótipo que este estudo sugere já foi feito. Está no ramo `proposta/criador-avancado`, em
> `docs/propostas/criador-avancado/prototipo`.

**Isto é uma proposta, e nada foi mudado no Hestia.** O criador teria dois modos. O **Fácil** continua configurando como hoje. O **Avançado** passa a modelar de verdade, direto no 3D, e só substitui o atual se você aprovar.

- **O que dá para fazer:** montei dez objetos do vazio ao pronto, de sofá e split a carro e cortina. Dos 46 passos desenhados, 38 são modelar e 8 são configurar.
- **O que já existe:** as formas destes desenhos saíram do motor do Hestia. O que falta quase sempre é a ferramenta na tela, porque hoje muita coisa só se faz por número ou pela IA.
- **O que continua difícil:** carro visto de muito perto, pregas naturais de tecido e molde exato de estofado curvo.
- **Ordem:** as falhas ficam por último, na etapa 8.

## Os dois modos

Hoje quase tudo é configuração. O botão Básico e Avançado já existe, mas o Avançado atual só mostra mais números, fórmulas e formas soltas.

|  | Fácil | Avançado |
| --- | --- | --- |
| Para quem | Quem quer um móvel padrão rápido | Marceneiro experiente ou quem modela em 3D |
| Como se trabalha | Escolhe medidas, portas, gavetas e cores | Desenha, puxa, corta, encosta e une no 3D |
| Começa de | Um armário ou peça da biblioteca | Vazio, ou qualquer móvel do Fácil |
| O que muda nele | Nada | Tudo nesta proposta |

### A tela do Avançado

![Tela proposta do modo Avançado: ferramentas à esquerda, sofá em 3D com o braço sendo puxado, vistas de frente, lado e planta embaixo, medidas e relações à direita](../imagens/proposta-avancado/tela.jpg)

É um ambiente só. Clicar numa face vira a câmera de frente para ela e apaga um pouco o resto, para desenhar com calma. As vistas de frente, lado e planta ficam embaixo e também aceitam desenho. Só a conferência e a produção abrem à parte.

### Como um móvel passa de um modo para o outro

![Um armário configurado no Fácil ganha tampo curvo e pés torneados no Avançado e volta ao Fácil, onde muda de largura e de cor](../imagens/proposta-avancado/ponte.jpg)

Testei isso no motor de hoje. Um armário com gavetas e portas ganhou um tampo curvo e pés torneados. Depois mudei a largura de 1200 para 1600 e a cor das frentes: tudo acompanhou, sem erro. As contas que prendem o tampo à largura eu escrevi por código. No Avançado, elas nasceriam do gesto.

| Depois de modelado, no Fácil ainda dá para | E não dá para |
| --- | --- |
| Mudar largura, altura e profundidade | Redesenhar a peça modelada |
| Trocar material e cor | Apagar uma peça que sustenta outra |
| Trocar portas, gavetas e prateleiras do armário | Trocar a estrutura de uma lateral que foi redesenhada |
| Usar as medidas que quem modelou marcou como “vira opção” | Mudar uma forma que virou malha, a não ser por tamanhos prontos |

A peça modelada aparece no Fácil com a marca “modelada” e um botão que a abre no Avançado. Nada se perde ao ir e voltar.

## Como estudei

### Os objetos de prova

Escolhi objetos difíceis, e não uma lista de ferramentas. Cada um obriga o criador a saber algo novo. Juntos, cobrem nove jeitos de construir:

| Jeito de construir | Objeto de prova | Serve também para |
| --- | --- | --- |
| 1. Chapa | Armário | Cômoda, estante, painel, balcão |
| 2. Barra | Cadeira | Mesa, cama, arara, pergolado, bicicleta |
| 3. Estofado | Sofá | Poltrona, puff, cabeceira, cama estofada |
| 4. Aparelho | Ar-condicionado | Condensadora, geladeira, fogão, lavadora, TV |
| 5. Louça e peça moldada | Cuba | Vaso sanitário, banheira, cadeira concha |
| 6. Torneado e tubo curvo | Luminária | Torneira, panela, vaso |
| 7. Carroceria | Carro | Barco, cabine de caminhão, carenagem de moto |
| 8. Pano e planta | Cortina e planta | Toalha, manta, arranjo |
| 9. Conjunto | Mesa com seis cadeiras | Cozinha inteira, sala de reunião |

### Os gestos que se repetem

Separei cada objeto em passos e contei em quantos dos dez cada gesto aparece. O que aparece em muitos vira ferramenta principal. O resto só surge quando a peça pede.

| Gesto | Em quantos dos 10 | Onde fica |
| --- | --- | --- |
| Mover e encostar | 10 | Principal |
| Desenhar linha ou curva | 9 | Principal |
| Repetir e espelhar | 8 | Principal |
| Puxar | 6 | Principal |
| Cortar | 4 | Principal |
| Girar meio perfil | 4 | Principal |
| Barra e tubo | 4 | Principal |
| Unir, com a usinagem | 3 | Principal, por causa da marcenaria |
| Casca por linhas e cortes | 3 | Forma livre |
| Estofar | 2 | Forma livre |
| Pano | 1 | Forma livre |
| Ponto de ligação e grelha | 2 | Só em aparelho e louça |

### O que aproveitar de cada programa

Só a ideia, nenhum código.

| Programa | O que ele faz bem | O que trazer | O que evitar |
| --- | --- | --- | --- |
| SketchUp | [Puxa uma face e digita a medida; empurrar até o outro lado fura](https://help.sketchup.com/en/sketchup/pushing-and-pulling-shapes-3d) | É o gesto principal do Avançado | A peça não guarda por que está ali |
| Fusion | [A medida escrita no desenho manda no tamanho](https://help.autodesk.com/cloudhelp/ENU/Fusion-Sketch/files/SKT-SKETCH-CREATE-DIMENSIONS.htm) | Medida editável em qualquer linha | Exigir que tudo esteja travado antes de seguir |
| Rhino | [Superfície que nasce de linhas](https://www.rhino3d.com/docs/guides/user-guide/create-surfaces/) e [muda quando a linha muda](https://docs.mcneel.com/rhino/9/help/en-us/commands/history.htm) | Carroceria, cuba e concha por linhas | A ligação se quebra ao mover a superfície |
| Blender | Malha que se alisa e espelha sozinha enquanto se edita | Ajuste fino de estofado e carroceria | Muitos comandos à vista de uma vez |

Não consegui abrir o manual do Blender. Essa linha é conhecimento geral meu, e a coluna do que evitar é opinião minha.

## Como se faz cada tipo

As formas saíram do motor do Hestia. As linhas, setas e etiquetas são a tela proposta. Em cada quadro, a etiqueta verde diz “modela” e a cinza diz “configura”.

### 1. Chapa: um armário

![Armário em quatro quadros: base desenhada e puxada, volume que vira painéis, peças nos vãos, portas e gavetas](../imagens/proposta-avancado/armario.jpg)

- **Modela:** o volume, as divisões e as prateleiras. O volume vira chapas com um comando.
- **Configura:** portas, gavetas e puxadores, com as mesmas ferramentas do Fácil.
- **Muda de medida:** testado. Em 1440 × 1000 ficou igual ao montado do zero.
- **Sai no fim:** plano de corte, fita, furação e ferragens. Neste, 29 peças e 156 furos.
- **Ainda falta:** vão que não é retangular, e abrir portas e gavetas para ver se batem.

[Referência de construção](https://learn.kregtool.com/plans/diy-dresser/)

### 2. Barra: uma cadeira

![Cadeira em quatro quadros: pé de trás desenhado de lado, barras de um pé ao outro, ripas repetidas, assento puxado](../imagens/proposta-avancado/cadeira.jpg)

- **Modela:** tudo. O pé é desenhado de lado, e as barras vão de um pé ao outro.
- **Configura:** só a madeira e o acabamento.
- **Muda de medida:** com as peças encostadas, certo em 380, 450 e 540 de largura. Sem isso, 10 das 18 peças ficam para trás.
- **Sai no fim:** lista de barras com ângulo das pontas, e gabarito do pé em tamanho real.
- **Ainda falta:** o gabarito, e esticar só um trecho da peça. Encosto curvo em dois sentidos e assento escavado seguem difíceis.

Referências: [cadeira de ripas](https://www.popularwoodworking.com/oct15/slat-back-chair) e [medidas usuais](https://www.woodbin.com/ref/furniture-design/chairs/)

### 3. Estofado: um sofá

![Sofá em seis quadros: caixa de medidas, estrutura de madeira, percinta e espuma, braço desenhado e puxado, almofada estufada, sofá pronto](../imagens/proposta-avancado/sofa.jpg)

- **Modela:** a estrutura de madeira, a percinta, a espuma, a silhueta do braço e a almofada.
- **Configura:** tecido, cor e pés. Hoje, no sofá pronto, só se configuram braço, encosto e pés.
- **Muda de medida:** de 2100 para 2400, tudo acompanha com as peças encostadas. Sem isso, nenhum dos 18 corpos muda.
- **Sai no fim:** 19 barras, metros de tecido e volume de espuma. Lista de corte só da estrutura.
- **Ainda falta:** estufar qualquer forma (hoje só retângulo e círculo), desenhar a costura e gerar o molde do tecido. Pregas naturais e molde exato em curva dupla seguem difíceis.

Com o mesmo caminho saem poltrona, puff, cama com cabeceira e sofá em L:

![Poltrona, puff redondo, cama com cabeceira capitonê e sofá em L feitos pelo mesmo caminho](../imagens/proposta-avancado/sofa_parentes.jpg)

[Referência de construção](https://heatonsfurniture.co.uk/blogs/furniture-blog/how-are-high-quality-sofas-made)

### 4. Aparelho: um ar-condicionado

![Split em seis quadros: perfil de lado, carcaça oca, cortes de ar, aletas e grelha, pontos de ligação, pronto na parede](../imagens/proposta-avancado/split.jpg)

- **Modela:** o perfil de lado, a carcaça oca, as aberturas de ar e o encaixe das aletas.
- **Configura:** cor, capacidade e o lado da saída do tubo.
- **Muda de medida:** testado em 1000 × 330 × 230, e as aletas passaram de 16 para 19. Com 200 de altura deu 5 erros, e o Hestia precisa avisar.
- **Sai no fim:** um item para comprar, sem lista de corte. Vão junto o símbolo, o furo na parede, o dreno, a elétrica e os tubos de 1/4" e 1/2".
- **Ainda falta:** clicar na face para pôr um ponto de ligação, fazer grelha numa face e marcar a peça como “comprar pronto”. Hoje, a lista trata o split como 22 linhas de corte.

O mesmo caminho serve para a condensadora, que tem ventilador, e para geladeira, fogão, lavadora e TV, que são caixas com porta e vidro. As medidas vieram de manuais de fabricantes.

### 5. Louça: uma cuba

![Cuba em quatro quadros: contorno visto de cima, base afinada, miolo esvaziado com ralo, cuba pronta na bancada](../imagens/proposta-avancado/cuba.jpg)

- **Modela:** o contorno visto de cima, o afinamento da base, o miolo e o ralo.
- **Configura:** louça, válvula e diâmetro do esgoto.
- **Muda de medida:** acompanha com as relações. Sem elas, o furo do ralo sai do centro.
- **Sai no fim:** item para comprar, ligação de 40 mm e símbolo em planta.
- **Ainda falta:** comando de esvaziar com parede igual, e símbolo que mostre o miolo. Hoje só sai o contorno de fora. O sifão por dentro de um vaso sanitário continua difícil.

[Como a louça é moldada](https://en.wikipedia.org/wiki/Slipcasting)

### 6. Torneado e tubo: uma luminária

![Luminária em quatro quadros: meio perfil girado, tubo desenhado, cúpula girada, luminária acesa](../imagens/proposta-avancado/luminaria.jpg)

- **Modela:** a base e a cúpula por meio perfil girado, e o tubo ponto a ponto.
- **Configura:** pintura, lâmpada e cor da luz.
- **Muda de medida:** o tubo estica e a cúpula fica presa na ponta dele. Isso é o que proponho, não testei.
- **Sai no fim:** lista de tubo, peças torneadas e a fonte de luz para a imagem.
- **Ainda falta:** encaixar uma peça na ponta do tubo e prender a luz à cúpula. Hoje a posição da luz é digitada. Braço articulado com mola segue difícil.

[Como a cúpula é feita](https://en.wikipedia.org/wiki/Metal_spinning)

### 7. Carroceria: um carro

![Carro em seis quadros: três linhas, cortes de frente, arcos das rodas, vidros e portas, rodas repetidas, carro pintado na vaga](../imagens/proposta-avancado/carro.jpg)

- **Modela:** quase tudo. Três linhas dão a silhueta, e os cortes de frente dão o volume. Portas e vidros são recortados sobre a curva.
- **Configura:** pintura e tamanho pronto: compacto, médio ou utilitário.
- **Muda de medida:** esticar um carro o deforma, e no teste as rodas saíram do lugar. Por isso ele teria tamanhos prontos, e as linhas ficariam guardadas para gerar outro.
- **Sai no fim:** objeto 3D e silhueta em planta, para garagem e vaga. Sem lista de corte.
- **Ainda falta:** hoje **nenhuma tela** mostra esse caminho, só a IA. Faltam foto ou três vistas de fundo, recorte na superfície, vinco e guardar as linhas junto com a peça.

Vai bem para vaga, garagem e imagem a média distância. Para ver de perto, com reflexo de fábrica, faróis e interior, é melhor importar um modelo pronto. Testei também banheira e casco de barco pelo mesmo caminho. Bicicleta sai por barra e tubo. De moto, só a carenagem.

[Referência de modelagem](https://grabcad.com/tutorials/tutorial-on-how-to-model-a-car-part-1)

### 8. Pano e planta

![Cortina em quatro quadros: trilho sobre a janela, linha das pregas, pano caindo, pano preso de lado](../imagens/proposta-avancado/cortina.jpg)

- **Modela:** o trilho, a linha das pregas e a queda. Depois se puxa o pano com a mão.
- **Configura:** tecido e quantidade de pregas.
- **Muda de medida:** mudar a largura refaz as pregas, e mudar a altura refaz a queda. É o que proponho, não testei.
- **Sai no fim:** metros de tecido e trilho. Hoje a lista sai com 0 m² de tecido.
- **Ainda falta:** o gesto de puxar o pano. No desenho, a curva foi calculada por mim, não é simulação de tecido.

![Planta em quatro quadros: vaso girado, caules desenhados, uma folha curvada, folhas espalhadas no caule](../imagens/proposta-avancado/planta.jpg)

- **Modela:** vaso, caules e uma folha. A folha é espalhada no caule 29 vezes.
- **Ainda falta:** espalhar com variação, para não parecer cópia. Há um limite de 256 formas por peça, então árvore grande continua na Vegetação do projeto.

[Medida e posição das folhas](https://ask.ifas.ufl.edu/publication/ST252)

### 9. Conjunto: mesa com cadeiras

![Conjunto em quatro quadros: mesa pronta, cadeira encostada, cadeiras repetidas em volta, almofada que aparece em todas](../imagens/proposta-avancado/conjunto.jpg)

- **Modela:** encostar a cadeira e repetir em volta da mesa. Mudar a original muda as seis.
- **Configura:** qual mesa e qual cadeira.
- **Muda de medida:** mesa maior recebe mais cadeiras, pelo espaço por pessoa. É o que proponho, não testei.
- **Sai no fim:** a soma das listas de cada móvel.
- **Ainda falta:** bastante no motor. Hoje um bloco dentro de outro traz só as chapas, perde formas livres e ferragens, e não aceita giro de 45°.

## Como a medida acompanha sem fórmula

Quando você encosta uma peça, o Hestia guarda o motivo e mostra num selo: encostada, no meio, espaço igual, estica entre as duas ou solta. Um clique troca.

- **Testado:** numa mesa de 12 peças, os 34 contatos continuaram encostados com 20% a mais e 20% a menos.
- **Cabe nas suas decisões:** são contas em ordem, sem resolvedor de restrições, como pedem a 0049 e a 0061.
- **Precisa nascer no gesto:** adivinhar depois, em móvel pronto, acertou só 59% das peças.

## A regra da troca

O Avançado novo só entra no lugar do atual se passar em tudo isto:

1. **Monta tudo:** os dez objetos daqui e os 12 móveis do teste anterior, sem nenhuma fórmula digitada.
2. **Com menos passos:** os 12 móveis pedem 1.469 passos hoje. Estimo cerca de 640.
3. **Abre o que já existe:** as 114 famílias da biblioteca e os móveis salvos abrem iguais, peça por peça.
4. **O Fácil não muda:** quem não abre o Avançado não percebe diferença.
5. **Você aprova:** montando os objetos na tela, com as suas mãos.

O que a troca exige:

- **Os dois lado a lado:** o Avançado atual continua ligado até a aprovação. Se não ficar bom, desliga-se o novo.
- **Relação como dado a mais:** o arquivo ganha um campo opcional e continua guardando as contas comuns. Assim, um Hestia mais antigo ainda abre o móvel na medida certa.
- **Linhas guardadas com a peça:** hoje as linhas de uma casca somem quando a sessão fecha, e sobra só a malha.
- **Projetos antigos:** cada projeto usa a cópia que já guardou do móvel. Nada muda sozinho.

## As etapas

Cada etapa serve sozinha. O tamanho é só comparação entre elas. Conta nova nasce em Rust, e a tela continua em TypeScript.

| Etapa | O que entra | O que passa a dar | Tamanho |
| --- | --- | --- | --- |
| 1. Base do Avançado | Começo vazio, desenhar e puxar, mover e encostar com selo, testar medidas, ir e voltar do Fácil | Armário com peça modelada, mesa orgânica, banco | Grande |
| 2. Barra, tubo e giro | Barra e tubo entre pontos, girar perfil, giro livre, repetir e espelhar | Cadeira, cama, arara, luminária, torneira | Grande |
| 3. Estofado | Estufar qualquer forma, costura, revestir, percinta, metragem | Sofá, poltrona, puff, cabeceira | Média |
| 4. Aparelho e louça | Esvaziar com parede, corte com alvo, grelha, ponto de ligação, item comprado | Split, cuba, geladeira, fogão | Grande |
| 5. Casca e carroceria | Três vistas de fundo, casca por linhas guardadas, recorte na superfície, vinco | Carro, barco, banheira, cadeira concha | Grande |
| 6. Uniões e produção | Unir duas peças, furo que aparece no 3D, lista de barras, arquivo de máquina | Bancada, buffet, móvel pronto para a oficina | Grande |
| 7. Pano, planta e conjunto | Pano pela linha, espalhar com variação, blocos ligados completos | Cortina, planta, mesa com cadeiras | Média |
| 8. Falhas | As sete do teste anterior | O que já existe, sem erro | Pequena |

**Rust:** na 1, relações e achar a face sob o mouse. Na 2 e na 5, malha das curvas e da casca. Na 3, o estufado. Na 4 e na 6, cortes e uniões.

**Cuidado na 1:** com 200 formas, refazer o móvel leva uns 300 ms, lento para arrastar. Precisa refazer só o que mudou.

### Ferramentas que dependem de uma falha

As falhas ficam no fim, mas três são corrigidas junto com a ferramenta que precisa delas:

| Falha | Ferramenta que depende | Por quê |
| --- | --- | --- |
| Peça inclinada medida pela caixa em volta | Lista de barras, etapa 6 | O comprimento sairia errado |
| Peça espelhada entra na lista como igual à original | Unir e arquivo de máquina, etapa 6 | O furo sairia do lado errado |
| Repetição para em 64 sem avisar | Repetir, etapa 2 | Um ripado longo sairia incompleto |

As outras quatro esperam a etapa 8 sem atrapalhar:

- Três comandos de deformação dão erro.
- Chapa marcada “Vazio” não corta.
- Cavilha em peça espelhada sai no lugar da original.
- A conferência dá alarme falso de furo repetido.

### As uniões da etapa 6

Rascunho da ferramenta Unir, com espiga e fura escolhida, entre um pé e uma travessa:

A fura abre no pé\
A espiga sai na travessa\
A travessa bruta já conta a espiga\
Lista e arquivo de máquina usam o mesmo corte\
Cavilha · Minifix · Parafuso · Espiga e fura · Meia-madeira · Canto a 45°

Cavilha, minifix, parafuso, espiga, meia-madeira ou canto a 45°. Uma escolha usina as duas peças.

## O protótipo, se você quiser

Não comecei. Seria uma tela simples, fora do Hestia, para testar o jeito de usar antes de mexer em qualquer coisa.

- **O que você faria nela:** montar o sofá, o split e o carro com as próprias mãos.
- **O que teria:** desenhar, puxar, cortar, encostar, repetir, girar perfil, estofar e casca. Sem lista de corte, sem salvar no Hestia e sem acabamento de tela.
- **O que ele responde:** se o gesto é natural, quantos passos dá e onde você trava.
- **O que não toca:** seu PC, a main e os móveis atuais.

## O teste dos 12 móveis

É a medida da regra da troca. Passo é um clique, um número digitado ou uma fórmula digitada.

| Móvel e referência | Passos hoje | Com fórmula | Estimado depois | Sai na etapa |
| --- | --- | --- | --- | --- |
| [Mesa de centro orgânica](https://www.1stdibs.com/furniture/tables/coffee-tables-cocktail-tables/organic-freeform-coffee-table-solid-elm-france-1970s/id-f_21016682) | 28 | 7 | 23 | 1 |
| [Estante escada](https://www.familyhandyman.com/project/wooden-ladder-shelf/) | 45 | 11 | 26 | 2 |
| [Berço com grade](https://www.madeiramadeira.com.br/berco-evolutivo-2-em-1-com-grades-palito-em-madeira-macica-casulo-casatema-madeiraoriginals-branco-676753960.html) | 160 | 23 | 53 | 2 |
| [Cama casinha](https://hertoolbelt.com/house-frame-toddler-bed) | 191 | 22 | 70 | 2 |
| [Arara de tubo](https://www.wayfair.ie/storage-organisation/pdp/williston-forge-landrienne-103cm-clothes-racks-i003654736.html) | 71 | 10 | 33 | 2 |
| [Cadeira Adirondack](https://backyard.exmark.com/wp-content/uploads/2023/06/1135-2306-210-1_DIY_Adirondack-Chairs_Build_Plans_Download_FINAL.pdf) | 222 | 14 | 90 | 2 |
| [Balcão de recepção curvo](https://www.webstaurantstore.com/linea-italia-70-x-32-x-46-ash-laminate-single-panel-curved-reception-counter/384ZUD290.html) | 92 | 34 | 38 | 2 |
| [Cadeira concha](https://store.hermanmiller.com/dining/dining-chairs/eames-molded-plastic-dowel-leg-side-chair-dsw/1104.html) | 95 | 10 | 58 | 5 |
| [Cadeira Windsor](https://www.dutchcrafters.com/Amish-7-Spindle-Bow-Back-Windsor-Chair/p/4662) | 125 | 35 | 72 | 5 |
| [Bancada de marceneiro](https://www.nzeldes.com/Miscellany/images/My-Workbench-build.pdf) | 216 | 12 | 130 | 6 |
| [Buffet de três portas](https://www.madeiramadeira.com.br/-926844.html) | 185 | 18 | 30 | 6 |
| [Tamborete de três pés](https://www.popsci.com/story/diy/build-three-legged-stool) | 39 | 7 | 20 | 6 |

Os dez objetos novos eu montei por código, sem contar passos da tela. Para alguns, como o carro, a tela de hoje nem tem caminho.

## O que fica de fora

- **Resolvedor de restrições e programação por nós:** o primeiro você já recusou, e o segundo poucos marceneiros usariam.
- **Simulação de tecido e escultura com pincel:** o pano usa curva calculada. Para escultura livre, importar funciona melhor.
- **Carro com interior e faróis de fábrica:** importar.
- **Cálculo de resistência e orçamento:** o Hestia não dimensiona, e o orçamento você adiou.

## Decisões suas

1. **Protótipo:** faço a tela de teste com sofá, split e carro antes de mexer no Hestia? É a resposta de que mais preciso.
2. **Fórmulas em Rust já na etapa 1:** a decisão 0049 as deixava em TypeScript, e a regra nova do projeto é Rust. Sugiro Rust.
3. **Seções de madeira e tubo:** preciso das que sua oficina compra, ou parto de um catálogo de fabricante.

## Para conferir na tela

Não abri a tela do Hestia. Li o código e rodei o motor, então só na tela dá para julgar se o gesto é confortável, se a cena fica fluida ao arrastar e se os nomes das ferramentas fazem sentido.

**Base dos testes:** ramo `feat/biblioteca-integrada`, commit `72808fc`, sem nenhuma mudança. Os 12 móveis foram contados no commit `3206949`.
