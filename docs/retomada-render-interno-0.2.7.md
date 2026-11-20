# Retomada do renderizador interno (0.2.7)

Autor: executor "renderizador interno". Branch de trabalho `render/interno-0.2.7`, mescla em `integracao/0.2.7`.

## Inventário

### Resultado em uma frase

Dos quatro trabalhos GPU parados em 2026-10-26 (A1b, R2, R3, R5), **três (R2, R3, R5) já estão na `integracao/0.2.7` por outro caminho** (o "port GPU" de 2026-10-28, `perf/gpu-port`); só o **A1b** continua fora, e ele fica fora por decisão registrada abaixo.

### Onde estão os quatro

Os checkpoints originais não estão em branches, e sim em **tags** `arquivo/gpu-*` (branches foram apagadas; os worktrees do OpenCode, citados em `HANDOFF-GPU-2026-10-26.md`, não existem nesta máquina).

| Item | Tag (commit) | Base | O que faz | Estado |
|---|---|---|---|---|
| A1b | `arquivo/gpu-a1b-opening` (`418cb93b`, 1 commit WIP) | `09c16b61` (anterior a ~10 mil commits de esquadrias, terreno, massa, famílias) | Abertura de projeto grande: lê o cache de geometria de todos os níveis numa transação do IndexedDB (`obterVarios`), semeia a resolução assíncrona em lote, adia avisos. Mexe em `apps/web/src/editor/{avisosProjeto,controller,geometriaAbertura,geometryCache,resolucaoAssincrona}.ts` + testes | **WIP não validado.** O handoff diz que a meta (20 pavimentos em até 300 ms) não fechou e que "o cache só grava quando todos os níveis ficam prontos; A1b está corrigindo". Teste de cherry-pick sobre `integracao/0.2.7`: **5 arquivos em conflito** (controller.ts 3 trechos, geometriaAbertura.ts 3, avisosProjeto.ts 1 + 2 testes), todos em código do núcleo do editor que outros agentes mexem |
| R2 (culling, faixas, LOD, sombras, precisão) | `arquivo/gpu-r2-visibility` (`bbd6d548`, 2 commits WIP) | idem | `faixas3d`, `precisao3d`, `sombras3d` com orçamento | **Superado**: o port `8f61f945` (W1/R2/P1/M1) trouxe `faixas3d.ts`, `faixasCena3d`, `precisao3d.ts`, `sombras3d.ts` com testes. Todos os arquivos novos do WIP existem na integração |
| R3 (ID buffer, picking, realce GPU) | `arquivo/gpu-r3-picking` (`3c02b689`, 4 commits WIP) | idem | `pickIdBuffer3d`, `indiceDeElementos3d`, realce por máscara | **Superado**: o port `a3b4052b` (R3/R4/R5) e o `55482126` (realce por GPU, máscara em textura) já estão na integração; os arquivos do WIP existem. O único arquivo ausente é o relatório `docs/desempenho/r3-picking-realce-gpu-2026-10-26.md` (só documentação) |
| R5 (planta pela GPU) | `arquivo/gpu-r5-plan` (`fb951528`, 2 commits WIP) | idem | `gpuPlan`, lotes, hachura procedural, realce de linha de detalhe | **Superado** pelo port `a3b4052b` (`gpuPlan.ts`, `lotesGpu.ts`, `planOverlay.ts`, `planFrame.ts`...). `PlanLabels.test.ts` presente |

O relatório do port é `docs/desempenho/gpu-port-hestia-2026-10-28.md`: suíte completa verde (496 arquivos / 5.651 testes), `visual-regression` CPU 36/36 com 0,000 %, GPU 6/6, `verificacao-visual --strict` 45 PASS / 0 FAIL, soak 60x128 sem erros. Pendente do port: inserção de porta/janela (A1c, 135-157 ms), soak de 10 min/1 h, UI de corte (crop/section box).

Dependência de Rust/wasm: **nenhum dos quatro depende de Rust ou do `.wasm`**. São todos TypeScript/WebGL2. Por isso não foi preciso regenerar `kernel.wasm` nem `esquema.gerado.ts` (o esquema do arquivo continua em 30).

### Ordem proposta e decisão

Ordem de menor risco: R5 e R3 e R2 (já feitos pelo port, nada a integrar) e, por último, A1b. Decisão: **integrar R2, R3 e R5 de novo seria duplicar código e criar conflito sem ganho** (as implementações do port são diferentes das do WIP e já passam nos ouros visuais). **A1b fica de fora**: WIP inacabado, meta não atingida, conflito em cinco arquivos do núcleo do editor (`controller.ts` é tocado por todos os outros agentes), e a abertura rápida já tem o ganho do cache de geometria existente. Fica registrado para uma ficha própria: refazer o A1b sobre o `CacheGeometria` atual a partir da tag `arquivo/gpu-a1b-opening` (ideia central: `obterVarios` em uma transação e `semearVarios`), medindo com `scripts/perf-baselines/browser-20-pav-*`.

### hestia-renderer (Rust, processo separado)

Antes: esqueleto com servidor WebSocket em loopback, `Host`/`Origin`, pareamento por token (HMAC-SHA256), espelho da cena, comandos por stdin, 8 testes. Não desenhava.

Estado verificado: `cargo test` compila e passa nesta máquina (toolchain 1.97.1, sem problemas de link).

## O que foi feito no hestia-renderer (fase 1)

1. **Pipeline gráfico mínimo na CPU** (`crates/hestia-renderer/src/render.rs`): rasterização com buffer de identificadores e profundidade, recorte no plano próximo, câmera perspectiva/ortográfica a partir de `camera.update`, luz do sol (azimute/elevação), sombra projetada por mapa de profundidade (2048², PCF 3x3), luz ambiente de céu/chão, brilho (Blinn) por `gloss`, translúcidos misturados, substituições de material do Hestia (`overrides`), supersampling 2x, tonemap ACES e sRGB, PNG sem dependências. Sem câmera, enquadra a caixa da cena.
2. **Canal de imagem** (`http.rs`): o protocolo proíbe imagem na sincronização, então o quadro sai por `GET /render.png?width&height&az&el&exposure&shadows` na **mesma porta** (o aceite separa HTTP de WebSocket olhando o cabeçalho `Upgrade`). Mesma política de `Host`/`Origin`, CORS só para a origem permitida e **prova de posse do token** no cabeçalho `X-Hestia-Proof: <ms>.<hex>` (HMAC-SHA256 de `hestia-render|<ms>`, janela de 60 s; o token não trafega). `GET /health` sem prova. Erros: 401 prova ruim, 409 sem projeto no espelho, 504 tempo.
3. **stdin**: `{"cmd":"render","width":..,"height":..,"out":"quadro.png"}` grava o PNG e emite o evento `rendered`.
4. **App**: preferência **"Renderizador externo (experimental)"**, desligada por padrão (`localStorage` `hestia.exp.renderExterno`), no diálogo Experimentais. Ligada, o cartão do renderizador em Ferramentas externas (conectado) mostra tamanho, azimute e elevação do sol e o botão **Gerar quadro**, que exibe a imagem. Textos nos 7 idiomas (shard `render-externo.ts`), sem unidades fixas na tela (o tempo usa o mesmo comentário `units-ok` do diálogo Experimentais).
5. **Não há** botão para iniciar/parar o processo pelo app: o desenho das Ferramentas externas diz que o Hestia **nunca inicia programas** (`docs/plugins/04-runtime-web.md`), e a versão web não pode. Iniciar o processo seria decisão de produto/segurança (comando Tauri com lista de binários permitidos); fica como pendência. O pareamento por token já funciona e foi reaproveitado.

### Como testar na mão

```
cd crates/hestia-renderer
cargo run --release -- --port 47800 --allow-origin http://localhost:4810
# na primeira execução ele mostra o token; no Hestia: Suplementos > Ferramentas externas > Habilitar,
# colar o token, Salvar token, Conectar; Experimentais > ligar "Renderizador externo (experimental)";
# o cartão passa a mostrar "Gerar quadro".
```

## Plano em fases (o que falta)

| Fase | Entrega | Observação |
|---|---|---|
| 1 (feita) | Sol, sombra, ambiente, tonemap, PNG na CPU | sem texturas |
| 2 | Texturas (`SceneTexture.uri`), normal e rugosidade; luz do sol real a partir da localização do projeto; vários threads na CPU | o contrato já tem `textureMapping` |
| 3 | Janela própria do renderizador (modo `plugin-drives`) com atualização progressiva | usa `camera.set` já existente |
| 4 | Aceleração por GPU (wgpu) e BVH; path tracing progressivo com denoise | o desenho CPU vira modo de prévia |
| 5 | Iniciar/parar o processo pelo app Tauri (lista de binários permitidos) e empacotar o binário | decisão de produto/segurança |

## Estado em 2026-11-19, fim do dia

- **Mesclado em `integracao/0.2.7`:** fase 1 do `hestia-renderer` (sol, sombra, ambiente, tonemap, PNG pela CPU, rota `/render.png` com prova HMAC do token) e a preferência "Renderizador externo (experimental)", desligada por padrão. Merges `200ea8fd` e `e380dc9a`.
- **Portões (Haiku, 2026-11-19):** `cargo test` 15/15; typecheck, eslint, vitest de `apps/web/src/plugins` (141), os 4 `check-*` e `check:ribbon-i18n` passaram; teste de integração `rustRenderer.integ.ts` 20/20. Commit `71a78b6b`: correções triviais do clippy (sem mudança de comportamento).
- **Segurança (revisão de leitura):** escuta só em 127.0.0.1; Host/Origin validados em WS e HTTP; prova HMAC com janela de 60 s e comparação em tempo constante; `/render.png` limitado a 64..2560 x 64..1600. Ressalvas sem gravidade: a prova pode ser repetida dentro dos 60 s (sem nonce, só loopback) e a rota HTTP não limita tentativas.
- **Pendências técnicas:** `cargo clippy -D warnings` ainda acusa 7 erros que pedem refatoração (função com 8 argumentos em `render.rs:223`; seis `result_large_err` do `WsError` em `session.rs`/`main.rs`); `rustfmt` não está instalado no toolchain 1.97.1; `i18n.ts` (920 linhas) e `rustRenderer.integ.ts` (555) já passavam de 420 linhas antes do commit.
- **Inventário GPU:** R2, R3 e R5 já estão na integração pelo port de 2026-10-28; A1b fica fora (WIP inacabado, 5 arquivos em conflito).
- **Decisão do dono pendente:** iniciar/parar o processo pelo app (hoje o Hestia nunca inicia programas; exigiria comando Tauri com lista de binários permitidos).
- **Fase 2 (não iniciada, fora do pedido atual):** texturas (`SceneTexture.uri`), normal/rugosidade, sol pela localização do projeto, vários threads.

### Como testar na tela (roteiro)
1. Servidor do app: já há um `vite` na porta 4810 (`~/hestia-wt/i027-teste`, commit `200ea8fd`, com o renderizador). Abrir `http://127.0.0.1:4810/`.
2. Renderizador: `cd crates/hestia-renderer && cargo run --release -- --port 47800 --allow-origin http://127.0.0.1:4810` (mostra o token na primeira execução).
3. No app: Suplementos > Ferramentas externas > Habilitar, colar o token, Salvar token, Conectar. Em Experimentais, ligar "Renderizador externo (experimental)". O cartão passa a mostrar tamanho, azimute e elevação do sol e o botão "Gerar quadro".
4. Com um projeto aberto (qualquer um fictício), clicar em "Gerar quadro" e conferir a imagem com sol e sombra. Sem projeto no espelho, o servidor responde 409.
