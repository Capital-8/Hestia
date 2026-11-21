# Parecer independente — F1.15 (painel mínimo de settings da view Render)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada
  `feat/render-enscape-like`. **Não há `git` no `PATH`** deste ambiente: não foi possível provar a branch,
  diffar contra a base nem usar `git status`; nenhuma conclusão abaixo depende disso.
- **Data do parecer:** 2026-11-21, 13:40–14:05.
- **Escopo normativo:** card **F1.15** de `docs/render/PLANO-F1.md` (linhas 583–606), `docs/render/UI.md`
  §7.1/§7.2/§7.10/§7.11/§7.12, `docs/render/SCHEMAS.md` §1/§1.2/§2.3 e `packages/model/src/renderSettings.ts`.
  Artefatos: `apps/web/src/ui/render/panel/{RenderPanel.tsx,RenderSection.tsx,QualitySection.tsx,
  OutputSection.tsx,fields.tsx,commit.ts,limits.ts,panel.test.ts,output-limits.test.ts}`.
- **Limites:** não editei código, spec, schema nem teste; **não fiz commit**; a única escrita no repositório é
  este arquivo. Não criei subagentes; usei só `opencode-go` (nenhum `deepseek-v4-pro`).
- **Regra de julgamento:** o card define o **mínimo** da F1; `UI`/`SCHEMAS` definem forma e comportamento. Onde
  o card restringe explicitamente (“formatos PNG”), a restrição vence a lista mais ampla da `UI §7.11`.
- **Contexto de integração:** `RenderView.tsx`/`RenderStage`/`renderView.css` (F1.13/F1.14) e o envio da sessão
  ainda não existem nesta árvore; o painel está correto em não depender deles, mas a “conclusão” da F1.15
  (classes/CSS e sessão) **não é verificável aqui**.

## 1. Evidência

### 1.1 Arquivos e tamanho

| Arquivo | md5 | Linhas |
|---|---|---:|
| `commit.ts` | `bc2cc7657fb1f1ebfd1c27263f8a919b` | 140 |
| `fields.tsx` | `1a039e2a09e8993c4edcf6105b0c926d` | 387 |
| `limits.ts` | `a33fbc29f0b2f0c55d2b71e86adf25b5` | 135 |
| `OutputSection.tsx` | `5dca7f613a3610cb3e409def5b2351f8` | 219 |
| `QualitySection.tsx` | `860ccea1f00f05c811fa3b036928aa2c` | 118 |
| `RenderPanel.tsx` | `fb3e4878d883d1a48daa3c6f0aee3c59` | 208 |
| `RenderSection.tsx` | `ae3377f950a029a4328437116762c231` | 97 |
| `panel.test.ts` | `a798ba53a4b5b6ae2aea6a0c933e9a8b` | 189 |
| `output-limits.test.ts` | `c75723463a010257d3d2f2a4140cddd0` | 142 |

### 1.2 Gates executados

| Comando | Resultado |
|---|---|
| `npx vitest run apps/web/src/ui/render/panel` | **exit 0** — 2 arquivos, **21 testes** verdes (6,96 s) |
| `npx eslint apps/web/src/ui/render/panel` | **exit 0**, sem avisos |
| `npx tsc --noEmit --strict --jsx react-jsx …` só no diretório do painel | **exit 0** (`strict`, `noUncheckedIndexedAccess`, `noUnused*`) |
| `npx tsc -p tsconfig.json --noEmit` | **exit 2**, **14 erros, nenhum no painel** — pré-existentes em `apps/web/src/render/preview/*` e `apps/web/src/render/session/*`; sem `NODE_OPTIONS=--max-old-space-size=4096` o processo estoura o heap (ambiente, não o código) |
| `node scripts/audit-i18n-hardcoded.mjs` | 823 strings em 96 arquivos; **28 no painel** (`RenderPanel` 14, `OutputSection` 14) |

## 2. Item a item

| Exigência da tarefa | Resultado |
|---|---|
| Escopo mínimo de Qualidade: prévia, escala, TAA, `maxFps` | **OK.** `QualitySection.tsx:62-108`; escala/TAA/`maxFps` só em Avançado, como `UI §7.10` |
| Escopo mínimo de Saída: resolução, PNG, 32/64, alpha, pasta | **Parcial.** Resolução, amostras, alpha e pasta OK; **EXR fica habilitado por padrão** (A2); `captureQuality` e travar proporção são omissões autorizadas pelo card |
| Futuras desabilitadas com motivo/fase | **OK.** `RenderSection.tsx:23-30,55-79`; F6 em `QualitySection.tsx:110-115` e `OutputSection.tsx:206-212` |
| Sem clamp (9000 preservado + erro) | **OK no fluxo de edição** (`limits.ts:43-81`, `fields.tsx:94-120`); **falha ao carregar** valor já fora do limite (M1) |
| Um gesto = um commit/undo | **NÃO.** Enter dispara `commit()` e `blur()`; o `onBlur` chama `commit()` de novo (**B1**) |
| Reset por campo/seção | **Parcial.** Por campo, 1 patch; seção/total **ignoram** `readOnly`/captura (A1) e não confirmam >3 campos (M3) |
| Abrir/navegar não grava | **OK por leitura**; o teste SSR não prova efeitos (M4) |
| Painel não fala WebSocket | **OK** — nenhum `WebSocket`/`fetch`/transporte importado |
| Debounce 80 ms e ≤20/s | **OK.** `commit.ts:14-16,41-106`; comportamento provado com fake timers (`panel.test.ts:163-188`) |
| Teclado alcança tudo | **OK estruturalmente**: botões nativos, sem `tabindex=-1`, seções futuras focáveis com `aria-disabled` |
| `aria-disabled`/`aria-controls`/`role=status` | **Parcial.** `role=status` OK; campos bloqueados usam só `disabled` nativo (L4); `aria-controls` aponta para id inexistente nas futuras (L3) |
| Zero CSS inline | **OK** — nenhum `style=` |
| Sem escrita na abertura | **OK** — nenhum callback no corpo do render |
| Testes sem DOM provam comportamento? | **Parcial.** Módulos puros (transação, scheduler, limites) provam; o painel é só markup/SSR e fixa um rótulo errado (M4/L1) |
| Campo fora do `SCHEMAS` | **Só `previewScale`**, que é sessão declarada (`UI §7.10`) e não existe em `RenderSessionSettings` (L2) |
| Promessa de feature inexistente | **EXR** (A2) e, em menor grau, escala de prévia sem consumidor (L2) |
| Reset gravando | **Sim, em dois caminhos**: reset de seção durante bloqueio/`readOnly` (A1) |
| Slider por tick | **Não se aplica**: a F1.15 não tem slider; selects/toggles commitam 1× por `change` |

## 3. Achados

### B1 (bloqueante) — `Enter` grava duas vezes e `Esc` grava o valor que o usuário cancelou

`fields.tsx:151-167` (numérico) e `fields.tsx:302-315` (texto) fazem `commit()` **e** `blur()` no `Enter`;
o `onBlur` chama `commit()` outra vez. Em React 19, updates dentro do handler são batchados e `blur()` dispara
`focusout` **síncrono**: o segundo `commit` roda com a closure antiga (`value`/`text` ainda do render anterior),
então `n !== value` continua verdadeiro e `gesture.change/end` emite um **segundo** `onProject`. Resultado:
dois comandos/dois undos para um `Enter` — quebra o aceite “um gesto = um comando = um undo” e `UI §7.2`.
No `Esc`, a ordem é pior: `setText(value)` só vale no próximo render; o `blur()` imediato chama `commit()` com o
texto **editado**, aplicando exatamente o valor cancelado (`UI §7.12`: “`Esc` reverte o valor em edição”).

- **Correção:** não chamar `blur()` depois de `commit()` (o campo já pode permanecer focado), ou usar um
  `skipBlurCommit` (ref) armado no `Enter`/`Esc` e consumido no `onBlur`. O transcript de `gesture.end()` deve
  ser a única fonte do commit. Fechar com teste de DOM (`jsdom`/`happy-dom`) ou extraindo um controlador puro
  para Enter/Esc/blur; o teste atual não toca eventos (`panel.test.ts:36`).
- **Evidência:** `onBlur` incondicional em `fields.tsx:151-154`/`:302`, `commit` lendo `text` do render em
  `:96`/`:281` e `value` da prop em `:103`/`:285`.

### A1 (alto) — reset de seção continua gravando com painel bloqueado ou `readOnly`

`RenderPanel.tsx:143-181` passa `onReset` às seções **independentemente** de `blockReason`; `RenderSection.tsx:75-79`
renderiza o botão `↺` sempre que `enabled && onReset`. Só o “↺ Tudo” respeita o bloqueio (`RenderPanel.tsx:129`).
Assim, com backend `absent`/`preparing`, durante `rendering-still` (`UI §7.12`: “painel desabilitado”) ou em
`readOnly` por versão mais nova (`D-R-SCHEMA-BUMP`), o usuário ainda dispara escrita de projeto. No caso
`readOnly` isso contradiz o contrato do próprio prop (“somente leitura, sem escrita”, `:55`) e pode tentar
sobrescrever configuração de versão futura (o `setRender` da F1.16 recusaria via `baseOf`, mas em erro, não em
UI desabilitada).

- **Correção:** passar `disabled`/`blockReason` a `RenderSection` e ocultar (ou desabilitar com motivo) o reset da
  seção; alternativa: só montar `onReset` quando `blockReason === null`. Teste: `readOnly`/`rendering-still` não
  deve existir botão de reset acionável.

### A2 (alto) — EXR habilitado por padrão, contra o escopo “formatos PNG” da F1.15

O card limita a Saída a “formatos PNG” (`PLANO-F1.md:587-588`) e o plano é explícito: “Still 4K, **EXR**, alpha,
camadas… | F4” e “o gate da F1 é preview; still de fumaça é 1080p/32 e **PNG**” (`PLANO-F1.md:92,126,1042`).
O painel, porém, chama `formatOptions(capabilities.formats)`; quando `formats` é omitido, `limits.ts:95` devolve
**todos** os formatos de `RENDER_FORMATS` (`png`, `exr`) habilitados (`OutputSection.tsx:158`) e o reset de
formatos grava `DEFAULT_RENDER_OUTPUT.formats` = `['png','exr']` (`OutputSection.tsx:163`). Um caller que passa só
`limits: RENDER_WEB_LIMITS` (que declara `formats:['png']`) ainda vê EXR habilitado — exatamente o “prometer
feature que não existe” do risco do card.

- **Correção:** derivar de `capabilities.formats ?? capabilities.limits.formats ?? ['png']` na F1, e mostrar EXR/JPEG
  como linha desabilitada “EXR — F4” (ou “não anunciado”) enquanto a F1 não o produzir. Ajustar o reset para o
  conjunto anunciado, nunca para o default do schema.

### M1 (médio) — valor fora do limite já gravado não mostra erro nenhum

`OutputSection.tsx:77` calcula `outputProblem`, mas `:216` só renderiza `level === 'warning'`. Um projeto com
`width=9000` (vindo de outra máquina/arquivo) abre com “Personalizada”, resumo `9000×…` e **sem erro** — o valor
é preservado (correto, T-R18), porém a UI esconde que o job será recusado. `NumberField` também só mostra erro
após uma tentativa de commit (`fields.tsx:83,98-101`), não no valor inicial. O teste só cobre o aviso de 32 MP
(`output-limits.test.ts:129-141`) e o parser preservando 9000 (`:40`), não a UI exibindo a recusa.

- **Correção:** renderizar um `role="alert"` para `level === 'error'` (acima de `maxSide`/`maxMegapixels`) junto ao
  resumo, e marcar os campos com `aria-invalid`/erro inicial derivado de `outputProblem`.

### M2 (médio) — `capabilities.formats` duplica (e pode contradizer) `limits.formats`

`RenderPanelCapabilities` exige `limits` e tem `formats` separado (`OutputSection.tsx:36-44`); `formatOptions`
ignora `limits.formats` (`limits.ts:95-101`). `RENDER_WEB_LIMITS` já carrega `formats:['png']`
(`renderSettings.ts:238`), então dois callers com a mesma capacidade podem produzir telas diferentes (EXR ligado
ou desligado). Mesmo risco para a futura lista de amostras, que não existe em `RenderHostLimits`.

- **Correção:** uma única fonte (`capabilities.formats ?? capabilities.limits.formats ?? ['png']`) e um teste de
  web que monte o painel só com `{limits: RENDER_WEB_LIMITS, outputDir:false}` e exija EXR desabilitado.

### M3 (médio) — reset total e de seção sem confirmação

`RenderPanel.tsx:124-133` chama `onResetAll` direto; `RenderSection.tsx:76` chama `onResetSection` direto.
`UI §7.1` exige confirmação no `↺` do topo e `UI §7.12` exige confirmar o reset de seção quando houver **mais de
3 campos alterados**. O painel não recebe a contagem de alterados nem abre confirmação; delega ao pai sem
contrato para isso.

- **Correção:** acrescentar ao contrato uma confirmação (dialog) ou um `confirmReset` com contagem; no mínimo,
  documentar que o pai confirma e cobrir por teste. Enquanto não houver, é um caminho de escrita acidental.

### M4 (médio) — os testes provam markup, não o comportamento que o card cobra

`panel.test.ts:36` usa `renderToStaticMarkup`; **efeitos não rodam**, então o teste “abrir a view não chama
escrita” (`:71-78`) só prova o corpo do render, não um `useEffect` de mount. O teste de teclado (`:108-117`)
verifica ausência de `tabindex=-1` e presença de `aria-*`, não alcance/ordem/foco. A asserção de fases
(`:61-68`) compara um array montado no próprio teste com literais — é tautológica em relação ao componente
(embora leia `FUTURE_SECTIONS`). E `:91` fixa `capture` cru no resumo, consagrando o desvio de L1. Os módulos
puros são bem testados (`commit.ts` com fake timers em `:163-188`; `limits.ts` em `output-limits.test.ts`), mas
Enter/Esc/blur — onde está B1 — não têm teste.

- **Correção:** adicionar `jsdom`/`happy-dom` ao menos para o painel (ou extrair o controlador de campo para
  módulo puro testável) e cobrir: `Enter` = 1 commit, `Esc` = 0, saída = 1, setas = 0 commit + 1 prévia.
  Trocar a asserção tautológica por leitura do DOM do componente.

### L1 (baixo) — resumo mostra `capture`/`high`/`ultra` em inglês

`limits.ts:129-135` interpola `capture` cru; `UI §7.11` manda mostrar “Captura”/“Alta”/“Ultra”. O teste
`panel.test.ts:91` fixa `capture`, então a regressão fica “verde”. **Correção:** mapa PT no resumo e atualizar o
teste para “Captura”.

### L2 (baixo) — `previewScale` não existe no modelo/sessão e não tem consumidor

`QualitySection.tsx:21,26,31-36` define `RenderPreviewScale` e o campo, mas `RenderSessionSettings`
(`renderSettings.ts:217-224`) não tem `previewScale`; `DECISOES-TECNICAS-F1.md:638` diz para **não** criar
`settings.quality.previewScale` (a escala efetiva é do backend). Nenhum arquivo de `apps/web/src/render` lê esse
campo hoje. O controle entrega um patch que a sessão pode descartar — controle morto até F1.12/F1.17.
**Correção:** incluir `previewScale` no tipo de sessão (mesmo que só UI) e garantir o consumo, ou documentar a
pendência no arquivo e no card.

### L3 (baixo) — `aria-controls` aponta para id que não existe nas seções futuras

`RenderSection.tsx:59` sempre emite `aria-controls={bodyId}`, mas o corpo só é renderizado quando `enabled &&
expanded` (`:81-86`); nas seis futuras o id `rp-sec-*` não existe. **Correção:** omitir `aria-controls` quando
`!enabled` (e manter `aria-describedby` do motivo).

### L4 (baixo) — desabilitado por bloqueio usa só `disabled` nativo, sem cadeado/`aria-disabled`

`fields.tsx:140,204,245,352` usam `disabled` nativo; o motivo vira um `<p>` repetido em cada campo
(`fields.tsx:42`). `UI §7.2` pede “cadeado + motivo no tooltip; `aria-disabled="true"`; nunca só opacidade”.
As seções futuras fazem certo; os campos não. **Correção:** padronizar o visual/semântica de desabilitado
(cadeado + motivo único no topo, `aria-disabled` quando o controle continuar focável).

### L5 (baixo) — “Pasta de destino” é texto livre, valida só “absoluto”

`OutputSection.tsx:60-63,189-205` aceita qualquer caminho absoluto, sem conferir `welcome.render.outputRoots`
(`SCHEMAS §2.3`: “absoluto, sob `outputRoots`”), sem rejeitar `..` e sem seletor de pasta nativo. Também aceita
`C:\…` em host POSIX. **Correção:** usar o seletor da F1.6/F1.12 quando houver e validar contra os roots
anunciados; pelo menos rejeitar `..` e normalizar separadores.

### L6 (baixo) — convenções de `UI §7.2` não seguidas em ajuda/default/slider

`hint` é parágrafo sempre visível (`fields.tsx:51-55`), não ícone `?`; o default não aparece em tooltip
(`fields.tsx:31` usa `hint ?? disabledReason`); pares numéricos não têm slider. São convenções do painel, não
bloqueiam a F1, mas devem ficar registradas como dívida de UI.

### L7 (baixo) — comentário duplicado

`fields.tsx:193-194` repete a mesma linha de JSDoc. Sem efeito funcional.

### L8 (baixo) — 28 strings PT hardcoded, sem chaves `rv_*`

O audit de i18n mede 14 em `RenderPanel.tsx` e 14 em `OutputSection.tsx`; o dono das chaves é
`apps/web/src/editor/i18n/areas/render.ts` (F1.13, `PLANO-F1.md:223`), que ainda não existe. É a dívida
conhecida do repositório (823 strings em 96 arquivos), mas **não está declarada nos arquivos do painel**.
**Correção:** registrar a dívida no cabeçalho ou no card e trocar por `t('rv_*')` quando F1.13 publicar.

### L9 (baixo) — prévia pendente pode sair depois do commit

O scheduler é cancelado só no unmount (`RenderPanel.tsx:106`); um `push` de seta seguido de `Enter` pode emitir
o patch de prévia **após** o commit (mesmo valor, hoje inofensivo, mas é ordem não determinística). **Correção:**
`flush()`/`cancel()` no commit do campo.

### L10 (baixo) — “Personalizada” é no-op e largura/altura nunca são travadas pelo preset

`OutputSection.tsx:108-115` só liga `custom`; `UI §7.11` diz que escolher um preset preenche e **desabilita**
largura/altura, e “Personalizada” libera. Aqui os campos estão sempre editáveis e o select “Personalizada” não
foca nada. **Correção:** desabilitar os dois campos quando `resolutionValue !== 'custom'` (ou remover a opção,
se o comportamento for intencional) e registrar a escolha.

## 4. Pontos verificados que **não** são problema

- **Sem clamp:** `limits.ts` não usa `Math.min/max/round`; `parseOutputSide('9000')` devolve 9000 e `sideProblem`
  recusa com mensagem, sem alterar o valor. `applyRender` (F1.16) também preserva >8192 e só avisa; o painel
  bloqueia antes de chamar.
- **Debounce/limite:** `createPreviewScheduler` reinicia 80 ms por `push`, respeita 50 ms entre envios e faz
  latest-wins; provado com fake timers (1 envio em 80 ms; o segundo espera 49 ms).
- **Um gesto de edição no rascunho:** `createFieldTransaction` acumula `change` e emite 1 `commit` no `end`
  (teste `panel.test.ts:141-152`), e `cancel` não grava (`:154-161`).
- **Formatos:** desmarcar o último não aplica e mostra erro (`OutputSection.tsx:89-96`); a ordem canônica é
  preservada (`limits.ts:89-92`).
- **Capacidades:** formatos/amostras não anunciados aparecem desabilitados com motivo; 128/256 com “F4”.
- **Fases:** as seis seções futuras têm `data-enabled="false"`, `aria-disabled="true"`, motivo+fase e **não** usam
  `disabled` nativo — seguem focáveis no teclado, como `T-V1-051` pede.
- **Sem escrita na abertura:** o render só chama `nextOpenSections`/`onUi` em clique; `onProject/onSession/
  onPreview` não são chamados no corpo.
- **Rede/segurança:** nenhum WebSocket/fetch, nenhum `dangerouslySetInnerHTML`, nenhum `style=`; textos do backend
  entram como texto React (escapados).
- **`dir` reset:** `onResetField({output:{dir:undefined}})` funciona com o merge da F1.16, que **remove** a chave
  quando o valor é `undefined` (`renderCommands.ts:26-36`).
- **Escopo autorizado:** `captureQuality`, `aspectLock`, `pattern`, `revealAfterSave`, `colorSpace` não estão no
  mínimo do card; a ausência não é cobrada aqui (só o EXR, que é explicitamente “PNG” no card).

## 5. Veredito

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **1** (B1) | **2** (A1–A2) | **4** (M1–M4) | **10** (L1–L10) |

**REPROVADO.**

O painel tem boa espinha: módulos puros para limites/transação/debounce, zero CSS inline, zero rede, nenhuma
escrita na abertura, fases futuras corretamente desabilitadas com motivo/fase e escopo de Qualidade/Saída fiel
ao card. Mas **B1 quebra o aceite central** (“um gesto = um comando = um undo”) em `Enter`/`Esc` — o caminho
mais comum de edição — e **A1** deixa um botão de reset gravando durante `readOnly`/captura. A2 promete EXR numa
fase que o plano diz ser F4.

**Condições para “aprovado com ressalvas”:**
1. **B1:** eliminar o `commit` duplo e o commit no `Esc` (flag/ref ou não desfocar) e cobrir com teste de DOM ou
   controlador puro: `Enter` → 1, `Esc` → 0, saída → 1, seta → 0 commit + 1 prévia.
2. **A1:** reset de seção/total desabilitado (com motivo) quando `blockReason` não é nulo.
3. **A2/M1/M2:** EXR desabilitado com fase/“não anunciado” e reset derivado do anunciado; erro visível para valor
   já fora do limite; fonte única `limits.formats`.
4. **M3/M4:** confirmação de reset e testes que exercitem eventos, não só markup; corrigir L1 junto.

**Observação de processo:** `ROADMAP-V1.md`/`ESTADO-ATUAL.md` não foram conferidos quanto a “F1.15 concluída”
(sem `git` e fora do escopo pedido); se já estiverem marcados como concluídos, o estado correto é “aguardando
correções de B1/A1”.

---

## 6. Re-revisão 2026-11-21 (correções de B1/A1/A2/M1/M2/M3/M4)

- **Janela:** 2026-11-21, 14:08–14:30. **Sem `git` no `PATH`**: os arquivos abaixo foram conferidos por
  conteúdo/md5, não por diff contra a revisão anterior. Nenhuma edição de código; só este parecer.
- **Arquivos novos:** `fieldKeys.ts`/`fieldKeys.test.ts` (controlador de teclado), `reset.ts`/`reset.test.ts`
  (confirmação/contagem). **Alterados:** `fields.tsx`, `limits.ts`, `OutputSection.tsx`, `RenderPanel.tsx`,
  `RenderSection.tsx`, `panel.test.ts`, `output-limits.test.ts`. **Intocados:** `commit.ts`, `QualitySection.tsx`.
- **Regra:** só considero “resolvido” o que está no código **e** tem teste que falharia se a correção fosse
  removida; quando o teste é um espelho da lógica (sem DOM), digo isso explicitamente.

### 6.1 Evidência desta rodada

| Arquivo | md5 | Linhas |
|---|---|---:|
| `fieldKeys.ts` | `eb8a551d29fab34bacfdce09daef52e5` | 54 |
| `fieldKeys.test.ts` | `54951b2f79fe7abd22114eda3a1afd30` | 85 |
| `reset.ts` | `8d00bd434c13538aef0df618861e5a05` | 38 |
| `reset.test.ts` | `4309ed2db3e9ed36a0e5b84154b94062` | 57 |
| `fields.tsx` | `a1170fa9b6f56f4217c7bf4b0bf25f82` | 408 |
| `limits.ts` | `cbdb918113e3854c57d3cb9295ccca90` | 182 |
| `OutputSection.tsx` | `d2dbc4f548de254718f813df9e5e4ed8` | 234 |
| `RenderPanel.tsx` | `c5b5994338ee01deec910e8950dd4bd9` | 243 |
| `RenderSection.tsx` | `3271d127c11a936c24b36dbfae094025` | 110 |
| `panel.test.ts` | `ab54d2e3c3d7c4acb83f23529cc8570f` | 210 |
| `output-limits.test.ts` | `44d4b037f72843139be055552610ad02` | 189 |

| Comando | Resultado |
|---|---|
| `npx vitest run apps/web/src/ui/render/panel` | **exit 0** — 4 arquivos, **35 testes** verdes (5,41 s) |
| `npx eslint apps/web/src/ui/render/panel` | **exit 0**, sem avisos |
| `npx tsc --noEmit --strict …` só no diretório do painel | **exit 0** |
| `NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p tsconfig.json --noEmit` | **exit 0**, **0 erros** — a árvore ficou limpa desde o §1.2 (antes: 14 erros alheios ao painel) |
| Varredura `style=` / `dangerouslySetInnerHTML` / `WebSocket` / `fetch(` / `tabIndex` | nada no painel (só a menção em comentário) |

### 6.2 Item a item

| Correção pedida | Estado | Evidência |
|---|---|---|
| **B1** `Enter`+blur = 1, `Esc`+blur = 0, blur = 1, setas = 0 | **Resolvido** | `fieldKeys.ts:36-53` arma `resolved` em `Enter`/`Esc` e consome **uma vez** no `blur`; `fields.tsx:163-187` (numérico) e `:319-337` (texto) chamam `keys.blur()` antes de `commit()`; `onChange` chama `typed()` (`:154-158`, `:313-318`). Teste puro em `fieldKeys.test.ts:40-84` |
| **A1** reset de seção respeita `blockReason`/`readOnly` | **Resolvido** | `RenderPanel.tsx:127-137` barra `resetSection`/`resetAll`; `:182-184,201-203` passam `resetBlockedReason`; `RenderSection.tsx:77-92` desabilita o `↺` com `disabled` + `aria-disabled` + `title` do motivo. Teste renderiza `readOnly` e `rendering-still` (`panel.test.ts:142-158`) |
| **A2/M2** formatos = capacidade ∩ limites ∩ `['png']`; EXR “F4”; reset fora do default | **Resolvido** | `limits.ts:94-123` (`F1_FORMATS`, `announcedFormats`, `visibleFormats`, `resetFormats`); `OutputSection.tsx:81-83,163-173` usam a fonte única; motivo `EXR — F4` em `:129-137`. Testes `output-limits.test.ts:140-165` |
| **M1** 9000 com `role=alert`, `aria-invalid`, valor preservado | **Resolvido** | `OutputSection.tsx:80-84,225-231` renderiza erro/aviso do par; `:140,156` passam `invalid`; `fields.tsx:78-79,152` marcam `aria-invalid`. Teste `output-limits.test.ts:78-92` confere `value="9000"`, `role="alert"`, a mensagem e `aria-invalid` em `rp-width` |
| **M3** total sempre confirma; seção >3; `confirmReset` injetável | **Resolvido** | `reset.ts:16-38` (contagem, limiar 3, mensagens, `requestReset`); `RenderPanel.tsx:65-77,123-137`; teste puro `reset.test.ts:16-56` (recusa, aceite, até 3 sem diálogo) |
| **M4** fase não tautológica; testes de Enter/Esc/reset/formatos | **Parcial** | Fase agora lê o DOM renderizado (`panel.test.ts:53-72`, sem array literal local), mas a expectativa ainda vem de `FUTURE_SECTIONS` — ver R5. Enter/Esc: puro (`fieldKeys.test.ts`), não o componente; reset: puro (`reset.test.ts`), não o clique; formatos: puro e markup (`output-limits.test.ts:103-114,140-165`) |
| **L1** resumo em PT | **Resolvido** | `limits.ts:166-181` (`CAPTURE_LABELS` → “Captura”); `panel.test.ts:94` |
| **L3** `aria-controls` só quando há corpo | **Resolvido** | `RenderSection.tsx:61`; `panel.test.ts:69` exige ausência nas futuras |
| **L7** comentário duplicado | **Resolvido** | `fields.tsx:208` tem uma única linha |
| **L9** prévia pendente x commit | **Resolvido no caminho de projeto** | `RenderPanel.tsx:138-142` (`commitProject` chama `scheduler.cancel()`); resets de campo passam por ele (`:214`) |

### 6.3 Testes que **não** provam o comportamento (explícito)

1. **`fieldKeys.test.ts:12-29` é um espelho, não o componente.** O harness reimplementa o que `fields.tsx`
   deveria fazer (`if (intent === 'commit') commit(); ... if (keys.blur()) commit()`). Ele prova a máquina de
   estados do controlador e **falharia** se `fieldKeys.ts` regredisse; **não falharia** se `fields.tsx`
   esquecesse de chamar `keys.blur()` no `onBlur` ou `keys.typed()` no `onChange`. A fiação foi conferida por
   leitura (`fields.tsx:154-187,313-337`), mas não por teste. Fechar com DOM (`jsdom`/`happy-dom`) ou extraindo
   um `bindFieldKeys` puro que o componente use.
2. **`panel.test.ts:74-81` (“abrir não grava”) continua SSR.** `renderToStaticMarkup` **não executa efeitos**;
   o teste prova que o corpo do render não chama callbacks, não que um `useEffect` de mount não escreva. Hoje
   o único efeito é `scheduler.cancel()` no unmount, então não há escrita — mas o teste não cobre isso.
3. **`reset.test.ts` prova `requestReset`, não o clique.** A ligação `resetAll`/`resetSection` →
   `requestReset` → `onReset*` (`RenderPanel.tsx:127-137`) não é exercitada; um botão que chamasse o callback
   direto passaria nos testes puros. O teste A1 cobre o `disabled`, não a ordem confirmação→escrita.
4. **`panel.test.ts:53-72` (fases) ainda usa `FUTURE_SECTIONS` como oráculo.** Se a fase de “Sombras” virar
   `F3` na constante, o teste continua verde. Para não ser tautológico, pinar um mapa literal
   (`shadows→F2`, `atmosphere→F3`, …) independente do componente.
5. **`output-limits.test.ts:140-149`** monta o painel sem `capabilities.formats` e confere o resumo, mas não
   interage com o checkbox de EXR (desabilitado) nem prova que o reset de formatos não grava o default; isso é
   coberto só na função pura (`:159-164`).

### 6.4 Resíduos (todos baixos; nada reabre B1/A1/A2/M1/M3)

- **R1 — `visibleFormats` substitui o valor do projeto na tela.** `limits.ts:114-118` e
  `OutputSection.tsx:83,223` mostram/aplicam só os anunciados: um projeto com `formats:['png','exr']` (default
  do schema) aparece como “PNG”, e qualquer commit/reset de formatos grava `['png']`, removendo EXR sem aviso
  explícito. Um projeto **só** EXR aparece com PNG marcado. É coerente com A2 (F1 = PNG), mas o resumo deixa de
  refletir `Project.render.output.formats`; confirmar com F1.16/F1.12 se o job usa o projeto cru — se usar, o
  resumo mente. Correção: mostrar EXR marcado+desabilitado com “F4” ou avisar que será ignorado.
- **R2 — anúncio vazio deixa a UI sem formato.** `announcedFormats({formats:[], limits})` → `[]` (teste
  `output-limits.test.ts:154`); `visibleFormats` devolve `[]`, o resumo vira “—”, os dois checkboxes ficam
  desabilitados e não há mensagem. `resetFormats([])` devolve `[]`; enviado a `setRender`, `normalizeFormats`
  marca inválido e o comando recusa (`renderSettings.ts:666-681`) — falha em vez de restaurar. Correção: cair
  em `['png']` quando o anúncio for vazio (host malformado) ou exibir erro de configuração.
- **R3 — `nativeConfirm` confirma sozinho quando não há `confirm`.** `RenderPanel.tsx:75-77` devolve `true` se
  `globalThis.confirm` não for função; “reset total sempre confirma” vira “confirma se o ambiente tiver
  diálogo”. Em webview sem `confirm`, o reset passa. Correção: devolver `false` (bloquear) e exigir
  `confirmReset` injetado.
- **R4 — alvo de acessibilidade do erro do M1.** O alerta do resumo (`OutputSection.tsx:225-231`) não tem `id`
  e não entra no `aria-describedby` dos campos (`fields.tsx:153`); além disso, 9000×1080 marca **largura e
  altura** como inválidas (`invalid={sideInvalid}` nas duas, `:140,156`). O teste só confere `rp-width`.
- **R5 — oráculo de fase** (item 4 de §6.3): o mapa de fases deveria ser literal no teste.
- **R6 — sem teste da fiação do teclado** (item 1 de §6.3). É a lacuna de cobertura mais relevante desta rodada.
- **R7 — dívidas anteriores não pedidas nesta rodada:** `previewScale` fora de `RenderSessionSettings` e sem
  consumidor (`QualitySection.tsx:21,26`; L2), campos bloqueados ainda sem `aria-disabled` próprio (L4),
  pasta como texto livre sem `outputRoots` (L5), sem `?`/tooltip de default/slider (L6), 28 strings PT
  hardcoded (L8), “Personalizada” no-op e largura/altura não travadas pelo preset (L10).

### 6.5 Veredito da re-revisão

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **0** | **0** | **0** | **7** (R1–R7; R7 agrupa L2/L4/L5/L6/L8/L10) |

**APROVADO COM RESSALVAS.**

As seis correções centrais estão no código, não no relatório: o controlador de teclado elimina o commit duplo
do `Enter` e o commit indevido do `Esc` (B1), o reset de seção/total fica desabilitado sob `readOnly`/captura
(A1), formatos passam a ser a interseção capacidade∩limites∩`['png']` com EXR “F4” e reset fora do default do
schema (A2/M2), 9000 abre com alerta e `aria-invalid` preservando o valor (M1) e o reset confirma sempre/`>3`
com diálogo injetável (M3). Os gates estão todos verdes — 35 testes, ESLint, `tsc` escopado `--strict` e o
`tsc` do projeto inteiro **0 erros**.

A ressalva é de **cobertura**, não de comportamento observado: o teste de B1 é um espelho puro do controlador
(não toca `fields.tsx`), o de M3 não clica no botão, o “abrir não grava” continua SSR (sem efeitos) e o mapa de
fases ainda se auto-referencia. Nada disso bloqueia a F1.15, mas a fiação do teclado é exatamente o ponto onde
B1 nasceu; um teste de DOM ou um `bindFieldKeys` testável é a condição para “aprovado pleno”.

**Condições (não bloqueantes):** (1) cobrir a fiação `fields.tsx`↔`fieldKeys` (DOM ou `bindFieldKeys`);
(2) pinar as fases em mapa literal; (3) decidir R1 com F1.16 (resumo x formato persistido) e tratar R2/R3.
