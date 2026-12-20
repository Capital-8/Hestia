# Tomadas, interruptores e placas modulares reais (ficha elet-placas-modulos)

Medidas em milímetros, valores típicos de mercado (conferir), editáveis nos parâmetros `L`, `A`, `P`, `hInst`, `tensao`,
`led`, `modulos` e `nModulos`. Referências escolhidas a partir da ficha de referência e das fotos locais fornecidas:

- Espelho 4×2: 80 × 125 mm, cantos arredondados e chanfro; uma fileira para 1 módulo.
- Espelho 4×4: 125 × 125 mm, cantos arredondados e chanfro; uma fileira para 2 e 3 módulos e duas fileiras de três para 4 a 6 módulos.
- Módulo encaixado: passo de 25 mm de largura (face de 24 mm com 1 mm de folga), altura de face 40 mm.
- Caixa traseira embutida: 4×2 (50 × 100 × até P) ou 4×4 (100 × 100 × até P), na mesma construção da ficha das caixas
  (parede/fundo em PVC e knockouts em relevo no fundo), sem criar família de caixa duplicada.
- Profundidade total padrão P = 50 mm; espelho branco fosco de y = −6 a 4 mm, face do módulo em −10 mm e caixa até y = P.
- Alturas de instalação por tipo: baixa 0,30 m (300 mm), média 1,10 m (1100 mm) e alta 2,00 m (2000 mm), também
  editáveis na instância por `hInst`.
- Cores pela biblioteca única: espelho `comp_placa_branca_fosca` (#f2f0ea); módulo em 127 V `comp_placa_branca_fosca`
  e em 220 V `comp_modulo_vermelho` (#b32a22), escolhidos pelo parâmetro `tensao`; LED laranja opcional
  `comp_led_laranja` (#ff8a00), ligado por `led` (aceso por padrão só no pulsador com luz). Furos, janelas e aros usam
  `comp_preto_fosco`, `comp_cromado` e `comp_latao`; a caixa traseira usa PVC amarelo (4×2) ou laranja (4×4).
- A placa configurável `fam_placa_modular` recebe a lista `modulos` (itens separados por vírgula, até 6) e a contagem
  `nModulos`; o tipo `m1` usa o espelho 4×2 (80 × 125 mm) e os tipos `m2` a `m6` usam o espelho e a caixa 4×4
  (125 × 125 mm). Para 2 e 3 módulos a fileira fica centrada; para 4 a 6 ficam duas fileiras de três. A opção 4×4 para
  3 módulos foi escolhida por ser o padrão de caixa/espelho já existente na biblioteca (não há 4×6); o ponto de inserção
  continua no centro e a altura segue o tipo (0,30 m para tomada, 1,10 m para interruptor). Chaves aceitas: `tomada10`,
  `tomada20`, `tomada_dupla`, `tecla`, `tecla2`, `tecla3`, `tomada_interruptor`, `bipolar`, `dimmer`, `sensor`, `campainha`,
  `tv`, `dados`, `telefone`, `cabo`, `cego` e `pulsador`.
- Cartões prontos `fam_interruptor_duplo` (Interruptor duplo) e `fam_interruptor_triplo` (Interruptor triplo): interruptor
  simples de 2 e 3 teclas em placa 4×2 (80 × 125 × 50 mm, hInst 1,10 m), teclas independentes e retornos elétricos
  próprios por tecla (`retorno_tecla1` a `retorno_tecla3`). As famílias atuais não mudam.
- As famílias atuais (`fam_tomada_2p_t`, `fam_tomada_dupla`, `fam_tomada_especifica`, `fam_interruptor_simples`,
  `fam_interruptor_paralelo`, `fam_ponto_tv`, `fam_ponto_dados`, `fam_ponto_telefone`, `fam_sensor_presenca` e
  `fam_interruptor_tomada`) mantêm ids, tipos e ligações; a geometria passou a usar o mesmo espelho, módulos, furos,
  teclas, janelas e cores por tensão.

## Tabela item real x modelo

| Item real | Medidas reais (referência escolhida) | Medidas do modelo | Forma (silhueta e detalhes) | Cor e acabamento | Entradas e ligações | Nota forma | Nota cor | Nota entradas |
|---|---|---|---|---|---|---|---|---|
| Espelho 4×2 branco fosco | 80 × 125 × 50 mm típicos; cantos arredondados e chanfro | L 80 × A 125 × P 50; face 24 × 40 mm por módulo, passo 25 mm | Retângulo extrudado com raio de canto 8 mm e chanfro 1,5 mm; caixa traseira 4×2 | `comp_placa_branca_fosca` (#f2f0ea), PVC amarelo na caixa | Fundo: força e eletroduto em (L/2, P, hInst + A/2) e (L/2, P, hInst); laterais, topo e base no diâmetro do DN | 9 | 9 | 8 |
| Espelho 4×4 branco fosco | 125 × 125 × 50 mm típicos; cantos arredondados e chanfro | L 125 × A 125 × P 50; duas fileiras de três módulos, passo 25 mm | Retângulo extrudado com raio de canto 8 mm e chanfro 1,5 mm; caixa traseira 4×4 | `comp_placa_branca_fosca`, PVC laranja na caixa | Mesmas ligações da placa 4×2 nas faces reais | 9 | 9 | 8 |
| Módulo tomada 2P+T 10 A | Módulo de 25 mm de largura; três pinos redondos (2P+T) | Face 24 × 40 mm; furos de 4,2 mm: dois polos a ±5,5 mm e terra a 5,5 mm abaixo | Módulo encaixado, três furos redondos escuros e moldura arredondada | Face branca em 127 V ou vermelha em 220 V; furos `comp_preto_fosco`; LED `comp_led_laranja` | Cabos pelo fundo e eletroduto nas cinco faces da placa | 8 | 9 | 8 |
| Módulo tomada 2P+T 20 A | Módulo de 25 mm; pinos maiores para 20 A | Face 24 × 40 mm; furos de 5,2 mm com polos a ±6 mm | Igual à 10 A com furos e afastamento maiores | Igual à 10 A: branca em 127 V, vermelha em 220 V | Idem 10 A | 8 | 9 | 8 |
| Módulo tomada dupla | Dois conjuntos 2P+T no mesmo espelho | Face 24 × 40 mm com dois grupos de três furos de 3,2 mm | Dois grupos simétricos (6 furos) no mesmo módulo | Face por tensão e furos `comp_preto_fosco` | Idem tomada 10 A | 8 | 9 | 8 |
| Tecla de interruptor 1, 2 e 3 teclas (simples, paralelo, intermediário) | Teclas com fenda entre si e leve inclinação; 1 a 3 teclas | Face 24 × 40 mm; teclas de 18 mm com fenda de 2 mm e inclinação de 4° | Teclas salientes arredondadas, empilhadas na vertical com fenda e inclinação | Tecla e face brancas em 127 V ou vermelhas em 220 V; LED opcional | Idem dispositivo de parede | 8 | 9 | 8 |
| Tomada com interruptor | Tomada e tecla no mesmo espelho 4×2 | Dois módulos de 24 × 40 mm em placa 80 × 125 mm | Módulo de tomada e módulo de tecla lado a lado | Face branca/vermelha por tensão; furos pretos e LED opcional | Idem dispositivo de parede | 8 | 9 | 8 |
| Interruptor bipolar | Tecla larga de dois polos em placa 4×2 | Módulo 24 × 40 mm com tecla de 18 × 28 mm e dois traços de polo | Tecla inclinada com dois traços escuros de identificação | Tecla e face brancas em 127 V, vermelhas em 220 V | Idem dispositivo de parede | 8 | 8 | 8 |
| Interruptor dimerizador | Botão giratório com aro em placa 4×2 | Módulo 24 × 40 mm; aro de 18/14 mm, botão de 14 × 4 mm e marca de posição | Aro escuro, botão cilíndrico claro e marca excêntrica | Aro `comp_preto_fosco`; botão `comp_branco_eletrico`; face por tensão | Idem dispositivo de parede | 9 | 8 | 8 |
| Sensor de presença em placa | Lente e núcleo óptico em placa 4×2 | Módulo 24 × 40 mm; lente circular de 16 × 4 mm e núcleo de 5 mm | Lente cilíndrica clara com núcleo escuro deslocado | Lente `comp_branco_eletrico`, núcleo `comp_preto_fosco`, face por tensão | Idem dispositivo de parede | 8 | 8 | 8 |
| Campainha (cigarra) modular | Grade circular com rasgos sonoros | Módulo 24 × 40 mm; grade de 16 × 3 mm e três rasgos de 9 × 1,2 mm | Disco escuro com três rasgos metálicos paralelos | Grade `comp_preto_fosco`; rasgos `comp_cromado`; face por tensão | Idem dispositivo de parede | 8 | 8 | 8 |
| Tomada de TV | Conector coaxial com aro metálico e pino central | Módulo 24 × 40 mm; poço de 12 mm, aro 14/10 mm e pino de 4 mm | Aro metálico saliente, poço escuro e pino central dourado | Aro `comp_cromado`, pino `comp_latao`, poço `comp_preto_fosco` | Idem dispositivo de parede | 9 | 9 | 8 |
| Tomada de dados RJ45 | Janela retangular com contatos | Módulo 24 × 40 mm; janela 16 × 12 mm e quatro contatos de 1,4 × 5 mm | Janela escura rebaixada com contatos dourados | Janela `comp_preto_fosco`, contatos `comp_latao` | Idem dispositivo de parede | 8 | 9 | 8 |
| Tomada de telefone | Janela menor com contatos | Módulo 24 × 40 mm; janela 12 × 10 mm e dois contatos de 1,4 × 5 mm | Janela escura com contatos dourados | Janela `comp_preto_fosco`, contatos `comp_latao` | Idem dispositivo de parede | 8 | 9 | 8 |
| Saída de cabo | Passa-cabo circular com anel | Módulo 24 × 40 mm; anel 16/10 mm e furo de 10 mm | Anel metálico saliente com furo central escuro | Anel `comp_cromado`, furo `comp_preto_fosco` | Idem dispositivo de parede | 8 | 8 | 8 |
| Módulo cego (tampa) | Tampa lisa sem mecanismo | Módulo 24 × 40 mm com friso de 14 × 26 mm | Retângulo arredondado liso com friso discreto | Face branca em 127 V ou vermelha em 220 V | Idem dispositivo de parede | 8 | 8 | 8 |
| Pulsador com luz | Botão redondo e luz de sinalização | Módulo 24 × 40 mm; botão de 12 × 4 mm e LED de 2,4 mm | Botão cilíndrico saliente e ponto de luz laranja | Botão branco/vermelho por tensão; LED `comp_led_laranja` aceso por padrão | Idem dispositivo de parede | 8 | 9 | 8 |
| Placa modular configurável | 4×2 para 1 módulo; 4×4 para 2 a 6 módulos | Tipo `m1` 80 × 125 mm; `m2`–`m6` 125 × 125 mm; posições em passo de 25 mm | Espelho e caixa 4×2/4×4 com os módulos escolhidos por posição; 2–3 em uma fileira e 4–6 em duas fileiras | Espelho branco fosco; módulo e LED pelas regras de `tensao` e `led` | Idem dispositivo de parede | 9 | 9 | 8 |

## Posicionamento, desempenho e verificação

- Hospedagem de parede com o eixo vertical; a base fica em `hInst` (0,30 / 1,10 / 2,00 m nos tipos) e o espelho avança
  6 mm para a sala. As ligações de força e eletroduto ficam no fundo (y = P) e nas faces da placa, apontando para fora.
- Poucos corpos por peça, sem CSG: espelho, caixa traseira e knockouts compartilham a construção; a face e os detalhes do
  módulo dependem apenas do tipo, da tensão e do LED. A placa configurável declara um corpo por detalhe com repetição
  limitada a `nModulos` (1 a 6) e só materializa as posições escolhidas.
- Símbolos 2D de papel (mm) no conjunto padrão do programa: o mesmo tamanho em 1:50 e 1:100, com o desenho substituindo a
  projeção automática.
- Testes automatizados: medidas dentro de ±5% das referências literais e cores pelos ids de material do catálogo único
  (`placasModulosEletricos.test.ts`), resolução, malha, cores em 127 V/220 V, LED e placa de 4 a 6 módulos
  (`placasModulosMotor.test.ts`), símbolos de papel e fluidez de 300 peças na planta (`placasModulosFluidez.test.ts`) e
  todas as ferramentas do Modificar nos elementos novos com contagem de recálculos (`placasModulosModificarFluidez.test.ts`).
