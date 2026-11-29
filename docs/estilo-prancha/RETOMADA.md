# Retomada: estilo de prancha (parado em 2026-11-24, ~00:30)

Ramo de trabalho: `feat/estilo-prancha`, worktree `/home/dennylson/hestia-ssd/estilo-prancha` (último commit: o merge
`Merge feat/estilo-prancha-gpu: linhas finas nas hachuras e ligadas por padrao`). O ramo `feat/estilo-prancha-gpu`
(worktree `/home/dennylson/hestia-ssd/estilo-prancha-gpu`) já está integrado nele. Nada foi enviado ao GitHub e nada
entrou na `main`. Os dois worktrees estavam limpos ao parar. Plano original: `docs/estilo-prancha/PLANO.md`.

## O que está pronto e commitado

- Cinco padrões de hachura (alvenaria, concreto, madeira, isolante, terra) no modelo, na planta, na folha e no shader,
  com 14+ testes de paridade entre o gerador de CPU e o espelho em software do shader.
- Hachura com cobertura analítica (antialiasing) no shader; passo e espessura em mm de papel (`FillOp.hatch.papel`).
- Linha oculta é o visual de CAD por padrão, para todos: superfícies em papel, hachura cinza, contorno de corte em tinta
  cheia, arestas de telhado em tinta, o campo antigo `estiloPrancha` é IGNORADO.
- "Linhas finas (tela)": padrão LIGADO em todas as vistas; agora vale também para as hachuras (`FillOp.hatch.fina`,
  teto de 1 px a linha e 1,5 px o ponto). Folha, PDF e DXF nunca usam o modo.
- Folha e PDF: traço sem espessura de papel e todo tracejado agora medem px de tela a 96 dpi (antes 0,001 mm e 0,01 mm);
  contorno externo e linhas de nível do corte com pena de papel; hachura da folha com a espessura de papel.
- Conjuntos de penas: embutidos (Padrão, Prancha técnica, Leve, Forte) e do usuário (gravados em `Project.penSets`,
  opcional, sem mudar `SCHEMA_VERSION`), janela com ícone de pena no Gerenciar, "Meus conjuntos" (salvar, aplicar,
  renomear, excluir).
- Seletor de hachura do material com miniaturas (10 padrões).
- Roteiro de navegador `tests/e2e/estilo-prancha.mjs` (Chrome com SwiftShader, sem placa de vídeo).

## Pendências, em ordem

1. **Testes ainda quebrados pelo novo padrão** (a suíte completa NÃO foi rodada depois do merge final; foi interrompida):
   - `packages/render/src/plan/ouroZoom.json`: regenerar (hashes dos cenários; ver como foi feito: um teste temporário
     que chama `buildPlanDrawList(entradaDe(c, z))` e grava `resumo(canonico(lista, z))` para os zooms 12, 60 e 220);
     depois `caracterizacao.test.ts` pode precisar de `-u` de novo.
   - `packages/render/src/plan/tracoZoom.test.ts` (2 testes "hachura procedural: mesma cobertura do padrão vetorial
     antigo"): mede pixels escuros; com a cobertura analítica a área vira soma de cobertura (usar a soma de tinta, não a
     contagem de pixels).
   - `packages/render/src/plan/stairFinish.test.ts` (1 teste): `expected 1 to be greater than 1`; investigar (pode ser
     preenchimentos de mesma cor que agora se fundem).
   - `packages/model/src/graphics.test.ts` (2 testes de linhas finas): a EP-12b os trocou para o padrão FALSO, mas o
     padrão final é VERDADEIRO; voltar as expectativas para `true`.
   - Rodar depois: `pvitest.sh packages/render packages/model packages/io apps/web/src/editor apps/web/src/ui`
     (por partes: leva mais de 10 minutos), typecheck e eslint.
2. **Tirar a caixa "Estilo de prancha técnica"** (`lg-prancha`, `sg-prancha` em `GraphicsProps.tsx`, texto
   `prd_fld_estilo_prancha`/`prd_hint_estilo_prancha`) e o conjunto embutido `sheet` (duplicado do Padrão): ficam sem
   efeito. Ajustar `PEN_SETS`, `penSetsLogic.emUso`, os testes e `tests/e2e/estilo-prancha.mjs`.
3. **Paredes novas e hachuras novas** (pedido do dono, ainda NÃO feito): ~10 tipos de parede prontos (bloco estrutural
   19, concreto armado, parede dupla com câmara de ar, fachada com isolamento externo, tijolo aparente, drywall 70/95 e
   duplo acústico, steel frame, wood frame, muro de pedra, painel sanduíche), com materiais e hachuras por camada, só em
   projetos novos ou em todos (o que for mais fácil); e uns 10 padrões de hachura novos (tijolo aparente, bloco de
   concreto, concreto armado, pedra, brita, areia, EPS, lã mineral, gesso acartonado, madeira longitudinal e topo, aço).
   Ideia de implementação: motor interno de primitivas (linhas com ângulo, passo, deslocamento e tracejado; pontos) nos
   4 lugares (gerador de CPU `plan/hatch.ts`, folha `sheet/hatch.ts`, shader `plan/gpuPlan.ts`, espelho
   `plan/rasterSoftware.ts`), para cada padrão novo ser só uma lista de primitivas.
4. **Validação final no app** (`tests/e2e/estilo-prancha.mjs`, `CHROME_PATH=/usr/bin/google-chrome`), corte e elevação
   no app real (só foram vistos por teste e por renderização em CPU), e uma comparação visual final com o CreaBIM.

## Como retomar

- Ambiente de comandos: `. ~/hestia-tools/env.sh`. Git real em `~/.local/opt/git/usr/bin/git` (o `git` do PATH é um
  shim que bloqueia commit etc.; só o orquestrador commita). Testes sempre por `~/hestia-tools/pvitest.sh <arquivos>`;
  pesados por `~/hestia-tools/pesado.sh`. Executores baratos: `~/hestia-tools/go-ficha.sh <worktree> <ficha> <modelos>`
  (DeepSeek v4.1 flash, reserva Qwen 3.8 flash); fila: `go-fila.sh <worktree> <caminho ABSOLUTO da fila>`. Fichas já
  usadas em `~/hestia-tools/fichas/ficha-ep-*.md`.
- Voltar a abrir o app: `cd apps/web && ~/hestia-tools/pesado.sh npm run build` e `npx vite preview --port 4830
  --strictPort --host 127.0.0.1` (o build serve `geom_wasm.wasm` como arquivo separado; por `file://` só abre com a
  flag `--allow-file-access-from-files`).
- Regras do dono: GPU de verdade só na validação de qualidade (a validação usa SwiftShader); preferir DeepSeek flash
  para o trabalho mecânico; não copiar código do CreaBIM (GPL-3), só usar como referência visual
  (referências em `~/hestia-ssd/estilo-prancha-ref/`, fora do repositório).
- Nenhum agendador ficou ativo (o de 15 minutos foi apagado). Os servidores de prévia (portas 4830 e 4831) foram
  encerrados ao parar.
