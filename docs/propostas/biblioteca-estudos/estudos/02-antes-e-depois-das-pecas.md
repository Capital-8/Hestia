# Hestia: antes e depois das peças

31 de dez. de 2026

Cada peça refeita entra aqui com a imagem de antes, a de depois e a estrutura por dentro. Os nomes internos, os parâmetros e as medidas de todas continuam os mesmos, então os projetos que você já tem abrem como antes.

## Andamento

| Lote | Situação |
| --- | --- |
| 1. Estofados e móveis de madeira | Peças prontas, guardadas no ramo e fora da main |
| 2. Cozinha e lavanderia | Peças prontas, guardadas no ramo e fora da main |
| 3. Banheiro | Peças prontas, guardadas no ramo e fora da main |
| 4. Marcenaria | Peças prontas, guardadas no ramo e fora da main |

## Tudo junto: como conferir no seu PC

Os quatro lotes e as correções do criador estão juntos no ramo `feat/biblioteca-integrada`. Nada entrou na main. Estes comandos abrem o ramo numa pasta separada, sem tocar na sua.

1. Na sua pasta do Hestia, rode:

```
git fetch origin
git worktree add ../hestia-biblioteca origin/feat/biblioteca-integrada
cd ../hestia-biblioteca
npm ci
npm run dev -w @hestia/web -- --port 5199
```

2. Abra `http://localhost:5199` no navegador. A porta é outra para não misturar os dados salvos com os do seu Hestia.
3. Ao terminar, pare o servidor com Ctrl+C, volte à sua pasta e rode `git worktree remove ../hestia-biblioteca`.

**O que olhar:**

- **Uma peça de cada lote:** Cama, Fogão 4 bocas, Box de vidro reto e Guarda-roupa (módulo).
- **Editar componente:** selecione a Mesa de jantar, abra pelo painel de propriedades, mude uma medida e carregue de volta no projeto.
- **Veio da madeira:** no criador, em **Avançado**, selecione a base da mesa e troque o campo.
- **Lista de peças:** na lateral de um armário, o lado com fita aparece como **Frente**.

**Testes:** 45.967 passaram e 3 falharam. Duas falhas são iguais na main: a cama do gerador e o desenho de uma árvore. A terceira mede velocidade e passou quando rodei sozinha. Checagem de tipos, regras do código e compilação passaram. Não abri a tela do aplicativo.

## Lote 1: estofados e móveis de madeira

### Sofá, sofá em L e poltrona

![Sofá de 3 lugares, sofá em L e poltrona: antes, depois e a estrutura por dentro](../imagens/lotes/1-sofas.jpg)

**Como é montado agora**

- **Assento:** quadro de sarrafos de 25 mm com travessas internas, fechado embaixo por chapa de 6 mm.
- **Braços:** caixa com dois painéis de 6 mm, montantes e travessa de cima.
- **Costas:** montantes de 60 mm presos sobre o quadro, com travessa em cima.
- **Estofado:** espumas de 20 mm por fora, almofadas soltas de assento e de encosto, e vivo na frente dos braços.
- **Lista de peças:** traz cada sarrafo, painel, percinta e espuma, mais cavilhas e sapatas. Os parafusos comuns ficaram de fora, porque o catálogo de ferragens do Hestia ainda não tem esse item.

**O que muda no uso:** dá para trocar o tecido, a madeira dos pés e a fofura, e tirar as almofadas decorativas. Sofás acima de 2,20 m ganham pés no meio.

### Cama e beliche

![Cama de casal e beliche: antes, depois e a estrutura por dentro](../imagens/lotes/2-camas.jpg)

**Como a cama é montada agora**

- **Base:** barras laterais e testeira da frente de 40 mm, com sarrafos de apoio por dentro. O colchão assenta sobre elas.
- **Estrado:** ripas de 70 × 20 mm. De casal para cima há viga central com pé.
- **Cabeceira:** três tábuas encaixadas entre dois montantes de 60 mm e duas travessas.
- **Roupa de cama:** colchão com vivo, travesseiros e um edredom macio, feito com a colcha do gerador de estofado do criador. O virado do lençol é uma faixa de tecido que você edita por medida. O caimento segue a cama [Woodrow, da Blu Dot](https://www.bludot.com/products/woodrow-bed), e a dobra segue o [guia da Parachute](https://parachutehome.com/blogs/posts/how-to-make-a-bed).

**Como o beliche é montado agora**

- **Estrutura:** quatro montantes inteiros de 60 mm, com barras de 130 mm nos dois andares.
- **Estrados:** ripas sobre sarrafos, no lugar da tábua inteira.
- **Segurança:** grade dos dois lados da cama de cima e escada de três degraus na peseira.
- **Colchões:** passaram de 200 para 180 mm de altura, para a grade ficar mais alta em relação a eles.

### Cadeiras, banqueta, banco e puff

![Cadeira de jantar, cadeira com braços, banqueta, banco corrido e puff: antes e depois](../imagens/lotes/4-cadeiras.jpg)

**Como são montados agora**

- **Cadeiras:** a perna de trás é uma peça só até o alto do encosto, reta até o assento e inclinada acima dele. As pernas da frente afinam para baixo.
- **Travamento:** saias e travessas entram nas pernas com espiga, e o encosto tem réguas curvas.
- **Banqueta:** saia sob o assento, travessas de apoio em duas alturas e quinas arredondadas.
- **Banco corrido:** travessa sob o tampo, entre os dois pés.
- **Puff:** caixa de chapa com espuma, almofada em cima e pés torneados.

Também refiz as versões estofada, redonda e com encosto:

![Cadeira estofada vista por trás, banqueta redonda e banco com encosto](../imagens/lotes/5-variantes.jpg)

### Mesas de jantar, de centro, lateral e bancada

![Mesas de jantar com cinco bases, mesa extensível, mesa de centro e bancada alta: antes e depois](../imagens/lotes/6-mesas.jpg)

**Como são montadas agora**

- **Quatro pés:** pés afunilados ligados por saias, com a prateleira apoiada em travessas.
- **Pedestal:** coluna torneada, sapata redonda e cruzeta sob o tampo.
- **Cavalete:** dois painéis cheios de 45 mm, com o veio em pé, ligados por uma travessa larga encaixada neles.
- **Trapézio e cruz:** o trapézio mantém os painéis cheios de antes, agora com 45 mm e travessa presa sob o tampo. As barras da cruz se encaixam no mesmo nível.
- **Extensível:** corrediças de madeira por dentro das saias e emenda visível nas abas.

**O que você vai notar:** o tampo de madeira aparecia como pedra branca e agora aparece como madeira. Vidro, mármore e quartzo continuam como opção, e o acabamento do tampo e o da base podem ser trocados.

**Combinações de cores:** o tampo e a base têm acabamentos separados, em **Acabamento do tampo** e **Acabamento da base**. Estas quatro mesas usam só opções que já estão na lista. A base tem quatro cores: madeira clara, madeira escura, metal e preto.

![Mesas de jantar em quatro combinações: carvalho com carvalho, nogueira com base preta, mármore com nogueira e quartzo com base preta](../imagens/lotes/mesas-cores.jpg)

**Referências das bases:** os painéis cheios com travessa seguem a mesa Voyager, da Loewen Design Studios, e o pedestal segue a mesa Jarvis, da mesma marcenaria. Usei só a ideia e as proporções vistas nas fotos. O trapézio e a cruz mantêm o desenho que já existia no Hestia, e não achei referência para as barras inclinadas da versão anterior, que saíram.

### Escritório, aparador, mesa e banco

![Mesa de escritório em L, mesa com gavetas, aparador, mesa e banco alto: antes, depois e por dentro](../imagens/lotes/7-escritorio-aparador.jpg)

- **Escritório em L:** seis pés, saias que seguem o L e reforço no canto de dentro.
- **Escritório com gavetas:** três gavetas completas, com 13 mm de folga de corrediça por lado e 3 mm entre as frentes, fundo encaixado e base recuada.
- **Aparador:** divisórias, prateleiras que param antes das portas, fundo encaixado, puxadores e quadro de apoio com pés.
- **Mesa e banco simples:** saias, pés afunilados e, no banco alto, apoio para os pés.

As dobradiças e as corrediças entram na lista, mas não estão desenhadas.

### Mesa com cadeiras e conjunto de centro

![Mesa com cadeiras em três versões e conjuntos de mesas de centro: antes e depois](../imagens/lotes/8-conjuntos.jpg)

Os conjuntos mostravam só as caixas das peças de dentro. Agora mostram as mesas e cadeiras novas, e dá para escolher a madeira, o tampo e o assento estofado do conjunto inteiro.

### Veio, metais e espelho

![Inox, alumínio, latão, cobre e espelho: antes e depois](../imagens/lotes/9-metais-espelho.jpg)

- **Veio da madeira:** sobe com os pés, montantes e laterais das peças deste lote, no lugar de atravessar a peça.
- **Metais:** inox com escovado fino, e alumínio, latão e cobre acetinados, sem as manchas largas. O ajuste vale para toda a biblioteca.
- **Espelho:** ganhou material próprio. No 3D do projeto ele aparece prateado e claro, porque ali não há ambiente para refletir. O reflexo da imagem usa os valores que preparei para o render, e eu não conferi no aplicativo.
- **Faces que piscavam:** separei o aro da porta da lavadora das instalações e a grade da arandela externa.

### Desenho em planta

![Símbolos de planta das peças do lote, antes e depois](../imagens/lotes/3-planta.jpg)

As peças ganharam símbolo próprio. Os pés não aparecem mais por cima do assento, e a cama mostra os travesseiros e o edredom.

![Símbolos de planta das mesas, do aparador e dos conjuntos, antes e depois](../imagens/lotes/10-planta-mesas.jpg)

Na planta colorida, os móveis com símbolo próprio continuam com a cor do tecido ou da madeira.

## Medidas e origem

As medidas externas são as que você já tinha. As seções internas (sarrafos, ripas, montantes e espumas) são **estimativas minhas**, a partir do que é comum em marcenaria e tapeçaria. Nenhuma veio de ficha de fabricante, e o beliche não foi conferido com norma de segurança.

## Como fiz as imagens

Antes e depois usam a mesma câmera e a mesma luz. As imagens saíram de um traçador meu, com a malha e os materiais do Hestia, e não do render do aplicativo. A coluna Por dentro mostra as peças da lista de corte, sem as espumas e os colchões.

## Onde está o código

No ramo `feat/biblioteca-realista`, criado a partir da main da versão 0.3.0. Os quatro ramos estão juntos em feat/biblioteca-integrada, e nada foi para a main. Além da biblioteca de famílias e dos testes, ajustei as texturas dos metais, o material do espelho e a cor dos móveis na planta colorida. Não toquei em Rust nem criei cálculo de geometria em TypeScript: a forma do edredom, por exemplo, entra como dado pronto.

## Testes

Estes são os testes do lote 1. Com ele completo, rodei 1.178 arquivos de teste, os que citam famílias e os do desenho em planta e em 3D: 20.000 testes passaram e 2 falharam. Um é o da cama do gerador, abaixo. O outro mede velocidade na elétrica, falhou com a máquina cheia e passou nas duas vezes em que rodei sozinho.

- **Falha que já existia:** um teste da cama do gerador, em `corposOtimizacao.test.ts`, também falha na main sem as minhas mudanças, pelo menos nesta máquina.
- **Valores de referência refeitos:** a regressão A7 guarda uma impressão de cada família, e refiz só as das peças mudadas. A contagem de traços da prancha de teste também mudou, por causa do novo símbolo da cama.
- **Não rodei até o fim:** a bateria completa do repositório. Também não abri o aplicativo na tela.

## Lote 2: cozinha e lavanderia

Os nove aparelhos que você já tinha foram refeitos, e três são novos: condensadora, depurador e secadora. Cada um abre no criador de componentes, com as mesmas medidas externas de antes. Quase todos ganharam a escolha de acabamento: branco, inox ou preto.

### Que produto real cada peça segue

Depois da revisão da mesa de jantar, comparei cada peça com a foto ou a ficha técnica de um aparelho à venda. Três já batiam e nove foram corrigidas.

| Peça | Produto que ela segue | O que corrigi |
| --- | --- | --- |
| Fogão | Esmaltec Caribe, 4 bocas | Porta toda de vidro preto com janela, estufa lisa e botão do forno separado |
| Cooktop | Bosch PNP6B6B90 | Grades quadradas de ferro fundido que se encontram e botões metálicos |
| Forno | Bosch HBA512BR0 | Porta toda de vidro preto, faixa de inox embaixo e puxador reto |
| Coifa | Brastemp BAI91BR | Nada, já batia |
| Geladeira | Bosch KDN30X13 | Tirei o painel eletrônico da porta |
| Micro-ondas | Sharp R-21LVF | Nada, já batia |
| Lava-louças | Bosch SMS24AW02E | Porta lisa com pega embutida sob o painel e rodapé branco |
| Lavadora | Bosch WAN24263ES | Botão no centro, visor à direita, aro branco e tampa redonda do filtro |
| Split | Springer Midea Airvolution | Nada, já batia |
| Condensadora | Daikin EcoSwing R-32 | Grade de arames cruzados e frisos na frente |
| Depurador | Suggar Slim DI60BIBR | Frente lisa com três botões e fundo inclinado até a parede |
| Secadora | Bosch WTH85200ES | Gaveta de água à esquerda, botão no centro e entrada de ar redonda |

Segui a aparência, sem marca nem logotipo. O micro-ondas da Sharp é de uso comercial leve.

### Fogão, cooktop, forno e coifa

![Fogão, cooktop, forno de embutir e coifa de parede: antes e depois](../imagens/lotes/cozinha-1-fogao-cooktop-forno-coifa.jpg)

- **Fogão:** mesa de inox rebaixada, queimadores redondos de dois tamanhos e trempes de barra. A porta do forno tem vidro duplo, junta e puxador com apoios.
- **Cooktop:** vidro de quinas arredondadas, uma grade por boca e um botão por boca. Com duas ou três bocas, a disposição muda sozinha.
- **Forno:** a frente é mais larga que o corpo, para cobrir o vão do móvel. Dá para ver a grade e a bandeja pelo vidro.
- **Coifa:** copa em pirâmide, oca por baixo, com filtros e duas luminárias. A chaminé tem dois tramos.

### Geladeira, micro-ondas e lava-louças

![Geladeira duplex, micro-ondas e lava-louças: antes e depois](../imagens/lotes/cozinha-2-geladeira-microondas-lava-loucas.jpg)

- **Geladeira:** portas de cerca de 57 mm com borracha de vedação, dobradiças, puxadores com apoios e grelha no rodapé. Atrás há compressor e, na de uma porta, a serpentina.
- **Micro-ondas:** porta com moldura e tela, teclado, visor e respiros.
- **Lava-louças:** tampo solto, porta lisa com pega embutida, botão e visor à direita e rodapé recuado.

### Lavadora e split

![Lavadora das duas famílias e split das duas famílias: antes e depois](../imagens/lotes/cozinha-3-lavadora-split.jpg)

- **Uma forma só:** as duas lavadoras repetidas agora usam o mesmo desenho, e os dois splits também. Os pontos de água, esgoto e refrigerante continuam onde estavam.
- **Lavadora:** porta redonda com vidro em cúpula, borracha e tambor visíveis. O defeito no vidro da porta sumiu.
- **Split:** perfil curvo, saída de ar com aletas e defletor, e grelha de entrada em cima.

### Peças novas

![Condensadora no piso, válvulas e mão-francesa; depurador por cima e por baixo; secadora de piso](../imagens/lotes/cozinha-4-pecas-novas.jpg)

- **Condensadora:** tipos de 9.000, 12.000, 18.000 e 24.000 BTU/h, sobre calços ou mão-francesa, com ligações de líquido e gás.
- **Depurador:** 60 e 80 cm, com filtros e lâmpada embaixo e saída de ar em cima.
- **Secadora:** três tipos de piso e um de parede, com porta de vidro ou cega e saída de ar atrás.

### Inox junto com o lote 1

![Forno, coifa, micro-ondas e geladeira com o inox corrigido do lote 1](../imagens/lotes/cozinha-6-inox-do-lote-1.jpg)

O inox corrigido no lote 1 já vale para a cozinha. Todas as imagens de depois acima usam esse material, e as de antes mostram o inox da main.

### Desenho em planta das peças

![Símbolos de planta de cozinha, lavanderia e climatização, antes e depois](../imagens/lotes/cozinha-5-planta.jpg)

Cada peça tem símbolo próprio. Coifa e depurador saem tracejados, porque ficam acima do corte, e deixam ver o fogão embaixo.

### Medidas e origem do lote 2

As medidas externas antigas não mudaram. Das peças novas, vieram de ficha técnica ou anúncio:

| Peça | Referência | Medida (L × P × A, mm) |
| --- | --- | --- |
| Condensadora 9.000 | Fujitsu | 660 × 240 × 482 |
| Condensadora 12.000 | Midea | 792 × 280 × 495 |
| Condensadora 18.000 | Midea | 835 × 310 × 555 |
| Condensadora 24.000 | Fujitsu | 860 × 310 × 650 |
| Secadora 12 kg | Samsung DV12B | 600 × 655 × 850 |
| Secadora 11 kg | Midea SM11 | 595 × 555 × 840 |
| Secadora 10 kg | Brastemp BSR10 | 628 × 600 × 824 |
| Secadora de parede 11 kg | Electrolux SVB11 | 600 × 565 × 680 |
| Depurador 60 e 80 cm | Anúncio de loja | 600 ou 800 × 480 × 85 |

**Estimativas minhas:** todas as medidas internas, tiradas da proporção nas fotos: espessuras, puxadores, botões, trempes, painéis, interior do forno, hélice, mão-francesa e o bocal de 100 mm da secadora. Confira no manual antes de usar em obra.

### O que falta ou ficou simples

- **Fogão sem tampa de vidro:** o Esmaltec real tem uma tampa que levanta. Ela não foi desenhada, e o antigo também não tinha.
- **Cooktop na cozinha automática:** o vidro ainda fica 12 mm acima da bancada, e antes ficava 50 mm. Para encostar, a altura em `molhados.ts` precisa passar de 0,862 para 0,850. Não mexi, porque fica fora da biblioteca.
- **Lavadora com pontos de instalação:** as entradas desenhadas atrás não coincidem com os pontos de água e esgoto, que ficam no plano da parede.
- **Condensadora de 24.000:** usei tubo de gás de 15,88 mm, como Midea e Fujitsu. A Daikin usa 12,7 mm.
- **Portas:** nenhuma abre.

### Código e testes do lote 2

- **Ramo:** `feat/biblioteca-cozinha-lavanderia`, enviado ao GitHub. Nada entrou na `main`.
- **Testes das peças:** passaram, e cada peça também foi testada nos tamanhos mínimo e máximo.
- **Bateria completa:** o primeiro quarto passou inteiro, com 976 arquivos e 10.882 testes (um arquivo é pulado de propósito). Parei no segundo quarto, com mais de 300 arquivos e nenhuma falha, porque a bateria inteira roda uma vez só no ramo que junta os quatro lotes.
- **Não rodei:** o app na tela, os testes visuais, os de velocidade, os de Rust e a validação externa de IFC.
- **Arquivos comuns que mudei:** listas da biblioteca, classes IFC das peças novas e contagens e valores de referência nos testes.

## Lote 3: banheiro

Nove peças que você já tinha foram refeitas e oito são novas. Cada uma abre no criador de componentes, e as antigas mantêm nome interno, parâmetros, medidas e pontos de água e esgoto. As imagens de depois já usam o inox, o alumínio e o espelho corrigidos do lote 1.

### Cubas, bancada e tanque

![Cuba de inox de sobrepor, cuba de embutir, bancada de banheiro e tanque: antes, depois e detalhe](../imagens/lotes/banheiro-1-cubas-bancada-tanque.jpg)

- **Cubas de inox:** chapa fina estampada, cantos e fundo em raio, aba, ladrão e válvula de 3 1/2" em um rebaixo.
- **Bancada:** a pedra agora tem o recorte aberto, com a cuba fina presa por baixo. Você liga ou desliga o furo da torneira e define a altura da saia.
- **Tanque:** louça de paredes retas com cantos arredondados, esfregador moldado, ladrão, coluna fina e oca e sifão até o ponto de esgoto. A torneira se liga ao ponto de água pela altura dele.

### Bidê e mictório

![Bidê e mictório: antes, depois e detalhe](../imagens/lotes/banheiro-2-bide-mictorio.jpg)

- **Bidê:** louça em peça única, do pé até a borda enrolada, com ladrão, grelha e misturador de três furos.
- **Mictório:** moldura alta contra a parede, concha que avança embaixo e pé com o sifão embutido, no lugar do nicho que parecia janela. A válvula de descarga sai do ponto de água.

### Box de vidro

![Box de canto de correr, box reto e box de canto de abrir: antes, depois e detalhe](../imagens/lotes/banheiro-3-box.jpg)

- **De canto, porta de correr:** roldanas de 50 mm sobre barra, pinos contra salto, batentes, guia no piso e puxador dos dois lados. O vidro fixo do fundo cobria o vão inteiro, então a porta não abria nada. Agora ele cobre metade.
- **Reto:** trilho superior oco com as roldanas dentro, trilho inferior de dois canais e perfis de parede.
- **De canto, porta de abrir:** duas dobradiças parafusadas no vidro, vedação magnética e puxador tubular.

### Peças novas do banheiro

![Cubas de apoio, torneiras, misturadores, ducha higiênica, espelheira e papeleira](../imagens/lotes/banheiro-4-pecas-novas.jpg)

- **Cuba de apoio:** redonda, oval, quadrada e retangular, com válvula de clique e ponto de esgoto.
- **Torneiras e misturadores:** de mesa e de parede, com porca, arruela e engate flexível até o ponto de água. São quatro peças com 13 tipos, redesenhados pela foto de produtos à venda.
- **Ducha higiênica:** só com água fria ou com misturador, suporte de parede e mangueira de cerca de 1,20 m.
- **Espelheira:** caixa de MDF de 15 mm, espelho de 3 mm colado nas portas, prateleiras, nicho e LED opcionais. Tem lista de corte e um parâmetro que abre as portas.
- **Papeleira:** aberta ou com tampa, com ou sem o rolo.

### Planta do banheiro

![Símbolos de planta de cubas, bancada, tanque, bidê, mictório e box, antes e depois](../imagens/lotes/banheiro-5-planta.jpg)

A bancada e os box ganharam símbolo próprio. O box de correr mostra o sentido da porta, e o de abrir mostra o giro.

### Medidas e origem do lote 3

As medidas externas antigas não mudaram. Cada desenho segue um produto à venda ou a prática da marmoraria, sem copiar marca nem modelo 3D. Vi as fotos e fichas em 31/12/2026.

| Peça | Produto que o desenho segue | Medida da referência (mm) |
| --- | --- | --- |
| Cubas de inox | [Tramontina Lavínia 40](https://www.madeiramadeira.com.br/cuba-de-embutir-tramontina-lavinia-40x34cm-aco-inox-escovado-20-5l-pia-cozinha-area-gourmet-969527942.html?seller=42) e Quadrum 40 | 400 × 340 × 170, válvula 3 1/2" |
| Bancada | Prática de marmoraria: saia, frontão e cuba presa por baixo | sem produto único |
| Tanque | [Deca 60 × 50, 40 L](https://www.telhanorte.com.br/tanque-lavanderia-de-ceramica-60x50cm-gelo-deca-66192/p) | cuba de 330 de altura |
| Bidê | Forma: [Deca Monte Carlo](https://www.telhanorte.com.br/bide-com-3-furos-monte-carlo-gelo-deca-132128/p). Medidas: [Deca Vogue Plus](https://www.telhanorte.com.br/bide-com-3-furos-vogue-plus-gelo-deca-19232/p) | 362 × 544 × 405 |
| Mictório | Forma: [Deca M.715](https://www.telhanorte.com.br/mictorio-de-ceramica-com-sifao-integrado-m71517-gelo-deca-812714/p). Medidas: [Deca M.714](https://produtos.deca.com.br/Deca/M.714.17/fichaTecnica/ficha_tecnica_1765827684557_M.714.17.pdf) | 380 × 350 × 600 |
| Box de canto, de correr | [Rollit Elite](https://www.aecweb.com.br/produto/box-de-correr-modelo-elite/55696) e [Ideia Glass Elegance](https://www.aecweb.com.br/produto/box-elegance/47179). A minha barra é chata, e a deles é tubo redondo | vidro de 8, roldana de 50 |
| Box reto e box de abrir | Kits comuns de alumínio e vidro, sem um modelo específico | perfis estimados |
| Cuba de apoio redonda | [Deca Slim L.12040](https://www.telhanorte.com.br/cuba-de-apoio-redonda-40x40-l1204017-branco-deca-2403838/p) | 403 × 404 × 140 |
| Cuba de apoio oval | [Deca Slim L.14050](https://www.telhanorte.com.br/cuba-de-apoio-oval-50x30-l1405017-branco-deca-2403978/p) | 503 × 299 × 140 |
| Cuba de apoio retangular e quadrada | [Deca Slim L.13040](https://www.telhanorte.com.br/cuba-de-apoio-retanqular-40x30-l1304017-branco-deca-2403927/p) e L.11040 | 403 × 304 × 140 |
| Torneira de mesa, registro na ponta | [Esteves Fit Line 1197](https://www.telhanorte.com.br/torneira-para-lavatorio-fit-line-1197-bica-baixa-cromada-esteves-656690/p) e [1198](https://www.telhanorte.com.br/torneira-para-lavatorio-fit-line-1198-bica-alta-cromada-esteves-656445/p) | na 1197, avanço de 121,5 e saída a 143 |
| Torneira de mesa em arco | [Docol Nova Pertutti](https://docol.com.br/pt/produto/torneira-para-lavatorio-de-mesa-bica-alta-nova-pertutti) | só a forma |
| Monocomando de mesa | [hansgrohe Rebris E 110](https://pro.hansgrohe.com/articledetail-rebris-e-single-lever-basin-mixer-110-with-pop-up-waste-set-72557000) | avanço de 133, saída a 109 |
| Misturador de mesa, três furos | [Deca Duna Clássica 1877](https://www.telhanorte.com.br/misturador-para-lavatorio-duna-classica-1877c64-bica-alta-cromado-deca-569690/p) | altura de 260 |
| Torneira de parede | Lavatório: [Esteves Fit Line 1178](https://www.telhanorte.com.br/torneira-para-lavatorio-fit-line-1178-bica-longa-cromada-esteves-658200/p). Tanque: [Deca Max 1153](https://www.telhanorte.com.br/torneira-de-jardim-e-tanque-com-adaptador-para-mangueira-max-cromado-deca-305561/p) | só a forma |
| Misturador de parede | [hansgrohe Talis](https://pro.hansgrohe.com/articledetail-talis-single-lever-basin-mixer-for-concealed-installation-wall-mounted-with-spout-16-5-cm-31618000) e [linha Deca Duna Clássica](https://www.aecweb.com.br/produto/linha-duna-classica/19842) | avanço de 165 no Talis |
| Ducha higiênica | [Deca Izy Plus 1984](https://www.telhanorte.com.br/ducha-higienica-izy-plus-1984-c24-com-registro-derivacao-e-gatilho-cromada-deca-712442/p) e, com misturador, [Deca Level](https://www.telhanorte.com.br/acabamento-monocomando-para-ducha-higienica-baixa-e-alta-pressao-level-cromado-deca-1381490/p) | mangueira de cerca de 1.200 |
| Espelheira | MadeiraMadeira Aurora e Lavinia | 800 × 615 × 120 e 1005 × 610 × 120 |
| Papeleira | [Deca Slim](https://www.telhanorte.com.br/porta-papel-higienico-cromado-slim-deca-635707/p) | só a forma |

**Estimativas minhas:** curvas e espessura da louça, raios das cubas, perfis e dobradiças do box, diâmetros e alavancas das torneiras, alturas de instalação e o diâmetro de 350 da cuba redonda menor. Confira na ficha do modelo escolhido antes de usar em obra.

### O que vale saber

- **Louça em malha de controle:** tanque, bidê, mictório e cuba de apoio usam a malha editável do criador, desenhada por mim e guardada como dado pronto. Ela estica com largura, profundidade e altura, mas a espessura da louça estica junto. Para mudar a curva, você move os pontos da malha, porque não há medida para cada curva.
- **Água quente e fria:** nas peças novas, a quente fica à esquerda de quem olha para a parede. No bidê e no chuveiro com misturador que você já tinha, é o contrário. Não mudei, porque isso moveria os pontos dos projetos prontos.
- **Lista de corte da bancada:** ainda traz a cuba antiga, de chapas de 10 mm.
- **Dimensionamento hidráulico:** as peças novas entraram na tabela de pesos já existente, junto de lavatório, torneira e bidê. O cálculo não mudou.
- **Botão Aparelho sanitário:** as peças novas estão na Biblioteca, mas ainda não nessa paleta curta.

### Código e testes do lote 3

- **Ramo:** `feat/biblioteca-banheiro`, enviado ao GitHub. Nada entrou na `main`.
- **Criador:** as 17 peças abrem no criador, aceitam mudança de nome, material, posição e medidas, e salvam e reabrem iguais. Conferi por teste automático, sem abrir a tela.
- **Testes da biblioteca:** os arquivos que usam as peças passaram. Um teste de velocidade da parte elétrica ora passa, ora falha por pouco, e também falhou na `main` sem as minhas mudanças.
- **Bateria completa:** o primeiro quarto passou inteiro, com 976 arquivos e 10.901 testes. Parei no segundo quarto, sem falha até ali, porque a bateria inteira roda uma vez só no ramo que junta os quatro lotes.
- **Tipos e padrão do código:** sem erros.
- **Não rodei:** o app na tela, os testes visuais, os de Rust e a validação externa de IFC, que pede um programa que não está instalado aqui.
- **Arquivos comuns que mudei:** lista da biblioteca, símbolos e corpos de louça, tabela de pesos hidráulicos, classe IFC da cuba de apoio e contagens nos testes.
- **Junção com os outros lotes:** só há conflito com a cozinha, em quatro arquivos: três contagens de teste e a linha de importação do arquivo que os dois lotes dividem. Resolve-se somando os dois lados.

## Lote 4: marcenaria

Os móveis agora são montados como na marcenaria: caixa com fundo e rodapé, gavetas completas, vãos que não vergam e lista de corte com todas as peças.

### Guarda-roupa e roupeiro de correr

![Módulos de guarda-roupa, conjunto e roupeiro de correr: antes e depois, fechados e por dentro](../imagens/lotes/marcenaria-1-guarda-roupa.jpg)

- **Caixa:** laterais até o chão, rodapé recuado na cor da caixa e fundo de 6 mm. O roupeiro mantém o rodapé escuro que já tinha.
- **Cabide:** tubo metálico com suportes, no lugar da tira de MDF.
- **Vãos:** maleiro com prateleira fixa e reforço na frente. Acima de 1,10 m entra uma divisória, e o roupeiro usa vãos de até 90 cm.
- **Gavetas:** caixa inteira com corrediça, afastada da dobradiça para a porta não travar.
- **Conjunto:** a lista de ferragens saía vazia e agora soma a de cada módulo.

### Closet

![Closet aberto, sapateira, cabideiro e gaveteiro: antes, depois e por dentro](../imagens/lotes/marcenaria-2-closet.jpg)

- **Closet aberto:** ganhou fundo, rodapé, maleiro e três gavetas completas.
- **Sapateira:** prateleiras inclinadas a 15°, com batente na frente.
- **Gaveteiro:** caixas de 15 mm, corrediças e pega recortada na frente.

### Rack e painel de TV

![Rack, painel de TV e painel ripado com rack: antes, depois e por dentro](../imagens/lotes/marcenaria-3-rack-tv.jpg)

- **Painel de TV:** a estante de nove nichos virou painel ripado com chapa lisa e rack de três gavetas na cor das ripas. A pega é a fresta embaixo do tampo. Quem quiser a estante escolhe o modelo Nichos.
- **Rack:** fundo com passagem de cabo, prateleiras e folga entre as portas. Os pés quadrados continuam, com mais um par no meio acima de 1,50 m.
- **Fixação:** a chapa da TV fica sobre sarrafos, e o rack suspenso é preso na parede.

### Painéis ripados

![Painel ripado com moldura, vertical e horizontal: antes, depois e por dentro](../imagens/lotes/marcenaria-4-ripados.jpg)

- **Erro corrigido:** nos painéis vertical e horizontal, a chapa de fundo ficava na frente e escondia as ripas.
- **Fixação:** sarrafos atrás quando o painel tem 45 mm ou mais. Na imagem por dentro, os painéis vertical e horizontal estão com 60 mm.

### Gabinetes de banheiro

![Bancada de banheiro com portas e com gavetas, gabinete suspenso e bancada com cuba esculpida: antes, depois e por dentro](../imagens/lotes/marcenaria-5-banheiro.jpg)

- **Gavetas:** a de cima é em U e contorna a cuba e o sifão. As duas têm caixa e corrediça.
- **Caixa:** travessas sob a pedra, fundo aberto na altura do encanamento e travessa para prender na parede.
- **Pedra, cuba e torneira:** não mexi, são do lote de banheiro.

### Torre de forno, prateleira e puxadores

![Torres de forno e prateleiras com três tipos de suporte: antes, depois e por dentro](../imagens/lotes/marcenaria-6-torre-prateleira.jpg)

- **Torre de forno:** nicho com base de 25 mm, ventilação atrás e prateleiras. O nicho vem vazio, e o forno é um bloco à parte, como mostra a imagem abaixo.
- **Prateleira:** você escolhe entre pino invisível, mão francesa e sarrafo.
- **Puxadores:** a barra maciça virou alça com pés e vão para a mão. Saiu da lista de corte e ficou só nas ferragens.

![Torre de forno com o nicho vazio e com o Forno embutido da biblioteca no lugar](../imagens/lotes/torre-de-forno-vazia.jpg)

A imagem de cima ainda mostra a torre com o forno simplificado, que saiu. Na torre padrão de 60 cm, o **Forno embutido** entra com elevação de 609 mm e a frente 65 mm à frente da caixa.

### Lista de corte

Contagem na medida padrão de cada peça:

| Peça | Peças antes | Peças depois | Sem chapa antes | Sem chapa depois |
| --- | --- | --- | --- | --- |
| Guarda-roupa, módulo | 12 | 30 | 5 | 0 |
| Closet aberto | 17 | 49 | 2 | 0 |
| Rack | 14 | 15 | 5 | 0 |
| Torre de forno | 12 | 15 | 5 | 0 |

Peça sem chapa não entra no plano de corte. A fita também estava na borda errada nessas famílias, e agora está na borda que aparece.

### Fita de borda nas outras famílias

Corrigi mais 27 famílias. Só a lista de corte mudou: nos 310 modelos da biblioteca, o desenho continua idêntico.

- **Laterais e divisórias:** a fita vai na altura da frente. Antes ia na ponta de cima, com a medida da profundidade.
- **Bases, topos e prateleiras:** a fita vai na frente. Em móvel solto, vai também nas pontas que aparecem.
- **Armários aéreos:** as laterais levam fita também embaixo, que se vê de baixo.
- **Escrivaninha e mesa com gaveteiro:** o tampo leva fita nos quatro lados, e os painéis, na frente e atrás.
- **Sem fita:** pedra, vidro e rodapé encoberto. Nos tampos de cozinha e banheiro considerei pedra, que é o material que o Hestia usa neles.

| Peça | Fita antes (m) | Fita depois (m) |
| --- | --- | --- |
| Estante de 80 cm | 4,49 | 8,62 |
| Armário de lavanderia de 80 cm | 13,68 | 17,24 |
| Armário aéreo de 60 cm | 6,86 | 8,26 |
| Cristaleira de 90 cm | 3,47 | 6,97 |
| Armário baixo de 80 cm, com o tampo fora da conta | 8,20 | 7,43 |

**Falta nos móveis do lote 1:** mesa de escritório com gavetas, aparador, mesa e banco simples já estão certos no ramo daquele lote, e não mexi neles aqui. Os tampos de madeira das outras mesas ainda levam fita em um lado só.

### O que muda nos projetos salvos

Nada muda sozinho: cada projeto guarda a própria cópia das peças que já usa. As peças novas entram em projeto que ainda não tem aquela família, ou quando você carrega a família de novo e aceita substituir. Nesse caso, as medidas externas e os parâmetros continuam, e mudam estas:

- **Painel de TV:** a estante de nichos passa a ser o ripado com rack.
- **Guarda-roupa conjunto:** módulos acima de 65 cm passam a ter duas portas. Antes era acima de 85 cm.
- **Torre de forno de 70 cm:** passa de 1 para 2 portas em cada armário.
- **Cor trocada em uma peça interna:** pode se perder onde essa peça mudou de nome.

### Referências do desenho

Para cada peça que mudou de aparência, procurei um produto ou guia real. Usei só a ideia e as proporções.

| Peça | Referência | O que segui |
| --- | --- | --- |
| Painel de TV | [Painel Ripado Supreme](https://www.madeiramadeira.com.br/-865768.html) e [Rack Vik Camaru](https://www.casasbahia.com.br/rack-com-painel-ripado-para-tv-ate-55-polegadas-2-gavetas-prateleira-mdf-vik-camaru-perola/p/1561109603) | ripas nas laterais, centro liso, rack de três gavetas e fresta como pega |
| Painel ripado com rack | [Painel Apolo](https://www.madeiramadeira.com.br/-487776128.html) | confirma o desenho que você já tinha |
| Painéis ripados | [Guia da Loja do Mecânico](https://www.lojadomecanico.com.br/blog/como-fazer-painel-ripado/) e [manual do painel Casablanca](https://cdn2.madeiramadeira.com.br/atributo/moldurama/1305473-manualdeinstalaopaineltvripadomdf-casablanca-1.pdf) | ripas coladas sobre a chapa e sarrafos na parede |
| Puxador em alça | [Inspire Square 128 mm](https://www.leroymerlin.pt/produtos/puxador-para-movel-inspire-square-inox-128mm-81967265.html) | barra quadrada com dois pés |
| Pega recortada | [Guia da Remodelista](https://www.remodelista.com/posts/remodeling-101-cutout-cabinet-pulls/) | recorte em U no topo da frente |
| Guarda-roupa | [Módulo Altezza 70 cm](https://www.madeiramadeira.com.br/-576730551.html) e [Decor 87 cm](https://www.madeiramadeira.com.br/-864541.html) | duas portas, gavetas internas e rodapé na cor da caixa |
| Closet aberto | [Closet Itália](https://www.madeiramadeira.com.br/-743453.html) | maleiro, cabides, prateleiras e bloco de três gavetas |
| Sapateira | [Sapateira AZ1006](https://www.madeiramadeira.com.br/-448542.html) e [Komplement, da IKEA](https://www.ikea.com/ie/en/p/komplement-shoe-shelf-white-60257257/) | prateleira inclinada com batente |
| Rack | [Rack Denver](https://www.madeiramadeira.com.br/-977218.html) e [Rack Charlotte](https://www.madeiramadeira.com.br/rack-retro-para-tv-ate-75-polegadas-mdf-180cm-2-portas-charlotte-marrom-898110.html) | fundo, prateleira no nicho, passagem de cabo e pé no meio |
| Gaveta em U | [Fine Homebuilding](https://finehomebuilding.com/2009/10/15/wraparound-lavatory-drawer) | gaveta que contorna a cuba |
| Torre de forno | [Torre Brilhante](https://www.madeiramadeira.com.br/-560465866.html) e [forno Electrolux OE8MX](https://www.casasbahia.com.br/forno-eletrico-de-embutir-electrolux-oe8mx-inox-80l-220v/p/3393179) | duas portas por armário e forno com botões e puxador |
| Prateleira | [Suporte de aço em L](https://www.telhanorte.com.br/suporte-para-prateleira-de-aco-em-l-20x25cm-branco-multivisao-1375687/p) e [guia da Leroy Merlin](https://www.leroymerlin.pt/bricolage/diy/como-instalar-uma-prateleira-sobre-ripas.html) | os dois suportes opcionais, já que o padrão continua com a aparência de antes |

**Voltou ao desenho antigo, por falta de referência:** os pés quadrados do rack e as três gavetas do painel ripado com rack de 2,80 m. O rodapé novo dos guarda-roupas e closets saiu do preto e ficou na cor da caixa.

### Medidas e origem do lote 4

- **Guia do marceneiro da Arauco:** maleiro de 45 cm, alturas de cabide para camisa e vestido, fundo de 6 mm e posição do cabide.
- **Fichas de ferragem:** corrediça de 46 × 12,7 mm (Hettich) e tubo de cabide de 30 × 15 mm até 1,20 m (Salice).
- **Manuais de forno:** nicho de 580 × 560 × 560 mm (Brastemp BO260AR). Outros fornos mudam, então confira o manual do seu.
- **Estimativas minhas:** reforços, travessas, espaçador da gaveta, pés, inclinação da sapateira e vão de ventilação.
- **Limite:** com menos de 47 cm de fundo, o cabide não cabe na posição normal no guarda-roupa.

### Nome dos lados com fita

A tela agora dá o nome pela posição da peça no móvel, e é a mesma borda que o 3D desenha:

| Peça | Antes | Agora |
| --- | --- | --- |
| Prateleira, fita na frente | Fundo | Frente |
| Lateral, fita na frente | Esq. | Frente |
| Porta, fita em volta | Frente, Fundo, Esq. e Dir. | Esq., Dir., Em cima e Embaixo |

- **Onde vale:** a lista de peças, a lista de corte, o painel da peça e os padrões prontos de fita, nos sete idiomas.
- **Botão Só frente:** põe a fita na frente de verdade. Nas portas e painéis, que não têm essa borda, ele vira Só em cima.
- **CSV, etiquetas e lista de produção:** continuam com C1 e C2 para os lados do comprimento e L1 e L2 para os da largura. Esses nomes já estavam certos.

### Fita dos móveis feitos no criador

O criador agora põe a fita na borda da frente das laterais, base, topo, prateleiras, divisórias, tampo, acabamentos externos, ripado e sapateira. Portas e gavetas já estavam certas.

| Móvel do criador | Fita antes | Fita agora |
| --- | --- | --- |
| Armário novo, 80 × 72 × 56 cm | 2,72 m | 5,21 m |
| O mesmo, com duas prateleiras | 4,25 m | 6,74 m |
| Roupeiro pronto, 180 × 240 × 60 cm | 35,12 m | 44,54 m |
| Painel de TV pronto, com ripado em pé | 4,22 m | 23,99 m |

No painel de TV a diferença é grande porque cada ripa em pé tinha fita só na ponta de cima, e agora tem na frente inteira.

As outras bordas à vista também nascem com fita:

- **Pontas:** da base, do topo, do tampo, do rodapé, da sapata e dos acabamentos de cima e de baixo. Onde um acabamento lateral cobre a ponta, ela fica sem fita.
- **Bordas de cima:** das laterais que vão até o alto, da traseira da gaveta e, no móvel aberto em cima, do fundo grosso, das divisórias e das ripas em pé. Com tampo por cima, ficam sem fita.
- **Gaveta interna:** a ponta da frente das duas laterais.
- **Travessa e rodapé:** a travessa da frente tem fita na frente, e o rodapé não tem mais a fita que encostava na base.

As bordas de baixo, viradas para o chão, continuam sem fita. Num armário aéreo elas podem aparecer, e a fita se põe no painel da peça.

Para tirar a fita de uma ponta encostada em outro móvel, selecione a peça no criador e, em Fabricação, clique em Esq. ou Dir. no desenho da fita. A escolha vale para todas as cópias desse móvel e continua depois de outras edições.

Móvel já salvo não muda ao abrir o projeto nem ao abrir no criador. Ele se corrige quando você o edita, e a fita que você escolheu à mão continua como está.

### O que encontrei e não mudei

- **Fita visível no 3D do projeto:** dá para pintar as bordas sem aumentar a malha, mas mexe no motor.
- **Peça girada 90° dentro de outra:** o motor não gira a fita junto. No armário de canto em L, a base e a travessa da ala lateral ainda saem com a fita no lado errado.
- **Catálogo de ferragens:** faltam mão francesa e suporte invisível. Eles aparecem no desenho, mas não na lista com o nome certo.

* **Veio deitado no 3D do projeto:** nas laterais e portas de madeira o veio aparece na horizontal, como nas imagens acima. No criador de componentes ele está em pé. O ajuste é no 3D do projeto, fora da biblioteca.

- **Desconto da fita no plano de chapa:** a conta já vinha trocada na main. A fita colada ao longo do comprimento deveria diminuir a largura da peça, mas diminui o comprimento, e o contrário também. Uma base de 800 × 560 mm com fita na frente e nas pontas sai com corte de 799,55 × 559,1 mm, e o certo é 799,1 × 559,55 mm. Com fita de 2 mm, o erro chega a 2 mm.
- **Largura da fita:** a fita padrão tem 22 mm e não cobre bordas de 25 e 30 mm. Isso acontece no tampo e nas ripas de 30 mm do criador e em 25 famílias da biblioteca, quase todas com tampo grosso.
- **Medidas na lista de corte:** a lista mostra a medida final da peça, já com a fita, e não diz isso. A medida de corte só aparece no plano de chapa.

### Código e testes do lote 4

No ramo `feat/biblioteca-marcenaria`, criado a partir da main da versão 0.3.0. Nada foi juntado na main, e não mexi em Rust nem nos cálculos do motor. A lista de peças do motor só passou a informar a posição de cada peça, para a tela dar o nome certo ao lado.

Rodei os 1.299 arquivos de teste que citam famílias, componentes e móveis: 19.215 testes passaram e 6 falharam.

- **Cinco de velocidade, da elétrica:** estouraram o tempo com a máquina cheia e passaram quando rodei sozinhos.
- **Um da cama do gerador:** falha igual na main, sem as minhas mudanças.
- **Valores de referência refeitos:** a regressão A7, só nas famílias que mudei, e os testes da lista do armário baixo, que esperavam a fita na borda errada.
- **Não rodei:** a bateria completa do repositório nem o aplicativo aberto na tela.

Depois dos ajustes de desenho, rodei de novo 408 arquivos, os de famílias, componentes e móveis: 13.549 testes passaram e 1 falhou, o mesmo da cama do gerador.

Depois da fita, rodei 775 arquivos: 16.375 testes passaram e 1 falhou, o mesmo da cama do gerador. Alguns estouraram o tempo com a máquina cheia e passaram sozinhos. Deixei de fora os testes de estresse e de velocidade. Um teste novo confere a fita na frente em cada família, e hoje este ramo se junta aos outros três sem conflito.

Depois dos nomes dos lados, rodei 1.523 arquivos: 24.346 testes passaram e 1 falhou, o mesmo da cama do gerador. Um teste da tela da lista ainda esperava a contagem antiga de linhas do armário baixo, e eu o atualizei nesta rodada. Testes novos conferem prateleira, lateral e porta nas duas listas, no painel da peça e no 3D.

Depois da fita do criador, rodei 661 arquivos, os de famílias, criador e listas: 12.276 testes passaram e 1 falhou, o mesmo da cama do gerador. Testes novos conferem a fita na frente em todos os modelos prontos do criador e que o móvel salvo abre igual.

Depois da travessa e do rodapé, rodei os mesmos 661 arquivos: 12.277 testes passaram e 1 falhou, o mesmo da cama do gerador.

Depois de pôr fita em todas as bordas à vista, rodei os mesmos 661 arquivos: 12.281 testes passaram e 1 falhou, o mesmo da cama do gerador. Mudei o teste da sapata, que esperava as pontas sem fita.

## Peças que faltavam: cobertura e entrada

Nove famílias novas, montadas como o produto real e editáveis no criador. Nada foi para a main. São aparelhos comprados prontos, então não entram na lista de corte.

### Coletor solar e boiler

O coletor vai de 1 a 5 em bateria, paralelo ao telhado ou sobre triângulos na laje. O boiler tem quatro tamanhos, de 200 a 500 L, com todas as bocas de água, o respiro e a resistência elétrica ligáveis.

![Coletor solar no telhado e na laje e boiler, em 3D](../imagens/lotes/cobertura-1-coletor-boiler.jpg)

### Placa fotovoltaica e inversor

As placas formam um arranjo de até 6 colunas por 3 fileiras, em pé ou deitadas, com trilhos, grampos e ganchos para telha, ou com triângulos para laje. O inversor tem quatro potências, de 3 a 12 kW.

![Placas fotovoltaicas com suporte e inversores, em 3D](../imagens/lotes/cobertura-2-placas-inversor.jpg)

### Padrão de entrada de energia

Segue o arranjo da norma N-321.0001 da Celesc, de Santa Catarina: poste, ramal, caixa com medidor e disjuntor, eletrodutos, aterramento e caixa de inspeção. Serve para ligação monofásica, bifásica e trifásica, com a caixa no poste ou na mureta. Os padrões mudam de uma concessionária para outra, e esta peça não é aprovada por nenhuma: confira com a sua antes de usar em projeto.

![Padrão de entrada no poste e na mureta, com detalhes do ramal e da caixa de medição](../imagens/lotes/entrada-3-padrao-de-entrada.jpg)

### Carregador, videoporteiro e câmera

O carregador pode ficar na parede ou no pedestal, com o cabo enrolado e o conector Tipo 2. O videoporteiro são duas famílias, o módulo externo e o monitor interno. A câmera é bullet ou dome, na parede ou no forro, e gira para apontar.

![Carregadores de carro, videoporteiro externo e interno e câmeras, em 3D](../imagens/lotes/entrada-4-carregador-porteiro-camera.jpg)

### Desenho em planta das peças de cobertura e entrada

Cada família tem símbolo próprio, que acompanha as medidas.

![Símbolos em planta das peças de cobertura e entrada](../imagens/lotes/cobertura-entrada-5-planta.jpg)

### Produto real de cada peça nova

| Peça | Produto ou documento que ela segue | O que ficou estimado |
| --- | --- | --- |
| Coletor solar | [Komeco Maxime Prime](https://www.komeco.com.br/arquivos/manuais/aquecimento-solar/coletor-solar/manual-coletor-solar-linha-maxime-prime.pdf); triângulo de laje da [Vulcano](<https://www.vulcano.pt/ocsmedia/optimized/full/o548174v272_(Telhado_plano)_Manual_de_instalao_FCC-2V.pdf>), de Portugal | Largura da caixa, trilhos, ganchos e triângulo |
| Boiler | [Komeco Maxime Prime](https://www.komeco.com.br/arquivos/manuais/aquecimento-solar/coletor-solar/manual-coletor-solar-linha-maxime-prime.pdf) | Relevo das tampas, caixa da resistência, dreno e cavalete |
| Placa de 550 W | [Intelbras EMSH 550M HC](https://backend.intelbras.com/sites/default/files/2025-05/datasheet-emsh-550m-hc-pt.pdf) | Caixas de junção e chapa do gancho |
| Placa de 435 W | [Intelbras EMSL 435M HC](https://backend.intelbras.com/sites/default/files/2025-02/datasheet-emsl-435m-hc-pt.pdf) | O mesmo |
| Placa de 440 W, toda preta | [Jinko Tiger Neo](https://panpower.eu/pt/paineis-solares/4853-jinko-n-type-tiger-neo-440w-todo-preto-mc4.html), de loja europeia | O mesmo |
| Inversor de 5 e 8 kW | [WEG SIW200G](https://static.weg.net/medias/downloadcenter/h09/h17/WEG-SIW-inversores-string-50105878-pt.pdf) | Ordem dos conectores embaixo |
| Inversor de 3 kW | [Growatt MIN](https://download.aldo.com.br/pdfprodutos/Produto68202IdArquivo26063.pdf) | O mesmo |
| Inversor de 12 kW | Deye SUN-12K-G03-LV | O mesmo |
| Padrão de entrada | [Celesc N-321.0001](https://celesc.com.br/arquivos/normas-tecnicas/padrao-entrada/Normas/N-321.0001.pdf) e [manual simplificado de 2020](https://udesc.br/arquivos/udesc/id_cpmenu/9731/manual_simplificado_padrao_entrada_energia_eletrica_17218302494815_9731.pdf) | Largura e afinamento do poste com caixa, tamanho do medidor, curva de 1 1/4" |
| Carregador de 7,4 kW | [Intelbras EVE 0074C](https://backend.intelbras.com/sites/default/files/2024-07/Ficha%20t%C3%A9cnica%20EVE%200074C%20-%20Full%20Range_0.pdf) | Eletroduto até a parede e gancho do cabo |
| Carregador de 22 kW | [Intelbras EVE 0220CP](https://backend.intelbras.com/sites/default/files/2026-12/Manual_EVE_0220CP_05-26_site_0.pdf) | Forma da frente, vista só em foto pequena |
| Videoporteiro | Intelbras [IV 7010 HF](https://backend.intelbras.com/sites/default/files/2026-02/Manual_IV%207010%20HF_01-26_site.pdf), [IV 4010 HS](https://backend.intelbras.com/sites/default/files/2026-02/Manual_IV_4010_HS_01-26_site.pdf) e [IVR 1010](https://backend.intelbras.com/sites/default/files/2025-08/Manual_IVR_1010_01-25_site.pdf) | Profundidade da aba e divisão das teclas |
| Câmera | Intelbras [VIP 1230 B e D](https://backend.intelbras.com/sites/default/files/2025-04/Datasheet%20UNIFICADO%20VIP%201230%20BD%20G5%20V9_0.pdf) e [VIPC 1230 B](https://backend.intelbras.com/sites/default/files/2026-02/Datasheet%20UNIFICADO%20-%20VIPC%201230%20BD%20G2%20v7.pdf) | Quantidade de LEDs |

### O que vale saber antes de usar

- **Padrão de entrada:** li cerca de um terço da norma e vi os desenhos do manual de 2020, mais antigo que ela. A montagem na mureta segue o texto da norma e o desenho 04 do manual.
- **Peças avulsas que já existiam:** a caixa de medição avulsa está deitada, com 420 × 260 mm, e no documento da Celesc ela fica em pé. A caixa de inspeção avulsa é de parede, e a do padrão fica no chão. Não mexi em nenhuma das duas.
- **Boiler:** ainda não conta como fonte de água no dimensionamento hidráulico. Isso é mudança no motor, e não fiz.
- **Placas:** um arranjo é sempre uma série elétrica só. Para duas séries, use duas peças.
- **Telhado:** a inclinação é digitada na peça. Ela não se encaixa sozinha na água do telhado.
- **Criador:** o editor de corpos recusa mudar uma peça furada por outra, um erro que já existia. Montei o padrão sem esse recurso e não corrigi o criador.

### Código e testes de cobertura e entrada

O código está no ramo `feat/faltantes-cobertura-entrada`, commit `36cdbd4`, sem PR.

As nove famílias abrem, editam, desfazem, salvam e reabrem no código do criador. Rodei os testes que passam pela biblioteca, em três partes:

- **Motor:** 5.970 passaram. Falhou o da cama do gerador, que já falha na main. Dois da mesa com cadeiras estouraram o tempo com a máquina cheia e passaram sozinhos.
- **Modelo e criador:** os 5.443 passaram.
- **Planta, 3D, IFC e telas:** 4.758 passaram. Um achou a tabela do IFC desatualizada por mim, e corrigi. Dois estouraram o tempo e passaram sozinhos. O das miniaturas de instalações passa do limite de 5 segundos, e no ramo de origem também passa.

Não rodei a bateria completa, que fica para a junção das quatro frentes, e não abri a tela do aplicativo.

## Peças que faltavam: banheiro, cozinha e lavanderia

As oito peças da lista viraram 16 famílias novas, editáveis no criador. Nada foi para a main. São produtos comprados prontos, então não entram na lista de corte.

### Barras de apoio

São quatro famílias: reta, em L, lateral articulada ou fixa, e de lavatório. A altura de cada tipo já sai na posição da NBR 9050, e a peça avisa quando comprimento, altura, diâmetro ou distância da parede saem da norma.

![Barras de apoio reta, em L, articulada e de lavatório](../imagens/lotes/faltantes-banho-cozinha-1-barras-de-apoio.jpg)

### Exaustor, cabides e saboneteiras

O exaustor tem versão de parede e de forro, com saída para duto de 100 ou 150 mm e ponto elétrico. O cabide é simples ou duplo, e o cabideiro leva de 2 a 8 ganchos. A saboneteira tem prato encaixado em duas hastes ou prato de vidro, e há um dispensador de sabonete líquido.

![Exaustores, dispensador, cabides, cabideiro e saboneteira](../imagens/lotes/faltantes-banho-cozinha-2-exaustor-cabides-saboneteira.jpg)

### Purificador, filtro de barro e tanquinho

O purificador tem três frentes, com ou sem água gelada, e ponto de água fria atrás. O filtro de barro vai de 4 a 10 litros e pode ser mostrado em corte, com as velas. O tanquinho tem cinco tamanhos, de 10 a 20 kg, com tampa aberta ou fechada.

![Saboneteira de vidro, purificadores, filtro de barro e tanquinho](../imagens/lotes/faltantes-banho-cozinha-3-purificador-filtro-tanquinho.jpg)

### Varais

O de teto tem quadro único ou varetas individuais e pode ficar baixado ou recolhido. O de parede é sanfonado e abre na medida escolhida. O de chão tem abas abertas ou recolhidas.

![Varal de teto de quadro e de varetas, varal sanfonado e varal de chão](../imagens/lotes/faltantes-banho-cozinha-4-varais.jpg)

### Desenho em planta das peças de banheiro, cozinha e lavanderia

Cada família tem símbolo próprio. O varal de teto sai tracejado, porque fica acima do corte.

![Símbolos de planta das 16 famílias](../imagens/lotes/faltantes-banho-cozinha-5-plantas.jpg)

### De onde vêm as medidas das barras de apoio

A edição usada é a ABNT NBR 9050:2020. O texto da emenda de 2020 está aberto na [Prefeitura de Canoas](https://canoas.rs.gov.br/norma-abnt-nbr-9050-2015-emenda-1-2020). O que não aparece ali foi lido em um [laudo de acessibilidade da AGU](https://www.gov.br/agu/pt-br/acesso-a-informacao/acoeseprogramas/acessbilidade-nas-edificacoes-da-agu/sc-laudo-florianopolis-pf_pu_cju_uea-pdf.pdf), que cita a norma item por item.

| Medida | Valor | Item da norma | Lido em |
| --- | --- | --- | --- |
| Diâmetro da barra | 30 a 45 mm; as peças nascem com 31,75 mm, do catálogo | 7.6.3 | Emenda |
| Distância livre da parede | 40 mm ou mais | 7.6.3 e Anexo C | Laudo |
| Bacia, barra lateral horizontal | 80 cm ou mais, a 75 cm do piso | 7.7.2.2.1 | Emenda |
| Bacia, barra lateral vertical | 70 cm ou mais, 10 cm acima da horizontal | 7.7.2.2.1 | Emenda |
| Bacia, barra do fundo | 80 cm ou mais, a 75 cm do piso; até 89 cm com caixa acoplada | 7.7.2.2.2 e 7.7.2.2.3 | Emenda |
| Bacia sem parede ao lado | Passa da bacia 20 cm (fixa) ou 10 cm (articulada) | 7.7.2.2.3 e 7.7.2.2.4 | Emenda |
| Boxe, barra em L | 70 cm ou mais na horizontal, a 75 cm do piso | 7.12.3 | Laudo |
| Lavatório, barra horizontal | Face de cima entre 78 e 80 cm | 7.8.1 | Laudo |
| Lavatório, barra vertical | 40 cm ou mais, a 90 cm do piso | 7.8.1 | Laudo |

Antes de usar em projeto, vale conferir os números do boxe e do lavatório no texto original da norma.

### Produto real de cada peça de banheiro, cozinha e lavanderia

| Peça | Produto que ela segue | O que ficou estimado |
| --- | --- | --- |
| Barra reta | Deca Conforto de [70 cm](https://www.madeiramadeira.com.br/barra-de-apoio-conforto-70-cm-aco-polido-deca-2310-i-070-pol-708093046.html) e de [80 cm](https://www.telhanorte.com.br/barra-de-apoio-80cm-conforto-black-matte-2621053/p) | Raio da curva e espessura da canopla |
| Barra em L | [Wog 70 × 70](https://www.telhanorte.com.br/barra-de-apoio-parede-em-l-aco-inox-70x70cm-6053349-wog-1214080/p) | Posição da fixação do canto |
| Barra lateral | [Deca articulada de 80 cm](https://www.madeiramadeira.com.br/barra-de-apoio-lateral-articulada-80cm-conforto-2315-i-080-pol-deca-333627.html) | Trava e pino; a versão fixa não tem foto de produto igual |
| Barra de lavatório | [Deca de 30 cm](https://www.telhanorte.com.br/barra-de-apoio-lateral-30cm-conforto-inox-2621169/p) e [Sicmol em U](https://www.telhanorte.com.br/barra-de-seguranca-aluminio-680x220x480mm-u-lavatorio-sicmol-1511955/p) | Pé do U |
| Exaustor | [Ventisol EXB 100 e 150](https://assets.mlcdn.com.br/conteudoproduto/manual/22/224384400.pdf) e [Tramontina BA100 e BA150](https://assets.tramontina.com.br/upload/tramon/imagens/TEC/94523003MIP001.pdf) | Lâminas da grade, hélice e motor |
| Cabide | Deca Disco [simples](https://produtos.deca.com.br/2060.C.DSC/fichaTecnica/ficha_tecnica_1659355809357_2060.C.DSC.pdf) e [duplo](https://produtos.deca.com.br/Deca/2062.C.DSC/fichaTecnica/ficha_tecnica_1744399864176_2062.C.DSC.pdf) | Luva da haste |
| Cabideiro | [Furkin de quatro ganchos](https://www.madeiramadeira.com.br/cabideiro-de-parede-metal-quatro-ganchos-banheiro-roupa-toalhas-1815648.html) | Quase tudo: só a largura de 50 cm e os quatro ganchos vêm do anúncio |
| Saboneteira | [Deca Disco](https://produtos.deca.com.br/2010.C.DSC/fichaTecnica/ficha_tecnica_1656761857601_2010.C.DSC.pdf) e [Lorenzetti Loren Luna](https://www.telhanorte.com.br/saboneteira-cromada-para-parede-com-vidro-loren-luna-c41-lorenzetti-1131443/p) | Espessura do vidro e suporte |
| Dispensador de sabonete | Premisse [Velox](https://fabesul.com.br/HabilB2B/Catalogo/28909-FICHA.pdf) e [Invoq](https://fabesul.com.br/HabilB2B/Catalogo/29152-FICHA.pdf) | Curvas; o Invoq usa a forma do Velox |
| Purificador | Electrolux [PE12](https://images.colombo.com.br/produtos/919710/919710_1625843830809.pdf), [PE15](https://www.kabum.com.br/produto/906486/purificador-de-agua-electrolux-efficient-eletronico-agua-fria-natural-e-gelada-preto-pe15p-bivolt) e [PN10](https://www.casasbahia.com.br/purificador-de-agua-electrolux-efficient-compacto-agua-natural-com-tecnologia-acqua-pure-pn10x/p/1582667083) | Divisão da profundidade e traseira |
| Filtro de barro | [São João, da Cerâmica Stéfani](https://lojadofiltro.com.br/produtos/filtro-de-barro-sao-joao-tradicional/) | Parede da cerâmica, interior e torneira |
| Tanquinho | Suggar Lavamax Eco de [10 kg](https://www.gazin.com.br/produto/tanquinho-suggar-lavamax-eco-10kg-semiautomatico-dispenser-para-sabao/6544/branco/220-volts) e de [20 kg](https://www.casasbahia.com.br/lavadora-de-roupa-semi-automatica-suggar-lavamax-eco-20-kg/p/1560264215), [Newmaq de 10 kg](https://www.casasbahia.com.br/tanquinho-newmaq-10kg-semiautomatico-com-big-dispenser/p/1576833110), Colormaq de [15 kg](https://www.americanas.com.br/tanquinho-de-lavar-roupas-colormaq-15kg-lcs15-8381913/p) e de [20 kg](https://www.pontofrio.com.br/tanquinho-lcs20-20kg-prata-colormaq/p/1567968932) | Todos usam a forma do Suggar de 10 kg; mangueira e bocais atrás |
| Varal de teto | Secalux [Nice](https://www.telhanorte.com.br/varal-de-teto-nice-de-aluminio-120x56cm-secalux-1497103/p) e [Prático](https://www.telhanorte.com.br/varal-pratico-teto-ou-parede-120x56cm-de-aco-branco-secalux-1178180/p) | Bitola das varetas e roldanas |
| Varal sanfonado | [Secalux de 1 m](https://www.madeiramadeira.com.br/varal-sanfonado-aco-branco-resistente-1-00-mt-secalux-726825797.html) | Espessura das barras e suporte |
| Varal de chão | Mor [Slim](https://www.gazin.com.br/produto/varal-de-chao-portatil-mor-slim-com-abas-em-aco/2610/sem-cor/sem-voltagem) e [6005](https://www.casasbahia.com.br/varal-de-chao-mor-6005-em-aco-dobravel-com-abas-branco/p/22571) | Comprimento do quadro e inclinação das abas |

### O que vale saber antes de usar as peças de banheiro, cozinha e lavanderia

- **Filtro de barro:** o catálogo não tem barro natural. A cor usada é a do PVC marrom, que ficou parecida, mas a lista de materiais mostra esse nome.
- **Barra articulada de 60 cm:** nasce com aviso, porque não passa os 10 cm da frente da bacia que a norma pede.
- **Varal de parede:** fica na categoria Louças e metais, porque é ela que o Hestia encosta na parede pelo fundo.
- **Encaixe na parede:** no teste pelo código, o split, o depurador, a espelheira e a TV entram na parede quando são postos sobre ela. Isso vem da regra de encaixe do programa, não das peças, e não foi corrigido. Falta ver na tela.
- **Varal de chão:** não tem a posição dobrada para guardar.
- **Inox polido:** nas imagens sai claro e fosco, por causa do renderizador. Falta ver no aplicativo.

### Código e testes de banheiro, cozinha e lavanderia

O código está no ramo `feat/faltantes-banho-cozinha`, no commit `bfe3c7f4e`, criado a partir de `feat/biblioteca-integrada`. Nada foi para a main, não há PR e não mexi em Rust nem nos cálculos do motor.

- **Testes:** rodei 845 arquivos, com 17.976 testes. Com a máquina cheia, 14 falharam. Repeti sozinhos os arquivos deles e só um continuou falhando, o da cama do gerador, que já falha na main.
- **Criador:** as 16 famílias abrem, editam, desfazem, salvam e reabrem no código do criador.
- **Peso:** a saboneteira leva cerca de meio segundo para gerar o 3D na primeira vez, e o dispenser de sabonete, 0,16 s. A maioria das outras leva menos de 0,07 s.
- **Não testei:** o aplicativo aberto na tela e a bateria completa do repositório, que fica para a junção das quatro frentes.

## Peças que faltavam: quartos, sala e escritório

São sete peças novas: cadeira de escritório, berço, penteadeira, tapete, quadro de parede, rede e persiana rolô. Todas são famílias paramétricas e abrem, editam e salvam no criador. As sete não existiam no Hestia, então não há imagem de antes. O gerador de cortina só faz trilho ou varão com pregas e não cobria a persiana.

### Cadeira de escritório

Tem base de cinco patas com rodízios duplos, coluna a gás, mecanismo com alavancas e espuma de 60 mm no assento. A altura total regula o assento, de 420 a 540 mm.

![Cadeira de escritório em seis vistas: operacional, presidente, executiva e secretária](../imagens/lotes/quartos-sala-1-cadeira.jpg)

### Berço

É de madeira maciça, com varetas encaixadas em furo, cavilhas, parafuso com porca cilíndrica e estrado de ripas em três alturas. Por ser maciço, não leva fita. Vira minicama quando sai a grade da frente.

![Berço nacional, com estrado no alto, americano, miniberço, minicama e a montagem sem o colchão](../imagens/lotes/quartos-sala-2-berco.jpg)

### Penteadeira

É de MDF, com fita nas bordas à vista, gavetas com corrediça e fundo em canal, e painel do espelho preso na travessa de trás. Os tipos são simples, espelho redondo, camarim com lâmpadas e camarim com fita de LED. O puff que já existe na biblioteca serve de assento.

![Quatro penteadeiras e duas montagens sem o tampo](../imagens/lotes/quartos-sala-3-penteadeira.jpg)

### Tapete

As estampas são desenho próprio: moldura, losangos e listras, além do liso. A franja e o debrum são modelados.

![Tapetes de 2,00 × 2,50, 2,00 × 3,00 e 1,50 × 2,00, redondo, passadeira e a franja de perto](../imagens/lotes/quartos-sala-4-tapete.jpg)

### Quadro de parede

A moldura é cortada a 45 graus, com passe-partout, ou é uma tela em canaleta. Os quatro desenhos são meus e simples. O centro fica a 1,60 m do piso.

![Quadros 50 × 70, 30 × 40, A3, tela 90 × 60, trio e o canto da moldura](../imagens/lotes/quartos-sala-5-quadro.jpg)

### Rede

A rede tem punho de cordas, varandas e ganchos, ou suporte de madeira. A curva do pano muda com a distância entre os ganchos.

![Redes de casal, solteiro, casal grande e com suporte, e os detalhes do punho e do suporte](../imagens/lotes/quartos-sala-6-rede.jpg)

### Persiana rolô

Tem tubo, suportes, corrente de bolinhas com trava na parede e barra embaixo. Pode ser de tela solar, blackout ou dupla de faixas, com ou sem bandô, e abre de 0 a 100%.

![Persianas de tela solar, blackout e dupla com bandô, e os detalhes do comando](../imagens/lotes/quartos-sala-7-persiana.jpg)

### Desenho em planta das peças de quartos, sala e escritório

![Símbolos em planta das sete peças](../imagens/lotes/quartos-sala-8-planta.jpg)

### Produto real de cada peça de quartos, sala e escritório

| Peça | Produto que ela segue | Medida no Hestia, em mm |
| --- | --- | --- |
| Cadeira de escritório | Forma da [Presidente Web Design](https://www.madeiramadeira.com.br/cadeira-presidente-com-encosto-tela-mesh-linha-web-design-2665238.html), medidas da operacional pela [Nagano](https://www.kabum.com.br/produto/910307/cadeira-de-escritorio-nagano-tela-mesh-giratoria-1) e da secretária pela [Classic](https://www.kabum.com.br/produto/436493/cadeira-secretaria-design-office-moveis-com-base-giratoria-linha-classic-amarelo) | 610 × 620 × 1110 |
| Berço | [Casulo Casatema](https://www.madeiramadeira.com.br/berco-evolutivo-2-em-1-com-grades-palito-em-madeira-macica-casulo-casatema-madeiraoriginals-branco-676753960.html) e, no miniberço, [Yescasa](https://www.madeiramadeira.com.br/mini-berco-100-mdf-com-colchao-yescasa-500079.html) | 1360 × 660 × 900, mini de 940 × 440 × 880 |
| Penteadeira | [Laís](https://www.madeiramadeira.com.br/penteadeira-2-gavetas-com-espelho-retro-lais-567145.html) e [Camarim Requinte](https://www.madeiramadeira.com.br/-893997.html) | 1100 × 450 × 1350, camarim com 1700 de altura |
| Tapete | [Sofistik Fino](https://www.madeiramadeira.com.br/tapete-para-sala-2-00x2-50m-sofistik-fino-sao-carlos-1760729.html) e [New Boucle](https://www.madeiramadeira.com.br/tapete-new-boucle-11-06-havana-0-66x2-40m-sao-carlos-1102479.html), os dois da São Carlos | 2500 × 2000 × 12, passadeira de 2400 × 660 |
| Quadro | Moldura [Milo 50 × 70](https://www.leroymerlin.pt/produtos/moldura-milo-50x70-cm-bege-inspire-82294812.html), da Leroy Merlin | 500 × 34 × 700 |
| Rede | [Casal Sol a Sol](https://www.madeiramadeira.com.br/rede-de-dormir-casal-sol-a-sol-azul-claro-1110837.html) e [suporte de madeira](https://www.madeiramadeira.com.br/suporte-de-madeira-para-rede-de-descanso-4405017.html) | 3200 entre ganchos, a 1900 do piso |
| Persiana rolô | [Blackout](https://www.madeiramadeira.com.br/-2675622.html) da MadeiraMadeira, tela solar e dupla com bandô da Casas Bahia | 1600 × 80 × 1600 |

### De onde vêm as medidas de segurança do berço

| Medida | O que a fonte pede | No Hestia |
| --- | --- | --- |
| Vão entre as varetas | De 45 a 65 mm | De 45,7 a 59,6 mm em todos os tamanhos |
| Do estrado baixo ao topo da grade | Pelo menos 600 mm | 665 mm |
| Do estrado alto ao topo da grade | Pelo menos 300 mm | 350 mm |

As medidas vêm de um [artigo da UFV](https://periodicos.ufv.br/oikos/article/download/3604/1880/16636) e de um [artigo da UNESP](https://revista.feb.unesp.br/gepros/article/download/645/453/2716), que citam a norma brasileira antiga, e da [tabela da CATAS](https://catas.com/uploads/media/tabella-istruzioni-culle-lettini-eng.pdf) sobre a norma europeia EN 716. Não li a NBR 15860, que é paga, nem a portaria do Inmetro. Para fabricar um berço de verdade, confira com a norma.

### O que vale saber antes de usar as peças de quartos, sala e escritório

- **Cadeira e rede pesam mais:** a cadeira tem de 42 a 53 mil triângulos e a rede, cerca de 40 mil. Em projeto com muitas, podem deixar o 3D lento.
- **Cores de tecido:** o catálogo não tem azul, verde nem vermelho em tecido. Nos quadros usei cores de outros materiais, e a lista e o IFC mostram o nome deles, como PVC marrom.
- **Vidro do quadro:** vem desligado, porque clareia demais o desenho.
- **Tela solar:** ficou mais clara que o tecido real de 5%.
- **Furos e canais do berço e da penteadeira:** estão no nome da peça e na folga de corte, não no desenho.
- **Avisos do criador:** na cadeira, ele acusa a roda dentro da banda e a tela encostada no apoio lombar, que são encaixes de propósito. Na rede e na persiana entreaberta, acusa altura menor que a pedida.
- **Encaixe na parede:** o quadro e a persiana entram do lado certo no teste por código. Cortina, espelheira, TV, split, prateleira e painel de TV, que já existiam, entram dentro da parede quando postos com clique. Não corrigi.

### Código e testes de quartos, sala e escritório

Está no ramo `feat/faltantes-quartos-sala`, no commit `0c77652fd`, criado a partir de `feat/biblioteca-integrada`. Nada foi para a main, não há PR e não mexi em Rust nem nos cálculos do motor.

- **Testes:** rodei 736 arquivos, com 12.958 testes aprovados e 1 reprovado, o da cama do gerador, que já falhava na main. Outros quatro estouraram o tempo com a máquina cheia e passaram quando rodei de novo.
- **Criador:** fiz 1.168 edições automáticas nas sete peças, e todas gravaram e voltaram sem perda.
- **Valores de referência:** acrescentei as sete peças à regressão A7, à tabela de classes do IFC e às listas de contagem, sem mudar linha das peças antigas.
- **Não testei:** o aplicativo aberto na tela e a bateria completa do repositório, que fica para a junção.

## Peças que faltavam: garagem, escala e quintal

São doze famílias novas: três carros, moto, scooter, bicicleta, homem, mulher, criança, pergolado e dois ombrelones. Nenhuma existia no Hestia. Todas abrem no criador e podem ser editadas nele. As imagens são das formas que o Hestia gera, com a luz de um programa meu, e não da tela do Hestia.

### Carros

O compacto, o sedã e o utilitário são três tamanhos prontos, porque esticar um carro deforma os arcos e as rodas. A cor da pintura e das rodas muda por parâmetro. Não têm marca nem imitam um modelo.

![Carro compacto vermelho, sedã prata e utilitário azul, de frente e de trás](../imagens/lotes/externo-carros_3d.jpg)

![Os três carros em elevação, de lado e de frente](../imagens/lotes/externo-carros_elevacoes.jpg)

![Símbolos em planta dos três carros](../imagens/lotes/externo-carros_planta.jpg)

### Moto e scooter

A moto é do tipo de rua, de 150 a 160 cilindradas, com motor, corrente, freio e escapamento de verdade. A scooter tem o piso plano e o banco em dois níveis. As duas ficam em pé, com o cavalete lateral aberto.

![Moto de rua em quatro vistas](../imagens/lotes/externo-moto_3d.jpg)

![Scooter em quatro vistas](../imagens/lotes/externo-scooter_3d.jpg)

![Moto em elevação](../imagens/lotes/externo-moto_lateral.jpg)

![Símbolos em planta da moto e da scooter](../imagens/lotes/externo-moto_planta.jpg)

### Bicicleta

O quadro segue a tabela de geometria do fabricante, em três tipos: aro 29, urbana aro 700 e infantil aro 20. Serve para garagem e bicicletário.

![Bicicletas aro 29, urbana e infantil](../imagens/lotes/externo-bici_3d.jpg)

![Símbolos em planta das bicicletas](../imagens/lotes/externo-bici_planta.jpg)

### Pessoas

Homem, mulher e criança servem só para dar escala. Estão vestidos, sem olhos nem boca, parados ou andando. A altura muda por parâmetro, e as cores de pele, cabelo e roupa também.

![Grupo de homem, mulher e criança](../imagens/lotes/externo-pessoas_grupo.jpg)

![Pessoas em elevação](../imagens/lotes/externo-pessoas_vistas.jpg)

![Símbolos em planta das pessoas](../imagens/lotes/externo-pessoas_planta.jpg)

### Pergolado

Foi montado como na carpintaria: sapata metálica, pilar, viga dupla abraçando o pilar, caibros encaixados por cima, mão-francesa e parafuso passante com arruela e porca. Cada pau entra na lista de corte. Há seis tipos, de 3 × 3 m até o de garagem, de 3 × 5,5 m.

![Pergolados em madeira](../imagens/lotes/externo-pergolado.jpg)

### Ombrelones

O central tem base, haste, carretel, oito varetas e copa com respiro, e um dos tipos vem fechado. O lateral tem braço e base de lajotas.

![Ombrelone central, aberto e fechado](../imagens/lotes/externo-ombrelone.jpg)

![Ombrelone lateral](../imagens/lotes/externo-ombrelone_lateral.jpg)

![Pergolado e ombrelones em elevação](../imagens/lotes/externo-pergolado_ombrelone_orto.jpg)

![Símbolos em planta do pergolado e dos ombrelones](../imagens/lotes/externo-quintal_planta.jpg)

### Produto real e medidas

| Peça | De onde vieram as medidas | O que foi usado |
| --- | --- | --- |
| Carro compacto | Ficha do VW Polo, 2021 a 2026 | 4,07 × 1,75 × 1,47 m, entre-eixos de 2,57 m |
| Carro sedã | Ficha da Toyota, Corolla 2024 | 4,63 m de comprimento, entre-eixos de 2,70 m |
| Carro utilitário | Catálogo da Hyundai, Creta Comfort 2024 | 4,30 × 1,79 × 1,64 m, entre-eixos de 2,61 m |
| Moto | Fichas da Honda CG 160 e da Yamaha Fazer 150 | 2,04 m de comprimento, entre-eixos de 1,31 m |
| Scooter | Fichas da Honda Elite 125 | 1,82 × 0,70 m, entre-eixos de 1,30 m |
| Bicicletas | Tabelas da Trek Marlin 5, da Marin Kentfield 1 e da Specialized Riprock 20 | Geometria do quadro, rodas e pneus |
| Pessoas | IBGE, POF 2008-2009, e tabela da NC State | Alturas medianas: 1,73 m, 1,61 m e cerca de 1,24 m aos 7 anos |
| Pergolado | Madeiras Moraes, Laporta e guias de montagem | Pilar de 15 × 15 cm e pranchas de 5 × 15 e 5 × 20 cm |
| Ombrelones | Desenho cotado do Classic Garden, da Wupa, e fichas de lojas | Diâmetro, altura, haste e base |

**Estimativas minhas:** o desenho da lata, dos faróis e das rodas dos carros; a largura e a altura do sedã, que não consegui confirmar na ficha; a largura com espelhos; a inclinação do garfo da moto; a postura e a roupa das pessoas; os encaixes e as pontas do pergolado. Os modelos reais deram só medida e proporção.

### O que vale saber

- **Carros:** funcionam em garagem, fachada e imagem de média distância. De perto, os faróis são simples, a lataria é lisa e não há interior, por isso o vidro é escuro.
- **Pessoas:** de perto parecem manequins, com cabelo liso e sem rosto.
- **Peso:** os carros têm de 67 a 69 mil triângulos, a moto 72 mil, a scooter 47 mil, a bicicleta 43 mil e cada pessoa 38 mil. Um estacionamento cheio pode pesar.
- **Pergolado:** a estrutura não é calculada, então vão e seção são de quem assina o projeto. O veio da mão-francesa não acompanha a inclinação.
- **Ombrelone:** o lateral só existe aberto, e o quadrado fechado ficou de fora porque as varetas apareciam.

### Código e testes

O código está no ramo `feat/faltantes-externo-escala`, criado a partir de `feat/biblioteca-integrada`, no commit `578604fe3`. Nada foi para a main.

- **Criador:** as doze famílias abriram, aceitaram 3.194 edições e foram salvas e relidas sem perda.
- **Passaram:** 7.207 testes da biblioteca, do criador, da planta e da exportação IFC.
- **Falhas:** uma, no gerador de cama, que já existia antes destas peças. Outros dois testes estouraram o tempo com a máquina cheia e passaram quando rodei sozinhos.
- **Não testado:** não abri a tela do Hestia, e não rodei a suíte inteira do projeto.
