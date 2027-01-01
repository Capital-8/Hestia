# Hestia: biblioteca de componentes

31 de dez. de 2026

> Estudo de partida, anterior às mudanças. Os lotes 1 a 4 foram feitos depois; veja `02-antes-e-depois-das-pecas.md`.

O maior ganho está em sofás, camas, cadeiras e eletrodomésticos: hoje eles são blocos retos, e o Hestia já tem versões boas de parte deles.

O Hestia tem duas gerações de peças. As recentes (geradores de estofados, bacia, extintores, registros) são convincentes. As antigas são feitas só de chapas retas. A mobília automática e a casa vitrine ainda usam as antigas.

![Em cima, cadeira, sofá, cama e poltrona atuais; embaixo, as versões dos geradores](../imagens/estudo-inicial/1-duas-geracoes.jpg)

## Lotes sugeridos

| Lote | O que entra | Tamanho | O que você ganha |
| --- | --- | --- | --- |
| **1. Correções gerais, estofados e móveis de madeira** | Veio da madeira no 3D do projeto; inox, alumínio e espelho; faces coincidentes visíveis; parafuso sobre a tomada. Sofá, sofá em L, poltrona, cama, beliche, cadeira, banqueta e mesas com a forma dos geradores e a estrutura de verdade: quadro, barras, estrado, saia e travessas | Médio | Melhora de uma vez as peças de madeira e as salas e quartos já desenhados |
| **2. Marcenaria** | Cabideiro, rodapé, vãos e fundos de guarda-roupa, closet e rack; gavetas completas na bancada; suporte da prateleira; fixação do ripado; fita de borda visível no projeto; puxadores; forno dentro da torre; painel de TV | Médio | Móvel que o marceneiro reconhece, com lista de peças mais fiel |
| **3. Cozinha e lavanderia** | Refazer geladeira, fogão, cooktop, forno, micro-ondas, lava-louças, lavadora, coifa e split. Novos: condensadora, depurador, secadora | Médio | Os ambientes que mais denunciam os blocos retos |
| **4. Banheiro** | Refazer cubas, bancada, tanque, bidê, mictório e box. Novos: cuba de apoio, torneiras e misturadores, ducha higiênica, papeleira, espelheira | Médio | Banheiro completo, no nível da bacia atual |
| **5. Símbolos de planta** | Símbolo próprio para mobiliário, marcenaria e eletros | Médio | Planta no padrão de prancha |
| **6. Área externa e energia** | Placa solar, coletor e boiler, padrão de entrada, carro, pessoas, pergolado, ombrelone | Grande | Fachadas e quintais com escala |

Eu começaria pelo lote 1, porque reaproveita formas que já são suas e corrige o veio da madeira em todas as peças. A marcenaria vem logo depois: a caixa já está certa, e os erros que restam também vão para a lista de peças. Os tamanhos são minha estimativa, comparando um lote com o outro.

**Como fazer sem quebrar projetos:** manter o mesmo nome interno, os parâmetros e as medidas de cada família, e trocar só a forma exibida no 3D. Vale para as peças em que só a aparência muda. O campo `corposSubstituemPecas3d` já faz isso, e a lista de peças e o plano de corte continuam iguais. As peças novas entram como dados de família, sem cálculo novo em TypeScript.

**Como cada peça seria montada:** como família paramétrica no criador do Hestia, partindo da estrutura que a oficina faria e de medidas de ficha técnica ou foto. O que eu estimar fica anotado. Nos lotes 1 e 2, a estrutura muda também na lista de peças, porque ali faltam barras, estrados e gavetas.

## O que existe hoje

São 467 famílias na versão 0.3.0. As instalações são quase todas modeladas com formas curvas; marcenaria e boa parte do mobiliário, não.

| Categoria | Famílias | Só com chapas retas | Com símbolo 2D próprio |
| --- | --- | --- | --- |
| Marcenaria | 35 | 35 | 0 |
| Mobiliário, com geradores e cortina | 43 | 30 | 0 |
| Equipamentos, inclusive incêndio | 40 | 20 | 26 |
| Louças e banho | 23 | 6 | 17 |
| Luminárias e lâmpadas | 36 | 8 | 29 |
| Dispositivos elétricos | 64 | 0 | 60 |
| Eletrodutos e eletrocalhas | 64 | 0 | 38 |
| Tubos e conexões | 115 | 0 | 8 |
| Caixas, ralos, fossas e reservatórios | 15 | 0 | 15 |
| Dutos e terminais de ar | 17 | 0 | 10 |
| Perfis e chapa de aço | 9 | 1 | 0 |
| Genéricos | 5 | 5 | 0 |
| Terminal de ventilação | 1 | 0 | 0 |

Portas, janelas, guarda-corpos e vegetação ficam fora dessa conta, em módulos próprios. O catálogo de esquadrias é amplo e a vegetação tem 37 espécies com miniatura, então não sugiro mexer neles agora.

Há famílias repetidas, uma da arquitetura e outra das instalações: máquina de lavar, ar split, tomada, interruptor e quadro. Vale unir a forma 3D das duas quando forem refeitas.

## O que tira realismo

As notas abaixo vêm de imagens que gerei das suas peças, com a malha e os materiais do próprio Hestia.

### Problemas gerais

![Porta da lavadora, porta do quadro, arandela externa e veio deitado nos pés da mesa](../imagens/estudo-inicial/6-defeitos.jpg)

- **Veio da madeira:** no editor o veio acompanha cada peça, mas no 3D do projeto ele segue a direção fixa do mundo. Pés de mesa e cadeira ficam com veio deitado, o que também aparece na sua imagem oficial da sala de jantar.
- **Inox e alumínio:** as manchas largas da textura parecem pedra ou madeira cinza. Prejudica cubas, coifa, micro-ondas e puxadores.
- **Espelho:** usa o alumínio escovado, embora o catálogo já tenha o material Espelho Prata.
- **Faces coincidentes:** 76 famílias têm faces de materiais diferentes a cerca de 0,1 mm ou menos uma da outra. Muitas ficam escondidas, mas aparecem recortes quebrados na porta da lavadora das instalações e na arandela externa.
- **Arestas vivas:** as peças de chapa não têm canto arredondado, então nenhuma borda pega luz.

### Montagem, como seria feito na oficina

Aqui comparei as peças com a forma como a marcenaria monta, lendo chapas, espessuras, folgas e ferragens de cerca de 30 famílias. Esta parte vem dos dados, não das imagens.

**O que já está certo**

- **Armários de cozinha:** laterais de 18 mm sobre a base, travessas em cima, fundo de 6 mm, rodapé recuado, 4 mm entre portas e dobradiças contadas pela altura.
- **Gaveta:** caixa de 15 mm, com 13 mm de cada lado para a corrediça.
- **Fita de borda:** cadastrada em 185 das 203 chapas de MDF da marcenaria. Ela só aparece no editor de famílias, não no 3D do projeto.
- **Geradores de cadeira e mesa:** perna traseira em peça única com o encosto, aventais, travessas, espigas, tacos de canto e grampos que deixam a madeira trabalhar. São o padrão a seguir.

**O que ninguém montaria assim**

- **Cama:** a base é um bloco maciço de 138 × 188 × 18 cm, com dois pés só na frente. Faltam barras laterais, travessa central e estrado de ripas.
- **Beliche:** o estrado é uma tábua inteira de 3 cm, sem barras laterais e sem escada.
- **Sofá e poltrona:** a estrutura é um bloco maciço de madeira de 12 cm. O real é um quadro com travessas, percintas e espuma. O gerador acerta por fora, mas também não tem quadro.
- **Cadeira:** a perna de trás é cortada pelo assento e recomeça acima dele, sem avental nem travessa.
- **Mesas de jantar e de centro:** pés presos só ao tampo, sem saia. Na prática, balançariam.
- **Guarda-roupa de módulo:** o cabideiro é um sarrafo de MDF colado ao teto do móvel e a 10 cm da frente. As prateleiras vencem 86 cm com 18 mm, e não há rodapé.
- **Closet aberto e rack:** sem fundo, que é o que trava o móvel. O tubo do closet é quadrado, sem suporte.
- **Bancada com cuba:** as gavetas são só a frente, sem caixa nem recorte para o sifão.
- **Prateleira e painel ripado:** a prateleira não tem suporte. O ripado usa ripas maciças de 42 × 60 mm, sem chapa de fundo nem fixação.
- **Ferragens:** algumas listas são genéricas, como pé regulável em cadeira.

### Salas e quartos

- **Sofás, poltrona e cama antigos:** almofadas em bloco, sem costura, volume ou roupa de cama. Os geradores já resolvem isso.
- **Cadeiras e banquetas:** pés retos e grossos, encosto sem inclinação. O gerador estofado é melhor, mas a versão toda de madeira ainda é rígida.
- **Mesas:** quatro pés sob um tampo fino, sem saia. A de centro e a lateral repetem o mesmo desenho.
- **Painel de TV:** a família com esse nome é uma estante de nove nichos. O painel ripado com rack é o que se espera dela.
- **Closet:** faltam roupas, cabides e fundo; a sapateira não tem prateleira inclinada.

### Cozinha e lavanderia

![Eletrodomésticos atuais](../imagens/estudo-inicial/2-eletros.jpg)

![Marcenaria e mesas atuais](../imagens/estudo-inicial/4-marcenaria.jpg)

- **Fogão e cooktop:** queimadores quadrados e chapados, sem grelha. Os botões são cubos.
- **Geladeira e lava-louças:** caixas sem junta de porta, cantos ou painel.
- **Lavadora:** a porta é um octógono plano, sem aro. A versão das instalações tem o defeito das faces coincidentes.
- **Coifa e micro-ondas:** boa proporção, prejudicada pelo metal. Faltam filtro, painel e visor.
- **Armários:** proporção correta, com folgas certas entre portas. Faltam arestas suaves, puxador com forma e forno dentro da torre.
- **Adega:** está em madeira, com o vidro bem escuro e sem garrafas.

### Banheiro

![Louças e itens de banheiro atuais](../imagens/estudo-inicial/3-banho.jpg)

- **Bacia com caixa acoplada:** é a melhor louça e serve de referência para as outras.
- **Bidê, mictório e tanque:** bloco único, com pouca curva. O nicho do mictório parece uma janela.
- **Cubas de inox:** paredes grossas, como se fossem de pedra; a de cozinha não tem aba.
- **Box:** vidro e trilhos corretos, sem roldanas, e o puxador é uma barra fina.
- **Chuveiro elétrico:** reconhecível, mas facetado e sem fio nem mangueira.

### Iluminação e elétrica

- **Tomadas duplas e triplas:** o parafuso da placa cai em cima dos furos. Também falta o rebaixo da tomada brasileira.
- **Pendente e lustre antigos:** cilindros empilhados e braços retos. O pendente com cúpula é melhor.
- **Extintor, abrigo de hidrante e registros:** bons, sem prioridade.

### Equipamentos das instalações

![Split, bomba, hidrômetro, aquecedor, tomada dupla, extintor, registro e chuveiro atuais](../imagens/estudo-inicial/5-instalacoes.jpg)

- **Split, bomba, hidrômetro e aquecedor a gás:** são de uma a três caixas. O split aparece dentro de casa, então vem primeiro.

### Planta

![Desenho em planta de quinze peças atuais](../imagens/estudo-inicial/7-planta.jpg)

- **Bem resolvidos:** bacia, lavatório, tanque e pia têm símbolo próprio.
- **A melhorar:** fogão com bocas quadradas, cama sem travesseiro, geladeira sem indicação, e pés de sofás e mesas aparecendo sobre o assento e o tampo.
- **Nos geradores:** a cama nova melhora no 3D, mas a planta ganha um contorno serrilhado. Isso precisa entrar no lote 1.

## Blocos que faltam

O ConstructCraft é a melhor referência para casa brasileira: 241 componentes em português, muitos com detalhes que faltam aqui. Dele e dos outros, só a ideia: cada peça seria desenhada do zero.

| Bloco novo | Onde usa | Quem já tem |
| --- | --- | --- |
| **Condensadora do split** | Fachada, laje técnica | ConstructCraft, BIMCraft (IPedrax) |
| **Torneiras e misturadores avulsos** | Cozinha, banheiro | ConstructCraft, BIMCraft (IPedrax) |
| **Ducha higiênica** | Banheiro | ConstructCraft |
| **Cuba de apoio** | Banheiro, lavabo | ConstructCraft |
| **Papeleira, cabide e saboneteira** | Banheiro | ConstructCraft |
| **Espelheira com armário** | Banheiro | ConstructCraft, BIMCraft (IPedrax) |
| **Barras de apoio** | Banheiro acessível | ConstructCraft, BIMCraft (IPedrax) |
| **Depurador** | Cozinha de apartamento | ConstructCraft |
| **Purificador de água** | Cozinha | ConstructCraft |
| **Secadora e tanquinho** | Lavanderia | ConstructCraft; BIMCraft (IPedrax) tem a secadora |
| **Exaustor de banheiro** | Banheiro sem janela | ConstructCraft, BIMCraft (IPedrax) |
| **Coletor solar e boiler** | Cobertura | ConstructCraft, BIMCraft (IPedrax) |
| **Placa fotovoltaica e inversor** | Cobertura | ConstructCraft, BIMCraft (IPedrax) |
| **Padrão de entrada completo** | Muro, frente do lote | ConstructCraft |
| **Carregador de carro elétrico** | Garagem | ConstructCraft |
| **Videoporteiro e câmera** | Entrada | ConstructCraft |
| **Carro, moto e bicicleta** | Garagem, escala | ConstructCraft; BIMCraft (IPedrax) e CreaBIM em parte |
| **Pessoas para escala** | Cortes e fachadas | ConstructCraft, BIMCraft (IPedrax), CreaBIM |
| **Pergolado** | Quintal | ConstructCraft, BIMCraft (IPedrax) |
| **Ombrelone** | Piscina | BIMCraft (IPedrax) |
| **Cadeira de escritório** | Home office | ConstructCraft, BIMCraft (IPedrax), Lapin |
| **Berço e penteadeira** | Quartos | BIMCraft (IPedrax) |
| **Tapete e quadro** | Salas e quartos | BIMCraft (IPedrax); Lapin tem tapetes |
| **Varal, rede, filtro de barro, persiana rolô** | Casa brasileira | Não achei no ConstructCraft nem no BIMCraft (IPedrax) |

### O que cada projeto oferece

- **ConstructCraft:** 241 componentes e 522 tipos. Fogão com grelha, split com aletas e cama arrumada estão acima dos seus. Os estofados do Hestia têm mais volume.
- **BIMCraft (IPedrax):** 400 famílias, com muita climatização, banheiras, portas e lazer. Os nomes estão em inglês e há muito aquecimento, pouco útil aqui.
- **BimCraft (CadCraft):** armários, eletros, louças e móveis residenciais, com medidas americanas.
- **CreaBIM:** 19 objetos de partida, mais pontos elétricos e luminárias.
- **Lapin:** 39 modelos simples de móveis e módulos de cozinha.

O Hestia já leva vantagem em elétrica, preventivo, tubos e vegetação brasileira.

## O que seus planos já cobrem

- **Fase 5 das famílias:** já prevê registros e válvulas no meio do tubo e o desenho em cortes. Por isso ficaram fora dos lotes.
- **Rodadas 0.2.9 a 0.3.0:** já refizeram caixas, tomadas, quadros, lâmpadas, luminárias e preventivo. Nelas sugiro só correções.
- **Anotação das famílias de mobiliário:** já registra que sofás e cadeiras são blocos retos e que a coifa e a lavadora são simplificadas.
- **Eletrodomésticos, condensadora e banheiro:** não achei plano para refazer ou criar essas peças.

## Como olhei

Gerei as 467 famílias a partir da versão 0.3.0 e vi mais de 130 em imagem. Conexões repetidas e parte dos dispositivos elétricos eu conferi só pelo código.

As imagens saíram de um traçador próprio, não do render do Hestia. Forma, cor e textura são as suas; vidro, reflexo e luz podem variar no aplicativo. Dos outros projetos li o catálogo e, do ConstructCraft, vi miniaturas; não executei nenhum.

Nada foi alterado no repositório do Hestia.
