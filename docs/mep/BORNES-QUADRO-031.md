# Bornes dos módulos do quadro de distribuição (ficha elet-quadro-bornes-corretos)

Documento de auditoria e correção dos bornes dos dispositivos DIN do quadro (`fam_quadro_distribuicao_eletrico`) e da
fiação interna que chega a eles. Medidas em milímetros, no sistema local da família: `x` cresce da esquerda para a
direita a partir da borda esquerda da caixa, `z` da base para o topo do espelho, `y` da face para o fundo. Valores
típicos de mercado (conferir); sem marcas, empresas ou nomes de normas.

## 1. O que existia (auditoria)

### 1.1 Geometria dos módulos DIN (`moduloDinCorpos.ts`, `moduloDinPotenciaCorpos.ts`)

Cada módulo já desenhava bornes de latão em cima e embaixo, mas eles não eram a fonte da fiação:

| Módulo / tipo | Bornes no 3D antes | Posição 3D antes | Problema |
|---|---|---|---|
| Disjuntor 1P/2P/3P | 1 janela + parafuso + fenda por polo em cima e embaixo | `x = x0 + (p + 0,5) × 18`; topo `z = zBase + H − 7`; base `z = zBase + 7` | A fiação ignorava o polo e usava o centro do módulo |
| DR 2P/4P | 1 borne por polo em cima e embaixo | `x = x0 + (p + 0,5) × 18`; topo `H − 8`; base `8` | Idem; o neutro não tinha posição própria |
| DPS 1 a 4 polos | 1 borne por polo em cima e embaixo | `x = x0 + (p + 0,5) × 18`; topo `H − 8`; base `8` | A base era tratada como “saída” e não como terra por polo |
| Geral/seccionador | bornes grandes por polo em cima e embaixo | topo `H − 9`; base `9` | Alimentação e carga no centro, não por fase |
| 4P / 1P+N / DIN alto | bornes por polo; 1P+N compacto com 2 bornes por lado em 18 mm | 4P/DIN alto topo `H − 7` (alto `H − 9`), base `7` (`9`); 1P+N `x = 5` e `13` | 1P+N não tinha o polo N identificado na fiação |
| Caixa moldada (geral) | bornes grandes com orelha, `polos` em cima/embaixo | `x = x0 + (p + 0,5) × W / polos`; topo `H − termZ`; base `termZ`, `termZ = clamp(0,09 H, 10, 18)` | Fiação usava um único ponto central |
| Contator / relé de impulso | `bornes` iguais aos do disjuntor (um por polo) | topo `H − 7`; base `7` | Faltavam os bornes de bobina A1/A2 e os pares de contato 1-2/3-4 não eram nomeados |
| Guarda-motor, temporizador, relé de falta de fase, sinalizador, tomada DIN, borne de passagem | bornes simples por polo | topo `H − 7`; base `7` | Sem rótulos/funções de borne |
| Fusível 14x51 | 1 borne por polo | passo fixo de 18 mm a partir da esquerda, mesmo com 36 mm por polo | **Divergência:** os bornes ficavam na metade esquerda do módulo |
| Medidor DIN 6P | `min(polos, 4)` bornes por lado, passo 18 mm | 4 bornes em 72 mm de um módulo de 108 mm | **Divergência:** dois polos não tinham borne 3D |
| Voltímetro / amperímetro | 2 bornes por lado em `0,6 W` sem centralizar | `x = 0,15 W` e `0,45 W` | **Divergência:** conjunto deslocado para a esquerda |
| Barramentos de neutro/terra/fase | barra + terminal de latão + parafuso por terminal | passo de 12 mm ao longo do eixo da barra; entrada na extremidade inicial | Já correto; a fiação não usava a função da barra por fase |
| Reserva/cego/espaçador/tampa | sem bornes | — | Correto (bloco passivo) |

### 1.2 Pontos de ligação e fiação (`quadroLigacoes.ts`, `quadroFiacao*.ts`)

Antes, `pontosDeConexaoDoQuadro` criava para **todo** módulo apenas quatro pontos genéricos, todos no centro da largura:
`borne_entrada_<id>` (topo), `borne_saida_<id>` (base), `borne_neutro_<id>` (base, deslocado `min(4, W/4)` para a
esquerda) e `borne_terra_<id>` (base, deslocado para a direita). Não havia borne por polo, rótulo `L1/L2/L3/N/T1…`,
nem borne de bobina A1/A2; a ligação automática ligava fase só no ponto central, repetia a mesma saída do geral para
todas as barras e não ligava a saída de cada disjuntor ao seu circuito. Em `mepCorposEletrica.ts` e
`quadroInteriorCorpos.ts` o interior legado só desenhava os barramentos e três condutores verticais fixos quando não
havia fiação física; a partir de `fiosQuadro` a geometria usa as mesmas rotas do roteador 2D.

## 2. Convenção corrigida (fonte única: `packages/model/src/quadroBornes.ts`)

- **Entrada/alimentação em cima; saída/carga embaixo** em disjuntores, DR, DPS, geral, seccionador, caixa moldada,
  guarda-motor, fusível, medidor, temporizador, sinalizador, instrumentos, tomada DIN e borne de passagem.
- **Polos da esquerda para a direita** na ordem de fase do módulo: 1P usa a fase do módulo (R, S ou T); 2P usa fase do
  módulo e a fase seguinte (R,S); 3P usa R,S,T; 4P usa R,S,T,N. O polo neutro tem rótulo **N**.
- **DR 2P/4P** tem entrada superior e saída inferior de todos os polos, inclusive o neutro (`borne_neutro_<id>` em cima e
  `borne_neutro_saida_<id>` embaixo no DR 2P; `L1/L2/L3/N` e `T1/T2/T3/N` no DR 4P).
- **DPS** tem os bornes de fase em cima (`L1…`, ou `N` no 4º polo) e os bornes de terra embaixo (`PE`, ou `PE1…PEn`),
  todos com função terra e ligados ao barramento de terra.
- **Geral/seccionador/caixa moldada** recebem a alimentação nos bornes superiores `L1…` e entregam carga nos inferiores
  `T1…`.
- **Contator e relé de impulso** têm a bobina `A1/A2` em cima (função comando) e os contatos em pares: entrada ímpar
  (`1, 3, 5…`) em cima e saída par (`2, 4, 6…`) embaixo.
- **Nome de cada borne**: `rotulo` curto (`L1`, `L2`, `L3`, `N`, `T1…`, `PE`, `A1`, `A2`, `1`, `2`…) e `nome` descritivo;
  o rótulo aparece no ponto de ligação (`PontoLigacaoQuadro.rotulo`), na vista e na lista de fiação (`deNome`/`paraNome`
  e `deBorne`/`paraBorne`), inclusive no CSV.
- O ponto de ligação elétrica fica na **face** superior/inferior do módulo (face = `zBase + H` ou `zBase`), para a rota
  sair reta do borne sem atravessar o corpo do módulo; o parafuso 3D correspondente fica recuado no corpo conforme a
  tabela da seção 1.1. O `x` é o centro real do polo, nunca o centro da largura do módulo multipolar.

## 3. Tabela módulo × borne

Legenda de posição (coordenadas locais da família; `x0`, `zBase` são o canto inferior-esquerdo do módulo; `W` e `H` a
largura e a altura instaladas; `p` é o índice 1-based do polo):

| Módulo (tipo) | Nome/rótulo | Função do borne | Lado | Polo / fase | Posição x (mm) | Posição z (face; parafuso 3D) |
|---|---|---|---|---|---|---|
| 1P | `borne_entrada_<id>` `L1` | entrada / linha | superior | 1 / fase do módulo | `x0 + W/2` | `zBase + H`; parafuso `H − 7` |
| 1P | `borne_saida_<id>` `T1` | saída / carga | inferior | 1 / fase do módulo | `x0 + W/2` | `zBase`; parafuso `7` |
| 1P/2P/3P (sem polo N) | `borne_neutro_<id>` `N` | neutro do circuito (derivação) | inferior | 0 / neutro | `x0 + W/2 − min(4, W/4)` | `zBase` |
| 1P/2P/3P (sem polo N) | `borne_terra_<id>` `PE` | terra do circuito (derivação) | inferior | 0 / terra | `x0 + W/2 + min(4, W/4)` | `zBase` |
| 2P | `borne_entrada_<id>` `L1`; `_p2` `L2` | entrada / linha | superior | 1 R/S; 2 S/T | `x0 + (p − 0,5) × 18` | `zBase + H`; parafuso `H − 7` |
| 2P | `borne_saida_<id>` `T1`; `_p2` `T2` | saída / carga | inferior | 1 R/S; 2 S/T | `x0 + (p − 0,5) × 18` | `zBase`; parafuso `7` |
| 3P | `borne_entrada_<id>` `L1`; `_p2` `L2`; `_p3` `L3` | entrada / linha | superior | 1 R; 2 S; 3 T | `x0 + (p − 0,5) × 18` | `zBase + H`; parafuso `H − 7` |
| 3P | `borne_saida_<id>` `T1`; `_p2` `T2`; `_p3` `T3` | saída / carga | inferior | 1 R; 2 S; 3 T | `x0 + (p − 0,5) × 18` | `zBase`; parafuso `7` |
| 4P / DIN alto | `borne_entrada_<id>` `L1`; `_p2` `L2`; `_p3` `L3`; `borne_neutro_<id>` `N` | entrada / linha | superior | 1 R; 2 S; 3 T; 4 N | `x0 + (p − 0,5) × 18` | `zBase + H`; parafuso `H − 7` (DIN alto `H − 9`) |
| 4P / DIN alto | `borne_saida_<id>` `T1`; `_p2` `T2`; `_p3` `T3`; `borne_neutro_saida_<id>` `N` | saída / carga | inferior | 1 R; 2 S; 3 T; 4 N | `x0 + (p − 0,5) × 18` | `zBase`; parafuso `7` (`9`) |
| 1P+N | `borne_entrada_<id>` `L1`; `borne_neutro_<id>` `N` | entrada / linha | superior | 1 fase do módulo; 2 N | `x0 + 5`; `x0 + 13` | `zBase + H`; parafuso `H − 7` |
| 1P+N | `borne_saida_<id>` `T1`; `borne_neutro_saida_<id>` `N` | saída / carga | inferior | 1 fase do módulo; 2 N | `x0 + 5`; `x0 + 13` | `zBase`; parafuso `7` |
| 1P+N | `borne_terra_<id>` `PE` | terra do circuito (derivação) | inferior | 0 / terra | `x0 + 9` | `zBase` |
| DR 2P | `borne_entrada_<id>` `L1`; `borne_neutro_<id>` `N` | entrada / linha | superior | 1 fase do módulo; 2 N | `x0 + 9`; `x0 + 27` | `zBase + H`; parafuso `H − 8` |
| DR 2P | `borne_saida_<id>` `T1`; `borne_neutro_saida_<id>` `N` | saída / carga | inferior | 1 fase do módulo; 2 N | `x0 + 9`; `x0 + 27` | `zBase`; parafuso `8` |
| DR 4P | `borne_entrada_<id>` `L1`; `_p2` `L2`; `_p3` `L3`; `borne_neutro_<id>` `N` | entrada / linha | superior | 1 R; 2 S; 3 T; 4 N | `x0 + 9, 27, 45, 63` | `zBase + H`; parafuso `H − 8` |
| DR 4P | `borne_saida_<id>` `T1`; `_p2` `T2`; `_p3` `T3`; `borne_neutro_saida_<id>` `N` | saída / carga | inferior | 1 R; 2 S; 3 T; 4 N | `x0 + 9, 27, 45, 63` | `zBase`; parafuso `8` |
| DPS 1 a 4P | `borne_entrada_<id>` `L1`; `_p2` `L2`; `_p3` `L3`; `borne_neutro_<id>` `N` (4º polo) | entrada fase / linha | superior | 1…4 / R,S,T,N | `x0 + (p − 0,5) × 18` | `zBase + H`; parafuso `H − 8` |
| DPS 1 a 4P | `borne_terra_<id>` `PE` (1P) ou `_p2`… `PE2…PEn` | terra (ao barramento de terra) | inferior | 1…N / terra | `x0 + (p − 0,5) × 18` | `zBase`; parafuso `8` |
| Geral / seccionador | `borne_entrada_<id>` `L1…`; `borne_neutro_<id>` `N` (4P) | entrada / linha | superior | R,S,T,N conforme polos | `x0 + (p − 0,5) × 18` | `zBase + H`; parafuso `H − 9` |
| Geral / seccionador | `borne_saida_<id>` `T1…`; `borne_neutro_saida_<id>` `N` (4P) | saída / carga | inferior | R,S,T,N conforme polos | `x0 + (p − 0,5) × 18` | `zBase`; parafuso `9` |
| Caixa moldada (geral) | `borne_entrada_<id>` `L1…`; `borne_saida_<id>` `T1…` | entrada / saída | superior / inferior | R,S,T,N conforme polos | `x0 + (p − 0,5) × W / polos` | `zBase + H` / `zBase`; parafuso `termZ` |
| Contator / relé de impulso | `borne_comando_<id>_A1` `A1`; `_A2` `A2` | bobina / comando | superior | 0 / comando | `x0 + 4,5`; `x0 + W − 4,5` | `zBase + H`; parafuso `H − 7` |
| Contator / relé de impulso | `borne_entrada_<id>` `1`; `_p2` `3`; `_p3` `5` | contato (entrada) | superior | 1 R; 2 S; 3 T | `x0 + (p − 0,5) × 18` | `zBase + H`; parafuso `H − 7` |
| Contator / relé de impulso | `borne_saida_<id>` `2`; `_p2` `4`; `_p3` `6` | contato (saída) | inferior | 1 R; 2 S; 3 T | `x0 + (p − 0,5) × 18` | `zBase`; parafuso `7` |
| Guarda-motor / fusível | `borne_entrada_<id>` `L1…`; `borne_saida_<id>` `T1…` | entrada / saída | superior / inferior | R,S,T conforme polos | `x0 + (p − 0,5) × W / polos` | `zBase + H` / `zBase`; parafuso `H − 7` / `7` |
| Medidor DIN 4P/6P | `borne_entrada_<id>` `L1…L6`; `borne_saida_<id>` `T1…T6` | entrada / saída | superior / inferior | 4P R,S,T,N; 6P R,S,T,R,S,T | `x0 + (p − 0,5) × W / polos` | `zBase + H` / `zBase`; parafuso `H − 7` / `7` |
| Temporizador / relé de falta de fase / tomada DIN | `borne_entrada_<id>` `L1…`; `borne_saida_<id>` `T1…` | entrada / saída | superior / inferior | R,S,T conforme polos | `x0 + (p − 0,5) × W / polos` | `zBase + H` / `zBase`; parafuso `H − 7` / `7` |
| Voltímetro / amperímetro | `borne_entrada_<id>` `L1,L2`; `borne_saida_<id>` `T1,T2` | entrada / saída | superior / inferior | 1 R; 2 S | `x0 + W/2 − 9`; `x0 + W/2 + 9` | `zBase + H` / `zBase`; parafuso `H − 7` / `7` |
| Sinalizador / borne de passagem | `borne_entrada_<id>` `L1`; `borne_saida_<id>` `T1` | entrada / saída | superior / inferior | 1 / fase (ou cor do borne) | `x0 + W/2` | `zBase + H` / `zBase`; parafuso `H − 7` / `7` |
| Barramento (N, PE, R/S/T, ponte/outro) | `bus_<id>_entrada`; `bus_<id>_t<n>` `N-01`, `PE-01`, `R-01`… | entrada / terminal | eixo da barra | terminal n / função da barra | ao longo da barra, passo 12 mm | centro da barra em `z` (montagem por lado/livre) |
| Entrada geral do quadro | `entrada_geral` `L1`; `_L2` `L2`; `_L3` `L3`; `_neutro` `N`; `_terra` `PE` | alimentação geral | superior | R, S, T, N, terra | centro `L/2`; `L/2 ± 28`; `L/2 ± 14` | `z = A` |
| Terra da carcaça | `terra_carcaca` `PE` | aterramento da caixa | fundo | terra | `L − 14` | `z = 12` |
| Saída de circuito | `circuito_<circuitoId>_<móduloId>_<T1…>` | saída / carga do circuito | perímetro | polo do disjuntor | 10%, 25%, 38%, 62%, 75%, 90% de `L` (topo/base) ou lados | topo `z = A`, base `z = 0`, laterais `0,1…0,9 A` |

## 4. Fiação automática corrigida

`ligarAutomaticamenteQuadro` agora percorre os bornes reais, polo a polo:

| Origem | Destino | Regra |
|---|---|---|
| Alimentação geral (`entrada_geral`, `_L2`, `_L3`, `_neutro`) | bornes de entrada do geral `L1/L2/L3/N` | cada polo na sua fase; neutro do 4P no polo N |
| Saída de cada polo do geral (`T1…`) | entrada do barramento de fase da mesma função (ou DR/disjuntor quando não há barra) | fase correspondente, nunca a mesma saída para todas as barras |
| Terminal do barramento de fase (R/S/T) | borne de entrada de cada disjuntor/DPS/DR da fase | `ligarNoTerminal` aloca terminal livre; o DR fica em série com os circuitos que protege |
| Saída de cada DR (`T1…`, `N`) | entrada dos disjuntores protegidos (fase) e barramento de neutro dedicado/geral (N) | entrada superior do DR vem da barra/fase e do neutro geral |
| Saída de cada disjuntor (polo a polo, `T1…`, `N`) | ponto de carga do circuito `circuito_<circuitoId>_<móduloId>_<rótulo>` no perímetro | circuitos mono, bi e trifásicos ligam cada polo no seu borne; neutro do 1P+N/4P no borne N |
| Neutro do circuito (derivação ou polo N) | terminal do barramento de neutro | 1 fio por borne, até 2 condutores por terminal; DR a jusante usa o barramento dedicado |
| Terra (todos os bornes de terra do DPS e derivação dos circuitos) | terminal do barramento de terra | `entrada_geral_terra → terra_carcaca → barramento de terra` |

Os fios derivados de `ligacoesQuadro` herdam a função do borne de origem/destino (`faseR`, `faseS`, `faseT`, `neutro`,
`terra`, `comando`), e o roteador termina exatamente no centro do ponto do borne (tolerância 0,5 mm nos testes).

## 5. Conferência com as fotos locais

Fotos locais consultadas em `referencias-eletrica-030/imagens/` (apenas conferência de posição; nenhuma marca impressa
foi copiada para código, texto ou geometria):

- `disjuntor-din-monopolar/foto-produto-01.jpg`: um parafuso no topo e um na base, no eixo do módulo — confirma entrada
  em cima e saída embaixo.
- `disjuntor-din-bipolar-tripolar/foto-produto-01.jpg`: bipolar com dois parafusos no topo e dois na base, alinhados por
  polo da esquerda para a direita — confirma `L1/L2` em cima e `T1/T2` embaixo.
- `dr-diferencial/foto-produto-01.jpg`: DR 2P com dois bornes superiores e dois inferiores, alavanca e botão de teste —
  confirma todos os polos (inclusive N) em cima e embaixo.
- `dps/foto-produto-01.jpg`: DPS monopolar com borne superior e borne inferior — confirma fase em cima e terra embaixo.
- `contator-modular-din/foto-01.jpg` e `foto-02.jpg`: contatores modulares com pares de contatos numerados na fileira
  superior e inferior e bobina em bornes próprios — confirma pares 1-2/3-4/5-6 e A1/A2.
- `disjuntor-geral-caixa-moldada/foto-produto-01.png`: caixa moldada tripolar com bornes grandes no topo e na base —
  confirma alimentação em cima e carga embaixo.
- `barramento-neutro-terra-isoladores/foto-01.jpg`: barramentos isolados para trilho com terminais distribuídos ao
  longo do eixo — confirma o passo de 12 mm entre terminais.
- `dr-4-polos`, `dps-4-polos` e `medidor-din-trifasico`: pastas sem imagem útil (conforme `LEIA.md`); nesses casos a
  tabela segue a convenção geral de montagem em trilho e os bornes por polo da geometria.

## 6. Testes e arquivos

- `packages/model/src/quadroBornes031.test.ts`: catálogo de bornes por tipo (rótulos, lado, polo, fase, posição),
  fiação de 24 DIN com 10 circuitos, 54 DIN com 10 circuitos e 12 DIN com circuitos mono/bi/trifásico; todo fio termina
  no centro do borne de função compatível, nenhum borne recebe funções incompatíveis, a tabela bate com os pontos e as
  ligações, e os barramentos de fase recebem a fase certa do geral.
- `packages/model/src/quadroBornes.ts`: fonte única do catálogo e das posições de saída de circuito.
- `packages/model/src/quadroLigacoes.ts`: pontos por borne, entrada geral por fase e ligação automática por função.
- `packages/model/src/quadroFiacao.ts` e `quadroFiacaoVista.ts`: função do fio pelo borne e rótulo do borne na lista/vista.
- `packages/model/src/familia/biblioteca/moduloDinPotenciaCorpos.ts` e `moduloDinCorpos.ts`: geometria dos bornes de
  fusível 14x51, medidor 6P, voltímetro/amperímetro e bobina A1/A2 do contator/relé alinhadas à tabela.
