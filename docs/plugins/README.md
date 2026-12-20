# Plugins e suplementos do Hestia

| Documento | Conteúdo |
|---|---|
| [01-api.md](01-api.md) | Pacote `@hestia/plugin-api`, manifesto, contrato de cena, portas |
| [02-protocolo.md](02-protocolo.md) | Quadros, versão, ack, heartbeat, cancelamento, reconexão, erros |
| [03-permissoes-e-fluxo.md](03-permissoes-e-fluxo.md) | Capacidades, estados na tela, fluxo de conexão |
| [04-runtime-web.md](04-runtime-web.md) | Limites do navegador, segurança, decisões e pendências |
| [05-plugin-de-teste.md](05-plugin-de-teste.md) | Como criar um plugin de teste e rodar os testes |
| [06-validacao-processo-rust.md](06-validacao-processo-rust.md) | Processo Rust separado: o que foi validado, comandos, limitações, próximo passo |
| [07-pareamento-por-token.md](07-pareamento-por-token.md) | Proposta (1.1) de token de pareamento; obrigatório antes de uso real (fase I, em andamento) |
| [08-suplementos-v2.md](08-suplementos-v2.md) | Suplementos 2.0: manifesto 2.0, permissões, contribuições, `.hestiapkg`, ciclo de vida. **EXISTE** nas fases B a H e J; a fase I segue PROPOSTA |
| [09-guia-do-autor.md](09-guia-do-autor.md) | Passo a passo para quem escreve suplementos: criar, testar, empacotar, instalar; runtimes, permissões, limites e segurança |
| [10-referencia-da-api.md](10-referencia-da-api.md) | Referência: `ctx`, handlers, comandos permitidos, campos de verificações e quantitativos, códigos de erro |
| [11-plataforma.md](11-plataforma.md) | **Ondas 1–4 implementadas:** API 3 da plataforma — cena no `script`, exportador com cena, `io.file`, dados por elemento, escrita ampliada, eventos/updaters, jobs, painel webview, `.wasm`, geometria/kernel 2D, overlay, testkit completo, arquivo único, análise estrutural |
| [12-wasm.md](12-wasm.md) | **Onda 2:** assets `.wasm` no pacote — formato/limites/hash, validação, empacotador, instalação e contrato `ctx.assets` |
| [13-guia-plataforma.md](13-guia-plataforma.md) | **Guia prático:** capabilities, manifesto, `ctx.scene/fs/events/jobs/assets/data.element`, painel webview, escrita ampliada, receitas prontas e fluxo de autoria com IA |
| [14-dados-estruturais.md](14-dados-estruturais.md) | **Onda 3:** propriedades mecânicas dos materiais, propriedades de seção e `collectStructuralModel` |
| [15-overlay.md](15-overlay.md) | **Onda 3:** sobreposição efêmera de resultado no viewport (`view.overlay` / `ctx.overlay`) |
| [16-analise-estrutural.md](16-analise-estrutural.md) | **Onda 4:** plugin-vitrine de análise estrutural (WASM Rust + jobs + overlay + relatório) |
| [17-arquivo-unico.md](17-arquivo-unico.md) | **Onda 4:** plugin de arquivo único (`.js`/`.mjs` com bloco `@hestia-plugin`) → `.hestiapkg` via `scripts/suplementos-unico.mts` |
| [19-estrutura-armaduras.md](19-estrutura-armaduras.md) | **Estrutural:** campos `estrutural`/`armadura`, sapata de contorno livre e armadura paramétrica (regras, barras, peso de aço) |
| [20-armaduras-ui.md](20-armaduras-ui.md) | **UI nativa:** seção “Armadura” no Editar tipo dos elementos estruturais |
| [21-visualizar-armaduras.md](21-visualizar-armaduras.md) | **Visualização nativa:** Mostrar/Ocultar e Isolar armaduras no 3D, cores por papel, HUD/legenda e resumo no painel |
| [18-autoria-com-ia.md](18-autoria-com-ia.md) | **Onda 4:** skill, system prompt, receitas e prompts para criar plugins com IA |
| [ingetrazo-formato.md](ingetrazo-formato.md) | Formato nativo `.igz` do IngeTrazo 0.6.6 — referência para o exportador `plugins-exemplo/exportar-ingetrazo/` |

Decisões: [0047](../decisoes/0047-plugins-de-integracao.md) (plugins de integração) e [0057](../decisoes/0057-suplementos-geral.md) (plataforma de suplementos, **Aceito e implementado** em 2026-11, exceto a fase I).

Para o autor: `sdk/` (tipos `hestia-plugin.d.ts`, `template/`, testkit, arquivo único em `sdk/arquivoUnico.ts`), `npm run suplementos:novo -- <id>`, `npm run suplementos:empacotar` e `npx vite-node scripts/suplementos-unico.mts -- <arquivo.js>` ([17-arquivo-unico.md](17-arquivo-unico.md)). Exemplos em `plugins-exemplo/`. Para o usuário: aba Suplementos › Gerenciar suplementos (atalho Alt+Shift+P).
