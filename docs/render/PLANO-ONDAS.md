# Plano de ondas — execução com subagentes até a V1

> **2026-11-23:** o fluxo de execução vigente (ondas, frentes por modelo, regras de GPU, aprovações S\*) está em `CONTRATO-DE-EXECUCAO.md`; onde divergir deste arquivo, vale o contrato.

**Data:** 2026-11-21 · **Branch de integração:** `feat/render-enscape-like`
**Base:** `ROADMAP-V1.md` (etapas E4–E11, decisões `D-REV-1…9`) e `PLANO-F2.md` (cards F2.0–F2.10).
**Objetivo:** chegar na V1 **o mais cedo possível** sem violar as regras da máquina (7,7 GB de RAM, uma tarefa pesada
por vez na guarda) nem a política de modelos. Este documento é operacional: quem faz o quê, em que ordem, com que
modelo e o que fecha cada onda. **Não há datas**: só tamanho relativo (S/M/L/XL) e dependências.

## 1. Como o plano ganha velocidade

1. **Duas pistas fixas.** *Pista A* (núcleo: Rust/WGSL/GPU) nunca fica ociosa; *pista B* (lateral: TS, scripts,
   Rust de CPU puro, docs) prepara **uma onda à frente** tudo que a pista A vai precisar (texturas, `QualityPlan`,
   oráculo, BVH em CPU, IES, EXR, ferramenta de comparação, cenas de interior, painéis, galeria).
2. **O caminho crítico é a pista A** (GBuffer → PBR → sombras → céu → BVH → GI → luzes → captura). O resto corre
   em paralelo e nunca o atrasa.
3. **A guarda serializa os comandos pesados** (`pesado.sh`: uma tarefa pesada por vez). O ganho de duas pistas vem de
   sobrepor o *tempo de geração do modelo* de uma com o *build/teste* da outra, não de compilar em paralelo. Por isso
   o limite fica em **2 subagentes pesados**; modelos *free* de leitura podem rodar além disso.
4. **Checkpoint não bloqueia a onda seguinte**: a pista B segue e a pista A só avança no que não depende do visual
   (ex.: LUTs de Bruneton não dependem do look do PBR). Se o dono reprovar, o retrabalho fica contido na onda.
5. **Aceleração opcional (precisa do OK do dono):** abrir uma **pista C** de Rust/WGSL para os pós (DOF, motion blur,
   bloom, sharpen) assim que o TAA existir (fim da onda 5), em paralelo ao GI. Encurta uma onda no total, mas viola
   "uma ficha Rust por vez" e pesa na RAM; só vale com a guarda e os worktrees funcionando bem.

## 1b. Regra do dono sobre modelos (2026-11-21)

**Tudo que envolve analisar ou julgar imagem (comparação, métricas SSIM/ΔE, goldens, relatórios visuais, revisão de checkpoint, ajuste de bias/penumbra olhando o PNG) é feito por modelo forte: Haiku 5.5 high no mínimo, Sonnet 5.5 quando
o risco é alto. Modelos flash (`deepseek`, `mimo`, `glm`, `qwen`, `minimax`) nunca.** Motivo: um erro nessa matemática contamina todos os checkpoints, e os flash não enxergam imagem. O flash continua valendo para Rust de CPU com teste literal
(BVH, texturas, parser IES, EXR), TS de interface e scripts sem análise de imagem. Primeira aplicação: a ferramenta `render-compare` foi tirada do `mimo` e entregue ao Haiku; o **oráculo** (path tracer de referência), que é a "verdade" dos checkpoints, passa por
**auditoria obrigatória de modelo forte** antes de ser integrado.

## 2. Legenda

**C** coordenador (especifica, revisa, integra, roda gates, olha imagens) · **S\*** Sonnet 5.5 medium (**cada ficha com
OK explícito do dono**) · **H** Haiku 5.5 high (escada padrão e fiscal de imagem) · **D** `deepseek-v4.1-flash` ·
**M** `mimo-v2.6-flash` · reservas `glm-5.3-flash`/`qwen3.8-flash`/`minimax-m3.1-flash` · **F** free (só leitura).
Só C, S\* e H enxergam imagem. Escada de falha: flash (2 tentativas) → H → S\* (com OK) → C. **Fable/Opus nunca sem
pedido explícito.** Nenhum autor revisa a própria ficha; o fiscal é de outra família.

## 3. Visão geral

| Onda | Etapa | Pista A (núcleo) | Pista B (lateral) | Fecha com |
|---|---|---|---|---|
| **0** | E4 + preparação | C: parecer F1, docs, infra de fichas | dono: teste manual; F: auditoria de docs | F1 fechada; piloto de modelos; regras e portão prontos |
| **1** | E5-a | F2.0 (C) → **F2.1 GBuffer v2 (S\*)** | D: texturas/mips/LRU → `QualityPlan`; M: ferramenta SSIM/ΔE | GBuffer v2 + frame graph ampliado |
| **2** | E5-b | F2.2 materiais (H) → F2.3 PBR (H) → F2.4 CSM+PCSS (H) | M: painel/presets; D: terreno e **oráculo CPU**; M: cenas de interior | imagem PBR com sombra |
| **3** | E5-c | F2.5 GTAO (H) → F2.6 exposição + ACES Hill (H) | D: testes T1–T8 e **BVH em CPU**; M: navegação e goldens | **checkpoint 1 (exterior)** |
| **4** | E6 | LUTs/céu Bruneton (H; S\* se falhar) → IBL | D: HDRI/relink; M: painel de atmosfera e goldens por hora | céu aprovado |
| **5** | E7 | **F4.1 spike (S\*)** → **F4.2 traversal (S\*)** → F4.3 → F4.4 → F4.5 TAA (H) | D: oráculo concluído; **IES**; **EXR f32**; H: fiscal do oráculo | metas de rays/s registradas |
| **6** | E8 | F5.1 (H) → **F5.2, F5.3, F5.4 (S\*)** → F5.5, F5.6 (H) → F5.7 (C) | M: UI de repouso, métricas, recalibrar `BENCHMARK` | **checkpoint 2 (interior)** |
| **7** | E9 | F6.1, F6.2, F6.4 (H) → **ReSTIR e vidro (S\*)** → F6.7, F6.8 (H) | D/M: Luminária no app (se `D-REV-9`); contrato `lights` + paridade | interior diurno e noturno aprovados |
| **8** | E10 | nuvens e névoa (H) → DOF, motion blur, bloom, sharpen (H) | M: painel; D: aberração e vinheta | atmosfera ≤ 6 ms e pós aprovados |
| **9** | E11 | acumulação HQ e determinismo (H + C) → modo de repouso (C) | D: EXR/PNG+ICC integrados; M: galeria e relatório | **checkpoint 3 (vs Enscape) = V1** |

## 4. Detalhe por onda

### Onda 0 — Preparação e fechamento da F1 (tamanho S)

> **Andamento (2026-11-21):** criados `~/hestia-tools/REGRAS-RENDER.md`, `portao-render.sh`, `go-ficha-render.sh`,
> `go-fila-render.sh`, `opencode-executor-render.json` e `fichas/render/`; vigia de memória ligado; processos alheios
> encerrados; suíte completa verde; teste manual executado (3 defeitos). **Falta:** F1.20, piloto de modelos e
> worktrees por card. Os scripts `*-render.sh` são cópias dos originais (que ficam intactos) e mantêm a lista de
> modelos permitidos do `go-ficha.sh` (`deepseek-v4.1-flash`, `glm-5.3-flash`, `qwen3.8-flash`, `mimo-v2.6-flash`,
> `minimax-m3.1-flash`, `opencode/*-free`); onde `PLANO-EXECUCAO` cita `muse-spark` ou `opencode-go/*-free`, vale a lista
> do script.

- **F1.20 (novo, antes da onda 1):** corrigir **D1** (pasta padrão de captura no desktop e texto da UI), **D2** (erro de
  job não derruba a sessão; retomar ao reativar a aba) e **D3** (campo de pasta e erro persistente); repetir os passos
  9–11 do teste manual e fechar o `GATE-F1`. Dono: coordenador (TS da sessão) + M para testes.

- **C:** `REGRAS-RENDER.md` (Rust/WGSL: nada de commit, comandos pesados só por `pesado.sh`, relatório curto, valores de
  teste literais, `// spec:` em `params.rs`); `portao-render.sh` (`cargo fmt/clippy/test` por `pesado.sh`,
  `check-render-contracts --strict`, `check-render-boundaries`); worktrees por card
  (`~/hestia-wt/render-<card>`, branch `render/<onda>-<card>`); diretório de fichas; reconciliar a lista de modelos
  do `go-ficha.sh` com os docs (`muse-spark` e `opencode-go/*-free` são recusados pelo script atual).
- **Vigia de memória (§9):** conferir que `vigia-memoria.sh 500` está rodando antes de qualquer ficha e que não há
  servidor de dev, `vitest`, `cargo` nem sessão alheia consumindo RAM.
- **Piloto:** a mesma ficha pequena (`QualityPlan`) em 2–3 modelos flash e em 1 Haiku; medir taxa de aprovação no
  portão. O resultado ajusta as atribuições D/M/H das ondas seguintes.
- **Dono:** teste manual desktop de 13 passos (ou autoriza subir o app); decide `D-REV-7`, `D-REV-8`, `D-REV-9`.
- **F:** auditoria de links/citações dos docs.
- **Fecha:** `GATE-F1.md` preenchido; infra e piloto prontos.

### Onda 1 — Base do F2 (M)

- **A:** F2.0 (C) amplia `render-frame-graph.json`, checks e docs no mesmo commit → **F2.1 GBuffer v2 (S\*)**, com H
  como fiscal e imagem de cada alvo.
- **B:** D — decode PNG/JPEG, mips lineares, LRU de textura; `QualityPlan` (puro, testável sem GPU). M — ferramenta
  `compare-render` (SSIM, ΔE2000, histograma, relatório do `BENCHMARK §4.4`).
- **B (Luminária, antecipada):** C projeta o elemento **Luminária** como **família igual às demais** (ver §10); D/M
  implementam em fichas pequenas com o checklist de elemento novo (`docs/disciplinas/06-checklist-novo-elemento.md`).
- **Saída:** GBuffer v2 estável, frame graph novo (passes no-op declarados), ferramentas de teste.

### Onda 2 — Materiais, PBR e sombras (L)

- **A:** F2.2 materiais por grupo, `MaterialGpu`, texturas (H) → F2.3 PBR (H) → F2.4 CSM + PCSS (H); C revisa com imagens.
- **B:** M — painel e presets (7 idiomas); D — terreno e **oráculo path tracer CPU** (início); M — cenas de interior de
  referência (sala com janela e mancha de sol, corredor, cozinha).
- **Saída:** imagem PBR com sombra projetada na casa de teste.

### Onda 3 — Fechamento do F2 (M)

- **A:** F2.5 GTAO (H) → F2.6 histograma de auto-exposição + ACES Hill (H).
- **B:** D — testes numéricos T1–T8 e **BVH em CPU** (spec do C); M — navegação estável, medição e goldens.
- **Saída / gate:** p95 ≤ 16,7 ms, SSIM ≥ 0,98, 3/3 hash, flags honestas → **checkpoint visual 1** (você aprova
  `casa-2-quartos` e um projeto real, exterior com sol).

### Onda 4 — Céu físico (M)

- **A:** LUTs de transmitância/irradiância/espalhamento e shaders do céu (H; **S\*** se falhar duas vezes) → IBL
  pré-filtrada, `sunOcclusion`.
- **B:** D — HDRI e relink; M — painel de atmosfera e goldens por hora.
- **Saída:** céu e luz natural aprovados em exterior; atmosfera ≤ 3/5/6/6 ms por preset.

### Onda 5 — BVH, sombra RT e TAA (XL)

- **A:** **F4.1 spike de rays/s (S\*)** define as metas de GI → **F4.2 traversal WGSL (S\*)** → F4.3 sombra RT do sol (H)
  → F4.4 denoise de sombra (H) → F4.5 velocidade, jitter e TAA (H).
- **B:** D conclui o oráculo; **IES LM-63** (D); **EXR f32** (D); H como fiscal do oráculo; luminária (se liberada).
- **Saída:** sombra RT com penumbra física estável em movimento; rays/s da RX 580 em `BENCHMARK §5.5`.
- **Ponto de decisão:** se o spike mostrar throughput insuficiente, o C replaneja o orçamento de GI antes da onda 6.

### Onda 6 — GI híbrido e reflexos (XL; maior risco do projeto)

- **A:** F5.1 traço em tela (H; S\* se falhar) → **F5.2 BVH no miss e fila de raios (S\*)** → **F5.3 cache de radiância
  (S\*)** → **F5.4 denoise temporal/espacial (S\*)** → F5.5 BRDF × AO reaplicados (H) → F5.6 reflexos (H) →
  F5.7 qualidade por preset (C).
- **B:** M — chip e HUD do modo de repouso (F5.8), métricas; recalibração do `BENCHMARK §5.1/§5.4`.
- **Saída / gate:** **checkpoint visual 2 (interior)** contra o oráculo e, se existirem, stills do Enscape (`D-REV-8`).

### Onda 7 — Luzes, vidro e materiais de interior (L)

- **A:** F6.1 pontual e spot com sombra RT (H), F6.2 luz de área (H), F6.4 emissivo (H) → **ReSTIR (S\*)** →
  **vidro e passe alfa (S\*)** → F6.7 clearcoat, subsurface, alpha blend (H) → F6.8 reflexos RT (H); avaliação do IES
  no shader (H).
- **B:** D/M — elemento Luminária no app (modelo, migração, UI, i18n, checklist de elemento novo), **se** `D-REV-9`;
  C + M — contrato `lights` (minor `render-scene/1.3`), unidades `cd` e `cd/m²`, paridade TS×Rust.
- **Saída:** interior diurno (janela e vidro) e noturno (luzes) aprovados.

### Onda 8 — Atmosfera completa e pós (L)

- **A:** nuvens e sombra de nuvem (H; S\* se falhar) → névoa (H) → DOF, motion blur, bloom, sharpen (H, a partir dos
  esboços WGSL do `SPEC-POST §9`).
- **B:** M — painel; D — aberração e vinheta no tonemap.
- **Saída:** atmosfera ≤ 6 ms em `high`; pós aprovados. *(Candidata à pista C opcional, ver §1.5.)*

### Onda 9 — Captura, repouso, galeria e V1 (M)

- **A:** acumulação determinística com jitter e `seed` fixos, iterações de GI e passes de denoise de captura,
  exposição congelada, até 256 amostras (H + C) → modo de repouso (C).
- **B:** D — EXR f32 e PNG+ICC no job; M — galeria (miniaturas, metadados, abrir, excluir, exportar) e relatório lado
  a lado.
- **Saída / gate (V1):** 3/3 hash; EXR com pico > 1,0 e sem `inf/NaN`; 4K dentro do orçamento recalibrado;
  **checkpoint visual 3** — você compara com o Enscape (`D-REV-8`).

## 5. Rotina de cada ficha

1. **C** escreve a ficha: escopo, arquivos, **valores de teste literais**, orçamento e o PNG que ela deve produzir.
2. Executor roda num worktree próprio (`go-ficha.sh` para flash; agente da sessão para H e S\*), com cadeia de modelos.
3. Portão automático do render; falha → reenvio com o final do log (flash) ou escalada na escada de §2.
4. **C** lê o diff, olha o PNG e roda os gates; o `go-fila` commita só com portão verde e sem dado sensível.
5. Fiscal de outra família lê os cards de núcleo (S\* revisado por H + C; H revisado por C com imagem).
6. Ao fechar a onda: parecer curto no chat, atualização do `ROADMAP-V1.md`, e checkpoint quando houver.

## 6. Pontos que dependem do dono

| Quando | O quê |
|---|---|
| Onda 0 | teste manual F1; `D-REV-7` (revisão em lote), `D-REV-8` (stills do Enscape), `D-REV-9` (Luminária) |
| Antes de cada ficha **S\*** | OK explícito (8 fichas: F2.1, F4.1, F4.2, F5.2, F5.3, F5.4, ReSTIR, vidro) |
| Ondas 3, 6, 9 | checkpoints visuais 1, 2 e 3 |
| Onda 4 | aprovação do céu |
| Onda 5 | só se o spike pedir replanejar o orçamento de GI |
| Qualquer onda | OK para a pista C opcional (§1.5) |

## 7. Riscos e contingências

| Risco | Contingência |
|---|---|
| Flash falha seguidamente em Rust/WGSL | piloto da onda 0; escada para H e S\*; C escreve se S\* falhar |
| Onda 6 estoura (GI) | camadas: difusa antes de especular, luzes só na onda 7; orçamento medido no spike |
| Revisão do C vira gargalo | `D-REV-7` (revisão em lote) e fiscais H; fichas pequenas e com teste literal |
| Dois builds de `wgpu` esgotam a RAM | pista B sem GPU; guarda `pesado.sh`; benchmark e suíte sozinhos |
| GPU única (RX 580) disputada | benchmark nunca roda junto de outra ficha com GPU |
| Reprovação em checkpoint | retrabalho contido na onda; pista B preserva o que não depende do visual |
| Luminária atrasa | onda 7 usa luzes sintéticas; a Luminária entra quando o dono liberar |

## 8. Contagem de fichas por modelo (estimativa)

S\*: 8 · H: ~22 · D: ~13 · M: ~11 · C: especificação, revisão, gates e integração de todas · F: auditorias. Os números
mudam com o piloto da onda 0.

## 9. Vigia de memória (obrigatório em todas as ondas)

**Regra:** a máquina tem 7,7 GB de RAM e 4 GB de swap, e já travou por falta de memória. **O mínimo livre é 500 MB**:
abaixo disso, algo é encerrado antes de o sistema entrar em thrashing. Nada neste plano pode depender de "dar sorte".

**Medição de 2026-11-21 (21:3x), com só esta sessão trabalhando:** ~3,4 GB usados pela base fixa (IDE, assistente,
navegador do dono), **~4,3 GB disponíveis**, swap ~1,9 GB. Esse piso de ~3,4 GB é o que sobra para as ondas: por isso
cada subagente e cada comando pesado contam no orçamento.

### Três camadas

| Camada | O que faz | Onde |
|---|---|---|
| **1. Guarda por comando** (`pesado.sh`) | fila global (**um** comando pesado por vez); só inicia com **≥ 2500 MB disponíveis**; roda em cgroup (`MemoryMax=5G`, swap ≤ 1 G); **mata o comando** se a memória cair abaixo de **500 MB** ou o swap crescer mais de 1500 MB (3 leituras). Códigos de saída: 97 (sem memória para iniciar), 98 (fila cheia), 99 (abortado pelo vigia) | `~/hestia-tools/pesado.sh`, `pvitest.sh` |
| **2. Vigia global** (`vigia-memoria.sh 500`) | se `MemAvailable < 500 MB`, encerra o **maior** processo pesado do trabalho do Hestia (`vitest`, `tsc`, `vite`, `eslint`, `cargo`/`rustc`, `wasm-*`, Chrome headless, `node` de worktrees); **nunca** toca em IDE, `agy`, `opencode` nem `claude`. Cobre o que escapar da camada 1 | `~/hestia-tools/vigia-memoria.sh`; PID em `vigia-memoria.pid`; log em `vigia-memoria.log` |
| **3. Orçamento do plano** | regras de agendamento abaixo | este documento |

### Regras de agendamento (camada 3)

1. **O vigia fica ligado do início ao fim.** A onda 0 confere (`pgrep -f "vigia-memoria.sh 500"`) e religa se preciso
   (`setsid -f nohup bash ~/hestia-tools/vigia-memoria.sh 500`). **Cada onda começa com essa conferência.**
2. **Não lançar nova ficha com `MemAvailable < 2500 MB`.** Espera, ou pausa a pista B (a pista A tem prioridade).
3. **Cada subagente conta RAM própria** (um agente Claude ou `opencode run` usa ~150–400 MB, fora os builds). Limite:
   **2 subagentes pesados**; modelos *free* de leitura só se sobrar folga.
4. **Benchmark e suíte completa rodam sozinhos**, sem outra ficha e sem o app Tauri aberto.
5. **Sem servidores vivos** (`vite`, sidecar, `tauri dev`) fora do teste manual; quem sobe encerra por PID ao terminar.
   Nunca `pkill -f` nem `killall`.
6. **Sessões e serviços alheios ficam fechados** durante as ondas (outras abas do assistente na IDE, serviço
   `opencode-cli serve`, aplicativos que não sejam necessários). O serviço do `opencode` foi encerrado em 2026-11-21;
   se `opencode run` falhar por serviço ausente, relançar `~/.config/ai.opencode.desktop/cli/2.3.0-x64/opencode-cli
   serve --service` e registrar.
7. **Quando o vigia mata uma ficha** (código 99 ou entrada no `vigia-memoria.log`): a ficha conta como falha de
   portão por falta de memória, não por defeito do modelo. Espera ≥ 1 min e repete. **Duas mortes seguidas** reduzem o
   plano a **uma pista** até a causa ser achada, com registro em `ROADMAP-V1.md`.
8. **Telemetria no parecer:** ao fechar cada onda, o coordenador lê `pesado.log` e `vigia-memoria.log` e inclui no
   parecer o nº de mortes, o menor valor de memória livre e o pico de swap.

### Limites do vigia

- Ele só encerra **trabalho do Hestia**. Se a pressão vier de aplicativos (IDE, navegador, assistente aberto em
  paralelo), ele não ajuda: nesse caso o coordenador pede ao dono para fechá-los.
- O swap já ocupado antes da onda não conta como crescimento; mas swap alto com pouca memória livre degrada a
  máquina mesmo acima de 500 MB. O gatilho de **2500 MB para iniciar** existe por isso.

## 10. Luminária antecipada (`D-REV-9`, delegada ao coordenador)

> **Desenho fechado em 2026-11-21: ver `LUMINARIA.md`** (menu **Sistemas ▸ Elétrico ▸ Luminária**, `Component` com bloco `luz` na família, lm na interface e cd/cd·m⁻² no contrato, fatias L1–L6). O texto abaixo é o plano original.

**Objetivo:** ter **luz interna** nos projetos de teste desde as ondas 1–3, para exercitar o render de interior sem
esperar a onda 7. O dono pediu: elemento como **família igual às outras famílias**, no **melhor menu do Hestia**, com
**todas as configurações de luz do Enscape**.

**Escopo de configurações (fonte: `SPEC-ILUMINACAO-ARTIFICIAL`, `CONTRATO-CENA §3.6`):** tipos pontual, spot e
hemisférica, mais as formas de área (retângulo, linha, disco, esfera); cor; intensidade com unidade (`cd` para pontuais,
`cd/m²` para área, `lm` só na importação — `F26-L2`); raio de influência; cones interno e externo do spot; tamanho da luz
de área; perfil **IES** (LM-63); projeta sombra; emissivo de material como luz (onda 7). Nada disso liga renderer
antes de existir no contrato (`FEATURES-PENDENTES §4`).

**Passos do coordenador (antes de qualquer ficha):**
1. Inspecionar como as famílias existentes são definidas e inseridas (faixa **Arquitetura ▸ Construir ▸ Componente /
   Biblioteca**, o catálogo de famílias, `docs/disciplinas/06-checklist-novo-elemento.md`) e propor **onde** a Luminária
   entra (candidato inicial: a faixa Arquitetura, junto a Componente, com categoria própria "Iluminação").
2. Escrever a ficha de modelo (tipos, migração, disciplina em `DISCIPLINE_OF_KIND`/`CATEGORY_REGISTRY`, arquivo antigo
   abre) e a ficha de UI (menu, painel de propriedades, 7 idiomas).
3. Decidir o contrato `lights` (minor `render-scene/1.3`) e o export de cena; projetos de teste de interior com luzes.

**Dono da decisão do menu:** o coordenador propõe com capturas de tela; o dono aprova antes da implementação de UI.

