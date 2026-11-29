# E10 — Ferragens por imagem (puxadores, dobradiças, corrediças)

Etapa E10 do plano (`proposta-editor-moveis.md`, seções D.5 e F.2). Antes: puxador, dobradiça e corrediça eram só
linhas de texto com quantidade na lista de ferragens, sem forma 3D e sem escolha de modelo (só os pés tinham
catálogo escolhível — `catalogoPes`/`pesModelo`; este recurso foi o modelo de implementação).

Critério de aceite da etapa: **puxador/dobradiça/corrediça trocados por miniatura; a lista muda** — testado nas
funções puras abaixo (nada foi executado na tela; ver "Verificação").

## O que entrou

### 1. Catálogo de ferragens de móveis (`packages/model/src/familia/ferragensMoveis.ts`)

- 16 itens `ilustrativo: true` que entram no `CATALOGO_PADRAO.ferragens` (como os pés `pe_*`):
  - **Puxadores** (`pux_…`): barra 160, barra 320, cava/perfil, botão, embutido, **sem puxador** (`pux_nenhum`).
  - **Dobradiças** (`dob_…`): reta, curva, supercurva — cada uma com e sem amortecedor.
  - **Corrediças** (`cor_…`, unidade `par`): telescópica e oculta — cada uma com e sem amortecedor.
- `FerragemCatalogo` ganhou campos opcionais: `familia`, `tipo`, `amortecedor`, `comprimento`, `secao`, `furos`,
  `saliencia` (mm). `validarCatalogo` e a importação/exportação (`catalogoValidar.ts`, `catalogoArquivo.ts`)
  conferem e preservam esses campos (ida e volta pelo JSON do catálogo sem perda).
- **Miniatura por código**: `miniaturaFerragem(item)` devolve uma string SVG (`64 × 48`, traços com
  `currentColor`, `data-familia`/`data-tipo`) desenhada por tipo — barra com dois pés, círculo do botão, perfil no
  topo, embutido rebaixado, dobradiça com copo e braço (a dobra cresce com a curvatura), trilhos aninhados da
  telescópica, roletes da oculta, e bolinha extra marcando amortecedor. Determinística (mesma entrada, mesma string).
- `resumoFerragem(item)`: linha de medidas para o painel (`160 mm · seção 10 mm · furos 128 mm · saliência 32 mm ·
  com amortecedor`), só com os campos presentes.
- **Resolução da escolha** (ordem sempre: frente/espaço > padrão do móvel > padrão embutido):
  `ferragensDaPorta` / `ferragensDaGaveta` devolvem `{ puxador, dobradica|corredica, sentido, distancia }`.
  Padrões embutidos: barra 160, **vertical na porta**, **horizontal na gaveta**, distância 60 mm, dobradiça reta,
  corrediça telescópica 450. `itemDobradicaEfetivo(tipo, baseId)` troca reta→curva→supercurva conforme a
  vizinhança da folha, **mantendo o amortecedor** da escolha.
- Validação pura: `motivoIdFerragem`, `motivoSentidoPuxador`, `motivoDistanciaPuxador` (0 a 400 mm).

### 2. Onde a escolha é guardada (modelo de dados)

- `Caixaria.ferragens?: FerragensPadraoCaixaria` — **padrão do móvel**: `puxadorPorta`, `puxadorGaveta`,
  `dobradica`, `corredica`, `puxadorSentidoPorta`, `puxadorSentidoGaveta`, `puxadorDistancia`.
- `PreenchimentoVao` **por porta/gaveta** (espaço): `puxador`, `dobradica` (porta) / `corredica` (gaveta),
  `puxadorSentido`, `puxadorDistancia` — sobrescrita do espaço.
- `FrenteModulo` **por região da fachada**: os mesmos campos. `copiarFrente` preserva; `definirFrente` valida;
  `ajustarFerragensDaFrente` (`ferragensFrentes.ts`) grava/limpa por campo; `ajustarPortaDaFachada`,
  `desenharPortaNaFachada` (via `camposDaPorta`) e `migrarPortasDosEspacos` carregam as escolhas.
- `alterarEstruturaCaixaria` aceitou `ferragens` no patch (`null` limpa o bloco).
- **Correção de persistência**: `CAMPOS_FAMILIA` em `arquivo.ts` **não listava `caixaria`** — abrir/salvar e
  "Meus modelos" descartavam a árvore inteira da caixaria. Agora o arquivo da família carrega a caixaria
  (inclusive as ferragens escolhidas); teste de ida e volta em `arquivo.test.ts`.

### 3. Geometria 3D simples no editor (`packages/model/src/familia/caixariaFerragensCompilar.ts`)

- **Puxador com forma**: peça `cx_pux_*` na face da porta/gaveta — bloco de `saliência × seção × comprimento` do
  catálogo, no lugar certo: porta de giro junto à **borda livre** (lado oposto à dobradiça; em `giro_n`/`giro_2`
  uma peça por folha), gaveta **centrada na horizontal**, cava/perfil no **topo** da frente; `pux_nenhum` não gera
  peça. Configuração: **horizontal/vertical** (`puxadorSentido`) e **distância da borda** (`puxadorDistancia`).
  Tudo em fórmulas (acompanha L/A/esp e o `repetir` das gavetas). Como os pés: `papel: 'generica'`,
  `material: 'mat_aluminio'` (`MATERIAL_PE`), sem chapa → fora do plano de corte; `grupo: 'ferragens'` → não
  interfere na contagem por área/vão.
- **Corrediça com forma** (gaveta completa por espaço): par `cx_cor_*_e/_d` de 12 × 20 mm na folga entre a caixa
  e a lateral, repetido com as gavetas.
- As peças entram no 3D do editor pelo fluxo normal (`sincronizarCaixaria` → `pecas[]`), sem mudança no render.
- `packages/engine/src/componentes/alertaGeometria.ts`: peças `cx_pux_`/`cx_cor_` recebem folga própria de 60 mm
  no "fora do contorno" (saliência normal não vira alerta vermelho); encostam na face sem atravessar.

### 4. Lista de ferragens continua gerada (quantidades + código)

- Todas as linhas `cx_fer_*` ganharam `codigo` com o id do catálogo: `Dobradiça` (espaço), `Dobradiça reta/curva/
  supercurva [com amortecedor]` (fachada), `Puxador` (porta/gaveta, fachada e espaço), `Corrediça telescópica`/
  `Corrediça` (gaveta). O diálogo **Lista de peças** já mostra a coluna *Código* (`FamiliaListaTabela.tsx`), e o
  **custo** da ferragem passa a sair do catálogo pelo código (`custoEstimado` já procura por `codigo`).
- `pux_nenhum` **tira a linha** de puxador (e a geometria) — a lista acompanha a escolha.
- Gavetas da fachada passaram a gerar a linha de puxador (antes não havia nenhuma ferragem nelas; caixa e
  corrediça continuam vindas com a gaveta por espaço, etapa E4).

### 5. Escolha por imagem (grade de miniaturas) na tela

- `apps/web/src/ui/familia/FamiliaFerragens.tsx`: `GradeFerragens` (botões com o SVG do modelo, nome por baixo,
  selecionado destacado, `title` com medidas e aviso de ilustrativo), `FerragensDoEspaco` (porta/gaveta por
  espaço), `FerragensDaParte` (região da fachada) e `SecaoFerragensPadrao` (padrão do móvel).
- Pontas na interface:
  - **Padrão do móvel**: seção *Fachada* do painel Montar o móvel, logo abaixo de "Padrão do móvel"
    (sobreposição/folga) — grades de puxador de porta, puxador de gaveta, dobradiça e corrediça + sentido + distância.
  - **Por espaço (porta/gaveta)**: bloco "Ferragens desta porta / destas gavetas" no editor de preenchimento do
    espaço (`FamiliaCaixariaPecaCtrl.tsx`), com a opção *Padrão do móvel* para desfazer a escolha.
  - **Por região da fachada**: mesmo bloco na parte selecionada (`FamiliaFachada.tsx`), para portas e frentes de
    gaveta.
- Cada escolha é **um passo de desfazer** (`executarPeca`) e re-sincroniza a caixaria na hora: o 3D ganha a peça.
- Apoio puro com teste: `apps/web/src/ui/familia/familiaFerragens.ts` (itens da grade; escolha fora do catálogo
  entra no fim para a seleção nunca sumir).
- CSS em `familiaCaixaria.css` (`.fam-fer-*`).

### 6. i18n

- 17 chaves novas `famf_fer_*` nos **7 idiomas** do dicionário (`familias-facil-pt/en/es/de/fr/it/pl.ts`) — os
  rótulos dos itens ficam no catálogo (dados editáveis, como os pés), não no dicionário.

## Verificação

- Regra rígida da etapa: **nenhum comando foi executado** (sem npm/vitest/tsc; outro processo usa a máquina).
  O pacote de testes afetado é `packages/model/src/familia` (+ `apps/web/src/ui/familia` e
  `packages/engine/src/componentes/alertaGeometria*`), para rodar com `pvitest.sh` quando a máquina liberar.
- Testes escritos com literais:
  - `ferragensMoveis.test.ts` — catálogo, filtros, resumo, geometria, escolha efetiva, amortecedor, SVG (marcas
    por tipo, determinismo, prefixos).
  - `caixariaFerragens.test.ts` — posições do puxador na porta (borda livre, sentido, distância), botão, cava no
    topo, `pux_nenhum` sem linha/peça, giro duplo por folha, puxador repetido + par de corrediças da gaveta,
    código/nome das linhas da lista, sobrescrita por frente/espaço, `limpar` da fachada, recusas de validação.
  - `familiaFerragens.test.ts` (web) — itens da grade, escolha fora do catálogo no fim, rótulos.
  - `arquivo.test.ts` — ida e volta da caixaria com ferragens; `catalogoPes.test.ts` — catálogo com os 16 itens
    novos (29 ferragens) e campos preservados na importação; `alertaGeometria.test.ts` — folga das ferragens.
- Testes existentes ajustados à nova realidade (peças `cx_pux_*`/`cx_cor_*` a mais, e nomes/códigos):
  `caixariaPortas.test.ts`, `caixariaFrentesCompilar.test.ts`, `cenarioSeisPortas.test.ts` (contagens), além dos
  demais que filtram por `cx_frente_`/papel — estes não mudaram.

## Fora do escopo (fica para E12/E4/futuro)

- Furação real (furos de puxador/capa 35 mm) nas usinagens das peças — aqui a ferragem é visual + contagem/código.
- Caixa e corrediça completas das gavetas da fachada (E4, 0.2.8).
- Geometria de dobradiça (risco de falso positivo de "atravessando" com prateleiras atrás da porta) — a dobradiça
  entra na lista com código e tipo; sem peça 3D nesta etapa.
- Itens do catálogo editáveis com os campos novos na UI do Catálogo (`FamiliaCatalogoFerragens` edita id/nome/
  código/unidade/custo; forma e medida vêm do catálogo padrão e podem ser completadas à mão no JSON).
