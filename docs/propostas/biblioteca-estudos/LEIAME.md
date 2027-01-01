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
| **`feat/biblioteca-completa`** | `45fbc6d5c` | **Tudo junto: os quatro lotes, as correções do criador e as quatro frentes, 522 modelos** | Inteiro e compilando; bateria completa **não terminada** |
| `feat/biblioteca-integrada` | `72808fccd` | Os quatro lotes de peças refeitas e as correções do criador, 478 modelos | Já está dentro do de cima |
| `feat/faltantes-banho-cozinha` | `bfe3c7f4e` | 16 modelos novos de banheiro, cozinha e lavanderia | Já está dentro de `feat/biblioteca-completa` |
| `feat/faltantes-quartos-sala` | `0c77652fd` | 7 modelos novos de quarto, sala e escritório | Já está dentro de `feat/biblioteca-completa` |
| `feat/faltantes-cobertura-entrada` | `36cdbd4d6` | 9 modelos novos de cobertura e entrada | Já está dentro de `feat/biblioteca-completa` |
| `feat/faltantes-externo-escala` | `578604fe3` | 12 modelos novos: carros, moto, scooter, bicicleta, pessoas, pergolado e ombrelones | Já está dentro de `feat/biblioteca-completa` |
| `proposta/criador-avancado` | `b80a8a2c7` | Proposta do modo Avançado do criador e protótipo que roda no navegador, em `docs/propostas/criador-avancado` | Proposta, para avaliar |

Os ramos `feat/biblioteca-realista`, `-cozinha-lavanderia`, `-banheiro`, `-marcenaria` e `feat/criador-correcoes` já estão dentro
de `feat/biblioteca-integrada`. Servem só de histórico.

## O que esta pasta tem

- `estudos/`: os sete estudos, em texto completo.
- `imagens/`: 94 imagens, todas geradas pelo nosso próprio traçador a partir das peças do Hestia.
  - `lotes/`: antes e depois dos quatro lotes e as peças novas das quatro frentes.
  - `estudo-inicial/`: como a biblioteca estava na `main`.
  - `proposta-avancado/`: os quadros da proposta do modo Avançado.
  - `versoes-anteriores/`: primeiras versões, antes dos ajustes de desenho.
- `ferramentas/`: os scripts que geram as imagens e conferem medidas, fita, chapa e edição no criador.
- `notas-tecnicas.md`: o que foi aprendido no código e nos testes, para não redescobrir, e os ids dos 44 modelos novos.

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
6. **44 modelos novos** nas quatro frentes, já juntas em `feat/biblioteca-completa`:
   - Banheiro, cozinha e lavanderia: quatro barras de apoio, dois exaustores, cabide, cabideiro de ganchos, saboneteira, dispenser,
     purificador de água, filtro de barro, tanquinho e três varais.
   - Quartos, sala e escritório: cadeira de escritório, berço, penteadeira, tapete, quadro, rede e persiana rolô.
   - Cobertura e entrada: coletor solar, boiler, placa fotovoltaica, inversor, padrão de entrada de energia, carregador veicular,
     videoporteiro externo e interno e câmera.
   - Garagem, escala e quintal: três carros, moto, scooter, bicicleta, homem, mulher, criança, pergolado e dois ombrelones. Detalhes em
     `docs/propostas/faltantes-externo-escala/ESTADO.md`, no ramo da junção.

## O que falta, nesta ordem

O trabalho foi parado em 01/01/2027, a pedido do dono do projeto. Nada ficou pela metade nos ramos: o que falta é conferir.

1. **Rodar a bateria completa** em `feat/biblioteca-completa` e comparar as falhas com a `main`. Foi interrompida na primeira de dez
   partes; ver "Resultado dos testes". Use `ferramentas/bateria-em-partes.sh`.
2. **Rodar sozinhos os dois testes que estouraram o tempo** nessa parte: `corposDaLista.test.ts` e `familiaMiniatura.test.ts`, em
   `apps/web/src/ui/familia`. Se passarem de 5 segundos também sozinhos, as peças pesadas precisam ser aliviadas.
3. **Abrir o aplicativo e olhar na tela.** Ninguém fez isso ainda: tudo foi conferido pelo código e por imagens geradas fora do
   Hestia. Os comandos estão em "Como abrir".
4. **Aliviar as peças pesadas, se a tela ficar lenta.** Cada carro tem de 67 a 69 mil triângulos, a moto 72 mil e a cadeira de
   escritório até 53 mil. Nos carros e nas pessoas, baixar `subdivisao` de 2 para 1 é o caminho mais curto.
5. **Responder às decisões em aberto** e corrigir os defeitos deixados para o fim, nas seções abaixo.
6. **Decidir** se e quando vai para a `main`. Até lá, tudo fica nos ramos.

## Como abrir no PC, sem tocar na sua pasta de trabalho

Na pasta do Hestia:

```
git fetch origin
git worktree add ../hestia-biblioteca origin/feat/biblioteca-completa
cd ../hestia-biblioteca
npm ci
npm run dev -w @hestia/web -- --port 5199
```

Abra `http://localhost:5199`. A porta é outra para não misturar os dados salvos no navegador. Ao terminar: `git worktree remove ../hestia-biblioteca`.

O que olhar: uma peça de cada lote, um carro, uma pessoa e a cadeira de escritório, **Editar componente** numa mesa, o campo **Veio da madeira** no modo Avançado e a **Lista de
peças** de um armário.

## Como foi juntado, e como refazer

`feat/biblioteca-completa` sai de `feat/biblioteca-integrada` e recebeu as quatro frentes, uma junção para cada. Os ramos das frentes não
mudaram. Se for preciso juntar de novo, ou trazer uma `main` mais nova, os conflitos esperados são estes:

| Arquivo | O que fazer |
| --- | --- |
| `packages/model/src/familia/biblioteca/index.ts` | Manter as linhas dos dois lados: cada frente liga só o seu agregador |
| `packages/engine/src/componentes/__snapshots__/resolverCorpos.test.ts.snap` | Manter as entradas dos dois lados, depois `npx vitest run -u packages/engine/src/componentes/resolverCorpos.test.ts`. Conferir que nenhuma impressão antiga mudou |
| `tests/ifc-export/biblioteca-classes.json` | Manter as linhas dos dois lados, ou refazer com `HESTIA_GRAVAR_TABELA_IFC=1` |
| `familiasNovas.test.ts`, `paletaFamiliasNovas.test.ts` | Somar as contagens. Hoje: 56 equipamentos e 39 louças na paleta |
| `conectores.test.ts`, `bibliotecaMep.motor.test.ts` | Manter as entradas dos dois lados |

Depois: `npm run typecheck`, `npm run lint`, `npm run build` e a bateria, com `ferramentas/bateria-em-partes.sh`. O teste de estresse
regrava `docs/familias-parametricas/ESTRESSE-ELETRICA.md` e os de tradução regravam `reports/i18n`; desfaça antes de gravar.

## Resultado dos testes até aqui

**`feat/biblioteca-completa`, em `45fbc6d5c`:**

- **Passaram:** checagem de tipos, lint sem erros, regras do repositório e build da web.
- **Testes da biblioteca, do motor de componentes e da exportação IFC:** 113 arquivos, 6.891 testes, 6 falhas na primeira rodada.
  - Duas eram contagens a somar: corrigidas, e os testes passaram.
  - Três eram de tempo, com a máquina cheia, e passaram sozinhas: cadeira de escritório e mesa com cadeiras em `biblioteca.test.ts`, e
    `ida-volta-completa.test.ts`.
  - Uma, também de tempo, **não foi repetida**: mesa com cadeiras em `familiasNovas.test.ts`.
- **Impressões A7:** nenhuma peça antiga mudou; só entraram linhas das peças novas.
- **Bateria completa:** interrompida no meio da parte 1 de 10. Até ali, 113 arquivos passaram, com 3.282 testes, e 2 testes falharam por
  tempo: `corposDaLista` (5,6 s) e `familiaMiniatura` (7,0 s), que têm limite de 5 s. **Não foram repetidos sozinhos neste ramo.**
  No ramo da quarta frente eles também estouraram com a máquina cheia e passaram sozinhos em 2,9 s.
- **Não rodaram neste ramo:** o resto da parte 1, as partes 2 a 10, os testes de ponta a ponta, `ifc:bsi` e `ifc:quality`.
- **Tela:** ninguém abriu o programa.

**`feat/biblioteca-integrada`, em `72808fccd`, antes das 44 peças:** bateria completa, 45.967 testes passaram e 3 falharam. Duas falham
igual na `main` (`corposOtimizacao`, cama do gerador, e o desenho 2D da araucária). A terceira mede velocidade
(`estresseEletricaFluidez`) e passa sozinha. São as falhas a esperar também no ramo completo.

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
