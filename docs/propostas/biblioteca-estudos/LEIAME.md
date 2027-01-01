# Biblioteca de componentes e criador de móveis: estudos e plano de retomada

Esta pasta guarda os estudos, as imagens, as ferramentas e o plano para terminar o trabalho na biblioteca 3D e no criador de
móveis do Hestia. Foi escrita para ser lida sozinha: quem chegar aqui sem outro contexto consegue continuar. Estado de
01/01/2027.

Nada disto está na `main`. O ramo desta pasta, `proposta/biblioteca-estudos`, sai de `feat/biblioteca-integrada` e só acrescenta
documentação.

## Onde está cada coisa

| Ramo | Commit | O que tem | Situação |
| --- | --- | --- | --- |
| `main` | `130bc6684` | Hestia 0.3.0, 467 modelos | Não mudou |
| `feat/biblioteca-integrada` | `72808fccd` | Os quatro lotes de peças refeitas e as correções do criador, 478 modelos | Pronto e testado inteiro |
| `feat/faltantes-banho-cozinha` | `bfe3c7f4e` | 16 modelos novos de banheiro, cozinha e lavanderia | Pronto, falta juntar |
| `feat/faltantes-quartos-sala` | `0c77652fd` | 7 modelos novos de quarto, sala e escritório | Pronto, falta juntar |
| `feat/faltantes-cobertura-entrada` | `36cdbd4d6` | 9 modelos novos de cobertura e entrada | Pronto, falta juntar |
| `feat/faltantes-externo-escala` | em andamento | Veículos, pessoas e quintal | Incompleto; ver "O que falta" |
| `proposta/criador-avancado` | `b80a8a2c7` | Proposta do modo Avançado do criador e protótipo que roda no navegador, em `docs/propostas/criador-avancado` | Proposta, para avaliar |

Os ramos `feat/biblioteca-realista`, `-cozinha-lavanderia`, `-banheiro`, `-marcenaria` e `feat/criador-correcoes` já estão dentro
de `feat/biblioteca-integrada`. Servem só de histórico.

## O que esta pasta tem

- `estudos/`: os sete estudos, em texto completo.
- `imagens/`: 72 imagens, todas geradas pelo nosso próprio traçador a partir das peças do Hestia.
  - `lotes/`: antes e depois dos quatro lotes e as peças novas das três frentes.
  - `estudo-inicial/`: como a biblioteca estava na `main`.
  - `proposta-avancado/`: os quadros da proposta do modo Avançado.
  - `versoes-anteriores/`: primeiras versões, antes dos ajustes de desenho.
- `ferramentas/`: os scripts que geram as imagens e conferem medidas, fita, chapa e edição no criador.
- `notas-tecnicas.md`: o que foi aprendido no código e nos testes, para não redescobrir, e os ids dos 32 modelos novos.

O que ficou de fora, de propósito: fotos de produtos de outras marcas, que aparecem só como link nos estudos, e uma cópia das texturas
do catálogo, que já estão em `apps/web/public/texturas-basicas` com licença CC0. O protótipo do modo Avançado está no ramo dele.

## O que já foi feito

1. **Lote 1, estofados e móveis de madeira:** sofás, poltrona, camas, beliche, cadeiras, banquetas, 15 modelos de mesa, aparador,
   mesas de escritório e conjuntos. Estrutura por dentro como na oficina.
2. **Lote 2, cozinha e lavanderia:** nove aparelhos refeitos e peças novas (depurador, secadora, condensadora).
3. **Lote 3, banheiro:** nove peças refeitas e oito novas.
4. **Lote 4, marcenaria:** guarda-roupas, closet, racks, painéis, gabinetes, torre de forno (nicho vazio) e prateleiras, com fita de
   borda e chapa corrigidas em toda a biblioteca.
5. **Criador de móveis:** veio da madeira na tela, fórmulas com vírgula nos pontos, nome certo dos lados da fita, fita em todas as
   bordas à vista, peça nova que não apaga outra salva, lista sem peça em dobro, e chapa em portas e fundos.
6. **32 modelos novos** nas três frentes prontas:
   - Banheiro, cozinha e lavanderia: quatro barras de apoio, dois exaustores, cabide, cabideiro de ganchos, saboneteira, dispenser,
     purificador de água, filtro de barro, tanquinho e três varais.
   - Quartos, sala e escritório: cadeira de escritório, berço, penteadeira, tapete, quadro, rede e persiana rolô.
   - Cobertura e entrada: coletor solar, boiler, placa fotovoltaica, inversor, padrão de entrada de energia, carregador veicular,
     videoporteiro externo e interno e câmera.

## O que falta, nesta ordem

1. **Terminar a quarta frente** (veículos, pessoas e quintal), no ramo `feat/faltantes-externo-escala` ou em `wip/faltantes-*`. O
   arquivo `ESTADO.md` dela diz onde parou.
2. **Juntar as quatro frentes** num ramo separado, por exemplo `feat/biblioteca-completa`, a partir de `feat/biblioteca-integrada`.
   Conflitos esperados e como resolver: seção "Como juntar".
3. **Refazer contagens e impressões** de teste, também em "Como juntar".
4. **Rodar a bateria completa** uma vez e comparar as falhas com a `main`.
5. **Abrir o aplicativo e olhar na tela.** Ninguém fez isso ainda: tudo foi conferido pelo código e por imagens geradas fora do
   Hestia. Os comandos estão em "Como abrir".
6. **Atualizar a lista de modelos** (`estudos/03-lista-de-modelos-3d.md`) com o total novo.
7. **Decidir** se e quando vai para a `main`. Até lá, tudo fica nos ramos.

## Como abrir no PC, sem tocar na sua pasta de trabalho

Na pasta do Hestia:

```
git fetch origin
git worktree add ../hestia-biblioteca origin/feat/biblioteca-integrada
cd ../hestia-biblioteca
npm ci
npm run dev -w @hestia/web -- --port 5199
```

Abra `http://localhost:5199`. A porta é outra para não misturar os dados salvos no navegador. Para ver uma das frentes, troque o nome
do ramo. Ao terminar: `git worktree remove ../hestia-biblioteca`.

O que olhar: uma peça de cada lote, **Editar componente** numa mesa, o campo **Veio da madeira** no modo Avançado e a **Lista de
peças** de um armário.

## Como juntar

```
git switch -c feat/biblioteca-completa origin/feat/biblioteca-integrada
git merge --no-ff origin/feat/faltantes-banho-cozinha
git merge --no-ff origin/feat/faltantes-quartos-sala
git merge --no-ff origin/feat/faltantes-cobertura-entrada
git merge --no-ff origin/feat/faltantes-externo-escala
```

| Arquivo | O que fazer |
| --- | --- |
| `packages/model/src/familia/biblioteca/index.ts` | Manter as linhas das quatro frentes: cada uma liga só o seu agregador |
| `packages/engine/src/componentes/__snapshots__/resolverCorpos.test.ts.snap` | Ficar com um lado e refazer: `npx vitest run -u packages/engine/src/componentes/resolverCorpos.test.ts`. Conferir que só entraram linhas novas |
| `tests/ifc-export/biblioteca-classes.json` | Refazer com a variável `HESTIA_GRAVAR_TABELA_IFC=1` no teste que lê a tabela |
| `familiasNovas.test.ts`, `paletaFamiliasNovas.test.ts`, `sceneBiblioteca.test.ts` | Somar as contagens dos dois lados |
| `conectores.test.ts`, `bibliotecaMep.motor.test.ts` | Manter as entradas dos dois lados |

Depois: `npm run typecheck`, `npx eslint .`, `node scripts/check-units.mjs`, `node scripts/check-boundaries.mjs`, `npm run build` e a
bateria. Numa máquina de 4 núcleos, rode em partes, uma por vez: `npx vitest run --shard=1/10 --maxWorkers 4`. O teste de estresse
regrava `docs/familias-parametricas/ESTRESSE-ELETRICA.md`; desfaça com `git checkout docs` antes de gravar.

## Resultado dos testes até aqui

- `feat/biblioteca-integrada` em `72808fccd`, bateria completa: 45.967 testes passaram e 3 falharam. Duas falham igual na `main`
  (`corposOtimizacao`, cama do gerador, e o desenho 2D da araucária). A terceira mede velocidade
  (`estresseEletricaFluidez`) e passa sozinha.
- As três frentes prontas rodaram só os testes da biblioteca, do criador e da lista de corte. A única falha que se repetiu sozinha foi a
  da cama do gerador.
- Não rodados: testes de ponta a ponta, `ifc:bsi`, `ifc:quality` e a tela.

## Decisões em aberto

- **Portas iguais de cores diferentes** viram uma linha só na lista de peças, com a primeira cor. A correção está pronta em
  `proposta/criador-avancado`, pasta `correcao-separar-por-cor`. É uma linha, mas no motor em TypeScript.
- **Desconto da fita no plano de corte:** a conta tira a espessura do lado errado. Uma porta de 700 × 400 mm com fita de 2 mm nos lados
  compridos sai 696 × 400, e o certo é 700 × 396. Já é assim na `main` (`medidaDeCorteDaLinha`, em `planoCorte.ts`). A conta nova deve
  ser feita em Rust. Até corrigir, não corte pelas medidas da lista.
- **Largura da fita:** a padrão tem 22 mm e não cobre bordas de 25 e 30 mm. Falta um item mais largo no catálogo.
- **Protótipo do modo Avançado:** falta dizer se o jeito de montar ficou natural. Só depois disso começa a etapa 1 da proposta.
- **Conjuntos de mesas** não acompanham a mudança feita na mesa. Mexe no motor; ficou para depois da migração para Rust.

## Defeitos deixados para o fim

- **Peças de parede entram na parede** quando postas com clique: cortina, espelheira, TV, split, prateleira e painel de TV. Só a
  categoria `loucas` encosta pelo fundo, em `pecasHospedadas.ts`. Já é assim na `main`.
- **Cama do gerador:** o teste `corposOtimizacao` falha, e o arquivo exportado passa do tamanho que o Hestia aceita abrir.
- **Miniaturas:** o teste `miniaturaMep`, "TODA família", passa do limite de 5 segundos em máquina lenta.
- **Corpo com `furar`** não pode ser editado no criador, porque a edição valida o corpo sozinho.
- **Laterais antigas sem corpo 3D** mostram o veio da madeira deitado, por exemplo na torre de forno.
- **Cooktop da cozinha automática** fica 12 mm acima da bancada (`molhados.ts`, cota 0,862 no lugar de 0,850).
- **Saboneteira e dispenser** demoram a gerar a malha (490 ms e 163 ms).
- Os demais itens estão em `estudos/04-o-que-melhorar-no-criador.md`.

## Regras do projeto para quem continuar

- Nada na `main` sem aprovação do dono do projeto.
- Conta nova de geometria é em Rust. TypeScript fica para interface e para os dados da biblioteca.
- Dos outros projetos, só a ideia. Nenhum código, malha ou textura copiada, qualquer que seja a licença.
- Peça montada como na oficina: estrutura, chapa, fita, folga e ferragem de verdade.
- Desenho só muda com referência de produto real. Sem referência, fica o desenho antigo.
- Ids, parâmetros e medidas nominais das famílias não mudam.
