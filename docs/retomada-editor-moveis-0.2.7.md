# Retomada: editor de móveis (0.2.7)

Estado em 2026-11-19, fim do dia. Branch de trabalho `moveis/editor-027` (worktree `~/hestia-wt/moveis-027`), mescla em `integracao/0.2.7`. Escopo: só o editor de famílias (ver `docs/handoff-0.2.7/editor-moveis.md` e `docs/analise-editor-moveis-promob.md` §9).

## Feito e mesclado em `integracao/0.2.7` (merge `f4514bcb`)
- **A1** apagar direto com Ctrl+Z: peça (botão Excluir e tecla Delete), Meus modelos e catálogo apagam sem janela "Sim/Não"; faixa "Desfazer" de 5 s (8 s fora do histórico). Família em uso no projeto pede segundo clique no próprio botão. "Seleção excluída." do projeto cita o Ctrl+Z (7 idiomas).
- **A4** ids únicos: `criarFamiliaCaixaria({ id })` (padrão `fam_caixaria`); "Nova caixaria" gera `fam_caixaria_<n>` livre entre sessão, Meus modelos, projeto e família aberta; `carregarNoProjeto` recusa id ocupado por família diferente (botão "Substituir").
- **A2** `removerPecaCaixaria` (`caixariaRemocao.ts`): remove a decisão que gera a peça `cx_*`, para a porta não voltar; prateleira/divisória fundem os sub-vãos (o esquerdo/inferior sobrevive e herda o preenchimento do primeiro que tiver); lateral/base/topo recusam.
- **A3** gaveta/cabideiro/ripado/sapateira não atravessam a divisória: ao dividir, o preenchimento é copiado para cada filho; a compilação ignora esses preenchimentos em vão dividido; famílias antigas são normalizadas em `sincronizarCaixaria`.
- Conferido à mão: divisória em 391..409 mm, frente esquerda até 398,5 mm, direita a partir de 401,5 mm (esp 18, L 800). A frase "nenhuma `cx_gav_*` com largura > 391" do plano estava errada (a frente sobreposta tem 395,5 mm); os testes usam o valor real.

## Incompleto: fase B (commit `wip` 327d086f, NÃO mesclado)
Medidas finais. Código e testes escritos, o relato final do agente não chegou (parado a pedido do dono antes de terminar os portões).
- `packages/model/src/familia/medidasFinais.ts` (`definirMedidaFinal`, `faixaDaMedida`, `avisoFaixaMedida`, `usarPreviaComoPadrao`), `FamiliaMedidasFinais.tsx` (bloco no topo das propriedades), `FamiliaFlexao.tsx` ("Prévia (não salva)" + botão "Usar estas medidas como padrão"), `FamiliaFaixa.tsx` (nota e botão "Usar prévia como medida final" no carregar).
- Último sinal: testes passando. **Falta rodar:** `typecheck`, eslint nos arquivos mudados, `check-boundaries/units/parity/props-density`, `check:ribbon-i18n`; revisar o diff (contas dos literais do teste `medidasFinais.test.ts` item (i): comprimento de `cx_topo` a L=1200) e commitar de verdade.

## Pendente (ordem)
1. Terminar e revisar B (acima).
2. **C1** pés comuns configuráveis (4 nos cantos, +1 a cada 800 mm de largura e 600 mm de profundidade, altura 100 a 150 mm): geometria `cx_pe_*`, lista de peças, orçamento. Aceite: 4 pés em 800x560 e 6 em 800x600 (regra do plano §3.3; reconferir a conta à mão no primeiro teste).
3. **C2** sapata de MDF em peça única (largura ou profundidade), pé com roldana, pés de catálogo (medidas ilustrativas, marcadas como tais).
4. **D1** montagem no 3D do editor (aninhados selecionáveis, gizmo Mover/Redimensionar com Tab, encaixe, guias, rotação só em 90°); **D2** alinhar/distribuir (funções puras).
5. **E1** comando "Fechar" (topo contínuo, laterais expostas, rodapé corrido; lateral duplicada permanece).
6. Pendências menores: aviso de largura de gaveta (264..1200 mm), UI "Uma porta por vão", textos de `ui/familia` ainda em português fixo (padrão da pasta, sem i18n), desfazer de "Meus modelos" devolve o modelo ao fim da lista.

## O que conferir na tela (nada foi validado no navegador)
- Selecionar uma peça e apertar Delete: some na hora, aparece a faixa com Desfazer, Ctrl+Z restaura. Nenhuma janela de confirmação.
- Caixaria com porta: excluir a porta e depois dividir o vão ou mudar a estrutura: a porta não volta.
- Gavetas na raiz, depois dividir em 2 na horizontal: cada lado fica com suas gavetas, sem cruzar a divisória.
- Duas "Nova caixaria" seguidas: ids diferentes (`fam_caixaria_1`, `_2`); carregar a segunda não troca a primeira.
- (B, depois de concluída) digitar L=1200 em "Medidas finais", carregar no projeto e colocar: módulo com 1,2 m.

## Como retomar
```
cd ~/hestia-wt/moveis-027            # branch moveis/editor-027, já com integracao/0.2.7
git log --oneline -5                 # o topo deve ser o wip da fase B
. ~/hestia-tools/env.sh
~/hestia-tools/pvitest.sh packages/model/src/familia   # uma pasta de cada vez
```
Regras: tudo pesado por `~/hestia-tools/pesado.sh`; vitest só por `pvitest.sh`; sem suíte completa; servidor de teste só na porta 4820 (móveis), por `setsid nohup`, encerrado por PID. Mescla em `integracao/0.2.7` com worktree temporário (`git worktree add ~/hestia-wt/tmp-merge-027 integracao/0.2.7`), sem rebase e sem force; antes `git log --oneline integracao/0.2.7 -10`. Sem push, PR, tag nem `main`. Modelos: Haiku alto no mecânico, Sonnet médio nas fichas de geometria; nunca Fable/Opus.
