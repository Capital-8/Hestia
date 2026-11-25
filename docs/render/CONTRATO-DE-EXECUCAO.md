# Contrato de execução do renderizador (fluxo, ondas e modelos)

**Data:** 2026-11-23 · **Aprovado pelo dono:** "ok gostei" (2026-11-23) · **Coordenação:** Sonnet 5.5 (revisa cada diff, mescla e roda as janelas de GPU).
**Objetivo:** chegar o mais perto possível do nível Enscape (V1 de `ROADMAP-V1.md`) e **superar o ConstructCraft e o CreaBIM** em qualidade de render e usabilidade do modo Render. Os dois (GPL-3.0) são usados **só como régua de imagem**, nunca copiar código (`scripts/render-benchmark/README.md`).
Este contrato **complementa** `PLANO-ONDAS.md` e `ROADMAP-V1.md` (etapas E5–E12) e vale a partir de hoje.

## 1. Quem faz o quê
| Papel | Quem | Escopo |
|---|---|---|
| Implementação padrão | **opencode go**: `deepseek-v4.1-flash`, reserva `qwen3.8-flash` (nomes completos `opencode-go/...`) | TypeScript, Rust com referência em CPU, WGSL, UI, docs |
| Núcleos difíceis (pequena proporção) | **Haiku 5.5** (Claude) | contrato 1.3, GI (F5.1–F5.3), vidro/alfa, núcleo do E9b; auditoria de shaders |
| Coordenação | Sonnet 5.5 | revisão linha a linha, merges `--no-ff`, janelas de GPU, checkpoints |
| Aprovação | **dono** | fichas S\*, checkpoints visuais, publicação |
Fable, Opus e `deepseek-v4-pro`: nunca.

## 2. Regras fixas
1. **GPU só nas janelas de validação**, um teste por vez, pelo `pesado.sh`, app fechado. Fora disso, só CPU: o desenvolvimento valida shaders por naga e a lógica por **referência em CPU** (em produção tudo roda na GPU).
2. Testes de GPU **entram em pânico sem adaptador**: frentes Rust do deepseek usam o **portão só de CPU**; nunca `cargo test --workspace`.
3. Comandos pesados só pelo `pesado.sh`; **no máximo 5–6 frentes simultâneas** (fila única e 7,6 GB de RAM).
4. **Arquivos quentes** (`frame_graph.rs`, `pipeline.rs`, `screen.wgsl`, `gbuffer.wgsl`): cada frente cria módulos/shaders novos; a ligação no grafo é feita pelo coordenador, uma por vez.
5. Cada worktree com `node_modules` próprio; HD só leitura; nada de `git push` sem decisão do dono; scripts de governança nunca são editados para passar.
6. Toda frente entrega: testes com valores literais, portão verde, resumo curto; o coordenador revisa o diff antes de mesclar e roda a suíte completa com `--maxWorkers=3`.
7. Imagens: dupla deepseek+qwen (`revisar-imagem.sh`); o que for duvidoso o coordenador confere; aceite final é do dono.

## 3. Fluxo (ordem)
### Passo 0 (curto)
| Frente | Quem |
|---|---|
| Contrato `render-scene/1.3`: luzes, slots metal/AO/emissivo, `alphaMode` (uma só frente dona) | Haiku (CPU) |
| Portão de Rust só de CPU | coordenador |
| Atualizar `ROADMAP-V1` e `ESTADO-ATUAL` | deepseek |
### Onda 1 (em paralelo; não depende do contrato)
- **App (TS, deepseek):** L4 menu Sistemas ▸ Elétrico ▸ Luminária + Biblioteca + painel Fotometria (7 idiomas); L5 "Fonte de luz" no editor de famílias; L6 IFC `IfcLightFixture`/DXF; **painel de sol e localização** (hora, data, fuso, latitude/longitude, norte verdadeiro, estudo solar) e **campo de local no projeto**; controles novos no painel Render (GI, bloom, DOF, grade); galeria completa; abertura instantânea.
- **Render Rust com referência em CPU (deepseek):** F4.4 denoise de sombra; denoiser do GI; parser IES LM-63; escritor EXR f32; **céu em GPU (E6b)**; módulos de pós (bloom, DOF, motion blur, nitidez/vinheta, grade).
- **Caminho crítico (Haiku):** traço em tela do GI (**F5.1**).
### Onda 2 (depende do contrato 1.3)
L2b exportar luzes (deepseek) · luzes pontual/spot com sombra RT (deepseek, auditoria Haiku) · slots avançados (deepseek) · **vidro e passe alfa (S\*, Haiku)** · **GI com BVH, F5.2 (S\*, Haiku)** · IBL e oclusão do sol (deepseek) · ligação dos pós no grafo (coordenador).
### Onda 3
**Cache de radiância F5.3 (S\*, Haiku)** · denoiser ligado ao GI **F5.4 (S\*, deepseek + auditoria Haiku)** · reflexos · luz de área · **ReSTIR (S\*)** · nuvens, sombra de nuvem e névoa · clearcoat/subsurface (deepseek, auditoria Haiku).
### Onda 4
Still HQ (acumulação determinística, modo de repouso, EXR) com deepseek · **E9b path tracer em GPU** (núcleo Haiku).

## 4. Janelas de GPU e checkpoints do dono
Uma janela ao fim de cada onda (coordenador roda os testes um por vez). Aprovações do dono: **céu e luz natural** e **checkpoint 2 (interior)** depois da Onda 3; **checkpoint 3 (vs Enscape)** no fim; A/B cego contra o ConstructCraft pela bancada `scripts/render-benchmark`.

## 5. Aprovações exigidas antes de começar (S\*)
Vidro e passe alfa · F5.2 · F5.3 · F5.4 · ReSTIR. **Estado: pendentes** (o dono libera uma a uma).

## 6. Em aberto (decisão do dono)
Publicação/merge na branch principal · entourage (vegetação, pessoas) em V1 ou v2 · stills de referência do Enscape · coordenadas do `IfcSite` como fonte do local (ideia).

## 7. Registro
2026-11-23: contrato criado a partir do plano aprovado em conversa; estado de partida: texturas e cores completas no render (validado em GPU), abertura corrigida (cena enviada sem textura provisória, ~0,9 s).
2026-11-24: Onda 1 concluída e mesclada na integração (céu GPU, denoiser GI, F4.4, IES+EXR, L4/L5/L6, sol, galeria, abertura) e, da Onda 2, L2b e luzes pontual/spot (módulo ainda não ligado ao grafo). Portão de CPU aprovado. Dono pediu parar por hoje; retomar por `RETOMADA-2026-11-22-noite.md`.
2026-11-24 (23:55): parada do dia. Dia/noite confirmado pelo dono. Nuvens e GI desligados em produção até corrigidos; quatro frentes salvas como `wip` (ver a retomada). Critério novo: nada é entregue para teste sem imagem conferida na GPU e tempo por quadro medido.
