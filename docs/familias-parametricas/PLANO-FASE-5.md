# Fase 5 — desempenho, conexões de manobra e inserção em qualquer vista

Registrado em 2026-12-02 a pedido do dono. **Só guardado, NÃO iniciar até o dono mandar** ("iniciar em outro momento"). Regras gerais: PLANO-FASE-3.md e PLANO-FASE-4.md (um subagente por vez; push a cada passo; programa só TRAÇA, sem dimensionar; valores de norma/catálogo sempre CONFERIR; não editar teste existente para passar; limite de uso).

## Pedidos do dono (2026-12-02, literais)
1. 'Depois de colocar a tubulação, a conexão está dando uma travada geral. Chegou a fazer testes com várias tubulações em pavimentos diferentes? Alternar entre cortes e vistas também dá uma travada.'
2. 'Instalar conexões, como registros, além disso precisa ser possível escolher a posição exata dele, também inserir pelo corte ou elevações (além de pelo 3D).'

## Situação conhecida (honesta)
- Desempenho medido só na Fase 2: ~1.350 componentes num único pavimento, planta; selecionar 1,9 ms, Tubo 2,8 ms por movimento de mouse. NUNCA medido: vários pavimentos, troca entre planta/corte/elevação, 3D com muitas tubulações, depois das Fases 3 e 4.
- Suspeitos (hipótese, não medidos): rota até o alvo e verificação de conformidade (F1/F5/F6) a cada movimento do mouse; tê/junção com furo (`subtrairMalha`, 30 a 60 ms por tê, recalculado); etiquetas MEP; navegador de sistemas e Verificar rede recalculando a rede inteira; corte/elevação desenhando a geometria dos corpos de cada peça.
- Corte e elevação: não se sabe se desenham os componentes MEP pela geometria dos corpos nem se o picking funciona nessas vistas.

| Id | Modelo | Ficha | Depende | Estado |
|---|---|---|---|---|
| P1 | S | MEDIR antes de otimizar: projeto de teste gerado por programa (vários pavimentos, centenas de tubos e conexões, quadro e circuitos), roteiro de navegador que mede: colocar tubo (clique), mover o mouse com a ferramenta Tubo/Eletroduto ativa, selecionar, trocar planta ↔ corte ↔ elevação ↔ 3D, trocar de pavimento, Verificar rede, navegador de sistemas; tempos por interação (p50/p95) com perfil (Chrome tracing/Performance) e tabela dos maiores custos; linha de base em `scripts/perf-baselines/` | — | pendente |
| P2 | S | Otimizar os maiores custos medidos na P1 (cache/memoização por versão do projeto, incremental em vez de recalcular a rede inteira, malha do tê em cache por família/tipo, desenho de corte/elevação só do que está na vista, adiar verificação pesada para depois do clique, worker); medir antes e depois, meta definida com o dono (ex.: nenhuma interação acima de 100 ms com N peças); testes de regressão de desempenho como os existentes | P1 | pendente |
| P3 | S | Conexões de manobra e acessórios instaláveis: registros (gaveta, esfera, pressão), válvulas de retenção, ralos, caixas e outras peças que entram NO MEIO do tubo: famílias a partir de catálogo (Tigre FT_Registros-de-Esfera já baixada em `tigre2/fichas`, Krona se houver; cotas CONFERIR, sem inventar), tipo de tubulação com regra `registro`/`valvula` (peça em linha com duas bolsas), inserção que DIVIDE o tubo (reuso do Dividir da F6a e da emenda da F6b), recuos e tubo curto da F1, corrugado sem registro | P2 | pendente |
| P4 | S | POSIÇÃO EXATA ao inserir: campo para digitar a distância ao longo do tubo (a partir de uma ponta, de uma conexão ou do centro) e a cota, coordenadas x, y digitáveis, rotação, com prévia viva e bloqueio vermelho com motivo; vale para registros e para qualquer peça de linha | P3 | pendente |
| P5 | S | INSERIR e TRAÇAR em CORTE, ELEVAÇÃO e 3D: plano de trabalho vertical (clique define distância na vista e cota z; profundidade no plano do corte), snap e picking de tubos e portas nessas vistas, unir vertical com horizontal pelo roteador (F5), inserir registro pelo corte ou elevação com posição exata; no 3D, plano de trabalho/ superfície sob o cursor; verificar antes se corte e elevação desenham os componentes MEP (se não, ficha preliminar P5a) | P4 | pendente |
| P6 | H | Roteiros de navegador da Fase 5 e relatório final | P5 | pendente |

## Ordem
P1 → P2 → P3 → P4 → P5 → P6. A P1 pode rodar sozinha antes de decidir o resto.
