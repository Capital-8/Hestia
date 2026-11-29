# Editor de móveis do Hestia x fluxo do Promob: análise para a 0.2.7

Base: branch `docs/editor-moveis-0.2.7` (integração de 2026-11-19, pós-0.2.6). Só leitura de código e pesquisa pública; nada foi executado nem alterado no produto. Convenções: **FATO LIDO** = visto no código com arquivo:linha; **INFERÊNCIA** = deduzido, ainda não reproduzido na tela; **FATO COM FONTE** = página pública citada em §8. Os números das fórmulas de aceite foram calculados à mão a partir do código e devem ser conferidos no primeiro teste.

---

## 1. Resumo executivo

1. O editor de famílias já faz o essencial de marcenaria paramétrica: árvore de vãos (prateleiras, divisórias, portas, gavetas, cabideiro, ripado, sapateira), tampo, tamponamento da própria caixa, lista de peças, plano de corte, etiquetas, furação, orçamento, encaixe na parede e fila de módulos.
2. Os seis problemas relatados têm causa localizada no código; quatro são do mesmo tipo: a árvore de caixaria (`Familia.caixaria`) é a fonte da verdade e as peças `cx_*` são recompiladas a cada edição, mas a interface edita as peças, não a árvore.
3. **Bug 1 (porta volta):** Delete/Excluir remove só a `Peca` (`excluirPeca`); o `preenchimento` do vão continua na árvore e `sincronizarCaixaria` recria a porta na próxima operação (`caixariaCompilar.ts:193-195`, `306-358`).
4. **Bug 2 (gaveta atravessa divisória):** `dividirVao` não limpa nem empurra o `preenchimento` do vão dividido (`caixaria.ts:239-240`, `296-297`); a compilação ainda desenha as gavetas com a caixa do vão pai (`caixariaCompilar.ts:193-199`).
5. **Bug 4 (medida final):** o "Flexionar" é só teste, fica fora do histórico e nunca vira `padrao`; o componente colocado nasce com `values: undefined` (`componentTool.ts:75`). Somam-se ids repetidos (`fam_caixaria` fixo) que sobrescrevem a família do projeto em silêncio (`componentCommands.ts:119-123`).
6. **Pés (3):** existe a opção "Pés" no painel da caixaria, mas só levanta o corpo e acrescenta uma linha de ferragem; não há geometria, quantidade por geometria, sapata nem atalho na faixa (`caixariaCompilar.ts:286-292`).
7. **Alinhar e tamponar entre módulos (5):** o único alinhamento é "Alinhar frente/profundidade", que altera a profundidade do módulo, e o encaixe no vizinho vem desligado por padrão; a sobra de uma fila vira um número, não uma peça.
8. **Apagar (6):** a confirmação "Sim/Não" existe só na exclusão de peça do editor (e em dois cartões de gestão); o app inteiro apaga direto. Política proposta: apagar direto + Ctrl+Z + aviso discreto.
9. O Promob (fontes abertas, com lacunas) resolve a mesma dor com: três formas de redimensionar, Editor de Tamponamentos com inserção automática, "funções automáticas" que tiram rodapé duplicado entre módulos vizinhos e unem tampos, e pés como agregados inseridos em vários módulos de uma vez.
10. Roadmap: Fase A (correções rápidas, 5 itens) -> B (medidas finais e ids) -> C (pés e rodapé) -> D (alinhar/distribuir) -> E (tamponamentos de projeto) -> F (assistente "módulo em 2 minutos"). Perguntas ao dono em §7.

---

## 2. Mapa do que o editor tem hoje

### 2.1 Telas e fluxo (todas em `apps/web/src/ui/familia/`)

| Tela | Arquivo | O que faz hoje |
|---|---|---|
| Janela do editor, atalhos Ctrl+Z/Y, Esc/H/V | `FamilyEditor.tsx:36-60` | Abre sobre o projeto; estado fora do projeto (`familiaStore.ts:18-22`) |
| Entrada | `actions.ts:508` da faixa (`familyEditor`), `tabsMain.ts:22` | Botão "Editor de famílias" já ativo (a retomada antiga dizia desativado) |
| Galeria "Novo módulo", Meus modelos | `FamiliaNovo.tsx`, `familiaNovo.ts`, `meusModelos.ts` | Copia da biblioteca base (`packages/model/src/familia/biblioteca/*`) com id `fam_usuario_<n>` |
| Faixa (painéis Caixaria 3D, Referência, Propriedades, Testar, Editor) | `FamiliaFaixa.tsx:43-72` | "Nova caixaria", Selecionar, Prateleira, Divisória, Porta, Gavetas, Tampo, Tamponamento, Cabideiro, Ripado, Sapateira, Recorte; diálogos Parâmetros, Tipos, Encaixe, Catálogo, Lista de peças; "Carregar no projeto". As abas Criar/Inserir/Modificar/Vista/Gerenciar estão desabilitadas (`FamiliaFaixa.tsx:150`) |
| Vista 3D por vãos | `Familia3D.tsx:42-135` + `packages/render/src/familia/vaosOverlay*.ts` | Clique no vão com a ferramenta ativa chama `dividirVao` ou `preencherVao` |
| Navegador (árvore) | `FamiliaPaineis.tsx:41-104` | Lista parâmetros, peças, aninhados, ferragens, tipos |
| Propriedades da peça e caixaria | `FamiliaPaineis.tsx:144-251`, `FamiliaCaixariaPainel.tsx`, `FamiliaCaixariaBase.tsx:93-173`, `FamiliaCaixariaPecaCtrl.tsx` | Estrutura, rodapé/pés, fundo, tampo, tamponamento (4 caixas de marcar), vão selecionado, preenchimento |
| Flexionar | `FamiliaFlexao.tsx:75-93` | Sliders/campos que reavaliam a resolução; "testa a família" |
| Parâmetros / Tipos | `FamiliaParametros.tsx`, `FamiliaTipos.tsx` | Tabela com padrão, mín/máx, fórmula, escopo tipo x instância |
| Lista/corte/etiquetas/custo/DXF | `FamiliaLista*.tsx`, `FamiliaFabricacao.tsx`, `FamiliaUsinagem*.tsx` | Fabricação por peça (fita, veio, furos/rasgos) |
| Aninhados e Encaixe | `FamiliaAninhado.tsx`, `FamiliaEncaixe*.tsx` | Módulo dentro de módulo; conectores e escolhas |

### 2.2 Modelo e motor

- **Família** (`packages/model/src/familia/tipos.ts:187-224`): parâmetros (L, A, P sempre), planos, peças (caixa + fórmulas em mm), aninhados, ferragens, conectores, escolhas, `caixaria`, tipos.
- **Caixaria** (`tiposCaixaria.ts:96-111`): estrutura, rodapé (`nenhum|recuado|pes`), fundo, tampo, tamponamentos da caixa (esq/dir/topo/base), árvore `Vao` (divisão `x|z` com itens `proporcional|fixo_inicio|fixo_fim`, `preenchimento`).
- **Compilação**: `caixariaCompilar.ts` gera peças `cx_*` e ferragens `cx_fer_*`; `caixariaPreenchimentos.ts` gera porta (giro 1/2, basculante, correr), gavetas (frente + caixa de 5 peças), cabideiro, ripado, sapateira.
- **Resolução** (`packages/engine/src/componentes/resolver.ts:19-34, 223-245`): valor = instância > tipo > `padrao`, com clamp em min/máx (`:27-28`).
- **No projeto** (`Component`, `packages/model/src/types.ts:868-887`): `familyId`, `typeId`, `x/y/z/rotation/mirrored`, `values`, `groupId`. Conjuntos/filas: `ComponentGroup` com `regras` (`:890-905`).
- **Posicionar**: `encaixeParede/Vizinho/Fila/Colisao/Arrasto*.ts`; gizmo com modos Mover e Redimensionar (Tab) em `packages/render/src/model3d/gizmoComponente3d.ts` e `apps/web/src/ui/viewport/gizmoComponenteOps.ts`; `montarFila.ts`; lateral compartilhada só no orçamento (`orcamentoLaterais.ts:1-10`).
- **Fabricação**: `listaPecas.ts`, `planoCorte.ts`, `furacao.ts`, `orcamento.ts`; catálogo de chapas/fitas/ferragens em `catalogo.ts:64-87`.

### 2.3 O que falta (vista do marceneiro)

Medida final persistente; pés e sapata com geometria; alinhar/distribuir módulos; fechamento de vão/rodapé corrido/tamponamento de projeto; criar módulo guiado em 2 minutos; editar o módulo colocado "por dentro" no projeto; política única de apagar; validação "preenchimento em vão dividido"; ids únicos de família.

---

## 3. Diagnóstico dos seis problemas

### Problema 1: a porta "volta" depois de removida

- **FATO LIDO.** "Excluir" e a tecla Delete chamam `excluirPeca` (`FamiliaPecaAcoes.tsx:55`, `FamiliaPecaAtalhos.tsx:20-24`). `excluirPeca` só faz `f.pecas.splice` (`packages/model/src/familia/edicaoPecas.ts:47-56`).
- **FATO LIDO.** A porta nasce de `vao.preenchimento` (`caixariaCompilar.ts:193-195` chama `compilarPreenchimento`; `caixariaPreenchimentos.ts:66-134`). Toda operação de caixaria termina em `sincronizarCaixaria` (`caixaria.ts:259, 298` e `caixariaEstrutura.ts:100, 134, 160, 179`), que recompila todas as `cx_*` e só preserva as listadas em `pecasDesvinculadas` (`caixariaCompilar.ts:324-349`). Peça excluída não entra nessa lista.
- **FATO LIDO.** A forma correta de tirar a porta existe, mas fora do caminho natural: botão "Remover do vão" no painel (`FamiliaCaixariaPecaCtrl.tsx:114-118`) ou o item "nenhum" em `preencherVao` (`caixariaEstrutura.ts:87-102`). O botão "Aplicar porta no módulo inteiro" grava em `raiz` (`FamiliaCaixariaPainel.tsx:81-83`), e com `alvoPorta: 'inteiro'` o 3D escolhe o vão de maior volume (`vaosOverlayApoio.ts:259-262`), ou seja, a porta mora na raiz mesmo quando o usuário clicou numa porta "pequena".
- **Mesma causa vale para** prateleira/divisória (`cx_prat_*`, `cx_div_*`), tampo, tamponamentos, rodapé e fundo: apagar a peça não apaga a decisão que a gera.
- **Correção proposta.** Nova função `removerPecaCaixaria(f, pecaId)` em `caixariaEstrutura.ts`, chamada por `FamiliaPecaAcoes` e `FamiliaPecaAtalhos` quando o id começa por `cx_` e a família tem `caixaria`:
  - `cx_porta_*`, `cx_gav_*`, `cx_cabideiro_*`, `cx_ripado_*`, `cx_sapateira_*`: `preencherVao(f, peca.grupo, {tipo:'nenhum'})` (o `grupo` é o id do vão, `caixariaPreenchimentos.ts:87,168`). Remove todas as folhas/gavetas do vão, o que é o esperado.
  - `cx_prat_*`, `cx_div_*`: achar o item com `encontrarDivisaoPorPecaId` (`caixaria.ts:~350`) e remover o item e o sub-vão correspondente (nova `removerItemDivisao`; hoje só existe `removerDivisao`, que apaga a divisão inteira, `caixaria.ts:336-346`).
  - `cx_tampo`: `definirTampoCaixaria(f, null)`; `cx_tamp_*`: desligar a face; `cx_rodape`: rodapé `nenhum`; `cx_fundo`: fundo `nenhum`.
  - `cx_latE/latD/base/topo`: recusar com mensagem ("é a estrutura do módulo; mude em Estrutura") ou desvincular e excluir.
  - Rede de segurança: `ResolucaoFamilia`/validação ganha aviso "peça `cx_*` ausente será recriada" para quem excluir por outro caminho.
- **Esforço M** (2 a 3 dias com testes). **Risco:** baixo; atenção aos ids derivados (`idUnico`, `limparId`) ao mapear peça -> item.
- **Aceite testável (model):** família `criarFamiliaCaixaria()` + porta de 2 folhas na raiz; `removerPecaCaixaria(f,'cx_porta_raiz_1')`; `f.caixaria.raiz.preenchimento === undefined`; depois `dividirVao(f,'raiz','z','proporcional',0.5)`; `f.pecas.filter(p=>p.id.startsWith('cx_porta')).length === 0`. Desfazer restaura as 2 folhas.

### Problema 2: gaveta atravessa a divisória vertical

- **FATO LIDO.** `dividirVao` e `dividirVaoEmIguais` apenas criam `divisao` e `filhos` (`caixaria.ts:239-240, 255-256, 296-297`), sem mexer em `vao.preenchimento`.
- **FATO LIDO.** `compilarVaoRecursivo` compila o preenchimento do vão com a caixa do próprio vão ANTES de descer para os filhos (`caixariaCompilar.ts:193-199`). Quem tinha gavetas na raiz e depois dividiu em X mantém as gavetas na largura toda (`wInt` e `pw` usam `caixa.x0..x1`, `caixariaPreenchimentos.ts:143-152`) enquanto a divisória é desenhada no meio (`caixariaCompilar.ts:233-250`). Resultado: frente e caixa da gaveta cruzam a divisória.
- **FATO LIDO.** Não há validação para "vão dividido com preenchimento" (busca em `packages/model/src/familia/validar*.ts` não acha o caso). O contrário (dividir primeiro, preencher cada folha) funciona, porque o `preencherVao` do 3D prefere folhas (`vaosOverlayApoio.ts:273-277`): por isso o defeito é "às vezes".
- **INFERÊNCIA.** O Promob já teve classe parecida: a nota de versão 23.10 corrige "frentes que não respeitavam a folga quando divisórias eram colocadas entre gavetas" (fonte F9 em §8). Vale reproduzir o caso real do dono (qual ordem de cliques) antes de fechar.
- **Correção proposta (regras em §5.3):**
  1. Ao dividir um vão que tem gavetas/cabideiro/ripado/sapateira: copiar o preenchimento para cada filho (cada sub-vão ganha o seu conjunto) e limpar o pai. Porta é exceção legítima (uma porta pode cobrir vários vãos): mantém no pai e o painel mostra "Esta porta cobre N vãos" + botão "Uma porta por vão".
  2. Rede de segurança na compilação: só compilar `gavetas|cabideiro|ripado|sapateira` em folha; em vão com `divisao`, ignorar e emitir erro de validação.
  3. Migração leve em `sincronizarCaixaria` para famílias já salvas: aplicar a regra 1 uma vez.
  4. Validação nova: aviso se gaveta ficar com largura útil < 264 mm ou > 1200 mm (a caixa da gaveta é `vão - 2*(esp+13)`; valores a confirmar com marceneiro).
- **Esforço M.** **Risco:** médio (mexe na compilação; cobrir com os testes existentes de `caixaria.test.ts:234`).
- **Aceite (valores à mão, esp=18, L=800, fundo encaixado):** gavetas na raiz, depois `dividirVaoEmIguais(raiz,'x',2)`. Divisória em x = 391 a 409 mm (luz útil 764-18=746; 18+373=391). Gaveta do filho esquerdo: laterais em x = 31..49 e 360..378; traseira 49..360; frente 18-7,5.. até 398,5 (sobreposta, folga 3 => meia espessura menos 1,5). Nenhuma peça `cx_gav_*` de esquerda passa de 398,5 e nenhuma de direita começa antes de 401,5 (folga de 3 mm na divisória).

### Problema 3: não há pés (nem rodapé/sapata/regulagem)

- **FATO LIDO.** O tipo existe: `RodapeCaixa.tipo: 'pes'` (`tiposCaixaria.ts:7-11`), exposto como "Pés" no select "Rodapé" do painel "Caixaria base" (`FamiliaCaixariaBase.tsx:25, 113-120`). O painel só aparece sem peça selecionada no modo Selecionar (`FamiliaPaineis.tsx:154, 182-188`) e não há botão na faixa (`FamiliaFaixa.tsx:43-72`). É um achado difícil.
- **FATO LIDO.** Com `pes`, a compilação eleva o corpo (`caixariaAfim.ts:122, 138`) e acrescenta só a ferragem "Pé regulável" com `L >= 900 ? 6 : 4` (`caixariaCompilar.ts:286-292`). Não gera peça nenhuma: no 3D o módulo fica flutuando; na lista de peças e no corte nada aparece além da linha de ferragem. A fórmula ignora a profundidade (módulo fundo de 600 mm precisa de 6 pés mesmo com L=800).
- **FATO LIDO.** Rodapé recuado gera uma única tábua frontal sem retornos laterais (`caixariaCompilar.ts:109-122`). Não existe sapata (base de MDF por baixo de vários módulos), rodapé corrido, regulagem de altura em parâmetro de instância, nem pé de outro tipo. O catálogo tem a ferragem "Pé regulável" (`catalogo.ts:85`) mas ela só aparece como linha de ferragem nas famílias de mobiliário (`sofasCamas.ts:49,65,110`, `mesasEscritorio.ts:42`). Os módulos de cozinha têm parâmetro `rodape` próprio e peça com `quando: 'rodape > 0'` (`cozinhaBases.ts:20,43`), sem relação com `caixaria`.
- **Correção proposta:**
  1. Geometria de pés: peças `cx_pe_*` (blocos pequenos, ex. 40x40 mm, papel `generica`, material `aluminio`/plástico) com `repetir` por fórmula: 4 nos cantos a 50 mm das bordas; +1 pé central a cada 800 mm de largura e a cada 600 mm de profundidade (`quando`).
  2. Novo `RodapeCaixa.tipo: 'sapata'` (base contínua recuada com retornos laterais, altura e recuo) e campos opcionais `pesQuantidade|'auto'`, `pesAfastamento`.
  3. Altura como parâmetro de instância `h_pe` (regulagem 100-150 mm), sem quebrar famílias antigas (campo opcional; `altura` continua valendo).
  4. Botão "Pés e rodapé" na faixa (painel Caixaria 3D) abrindo as opções.
  5. Entrar na lista de peças/ferragens/orçamento com a quantidade da geometria (fonte única).
- **Esforço M** (geometria e UI) e **risco baixo** (aditivo). Rodapé corrido de projeto depende do §5/Fase E.

### Problema 4: medidas finais (esticar no editor e ficar menor no projeto)

- **FATO LIDO (causa principal).** O controle "Flexionar (testa a família)" grava em `valores`, estado fora do histórico e da família (`FamiliaFlexao.tsx:81`, `familiaStore.ts:172`). Nada transforma esse valor em `padrao` ou em valor de tipo. "Carregar no projeto" copia a família como está (`carregarNoProjeto.ts:26-31`). A ferramenta Componente cria a instância com `values: undefined` e `typeId` das opções (`componentTool.ts:60-79`; inserção da Biblioteca com `typeId: null`, `inserirBloco.ts:79`). Logo, o móvel chega com `padrao` (800x720x560 de `criarFamiliaCaixaria`, `caixaria.ts:41-43,61-63`), não com o esticado. A tabela de parâmetros permite editar `Padrão` (`FamiliaParametros.tsx:158-163`), mas nada diz ao usuário que é ali.
- **FATO LIDO (causa agravante: ids).** "Nova caixaria" sempre cria `id: 'fam_caixaria'` (`caixaria.ts:53`; `FamiliaFaixa.tsx:124-130`). O contador de `fam_usuario_<n>` vive só na sessão (`familiaNovo.ts:41-70`). `upsertFamily` substitui a família do projeto pelo mesmo id sem avisar (`componentCommands.ts:119-123`), e a inserção da Biblioteca prefere a cópia que já está no projeto (`inserirBloco.ts:115-116`). Duas caixarias diferentes, ou um modelo antigo salvo com o mesmo id, trocam de forma sozinhas.
- **FATO LIDO (limites).** L/A/P têm faixa 200..3000 / 200..3000 / 150..1200 (`caixaria.ts:61-63`, `caixariaCompilar.ts:314-316`); fora dela a resolução limita ao extremo e só registra um erro (`resolver.ts:27-28`). Um guarda-roupa de 3,4 m "fica menor" sem aviso claro.
- **INFERÊNCIA.** O relato "fica bem menor" casa com Flexionar não persistido (valor grande no teste, padrão pequeno na colocação). Confirmar com o dono qual parâmetro ele esticou e onde.
- **Correção proposta:**
  1. Bloco "Medidas finais" no topo das propriedades: campos L, A, P editando `padrao` (com desfazer), rótulo "Estas medidas são as do módulo ao inserir". Renomear "Flexionar" para "Prévia (não salva)" e dar botão "Usar estas medidas como padrão".
  2. "Carregar no projeto" e "Guardar em Meus modelos" usam sempre a árvore + `padrao`; se houver prévia diferente, o botão oferece "Usar prévia como medida final" (um clique, sem diálogo).
  3. Ids únicos (`fam_<slug>_<aaaammdd>_<n>` ou UUID curto) em `criarFamiliaCaixaria`, e `proximoIdDeUsuario` considerando também o projeto e Meus modelos.
  4. `Carregar no projeto` com id já existente em uso: criar nova versão (`...-v2`) por padrão e avisar "N módulos já colocados continuam com a versão anterior; clique para atualizá-los"; atualizar só por ação explícita.
  5. Aviso visível quando a medida pedida excede mín/máx (campo vermelho + texto da faixa) e faixa da caixaria derivada da medida final (`max = max(padrão, 3000)` já existe em `criarFamiliaCaixaria`, falta em `garantirParametro`).
  6. Cotas editáveis no 3D do editor (L/A/P) como as setas do gizmo do projeto (`gizmoComponenteOps.ts:80-125`), para "esticar" diretamente.
- **Esforço M** (itens 1-5), **G** (item 6). **Risco:** médio (política de versões de família).
- **Aceite:** no editor, L=1200 digitado em "Medidas finais"; "Carregar no projeto" e colocar; `caixaDoComponente` (`instancia.ts:155-173`) tem `max[0]-min[0] === 1.2` (a menos de 1e-6). Duas "Nova caixaria" seguidas têm ids diferentes e carregar a segunda não altera a primeira.

### Problema 5: posicionar/alinhar módulos e envolver com tamponamentos

- **FATO LIDO (posicionar).** Há encaixe na parede e no vizinho (`encaixeParede.ts`, `encaixeVizinho.ts`), mas o seletor vem em "Só parede" (`encaixeModo.ts:7`, `retomada-gizmo-moveis.md` item 3): arrastar um móvel até o vizinho não cola, a menos que o usuário troque o modo na barra de status. `mover_x/mover_y` do gizmo nunca encaixam no vizinho (mesmo documento, item 5).
- **FATO LIDO (alinhar).** O único alinhamento é "Alinhar frente / profundidade" em `ComponentProperties.tsx:313-330` -> `aplicarAlinhamentoFrente` (`componentPropAcoes.ts:123-130`) -> `alinharFrenteEProfundidade` (`gizmoComponenteOps.ts:323-376`), que muda o parâmetro P (redimensiona) em vez de mover. Alinhar fundo, base, topo, laterais, centro e distribuir não existem. O contrato diz textualmente que "alinhar pelas arestas dele ainda não existe" (`packages/tools/src/contratoModificacao.test.ts:93`); Mover/Copiar/Girar/Espelhar da faixa não atuam em componentes (`docs/retomada-moveis-no-teste.md`, última seção do primeiro bloco).
- **FATO LIDO (tamponar).** O tamponamento existente é interno à família: 4 caixas (esquerda, direita, topo, base) que viram painéis `cx_tamp_*` (`caixariaCompilar.ts:156-177`, `tiposCaixaria.ts:48-54`). Não existe: fechamento de vão entre módulos ou módulo-parede, rodapé corrido, tamponamento automático ao selecionar grupo, nem lateral de acabamento que "se adapta". `montarFila` calcula `painel` (sobra entre 20 e 150 mm) mas só devolve o número, e a tela mostra um texto (`montarFila.ts:150-165, 195-205`; `MontarFila.tsx:234-236`); nenhum componente é criado. A lateral compartilhada só abate o orçamento (`orcamentoLaterais.ts:1-10`), a geometria continua com duas laterais.
- **Correção proposta (resumo; detalhes em §5):**
  1. Motor puro `encaixeAlinhar.ts`: `alinharCorpos(corpos, modo, referencia)` com modos esquerda/direita/centro, frente/fundo, base/topo e `distribuirCorpos` (espaços iguais ou gap fixo). Comando único `alignComponents` e `distributeComponents` (um passo de desfazer), botões e atalhos na aba de componentes (Alinhar e Distribuir passam a funcionar com seleção de módulos).
  2. Modo de encaixe padrão em "Parede + vizinho" quando a seleção tem módulo aéreo/base (decisão do dono, §7) e magnetismo visual (guia colorida) já existente nas `guiasDeAlinhamento`.
  3. Comando "Fechar vãos" sobre uma seleção/conjunto: cria componentes de uma família embutida `fam_painel_fechamento` (L, A, espessura, material, lado) para laterais expostas, topo contínuo, rodapé corrido e preenchimento da sobra da fila (transforma `painel` em peça). Ids determinísticos e regravados pelo próprio comando.
  4. Lateral compartilhada com efeito geométrico opcional (módulos encostados dividem uma lateral; ou `regras` com ação).
- **Esforço G** (itens 1-2 = M; 3-4 = G). **Risco:** médio-alto (novo comando, relação entre módulos; precisa de testes de propriedade como o encaixe: alinhar duas vezes dá o mesmo).

### Problema 6: sempre pede confirmação "Sim" para apagar

- **FATO LIDO (onde está).**
  - Excluir peça do editor: `FamiliaPecaAcoes.tsx:71, 75-81` (barra "Excluir ...? Sim/Não") e `FamiliaPecaAtalhos.tsx:20-24` (Delete só abre a mesma barra); estado em `familiaPecaAviso.ts:10-27`.
  - Remover de "Meus modelos": `FamiliaNovoCartao.tsx:50-58` + `FamiliaNovo.tsx:32,185-189` (confirmação inline).
  - Restaurar catálogo padrão: `FamiliaCatalogo.tsx:38, 101-103`.
- **FATO LIDO (padrão do restante do app).** O editor de famílias exclui direto parâmetro, tipo, conector, escolha, opção e usinagem (`FamiliaParametros.tsx:195-197`, `FamiliaTipos.tsx:48-55`, `FamiliaEncaixeConectores.tsx:93-95`, `FamiliaOpcoes.tsx:28-30`) e módulo aninhado com dica "desfazer recupera" (`FamiliaPaineis.tsx:84-93`). No projeto, `deleteSelectionIn` apaga sem pedir (`apps/web/src/editor/deleteIds.ts:106`, status "Seleção excluída." em `editor-status.ts:80`, sem citar o Ctrl+Z). Confirmações reais do app só em perda não óbvia: fusão de áreas (`deleteIds.ts:59,111`) e aberturas de parede perdidas (`controller.ts:297`); `window.confirm` em descartar edição (`StairTypeDialog.tsx:122,184,213`) e mover níveis (`LevelMoveConflictDialog.tsx:68`).
- **Correção proposta, política única "apagar direto":**

| Situação | Comportamento |
|---|---|
| Qualquer coisa que está no histórico (peça, vão, tipo, parâmetro, componente no projeto) | Apaga direto; faixa discreta 5 s: "Peça X excluída. Ctrl+Z desfaz" com botão Desfazer |
| Várias de uma vez | Mesma coisa, texto com a contagem |
| Fora do histórico: "Meus modelos" (localStorage) e catálogo | Apagar direto com a mesma faixa Desfazer (guardar o item removido por 8 s); sem janela "Sim/Não" |
| Perda não óbvia e não desfazível por quem apagou (ex.: exclui família em uso por N módulos) | Única confirmação permitida, no próprio botão ("Excluir 12 módulos") |

  Remover `exclusao`/`pedirExclusao`/`cancelarExclusao` de `familiaPecaAviso.ts`, a barra `fam-peca-confirma` e o fluxo de confirmar. Ajustar o texto "Seleção excluída." do projeto para citar o Ctrl+Z.
- **Esforço P** (1 dia). **Risco:** baixo. **Aceite:** Delete sobre peça selecionada remove no mesmo evento, `useFamilia.getState().historico.podeDesfazer === true`, Ctrl+Z restaura; nenhum elemento com `role="alertdialog"` aparece.

---

## 4. Fluxo do Promob (pesquisa pública) e lacunas

### 4.1 Fluxo geral (FATO COM FONTE, salvo onde indicado)

1. **Ambiente e inserção.** Paredes/piso/geometrias; módulos da biblioteca (barra de modulação) são arrastados para "planos de inserção" (piso, parede, geometria) marcados em amarelo [F1, só trecho de busca]. Ctrl+T seleciona todos os módulos [F1].
2. **Medidas.** Três caminhos: "Dimensão máxima" (botão direito; o módulo cresce até o espaço livre sem sobrepor outros), Painel de Propriedades (medidas exatas, soma/subtração sobre o valor, "Escalar" proporcional) e setas de redimensionamento com incremento configurável; o que pode mudar depende do plano/fabricante [F2]. No cadastro, cada módulo tem mínimos, máximos e incrementos, valores propostos e tipos de redimensionamento (escalar; proteger laterais/extremidades; cortar na altura/largura) [F3, F10; trechos de busca].
3. **Estrutura e vãos (Construtor de Armários).** Seleciona-se parede/piso e usa-se "Construir Armário"; a quantidade de vãos define as divisões das bases; divisórias e prateleiras entram arrastando ou pelo botão Inserir do Painel de Itens; abas separadas para Gavetas, Internos, Portas e Fundos [F4, trecho de busca].
4. **Pés, rodapé e agregados.** Agregados (internos, tampos, rodapés, molduras) são ligados no "Painel de Ferramentas - Agregados" com quantidade [F5]. Pés: trocar o modelo pelo painel de Modelos ou inserir por "Inserção Automática" em vários módulos (não existe no Promob Base) [F6, trecho de busca]. No cadastro da estrutura há tipo de componente "Rodapé" (não desconta do vão), "Acabamento" (fechamento que pode exceder o vão) e pés como exemplo [F7].
5. **Funções automáticas.** Aplicam agregados a vários módulos; "Processar Laterais" remove o rodapé interno quando dois módulos iguais ficam lado a lado, "Processar Lineares" funde agregados iguais em linha, tampos de dois módulos adjacentes viram um tampo contínuo [F8]. É configurado por quem cadastra a biblioteca, não por quem projeta.
6. **Tamponamentos.** O Editor de Tamponamentos abre com botão direito em módulos (um ou grupo); cada item tem alinhamento, offset e profundidade; insere manualmente por cliques na vista frontal/planta ou automaticamente (somente tampos, somente laterais ou ambos; usa só a espessura; laterais diante de portas podem pedir ajuste manual). Não existe no Promob Base [F11]. Módulos viram tamponamento automático por um atributo de catálogo [F11b, trecho de busca].
7. **Fabricação.** Cut Pro: do projeto ao plano de produção e plano de corte (guilhotina e nesting), otimizadores, etiquetas com código de barras, lista de compras, exportação para máquinas e DXF [F12]. Notas de versão mostram correções de divergência entre lista de compras, etiquetas e plano de corte, sinal de que esse ponto é crítico [F13, trecho de busca].
8. **Apagar.** Selecionar e Delete; Ctrl para múltiplos na Lista de módulos; atalhos configuráveis em Ferramentas > Configurar atalhos [F14, trecho de busca]. **Confirmação ao apagar e atalho de desfazer: sem fonte pública.**
9. **Criar módulo do zero.** O cadastro (Catalog) tem Estruturas, Armários, Editor de Fórmulas, variáveis e "valores propostos" na aba Dimensionamento [F7, F15]. **Passo a passo de criar um módulo do zero e seleção de peças dentro do módulo: sem fonte pública aberta nesta pesquisa.**
10. **O que marceneiros valorizam.** **Sem fonte pública confiável** (nenhum fórum aberto). **INFERÊNCIA:** lista de corte confiável (as correções das notas de versão apontam para isso), rapidez de modelagem e fechamentos automáticos.

### 4.2 Contraste com outras ferramentas (só ideias de usabilidade)

- **Mozaik** (marcenaria): editor de produto abre com duplo clique; a frente é dividida em seções de porta, gaveta, aberto e painel; internos por bandejas, prateleiras e divisórias; ajustes por móvel para laterais, escopo e rodapé; Otimizador de corte e etiquetas como adicional [F16]. Ideia: padrões de pé/rodapé definidos uma vez por projeto e sobrescritos por módulo.
- **Home Builder 5** (código aberto, complemento do Blender): armários ligam-se às paredes com encaixe inteligente e "preenchem as áreas livres" automaticamente; menu de contexto para trocar dimensões, interior e construção [F17]. Ideia: "preencher vão" automático (já existe em `montarFila`, falta gerar a sobra).
- **Sweet Home 3D + complemento Cabinet Maker** (livre): gera armários de 1/2 portas, gaveteiros, pia e torre de forno por parâmetros [F18, trecho de busca]. Ideia: assistente de poucos campos (já temos a biblioteca).

### 4.3 Tabela de lacunas Hestia x Promob

| Funcionalidade | Estado no Hestia | O que o Promob faz | Prioridade (marcenaria) | Esforço |
|---|---|---|---|---|
| Apagar peça/módulo sem confirmação | Confirma só no editor (`FamiliaPecaAcoes.tsx:75`); projeto apaga direto | Delete direto [F14] | Alta | P |
| Apagar porta de verdade | Volta ao recompilar (`caixariaCompilar.ts:193`) | Itens são ligados/desligados no painel de agregados [F5] | Alta | M |
| Gaveta respeita vão dividido | Atravessa (`caixaria.ts:239`) | Bug equivalente já corrigido nas notas 23.10 [F4b] | Alta | M |
| Medidas finais do módulo | Flexionar não persiste (`componentTool.ts:75`) | Painel de Propriedades com medidas exatas; limites no cadastro [F2] | Alta | M |
| Redimensionar por setas/ "dimensão máxima" | Gizmo Redimensionar (Tab) existe; sem "até o espaço livre" | Dimensão máxima + setas com incremento [F2] | Média | M |
| Tipos de redimensionamento (proteger laterais, cortar) | Tudo paramétrico por fórmula; sem escolha por usuário | Escalar/parametrizado/cortar [F3] | Média | G |
| Pés com geometria e quantidade | Só linha de ferragem (`caixariaCompilar.ts:286`) | Pés como agregado, inserção em vários módulos [F6] | Alta | M |
| Rodapé corrido / sapata | Rodapé recuado de 1 tábua | Rodapé "processa laterais" entre módulos [F8] | Alta | M a G |
| Tamponamento entre módulos / de projeto | Só 4 faces dentro da família | Editor de Tamponamentos com automático [F11] | Alta | G |
| Alinhar/distribuir módulos | Só "frente/profundidade" que redimensiona | Sem fonte pública para alinhar/distribuir (apenas o Configurador de Dimensões, avanços) | Alta | M |
| Encaixe magnético no vizinho | Existe, desligado por padrão (`encaixeModo.ts:7`) | Arrasto a planos de inserção [F1] | Média | P |
| Preencher sobra da fila | Número (`montarFila.ts:150`) | Sem fonte pública | Média | M |
| Tampo contínuo entre módulos | Tampo por módulo | Tampo contínuo automático [F8] | Média | M |
| Criar módulo do zero guiado | "Nova caixaria" cria 800x720x560 e o usuário monta vão a vão | Construtor de Armários com estruturas e abas [F4] | Alta | G |
| Plano de corte/etiquetas/lista | Existem (`planoCorte.ts`, `FamiliaListaEtiquetas.tsx`) | Cut Pro, otimizadores, máquinas [F12] | Média (já tem base) | M |
| Editar módulo já colocado "por dentro" | Só trocar valores (`ComponentProperties.tsx`) | Edição de itens/agregados no módulo [F5] | Média | G |
| IDs únicos de família | `fam_caixaria` fixo (`caixaria.ts:53`) | Itens vinculados por catálogo [F15] | Alta | P |

---

## 5. Proposta de fluxo ideal para o Hestia

### 5.1 Jornada do marceneiro em 10 passos

1. **Criar módulo em 2 minutos:** botão "Novo módulo" abre um assistente de uma tela: tipo (balcão, aéreo, torre, guarda-roupa, gaveteiro, estante, painel, mesa), medidas finais L/A/P, nº de prateleiras, nº de portas ou gavetas, pés/rodapé. Gera a árvore `Caixaria` certa (sem editar vão a vão).
2. **Medidas finais:** bloco "Medidas finais" no topo; o que está ali é o que vai para o projeto; prévia separada.
3. **Portas e gavetas respeitando vãos:** regras do §5.3; ferramenta "Remover" por clique; nenhuma peça `cx_*` reaparece.
4. **Pés e rodapé:** painel "Base do módulo": pés (altura, quantidade automática), sapata, rodapé recuado, nenhum; com 3D e lista.
5. **Salvar e carregar:** id único; "Atualizar módulos já colocados" explícito.
6. **Colocar no projeto:** arrastar da Biblioteca; encaixe na parede e no vizinho ligado.
7. **Posicionar e alinhar:** selecionar vários, Alinhar (frente, fundo, base, topo, esquerda, direita, centro) e Distribuir; guias visuais; um passo de desfazer.
8. **Tamponamentos e fechamentos:** "Fechar vãos" nos módulos selecionados: laterais expostas, topo contínuo, rodapé corrido, sobra da fila.
9. **Apagar e desfazer:** Delete direto; faixa com Desfazer.
10. **Fabricação:** lista de peças do projeto (todos os módulos, com lateral compartilhada), plano de corte, etiquetas, orçamento; peças de tamponamento e pés entram sozinhas.

### 5.2 Modelo de dados proposto (aditivo; nada existente muda de significado)

- `Familia.id`: passa a ser único por criação (`fam_<slug>_<hash curto>`); `Familia.revisao?: number` incrementa quando "Atualizar módulos já colocados".
- `Parametro` L/A/P: `padrao` é a medida final (já é). Novo `Familia.medidasFinais?`: **não criar**; reusar `padrao`.
- `RodapeCaixa` (`tiposCaixaria.ts:7`): `tipo: 'nenhum'|'recuado'|'pes'|'sapata'`; opcionais `pesQuantidade?: number|'auto'`, `pesAfastamento?: number`, `pesDiametro?: number`.
- `PreenchimentoVao.porta`: `cobertura?: 'vao'|'folhas'` (vazio = comportamento atual: cobre o vão); sem mudança em gavetas.
- Remoção: nenhuma lista nova de "excluídas"; a remoção edita a árvore.
- Projeto: `ComponentGroup.regras` ganha `'lateral-compartilhada-geometrica'` (opcional) e `ComponentGroup.fechamentos?: Array<{ id: string; lado: 'esquerda'|'direita'|'topo'|'rodape'|'sobra'; componenteId: Id }>`. Cada fechamento é um `Component` normal da família embutida `fam_painel_fechamento` (parâmetros L, A, P=espessura, material). Ids determinísticos `<grupoId>_fech_<lado>`; o comando "Fechar vãos" recria só esses ids.
- Comandos novos: `alignComponents { ids, modo, referencia }`, `distributeComponents { ids, eixo, modo }`, `closeComponentGaps { groupId, lados[] }`. Nenhum exige novo `SCHEMA_VERSION` (campos opcionais, como no merge anterior, `docs/retomada-moveis-no-teste.md`).

### 5.3 Regras de resolução

**Portas.**
1. A porta pertence a um vão e cobre a caixa inteira dele, inclusive quando o vão tem divisões internas (uma porta cobrindo vários compartimentos é válida).
2. Dividir um vão que tem porta não muda a porta; o painel diz "cobre N vãos" e oferece "Uma porta por vão" (copia para os filhos e limpa o pai).
3. Remover uma porta (clique + Delete, "Remover do vão" ou menu) limpa `preenchimento` do vão; peças e ferragens somem juntas e nada é recompilado de volta.
4. Estilo (giro 1/2, basculante, correr) e montagem (sobreposta/embutida) editáveis sem recriar.

**Gavetas.**
1. Só existem em vão folha. Largura útil da caixa = largura do vão - 2*(esp + 13 mm); frente = vão +- metade da divisória menos folga (sobreposta).
2. Ao dividir um vão com gavetas, o conjunto é copiado para cada filho (mesma quantidade e montagem) e o pai fica vazio.
3. Ao preencher com gavetas um vão que já tem divisão, a ação recusa com "divida primeiro ou escolha um sub-vão" ou aplica a cada folha (modo escolhido pelo usuário).
4. Aviso quando a largura útil sai da faixa viável.

**Divisórias e prateleiras.**
1. Cada item de divisão tem um sub-vão de cada lado; remover um item funde os dois sub-vãos e herda o preenchimento do primeiro que tiver.
2. Posições relativas (`proporcional`, `fixo_inicio`, `fixo_fim`) continuam valendo; mudar L/A recalcula tudo sem perder preenchimentos.
3. `recuoFrente` continua por item; a frente de gaveta e porta não depende dele.

**Pés e rodapé.** Eles não participam do vão útil; o corpo sobe `h_pe`; `sapata` e `recuado` são peças de MDF; `pes` são blocos com `repetir`.

**Alinhar/distribuir.** Operam sobre a caixa local dos módulos já resolvida (`encaixeProjeto.caixaLocalDoComponente`) em metros; módulos com rotação não paralela são ignorados com aviso (como `frentesParalelas` já faz).

---

## 6. Roadmap da 0.2.7

| Fase | Entrega | Tipo | Depende de | Esforço | Critério de aceite (testável) |
|---|---|---|---|---|---|
| A1 | Apagar direto no editor (§3.6) | Correção rápida | nada | P | Delete remove no mesmo evento e `podeDesfazer`; sem `alertdialog` |
| A2 | `removerPecaCaixaria` (§3.1) | Correção | nada | M | Porta removida não volta após `dividirVao`, `alterarEstruturaCaixaria`, `definirTampoCaixaria` |
| A3 | Empurrar/limpar preenchimento ao dividir + segurança na compilação (§3.2) | Correção | A2 (mesmo arquivo) | M | Valores do aceite do §3.2 (divisória em 391 a 409 mm; frente esquerda até 398,5 mm) |
| A4 | Ids únicos de família + aviso ao sobrescrever (§3.4 item 3-4) | Correção | nada | P | Duas "Nova caixaria" têm ids diferentes; carregar a segunda não altera instâncias da primeira |
| B | Medidas finais (§3.4 itens 1-2, 5): bloco, "Usar prévia como padrão", aviso de faixa | Funcionalidade nova | A4 | M | L=1200 no editor -> caixa colocada 1,2 m |
| C | Pés/sapata com geometria, lista e orçamento; botão na faixa (§3.3) | Funcionalidade | A3 (árvore estável) | M | `cx_pe_*` com 4 peças em 800x560 e 6 em 800x600 (regra do §3.3); aparece em `listaPecas`; ferragem igual à geometria |
| D1 | Motor `alinharCorpos`/`distribuirCorpos` + comandos + UI | Funcionalidade | nada | M | Alinhar duas vezes = mesma pose; frente/fundo/base em módulos de P/A diferentes com valores literais |
| D2 | Encaixe de vizinho padrão (decisão do dono) + guia visual | Ajuste | D1 | P | Arrastar módulo até 20 mm do vizinho encosta em 0 mm no padrão |
| E1 | Fechar vãos: laterais expostas, topo contínuo, rodapé corrido | Funcionalidade nova, grande | C, D1 | G | Dois módulos lado a lado: 1 rodapé corrido, laterais internas removidas da lista |
| E2 | Sobra da fila vira painel de enchimento | Funcionalidade | E1 | M | `montarFila` com sobra de 60 mm cria 1 componente `fam_painel_fechamento` L=60 |
| F1 | Assistente "Módulo em 2 minutos" | Funcionalidade nova | A2, A3, B, C | G | Do clique ao carregar no projeto em <= 6 interações; gera árvore equivalente à manual |
| F2 | Faixa do editor reorganizada, editar módulo colocado por dentro | Grande | F1 | G | Duplo clique em móvel abre o editor com a família e atualiza só as instâncias escolhidas |

Observações: A1 a A4 podem ir em uma única rodada sem tocar o motor numérico; B e C são independentes entre si; E depende de decisão de produto (§7). Rodar só vitest das pastas `packages/model/src/familia`, `packages/engine/src/componentes`, `apps/web/src/ui/familia`, `packages/tools/src` (uma de cada vez), conforme as regras do executor.

---

## 7. Perguntas ao dono (mudam a decisão)

1. **Porta sobre vão dividido:** a porta deve continuar cobrindo vários compartimentos (como hoje) ou ser dividida automaticamente em uma por vão? (muda a regra do §5.3)
2. **Gaveta largura mínima/máxima:** quais limites reais de largura (mm) por tipo de corrediça devem gerar aviso/bloqueio?
3. **Pés:** padrão de quantidade (4 nos cantos, +1 a cada 800 mm de largura e 600 mm de profundidade?) e altura regulável (100 a 150 mm)? Precisa de sapata contínua e rodapé corrido já na 0.2.7?
4. **Medida final x prévia:** "Flexionar" deve virar só prévia (nome e aviso novos) ou deve passar a gravar a medida final automaticamente?
5. **Atualizar módulos já colocados:** ao carregar uma família editada, o padrão deve criar versão nova (módulos antigos intactos) ou atualizar todos? Quer a pergunta apenas quando houver instâncias?
6. **Encaixe no vizinho padrão:** trocar o padrão de "Só parede" para "Parede + vizinho" (arrastar e colar) ou manter e só facilitar o botão?
7. **Fechamentos:** devem ser automáticos ao colocar/mover módulos (como o Promob, só em cadastro) ou só por comando "Fechar vãos" (previsível, desfazível)?
8. **Lateral compartilhada:** o corte deve realmente remover a lateral duplicada de módulos encostados (muda a lista de corte) ou continua só no orçamento?
9. **Apagar:** concorda com "apagar direto + faixa Desfazer" também para "Meus modelos" e catálogo, e com confirmar só ao apagar família em uso?
10. **Biblioteca:** o foco da 0.2.7 é o marceneiro criar módulo do zero (assistente) ou melhorar os módulos de cozinha/closet existentes? Muda a ordem da Fase F.

---

## 8. Fontes

Fatos abertos pela ferramenta (página lida):
- F2 Redimensionar módulos (3 formas, limites por plano): https://suporte.promob.com/hc/articles/31121256169361
- F5 Agregados manuais (Painel de Ferramentas - Agregados): https://suporte.promob.com/hc/articles/31120954236945
- F7 Estruturas do cadastro (componentes Rodapé/Acabamento/pés; variáveis): https://suporte.promob.com/hc/articles/31123530327441
- F8 Funções automáticas (rodapé entre módulos, tampo contínuo): https://suporte.promob.com/hc/articles/31123437553809
- F11 Editor de Tamponamentos: https://suporte.promob.com/hc/articles/31120773421969
- F4b Notas de versão do Construtor de Armários (frentes e divisórias entre gavetas, recuo de prateleiras): https://suporte.promob.com/hc/articles/31123124778257
- F12 Promob Cut Pro (plano de corte, etiquetas, lista de compras, máquinas): https://suporte.promob.com/hc/en-us/articles/31123216845329
- F16 Mozaik, Product Editor, otimizador, etiquetas: https://www.mozaiksoftware.com/products/mozaik-manufacturing
- F17 Home Builder (complemento Blender, código aberto): https://creativedesigner3d.github.io/home_builder_docs (repositório: https://github.com/CreativeDesigner3D/home_builder_5)

Fatos que vieram só de trecho de resultado de busca (a página não foi aberta ou retornou 404 na leitura; tratar como indício):
- F1 Inserção por planos de inserção, Ctrl+T: https://suporte.promob.com/hc/pt-br/articles/360049747553
- F3 Redimensionamento por módulo e tipos: https://suporte.promob.com/hc/pt-br/articles/360046971914 (outras candidatas: https://suporte.promob.com/hc/articles/31112621204881)
- F4 Construtor de Armários e criação de vãos: https://suporte.promob.com/hc/pt-br/articles/360047852873 e https://suporte.promob.com/hc/pt-br/articles/360060224833
- F6 Pés no módulo e Inserção Automática: https://suporte.promob.com/hc/pt-br/articles/360062437233-KB-Dica-Promob-Como-inserir-p%C3%A9s-no-m%C3%B3dulo
- F11b Atributo de tamponamento automático: https://suporte.promob.com/hc/pt-br/articles/18196828831507
- F14 Remover módulos (Delete) e atalhos: https://suporte.promob.com/hc/pt-br/articles/360057897633 e https://suporte.promob.com/hc/pt-br/articles/360044718694
- F15 Variáveis e editor de fórmulas: https://suporte.promob.com/hc/pt-br/articles/360047966273
- F13 Correções plano de corte x lista de compras x etiquetas: https://suporte.promob.com/hc/articles/31120423733137
- Configurador de Dimensões (avanços de frente/base/fundo; não existe no Lite): resultados da busca em https://suporte.promob.com/hc/es/articles/1500003427021 e https://suporte.promob.com/hc/articles/31119759259153 (a segunda abriu só notas de versão antigas)
- F16b Mozaik, ordem de perguntas antes de construir (altura de rodapé): https://mozaik.support.cyncly.com/hc/en-us/articles/44831885477905
- F18 Complemento Cabinet Maker do Sweet Home 3D: https://sourceforge.net/p/sweethome3d/plug-ins/66/

Sem fonte pública encontrada: confirmação ao apagar e atalho de desfazer no Promob; passo a passo de criar módulo do zero; seleção de peça dentro do módulo; ferramenta pública de alinhar/distribuir módulos; opinião de marceneiros sobre lista de corte.

Nenhum texto, imagem ou nome de arquivo protegido foi copiado; tudo acima foi descrito com palavras próprias.


---

## 9. Decisões do dono e escopo revisado (2026-11-19, rodada 2)

**Escopo: SÓ o editor de famílias/componentes (ambiente 3D que ele já tem). Nada muda no projeto: o que existe no projeto "já está bom".** Isto SUBSTITUI o que as seções 5 e 6 dizem sobre comandos de projeto.

### 9.1 O que sai
- **Assistente "Módulo em 2 minutos" (F1) e "editar módulo colocado por dentro" (F2): fora.**
- **Comandos de projeto fora:** `alignComponents`, `distributeComponents`, `closeComponentGaps`, `ComponentGroup.fechamentos` e `regras` novas. O projeto não é tocado.

### 9.2 Respostas às perguntas
1. **Apagar:** direto, com Ctrl+Z, no editor (e também em "Meus modelos" e catálogo, com confirmação só para família em uso, conforme proposta §7-9). OK.
2. **Rotação dos módulos aninhados:** só múltiplos de 90° (como hoje). OK.
3. **Fechamento (tamponamento):** por **comando**, previsível e desfazível; nunca automático ao mover.
4. **Lateral compartilhada:** ao encostar um módulo no outro **a lateral duplicada FICA** (nas listas de peças e de corte), pois só estão encostados. O **tamponamento entra para englobar toda a face alinhada** do conjunto. Não remover laterais.
5. **Pés:** padrão de quantidade **configurável** (proposta: 4 nos cantos, +1 a cada 800 mm de largura e 600 mm de profundidade, altura regulável 100 a 150 mm). Opções de tipo de base: pé comum; **pé como PEÇA ÚNICA de MDF em todo o sentido escolhido** (sapata contínua, na largura ou na profundidade); **pé com roldana (rodízio)**; **pés específicos para móveis (armários e similares)**: modelos de catálogo.

### 9.3 Roadmap revisado (só editor)

| Fase | Entrega (dentro do editor de famílias) | Tipo | Depende de | Esforço | Critério de aceite |
|---|---|---|---|---|---|
| A1 | Apagar direto + Ctrl+Z (editor, Meus modelos, catálogo); confirmar só família em uso | Correção | nada | P | Delete remove no mesmo evento e `podeDesfazer`; sem `alertdialog` |
| A2 | `removerPecaCaixaria`: remover porta/prateleira/tampo/tamponamento remove também o preenchimento | Correção | nada | M | Porta removida não volta após `dividirVao`, `alterarEstruturaCaixaria`, `definirTampoCaixaria` |
| A3 | Dividir vão com preenchimento: empurrar/limpar; compilação segura | Correção | A2 | M | Gaveta não atravessa a divisória (valores do §3.2) |
| A4 | Ids únicos de família + aviso ao sobrescrever | Correção | nada | P | Duas "Nova caixaria" com ids diferentes |
| B | Medidas finais (bloco "Medidas finais", "Usar prévia como padrão", aviso de faixa) | Funcionalidade | A4 | M | L=1200 no editor -> 1,2 m colocado |
| C1 | **Base do módulo:** pés comuns configuráveis (quantidade automática por regra, altura), com geometria, lista e orçamento | Funcionalidade | A3 | M | `cx_pe_*` 4 peças em 800x560 e 6 em 800x600 (regra §3.3) |
| C2 | **Sapata de MDF contínua** (peça única na largura ou profundidade escolhida), **pé com roldana** e **pés de catálogo para armários** | Funcionalidade | C1 | M | Sapata = 1 peça de comprimento L (ou P); roldana com altura e carga no catálogo |
| D1 | **Montagem no 3D do editor:** módulos aninhados selecionáveis no 3D, gizmo Mover/Redimensionar (Tab), encaixe no vizinho (encostar frente/fundo/base), guias visuais, grava deslocamento do aninhado | Funcionalidade | nada | M a G | Arrastar um aninhado até 20 mm do outro encosta em 0 mm; um passo de desfazer |
| D2 | **Alinhar e distribuir** aninhados no editor (frente, fundo, base, topo, esquerda, direita, centro; espaços iguais) | Funcionalidade | D1 | M | Alinhar duas vezes = mesma pose; valores literais |
| E1 | **Tamponamento por comando "Fechar":** painéis de fechamento (laterais expostas, topo contínuo, rodapé corrido) como peças da PRÓPRIA família, englobando toda a face alinhada do conjunto; lateral duplicada permanece | Funcionalidade, grande | C1, D1 | G | Dois módulos lado a lado: 1 painel de topo contínuo e 1 rodapé corrido; laterais duplicadas mantidas; peças na lista de corte |

Observações: A1 a A4 numa única rodada; B, C e D são independentes entre si; E depende de D e C. Rodar só vitest das pastas `packages/model/src/familia`, `packages/engine/src/componentes`, `apps/web/src/ui/familia`, `packages/render/src/familia`, uma de cada vez, conforme as regras do executor.
