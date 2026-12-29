# Aquecimento da captura (primeira captura rápida)

Medição de referência (dispositivo gráfico de referência, preset Alta 1080p, cena de referência,
ver `PERFIL-CAPTURA.md`): a 1ª captura de um processo novo levava ~52 s — `pipelines` 3,5 s,
`nuvens` 24 s, `prévia granulada` (passe 0) 17,7 s, `luz indireta` 2,7 s e `traçado` 2,4 s; as
seguintes, aquecidas, ~11 s. O objetivo desta frente é a 1ª captura após abrir o app ficar perto das
seguintes, sem alterar a aparência final nem os valores padrão de qualidade.

## 1. Auditoria: por que o aquecimento anterior (W75) não eliminava o custo frio

O aquecimento anterior vivia em `capture_warmup.rs` e em `PreviewRenderer::agendar_aquecimento`:
logo após a 1ª prévia publicada, uma thread criava um `FrameGraph` novo e chamava só
`FrameGraph::warm_capture_resources(settings)` (mapa de sombra do plano `for_capture` e alocação do
volume DDGI). Havia ainda um problema de consumo: ao clicar em Capturar, a sessão pedia primeiro o
grafo quente emprestado da prévia (`take_capture_handoff`), que quase sempre existia; o grafo
pré-aquecido só era usado quando não havia empréstimo. Na prática, a captura continuava usando o
grafo da prévia e pagava o custo frio no clique.

| Etapa | O que o aquecimento anterior fazia | O que ficava para a hora da captura | O que esta frente mudou |
|---|---|---|---|
| `pipelines` | Criava um grafo novo na thread (pipelines raster básicos do `FrameGraph::new`), mas sem executar nenhum passe e sem usar esse grafo no clique quando havia empréstimo da prévia. | Pipelines criados sob demanda no primeiro quadro de captura: traçado de caminhos do passe 0, traçado em blocos (`64×64`), pós/tonemap, congelação de exposição e demais passes não executados. | O grafo aquecido passa a ser o preferido no clique; executa um quadro mínimo descartado (`64×36 px`, amostra mínima) pelo mesmo caminho em blocos (`run_tiled_capture`), compilando o passe 0, o traçado/ruído em blocos e a finalização. |
| `nuvens` | Nada: `warm_capture_resources` não chamava `prepare_capture_clouds`. | Compilação do trabalho de nuvens e até 96 quadros do cache por direção no `begin_capture`/passe 0. | Novo ponto de extensão `FrameGraph::aquecer_nuvens_da_captura`, que chama a mesma `prepare_capture_clouds` com a câmera, os settings atuais e o instantâneo de nuvens da prévia, sem duplicar nem alterar a chave do cache (a chave e a vida longa seguem com a frente irmã `render-cache-nuvens`). |
| `prévia granulada` (passe 0) | Nada além de criar o grafo: nenhum quadro de captura era desenhado. | `render_once` do passe 0: upload de texturas/malhas/instâncias/vegetação, BVH, atmosfera/IBL, traçado de caminhos e exposição automática. | O quadro mínimo executado no aquecimento passa pelo mesmo `begin_capture` + passe 0 + bloco de traçado, aquecendo uploads, BVH, pipelines e caches do grafo que será entregue à captura. |
| `luz indireta` | Só alocava o volume DDGI (`ensure_ddgi`), sem convergir sondas. | `prepare_capture_gi`: um quadro inicial + 8 passadas de captura (64 despachos) antes das amostras. | O quadro mínimo chama `begin_capture`, então o volume DDGI converge no grafo aquecido na thread própria; a captura seguinte encontra o volume quente (`warm_for_capture`) enquanto cena/câmera/iluminação não mudarem. |
| `reducao_ruido` (filtro de IA) | Nada: biblioteca e filtro só eram carregados na fase `denoising` do job. | Carregamento da biblioteca, abertura do dispositivo/filtro e primeira execução (pesos) no clique. | O aquecimento carrega a biblioteca e executa uma filtragem mínima (`8×8`) numa sessão própria quando a remoção por IA está ligada; ausência ou falha é ignorada e a captura segue pelo caminho de reserva. |
| Cache de pipelines em disco | Existia só para nuvens/céu, na pasta de cache do usuário, sem versão do app na chave. | Recompilação dos pipelines principais do raster a cada processo. | Pasta no diretório de dados do app, chave com versão do app + adaptador + driver, leitura/gravação atômicas e falhas ignoradas; os pipelines principais do raster, além dos de nuvens, céu e traçado de caminhos, passam o cache ao dispositivo. |

## 2. Aquecimento novo (`capture_warmup.rs`)

- **Máquina de estados pura** (`MaquinaAquecimento`, `AquecimentoCaptura`):
  `Desligado → Aguardando { prazo } → EmAndamento → Pronto | Falhou`. Uma mudança de chave
  (configuração relevante ou revisão da cena) cancela o trabalho em andamento e reagenda com
  atraso de **1,5 s** (`ATRASO_INVALIDACAO_MS = 1_500`) contado da última alteração; o prazo é
  reiniciado a cada mudança. Resultado de tarefa cancelada é descartado; falha vira `Falhou` e
  não fica repetindo sozinha; `take` entrega o grafo uma única vez.
- **Configuração que invalida** (`ConfigAquecimento`/`invalida_aquecimento`): hora/data/localização/
  sol, nuvens, vento, névoa/névoa volumétrica, céu, preset de captura, qualidade de sombra,
  atmosfera e texturas, remoção por IA, traçado de caminhos e sombras ligadas/qualidade. Ajustes
  uniformes (exposição, grade, bloom) não disparam outro aquecimento.
- **Thread própria e cancelável**: `AquecimentoCaptura::iniciar_se_devido` só sobe a thread
  (`hestia-aquecimento-captura`) e retorna; o laço da prévia só observa a chave, sonda com
  `try_recv` e nunca espera. A flag de cancelamento é consultada entre `FrameGraph::new`,
  recursos, nuvens, inicialização do filtro e o quadro mínimo (que também checa `cancel` entre
  blocos, passadas do volume e submissões).
- **Caminho único** (`executar_aquecimento`), usado pela sessão e pelo exemplo:
  1. `FrameGraph::new(largura, altura)` e `warm_capture_resources` (sombra + volume);
  2. `aquecer_nuvens_da_captura` (mesma `prepare_capture_clouds`, settings/câmera/nuvens atuais);
  3. inicialização do redutor de ruído (biblioteca + filtragem mínima `8×8`);
  4. `aquecer_pipelines_da_captura`: quadro `64×36` descartado pelo caminho em blocos.
- **Consumo no clique**: `session.rs` agora tenta `take_capture_warmup` antes do empréstimo da
  prévia; com o grafo aquecido, o fundo do canvas ao vivo é preservado por
  `take_capture_background` e o grafo da prévia fica guardado até o término do job. Sem grafo
  pronto, o caminho antigo (empréstimo ou criação no job) continua valendo.
- **Reaproveitamento pelo renderer**: `GpuStillRenderer::prepare_capture` reaproveita o próprio
  grafo residual antes de pedir outro, permitindo capturas consecutivas no mesmo renderer
  (`--modo app`).
- **Estado observável sem UI**: cada transição de estado vira log (`warmup`) e a mensagem de
  protocolo aditiva/transiente opcional `render.warmup` com `state` = `pendente`, `pronto` ou
  `falhou` e `elapsedMs` opcional. A interface não foi alterada nesta ficha.

## 3. Cache de pipelines em disco

A biblioteca gráfica em uso expõe o cache de pipelines por dispositivo e o adaptador de referência
oferece o recurso; portanto o cache foi implementado (não é caso de "recurso ausente").

- **Pasta**: diretório de dados do aplicativo — `$XDG_DATA_HOME/hestia/render/pipelines/`, ou
  `~/.local/share/hestia/render/pipelines/` quando a variável não é absoluta; sem diretório
  resolvível, nada é gravado (`None`).
- **Chave**: nome do arquivo `<adaptador>-<driver>-<versão-do-app>.bin` (tudo reduzido a
  minúsculas/`-`); o cabeçalho de integridade continua guardando o hash de adaptador + driver e do
  payload. Trocar a versão do app ou o adaptador gera outro arquivo.
- **Falha ignorada**: arquivo ausente, corrupto, de outro adaptador/versão ou erro de escrita/leitura
  viram cache vazio/ausente; o comportamento é o de hoje (compilar no processo), nunca pânico.
- **Cobertura**: pipelines principais do raster (`RasterPipelines::new_with_cache`), nuvens, céu e
  traçado de caminhos. Os demais passes ainda criam pipelines sem o cache; o aquecimento em
  segundo plano compensa dentro do processo, e eles podem adotar o mesmo parâmetro depois sem
  mudar o contrato.

## 4. Como medir

O exemplo `examples/captura_perfil.rs` mantém o modo frio (renderer novo por repetição) e ganhou o
modo app (uma prévia de alguns quadros, o aquecimento real pelo mesmo `executar_aquecimento` e um
único `GpuStillRenderer`/grafo reutilizado em duas capturas, com tabela por etapa de cada uma):

```sh
# modo frio (padrão; mesmo comportamento anterior)
cargo run --release -p render-service --example captura_perfil -- tests/render/reference/scenes/REF-praca-v1.json Alta 1080p /tmp/captura-frio.json --repeticoes 3
# modo app: "captura 1 depois do aquecimento" e "captura 2"
cargo run --release -p render-service --example captura_perfil -- tests/render/reference/scenes/REF-praca-v1.json Alta 1080p /tmp/captura-app.json --modo app
```

O JSON ganhou os campos aditivos `modo` e `capturas` (rótulo, tempo e perfil por captura no modo
app). As medições de GPU são feitas pelo responsável na validação de qualidade.

## 5. Testes puros

- `capture_warmup::tests`: disparo após 1,5 s, cancelamento e reagendamento com prazo renovado na
  última alteração, falha segura sem repetição automática, `take` de uso único, descarte de
  resultado cancelado e decisão de invalidação por hora, nuvens, qualidade de captura/sombra versus
  exposição/grade uniformes.
- `render-protocol`: ida e volta de `render.warmup` nos três estados, com `elapsedMs` opcional e
  sem exigir `seq`/`ack`.
- `render-raster::pipeline_cache`: diretório de dados e chave literais com versão do app e
  adaptador (além dos testes existentes de leitura/gravação/falha).
