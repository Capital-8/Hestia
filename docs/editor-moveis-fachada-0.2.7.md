# Editor de móveis: fachada independente e seleção de espaço (0.2.7)

## Selecionar

A ferramenta Selecionar tem três alvos (botões no canto do 3D; Tab alterna):

- **Peça** (padrão): o clique seleciona a peça. No vazio de dentro do móvel (onde o fundo cobre o interior visto de frente) o clique seleciona o **espaço**. Clicar numa porta seleciona a peça e a **parte da fachada** dela.
- **Espaço**: o clique ignora todas as peças e seleciona o espaço sob ele. Clicar de novo no espaço selecionado sobe para o espaço pai, até o móvel inteiro. `Alt`+clique faz isto em qualquer alvo.
- **Fachada**: o clique seleciona a parte da frente sob ele (porta ou área aberta).

`Esc` sobe um nível: parte da fachada, depois nada; peça, depois o espaço onde foi o clique; espaço, depois o espaço pai; móvel inteiro, depois nada. `Delete` apaga a parte da fachada selecionada ou esvazia o espaço selecionado. A barra de status mostra a dica do alvo ativo.

Decisão pura em `apps/web/src/ui/familia/selecaoClique.ts`; o 3D entrega a "sonda" do clique (peça, espaço, ponto da fachada) em `packages/render/src/familia/visualizador.ts`.

## Fachada

A fachada (frentes por área) é independente do interior: uma porta pode cobrir qualquer número de prateleiras e divisórias.

- **Desenhar porta** (P): arrasta um retângulo na frente; o fantasma verde mostra as cotas (largura, altura, distâncias da esquerda, da base, da direita e do topo); vermelho com o motivo se não vale. Soltar cria os cortes que faltam e a porta, num passo de desfazer. Um clique sem arrastar põe a porta na parte da frente sob o clique. Folhas (1, 2, 3 ou outro número), lado da dobradiça, sobreposição e folga ficam no painel.
- **Dividir frente** (D): a guia segue o mouse; clicar cria o corte (horizontal ou vertical; `Shift` inverte); arrastar um corte existente o move; `Delete` apaga o corte sob o mouse.
- Snap: faces das prateleiras e divisórias, bordas, cortes já feitos e grade de 10 mm (`Alt` desliga; `Shift` usa 1 mm). Uma borda que cai na espessura de uma prateleira vai para a face dela.
- **Sobreposição** (`sobreposta` cobre a lateral, `meia`, `embutida`) e **folga** por porta, com padrão do móvel (registro de frentes). Medidas na compilação: sobreposta 2 mm da face de fora; meia na metade da espessura da lateral; embutida a 18 mm + folga, em y = 0.
- Partes: dividir ao meio, juntar duas partes vizinhas, apagar (vira área aberta), pôr porta numa área aberta.
- O registro criado por estas ferramentas leva `origem: 'fachada'`: as ferramentas Porta e Gavetas por espaço continuam valendo, com a gaveta completa (caixa e corrediça). Se uma porta da fachada cobre gavetas de um espaço, o painel avisa.

## Compatibilidade

Projetos antigos abrem iguais: nada muda sem a fachada. As portas por espaço continuam como estão; o painel oferece "Converter as portas dos espaços para a fachada" (passo único de desfazer). Basculantes não migram.

## Fica para a 0.2.8

- Gaveta completa na fachada (caixa e corrediça atrás da frente, evitando colisão com prateleiras).
- Vista frontal 2D editável; fantasma da fachada com folgas e sobreposição aplicadas; unificar totalmente as portas por espaço com a fachada.

## Camadas e painel contextual (E3)

A faixa do editor tem cinco abas de camada; cada uma mostra só as suas ferramentas, em ícones com dica. Cada ferramenta existe numa só camada (lista pura em `apps/web/src/ui/familia/camadas.ts`).

- **Caixa**: Selecionar (peça), Tampo e Recorte. No painel do móvel: medidas usuais, laterais/base/topo, fundo, tampo e rodapé/pés.
- **Interior**: Selecionar (espaço), Prateleira, Divisória, Gavetas, Cabideiro, Ripado e Sapateira. Nicho: selecionar o espaço e Esvaziar.
- **Fachada**: Selecionar (parte da frente), Desenhar porta e Dividir frente. Os modos antigos (Porta por espaço, Frente por espaços) só aparecem no Avançado.
- **Acabamento**: Lateral de acabamento, Catálogo e Fonte de luz. Material, fita e ferragens por clique ainda são espaços reservados.
- **Montagem**: Aninhar módulo, Lista de peças, Salvar como meu modelo, Abrir e salvar, Carregar no projeto; no Avançado, Parâmetros, Tipos e Encaixe.

O painel de propriedades responde ao que está selecionado: peça, espaço, parte da frente, módulo aninhado, ou o móvel inteiro (então, o da camada ativa). Com uma ferramenta ativa, as opções dela vêm primeiro. O interruptor **Básico/Avançado** (guardado no navegador) esconde fórmulas, ids, usinagens, vínculo com a caixaria, linhas de corte, registro de frentes, prévia e detalhes dos pés, do fundo e do tampo; o Avançado reabre tudo. Os atalhos H, V, P e D levam a faixa à camada da ferramenta.
