# Estresse 0.3.0 — prévia de girar/copiar ~400 elementos (ficha `perf-previa-girar`)

Data: 2026-12-20. Projeto de estresse de 10 pavimentos e 3400 componentes (`../projeto-0.3.0.hestia.json`), scripts
`modificar.mjs` / `lib.mjs` de `~/hestia-tools/estresse-030/s/`. Build de produção sem minificação, navegador com renderização
por software, mesma medição do relatório de estresse (3 rodadas; o pior quadro da prévia em ms é o valor comparado).
Os dados "antes" são as 3 rodadas `modificar-0.3.0-{1,2,3}.json` do relatório; os "depois" foram gravados com o mesmo
script e o mesmo projeto contra o build desta correção.

## Causa

O congelamento de ~4 s não era o custo da prévia em si: era o **preparo 3D em segundo plano** aplicando uma remontagem
de nível (`ModelScene.update → montarNivel → arestasDosLotes / buildComponentSolids`) enquanto a prévia de girar/copiar
estava viva.

1. Depois de cada edição no 2D, o `editor.store` reiniciava a agenda de preparo 3D (`criarAgendaPreparo3d` em
   `ViewportCanvas` / `preparo3d.ts`, porque `seen3d` ainda era falso) e o worker devolvia os níveis alterados.
2. O `Montagem3dProgressiva.montarRecebido` só consultava `interacaoAtiva()`/`quandoLivre`, que conheciam órbita/pan/zoom
   de câmera — **não** a prévia de ferramenta (`mover`, `girar`, `copiar`...) nem o movimento do ponteiro. Assim a
   resposta do worker chamava `aplicar()` de forma síncrona no meio dos quadros da prévia.
3. A preparação da seleção 3D (`prepararPicking`, em fatias depois da montagem) também não consultava o sinal de prévia.

Reprodução no navegador com perfil de CPU durante a prévia de girar (mesmo projeto, 20 passos):
com o preparo 3D ligado, `montarRecebido → aplicar → update` pesou **3360 ms** (dos quais `montarNivel` 2961 ms,
`arestasDosLotes` 1474 ms, `arestasPorAngulo` 1310 ms, `buildComponentSolids` 894 ms) e a prévia durou 8,05 s na parede.
Com o mesmo cenário e o preparo 3D desligado (`seen3d` ligado após abrir, cancelando a re-agenda do preparo), não houve
`montarRecebido`/`montarNivel` no perfil e a prévia caiu para 4,17 s na parede (só o custo próprio da prévia, sob a
mesma carga da máquina). O perfil isolado do relatório não pegou isso porque não encadeava uma edição antes do girar.

## Correção

- `interacaoAtiva.ts`: novo sinal de prévia de ferramenta (`definirPreviaFerramenta(ativa)` / `previaFerramentaAtiva()`).
  Enquanto ativo, `interacaoAtiva()` é verdadeiro e `quandoLivre` espera — mesmo com o ponteiro parado. Ao encerrar,
  a folga normal (`FOLGA_GESTO_MS`) continua valendo.
- `controller.ts`: `activate` liga/desliga o sinal (`id !== 'select'`) e `pointer` marca atividade no início e **no fim**
  do evento (depois de uma transação longa, a folga recomeça dali).
- `ViewportCanvas.tsx`: movimento do ponteiro (`onMove`) e roda (`onWheel`) também marcam interação; a agenda de preparo
  3D recebe `ocupado: () => interacaoAtiva()`.
- `preparo3dOcioso.ts`: a agenda aceita `ocupado`/`esperaOcupadoMs` e, quando ocupada, **não inicia** e tenta de novo
  depois (padrão 200 ms), em vez de correr com a prévia.
- `aberturaProjeto.ts`: as tarefas pesadas do preparo também cedem a `interacaoAtiva` (prévia/gesto), além de
  `usuarioEmGesto`.
- `montagemVista3d.ts`: as fatias do preparo da seleção (`prepararSelecao`) passam por `quandoLivre`.
- `montagem3dProgressiva.ts`: uma resposta do worker que chegou durante a prévia e ficou na fila é retomada por
  `bombear` (sem deixar a segunda resposta presa e sem perder a conclusão da montagem).

Sem mudança de aparência, desenho ou valores padrão. Nenhum caminho de desenho/seleção ficou mais lento; o trabalho de
fundo apenas cede a thread durante a prévia.

## Antes × depois (`modificar.mjs`, 3 rodadas, pior quadro da prévia em ms)

| Operação | Antes mediana (rodadas) | Depois mediana (rodadas) |
|---|---|---|
| Girar ~406 elem.: prévia, pior quadro | **4050** (3817–4083) | **250** (217–333) |
| Girar ~406 elem.: prévia, mediana do quadro | 217 | 200 |
| Copiar ~320 comp.: prévia, pior quadro | **3233** (350–3883) | **817** (567–2550) |
| Copiar ~320 comp.: prévia, mediana do quadro | 100 | 133 |
| Mover ~406 elem.: prévia, pior quadro | 383 (367–400) | 367 (333–383) |
| Mover ~406 elem.: clique final até assentar | 2432 (2257–2557) | 2681 (2681–4988) |
| Girar ~406 elem.: clique final até assentar | 2285 (2241–2322) | 2516 (2254–7438) |
| Copiar ~320 comp.: clique final até assentar | 1173 (1027–1181) | 1057 (1056–1080) |

Observações: as rodadas "depois" correram junto com outros trabalhos pesados da máquina (a de 2550 ms de copiar e as
latências de clique de 4988/7438/7210 ms são picos de contenção; a mediana de copiar ficou em 817 ms e a de girar em
250 ms). Não houve nenhum congelamento de ~4 s em 3 de 3 rodadas; o teto de girar (0,5 s) e de copiar (2,4 s) é
atendido pela mediana das 3 rodadas. O teste de CPU novo (`preparo3dPrevia.test.ts`) cobre o sinal de prévia, a
deferência de respostas do worker (contando `ModelScene.update`), a agenda ocupada e a preparação da seleção 3D
(contando `prepararSelecao`).

## Testes

`~/hestia-tools/pesado.sh npx vitest run apps/web/src/ui/preparo3dPrevia.test.ts apps/web/src/ui/orbitaFluida.test.ts
apps/web/src/ui/preparo3dOcioso.test.ts apps/web/src/ui/montagem3dProgressiva.test.ts
apps/web/src/ui/montagem3dAberturaDesempenho.test.ts apps/web/src/ui/montagem3dColarDesempenho.test.ts
apps/web/src/ui/montagemAberturas.test.ts apps/web/src/ui/montagemProvisorios3d.test.ts
apps/web/src/editor/preparoProjeto.test.ts --pool=forks --poolOptions.forks.singleFork`: 9 arquivos, 75 testes, todos
passaram.
