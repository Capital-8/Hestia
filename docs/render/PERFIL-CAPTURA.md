# Perfil por etapa da captura e da prévia

Instrumentação pura para medir onde o tempo é gasto na captura de imagem, no vídeo e no
relatório de quadro da prévia. O registrador vive em
`crates/render/render-service/src/perfil_etapas.rs`: recebe os milissegundos medidos pelo
chamador (o módulo não lê relógio, não abre arquivo e não toca GPU), acumula soma, contagem,
média, maior tempo e percentual por etapa nomeada, e emite JSON estável e tabela de texto em
pt-BR. O custo em produção é uma busca linear numa lista curta, sem alterar pixels nem valores
padrão.

## Como rodar a medição (GPU)

Exemplo novo: `crates/render/render-service/examples/captura_perfil.rs`
(**GPU: roda só na validação de qualidade** — abre o dispositivo gráfico; não é executado nos
testes puros).

```sh
cargo run --release -p render-service --example captura_perfil -- tests/render/reference/scenes/REF-praca-v1.json Alta 1080p /tmp/captura-perfil.json --repeticoes 3
```

Argumentos posicionais:

1. `scene.snapshot` — envelope com `snapshot` (a cena de referência existente
   `tests/render/reference/scenes/REF-praca-v1.json` serve; a versão `REF-praca-heavy.json`
   também).
2. Nível — `Rascunho` (`draft`), `Boa` (`medium`), `Alta` (`high`) ou `Máxima` (`capture`).
   Os demais valores de qualidade continuam os do `settings.default.json`; o exemplo só troca
   `quality.capture`.
3. Resolução — `1080p` (1920×1080) ou `QHD` (2560×1440).
4. `saida.json` — caminho do relatório JSON.

Opções: `--repeticoes N` (padrão 3; cada repetição cria um grafo novo e passa pelo mesmo job
`run_still_with`, então mede a captura fria) e `--amostras N` (padrão 0 = orçamento adaptativo
do preset; N > 0 fixa o alvo do mesmo jeito que `output.samples`).

O exemplo imprime a tabela agregada das N execuções e grava:

```json
{
  "schema": "hestia.perfil-captura/1",
  "cena": "…/REF-praca-v1.json",
  "nivel": "Alta",
  "resolucao": "1920x1080",
  "repeticoes": 3,
  "amostras": 0,
  "adaptador": { "nome": "…", "backend": "…", "software": false },
  "perfil": { "schema": "hestia.perfil-etapas/1", "totalMs": 0.0, "etapas": [] },
  "execucoes": []
}
```

## Onde o relatório aparece no job

- **Resultado do job**: `stats.perfilEtapas` em `render.job.done` (campo opcional aditivo em
  `render-protocol`; ausente em versões antigas e ignorado por quem não o conhece). Vale para
  still e vídeo.
- **Log**: tabela de texto impressa no stderr do serviço (`[hestia-render] perfil da captura:`
  ou `[hestia-render] perfil do vídeo:`).
- **Exemplo**: `captura_perfil` agrega o `perfilEtapas` de cada execução.

## Como ler a tabela

```
Etapa                           Vezes  Total (ms)  Média (ms)  Maior (ms) % do total
------------------------------ ------ ----------- ----------- ----------- ----------
traçado                             6     1200.000     200.000     260.000     80.00%
...
Total geral: 1500.000 ms
```

- **Vezes**: quantas vezes a etapa foi registrada. Em `traçado`, é o número de blocos; em
  `nuvens`/`luz indireta`, pode ser 2 quando o grafo prepara antes das amostras e a Pass 0
  repete a chamada já em cache (a segunda aparece quase zerada).
- **Total (ms)**: soma de todas as ocorrências.
- **Média (ms)**: total dividido por `Vezes`.
- **Maior (ms)**: pior ocorrência — em `traçado`, é o bloco mais lento.
- **% do total**: participação da etapa na soma de todas as etapas registradas. Etapas que
  rodam de fato em sequência somam perto do tempo total; os tempos de espera (`cpu_esperando_gpu`
  e `gpu_ociosa_esperando_cpu`) no vídeo vêm de threads diferentes e podem se sobrepor às
  etapas de trabalho, então leia-os como ociosidade observada, não como fatia exclusiva.

## O que cada etapa significa

### Captura de imagem (`job/still.rs` + orquestração do grafo)

| Etapa | O que mede |
|---|---|
| `cena` | Resolução do caminho de saída, conversão/validação de settings e câmera antes da GPU. |
| `pipelines` | Criação do grafo (compilação/alocação de pipelines) ou redimensionamento do grafo reaproveitado. |
| `nuvens` | Convergência do cache de nuvens por direção antes das amostras. |
| `luz indireta` | Volume de iluminação indireta (sondas e passadas de captura). |
| `prévia granulada` | Pass 0: quadro rápido de baixa amostragem que aquece IBL/exposição/nuvens e inicia o canvas ao vivo. |
| `texturas e malhas` | Upload de cena: texturas, materiais, instâncias, vegetação, instâncias com transparência e luzes. |
| `bvh` | Extração de triângulos/superfícies da cena e construção/envio da estrutura de raios (BVH) à GPU. |
| `traçado` | Cada bloco da Pass 1 (G-buffer do bloco, despacho do traçado de caminhos, leitura e extração). `Vezes` = blocos; `Maior` = bloco mais lento. |
| `reducao_ruido` | Filtro de remoção de ruído na imagem final (por IA quando disponível, ou filtro de reserva). |
| `pos_processamento` | Tonemap/cor leve do HDR acumulado para LDR sRGB. |
| `codificacao` | Codificação do PNG final. |
| `gravacao` | Escrita atômica do arquivo (`.part` → sincronização → renomeação) e hash. |
| `miniatura` | Redução e gravação da miniatura da captura. |

### Vídeo (`job/video_pipeline.rs`)

Além do agregado por etapa, o relatório traz `quadros[]` (e uma tabela “Por quadro”) com:

| Campo / etapa | O que mede |
|---|---|
| `traçado` / `tracadoMs` | Chamada de renderização do quadro (preparo do quadro + amostras + leitura). |
| `redução de ruído` / `reducaoRuidoMs` | Filtro de ruído do quadro na thread de CPU (quando o modo separado está ativo). |
| `codificação` / `codificacaoMs` | Codificação PNG do quadro. |
| `gravação` / `gravacaoMs` | Escrita atômica do PNG do quadro em disco. |
| `cpu_esperando_gpu` / `cpuEsperandoGpuMs` | Tempo da CPU aguardando a GPU (submissão/tonemap do quadro). |
| `gpu_ociosa_esperando_cpu` / `gpuOciosaEsperandoCpuMs` | Tempo em que a GPU ficou sem quadro para processar esperando a CPU (fila de ruído, fila de codificação/gravação, drenagem final). No modo sequencial, é a codificação + gravação de cada quadro. |

## Prévia: relatório de quadro por nível de economia

Em `crates/render/render-service/src/orcamento.rs` foram adicionadas funções puras que
reaproveitam a mediana, o p95 e o arredondamento do relatório existente, **sem alterar o
controlador** (`orcamento_quadro.rs`):

- `montar_relatorio_quadro_previa(&[QuadroEconomia]) -> Vec<NivelResumo>` — recebe quadros
  medidos com `nivel` (`0..=3`) e a lista de passes com tempo de GPU em ms; agrupa por nível em
  ordem crescente, preserva a ordem de primeira aparição dos passes e calcula mediana, p95,
  total mediano e percentual de cada passe.
- `formatar_relatorio_quadro_previa(&[NivelResumo]) -> String` — tabela Markdown em pt-BR.
- `json_relatorio_quadro_previa(&[NivelResumo]) -> Value` — `{"escopo":"previa","niveis":[…]}`.

Para medir, o chamador coleta o tempo de GPU de cada passe em cada nível de economia
(`Economia::para_nivel(0..=3)`), monta um `QuadroEconomia` por quadro e entrega ao relatório.
O controlador continua decidindo o nível como antes; o relatório só observa.

## Otimizações que cada etapa alta indica

| Etapa com custo alto | Caminho de otimização sugerido |
|---|---|
| `pipelines` | Reaproveitar grafo/pipelines entre capturas, cache de pipelines em disco, reduzir variações de shader por preset. |
| `nuvens` | Aproveitar o instantâneo da prévia, cachear por direção entre quadros/capturas e evitar recomputar no mesmo grafo. |
| `luz indireta` | Reaproveitar o volume entre capturas da mesma cena, reduzir passadas quando a cena já convergiu. |
| `texturas e malhas` | Cache de upload por hash de malha/textura, manter recursos quentes no grafo emprestado, compactar uploads. |
| `bvh` | Cache do BVH por chave de geometria/materiais, construção assíncrona quando o fluxo permitir, instâncias compartilhadas. |
| `traçado` | Ajustar orçamento adaptativo/batches (sem relaxar qualidade pedida), reduzir leituras intermediárias, paralelizar lotes independentes, simplificar G-buffer por bloco. |
| `reducao_ruido` | Rodar fora do caminho crítico (thread de CPU em paralelo), dimensionar threads pelo núcleo disponível, reaproveitar sessão do filtro. |
| `pos_processamento` | Manter o tonemap leve; investigar número de passes/leituras se o custo subir. |
| `codificacao` | Codificar em thread separada e sobrepor ao próximo quadro (no vídeo a linha de montagem já faz isso; veja `gpu_ociosa_esperando_cpu`). |
| `gravacao` | Sobrepor escrita à renderização, evitar sincronizações desnecessárias no caminho crítico, avaliar armazenamento mais rápido. |
| `miniatura` | Gerar miniatura em paralelo ou reaproveitar a redução do próprio quadro. |
| `cpu_esperando_gpu` | Reduzir trabalho por quadro na GPU (traçado, leituras), melhorar sobreposição GPU/CPU. |
| `gpu_ociosa_esperando_cpu` | Aumentar/equilibrar filas sem estourar memória, acelerar codificação/gravação, dimensionar threads do filtro de ruído. |
| Passe de prévia alto (`montar_relatorio_quadro_previa`) | Atacar o passe com maior percentual naquele nível: por exemplo, reduzir resolução interna de reflexos/volumétrico em níveis de economia, passos de nuvens ou raios de iluminação indireta — sempre medindo o nível 0 antes de mexer. |

## Testes

Os testes do registrador, do relatório de vídeo e do relatório de quadro da prévia são puros
(sem GPU): `perfil_etapas::tests`, `orcamento::tests` e os testes existentes de
`job/still.rs`/`job/video_pipeline.rs`.
