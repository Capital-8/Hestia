# Regras comuns de todas as frentes da 0.2.7

Leia este arquivo e depois o arquivo da sua frente (mesma pasta). Estado em 2026-11-19. A 0.2.6 está sendo liberada em outra sessão: NÃO a altere.

## Papéis e modelos (obrigatório)
- **Você (a sessão) é o orquestrador.** Todo o trabalho de leitura, código, teste e documentação é feito por SUBAGENTES. Você escreve as fichas, revisa cada resultado (diff e testes) e integra.
- **Haiku, esforço alto, é o padrão.** Use sempre que a tarefa for mecânica ou bem delimitada: inventário, busca, portar arquivos, textos e traduções, testes com casos já definidos, fixtures, medições, documentos, rodar verificações e relatar.
- **Sonnet, esforço médio, só quando indispensável:** decisão de geometria, mudança de arquitetura em vários arquivos, diagnóstico de causa raiz que o Haiku não achou, ou integração com conflito difícil. Regra de escalada: Haiku falhou duas vezes na mesma ficha → Sonnet.
- **Nunca** Fable nem Opus, em nenhuma tarefa. No máximo 2 subagentes ao mesmo tempo.
- Cada ficha traz: objetivo, arquivos, contratos exatos (nomes e chaves), proibições, testes com valores LITERAIS calculados à mão (nunca pelo código testado) e formato do relatório (até 200 palavras). Se a ficha for ambígua, o Haiku PARA e relata.

## Máquina e comandos
- 7,7 GB de RAM, já travou. Em CADA comando Bash: `. ~/hestia-tools/env.sh && ...`.
- Comando pesado (npm ci, tsc, eslint, vitest, build, cargo, Chrome) SÓ por `~/hestia-tools/pesado.sh <cmd>`; vitest SÓ por `~/hestia-tools/pvitest.sh <arquivos>`; nunca a suíte completa; nunca `pkill`. Se a guarda devolver 97 (sem memória), espere 1 minuto e repita; nunca contorne.
- O disco do repositório é NTFS: `npm` NÃO roda nele. Trabalhe só em worktrees em `~/hestia-wt/` (ext4): `git worktree add -b <sub-branch> ~/hestia-wt/<nome> integracao/0.2.7` e `npm ci --ignore-scripts --no-audit --no-fund` (por pesado.sh).
- No máximo 1 servidor de desenvolvimento por frente, em porta própria (renderizador 4810; móveis 4820; esquadrias 4830; colaboração 4840), com `setsid nohup`, encerrado por PID. A 4200 é do dono.

## Branches
- Tudo desta versão vai para `integracao/0.2.7`. Trabalhe numa sub-branch por frente e mescle em `integracao/0.2.7` a cada marco, SEM rebase e SEM force, usando um worktree temporário dela (uma branch não pode estar em dois worktrees). Antes de mesclar: `git log --oneline integracao/0.2.7 -10` (outras frentes também commitam).
- Mensagem de commit termina com a linha `Co-Authored-By: Claude <modelo> <noreply@anthropic.com>`.
- **Sem push, sem PR, sem tag e sem tocar a `main` sem ordem explícita do dono.**

## Limites que exigem pergunta ao dono
Mudar o esquema do arquivo (hoje 30); apagar ou reescrever histórico; regenerar o `.wasm` mais de uma vez por marco (o repositório versiona o `.wasm`: depois de mudar Rust, `npm run build:wasm` uma vez; em conflito de `geom_wasm.*` ou `esquema.gerado.ts`, REGENERE, não resolva à mão); instalar o Chromium do Playwright.

## Qualidade e privacidade
- O repositório é PÚBLICO: nenhum projeto real do dono, coordenada, nome de cliente ou caminho pessoal entra em código, teste, doc ou commit. Fixtures sempre fictícios.
- Portões antes de mesclar: `npm run typecheck`; eslint nos arquivos mudados (máx. 420 linhas por arquivo: se o arquivo já passa disso, não aumente, crie arquivo novo); `node scripts/check-boundaries.mjs`, `check-units.mjs`, `check-parity.mjs`, `check-props-density.mjs`; `npm run check:ribbon-i18n`. Textos novos nos 7 idiomas (pt, en, es, de, fr, it, pl), com aspas simples escapadas em francês e italiano; sem unidades fixas em texto de tela.
- Testes de kernel: `npx vitest run --config vitest.wasm.config.ts --maxWorkers=2 <arquivo>` por pesado.sh, um arquivo por vez.
- As notas de release e PR NUNCA citam a "massa".
- Ao terminar um marco: um arquivo `docs/retomada-<frente>-0.2.7.md` com o que foi feito, o que ficou, o que o dono deve conferir na tela e como retomar.
