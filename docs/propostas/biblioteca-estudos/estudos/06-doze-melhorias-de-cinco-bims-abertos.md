# Hestia: 12 melhorias a partir de cinco BIMs abertos

31 de dez. de 2026

> **Regra posterior a este estudo:** dos outros projetos, o Hestia aproveita só a ideia. Nenhum código é copiado, qualquer que seja a
> licença. A seção sobre licenças fica como registro do que elas permitem, não como plano.

A melhoria que mais acrescenta ao Hestia agora é checar interferências entre instalações e estrutura. A 0.3.0 já modela as duas, mas só o traçado do eletroduto olha para pilares e vigas. Depois vêm orçamento da obra, imagem ou PDF de fundo e modelos de vista.

O nome BIMCraft tem dois projetos ativos, o de IPedrax e o da CadCraft. Os dois entraram, por isso são cinco programas comparados.

## Lista priorizada

O tamanho é relativo entre as ideias: P é a menor, G mexe em quase todo o programa. “Em breve” quer dizer que o botão já existe no Hestia, desligado.

| Nº | Ideia | O que o usuário ganha | Hestia hoje | Tamanho |
| --- | --- | --- | --- | --- |
| 1 | Interferências e passagens | Descobre o tubo que cruza a viga antes da obra | Botão em breve | M |
| 2 | Orçamento da obra | Um total por serviço, tirado do modelo | Custo por tipo, em tabelas separadas | M |
| 3 | Imagem e PDF de fundo | Desenha por cima da planta antiga escaneada | Em breve; só DXF funciona | P |
| 4 | Modelos de vista e filtros | Todas as plantas saem com o mesmo padrão | Em breve | M |
| 5 | Fases de reforma | Planta de demolir e construir sem redesenhar | Em breve; há só um estilo de linha Demolir | G |
| 6 | Acabamentos por ambiente | Área de piso, pintura e rodapé por cômodo | Três campos de texto no ambiente | M |
| 7 | IFC vinculado e BCF | Recebe o projeto do calculista sem misturar os modelos | Importa IFC, mas não vincula; BCF não existe | M |
| 8 | Normas em pacotes com fonte | Cada aviso mostra a regra e de onde veio | Regras espalhadas no código | M |
| 9 | Detalhes chamados | Amplia um trecho da planta ou do corte na prancha | Em breve | M |
| 10 | Parâmetros do projeto | Campos próprios em tabelas, etiquetas e IFC | Em breve | M |
| 11 | Madeiramento e treliças | Lista de peças do telhado a partir do modelo | Treliça em breve | G |
| 12 | Opções de projeto | Duas cozinhas no mesmo arquivo, para o cliente escolher | Em breve | G |

Nove das doze já aparecem como “em breve” na faixa do Hestia. Um usuário de Revit perguntou na issue #44 quando esses comandos ficam prontos.

## As quatro que eu faria primeiro

### 1. Interferências e passagens

- **Por que primeiro:** estrutura, elétrica e hidráulica já estão no mesmo modelo, e um estudo anterior sobre instalações já apontava essa falta.
- **Quem faz bem:** o ConstructCraft guarda cada conflito com situação e nota entre uma checagem e outra (`cc_core/src/clash.rs`). O Lapin abre sozinho a passagem na parede e na laje, e ela acompanha o tubo (`Lapin.Mep/Provisions.cs`).
- **O que o Hestia já tem:** o traçado do eletroduto já trata pilar e viga como obstáculos (`eletrica/estruturaDaRota.ts`). Não encontrei um teste geral que inclua a tubulação hidráulica.
- **Primeira entrega:** lista de conflitos entre tubos, eletrodutos, vigas e pilares, com clique que leva ao ponto. A passagem automática vem depois.

### 2. Orçamento da obra

- **Por que cedo:** o preço já existe em material, parede, piso, laje, telhado, viga e pilar. Falta juntar tudo num lugar.
- **Quem faz bem:** o Lapin separa material, mão de obra, equipamento e transporte e soma encargos (`Lapin.Cost`). O CreaBIM põe uma taxa por material (`creabim-core/src/takeoff.rs`).
- **O que o Hestia já tem:** a janela Orçamento soma móveis em reais e lista instalações sem preço.
- **Diferencial possível:** ler a tabela SINAPI que o usuário baixar. Não encontrei SINAPI no código de nenhum dos cinco.

### 3. Imagem e PDF de fundo

- **Por que cedo:** é a menor da lista e serve a toda reforma que começa de uma planta em papel.
- **Quem faz bem:** o BIMCraft de IPedrax põe a página do PDF na planta, até 150 dpi (`core/src/pdf_in.rs`). O ConstructCraft guarda a imagem dentro do projeto (`cc_core/src/raster.rs`).
- **O que o Hestia já tem:** o fundo em DXF, com camadas e gerenciador, que serve de base.

### 4. Modelos de vista e filtros

- **Por que cedo:** é padrão de escritório, e hoje cada vista é ajustada à mão por categoria.
- **Quem faz bem:** ConstructCraft (`cc_core/src/graphics.rs`) e BIMCraft de IPedrax (`core/src/graphics.rs`) têm os dois: o modelo que a vista segue e o filtro por regra.
- **Ajuda depois:** fases e opções de projeto usam o mesmo mecanismo de decidir o que cada vista mostra.

## As outras oito

| Ideia | Onde vi bem feito | O que aproveitar |
| --- | --- | --- |
| 5. Fases de reforma | ConstructCraft, `cc_core/src/phase.rs`; os outros quatro também têm | Cada elemento guarda a fase em que nasce e em que sai; porta e janela seguem a parede |
| 6. Acabamentos por ambiente | BIMCraft de IPedrax, `rooms/finishes.rs`; ConstructCraft, `finish.rs` | Medir na face da parede e descontar portas e janelas |
| 7. IFC vinculado e BCF | ConstructCraft, `link.rs` e `bcf.rs`; Lapin, `LinkedModels.cs` | O modelo vinculado aparece, mas não se edita nem entra nas tabelas |
| 8. Normas em pacotes | BIMCraft de IPedrax, `core/data/codes` | Há dados para NBR 9050, 9077, 5410 e 6118 e para concessionárias, cada regra com a fonte |
| 9. Detalhes chamados | ConstructCraft, `callout.rs`; CreaBIM, `detail.rs` | A vista de detalhe continua ligada ao modelo; por cima vão rufo, manta e tijolo em 2D |
| 10. Parâmetros do projeto | ConstructCraft, `parameter.rs`; Lapin, `Params.cs` | Um campo criado uma vez vale para tabela, etiqueta e IFC |
| 11. Madeiramento e treliças | BIMCraft de IPedrax, `framing/roof.rs`; ConstructCraft, `truss.rs` | Peças calculadas do telhado, nunca desenhadas à mão; adaptar para caibro, ripa e terça |
| 12. Opções de projeto | ConstructCraft, `design_option.rs`; Lapin, `Lapin.Options` | Paredes de opções diferentes não se juntam nem contam duas vezes |

Estrutura de telhado também é pedido aberto no ConstructCraft (issue #809).

## Comparação dos seis programas

“Sim” quer dizer que achei a função no código. “Não achei” não prova que ela não existe.

| Recurso | Hestia 0.3.0 | ConstructCraft 0.18.1 | BIMCraft (IPedrax) | BimCraft (CadCraft) 0.17 | CreaBIM 1.2.1 | Lapin |
| --- | --- | --- | --- | --- | --- | --- |
| Onde roda | Navegador e desktop | Desktop | Desktop | Navegador e desktop | Desktop | Desktop; navegador em versão à parte |
| Interferências e BCF | Em breve | Sim | Sim | Sim | Não achei | Sim |
| Passagem automática de tubo | Não achei | Não achei | Não achei | Sim | Não achei | Sim |
| Orçamento | Parcial | Só coluna de custo | Não achei | Sim | Taxa por material | Sim |
| Imagem ou PDF de fundo | Em breve | Sim | Sim | Sim | Imagem | Imagem |
| Modelos de vista | Em breve | Sim | Sim | Sim | Sim | Estilos de vista |
| Fases de reforma | Em breve | Sim | Sim | Sim | Sim | Sim |
| Modelo vinculado | Em breve | Sim | Sim | Sim | Blender e FreeCAD | Sim |
| Opções de projeto | Em breve | Sim | Sim | Sim | Não achei | Sim |
| Parâmetros do projeto | Em breve | Sim | Sim | Sim | Não achei | Sim |
| Colaboração ao vivo | Sim | Não achei | Sim | Sim | Não achei | Sim |
| Agentes de IA por MCP | Sim | Sim | Sim | Sim | Sim | Sim |
| Armadura detalhada | Sim | Sim | Sim | Não achei | Não achei | Sim |
| Licença | AGPL-3.0 | GPL-3.0 | MIT ou Apache-2.0 | Apache-2.0 | GPL-3.0 | MIT |

## Onde o Hestia já está na frente

- **Render:** prévia ao vivo na placa de vídeo, com luz indireta. O traçado do ConstructCraft roda só no processador.
- **Navegador e desktop:** ConstructCraft, CreaBIM e o BIMCraft de IPedrax só têm versão oficial para desktop.
- **IFC:** segundo as notas da 0.3.0, cinco arquivos passaram no validador da buildingSMART sem erros. Eu não repeti o teste.
- **Residencial brasileiro:** catálogo de esquadrias, quadro elétrico montado peça a peça, preventivo e móveis com plano de corte.
- **Assistente:** gera plantas e avalia circulação, luz, privacidade e recuos com regras próprias (`model/src/critico`).

## Confirmado e declarado

- **Confirmado:** as funções citadas com nome de arquivo foram vistas no código de cada repositório. Foi leitura; não abri nem executei os programas.
- **Só declarado:** os números de desempenho do BIMCraft de IPedrax e do CreaBIM vêm dos próprios projetos.
- **A conferir:** o arquivo da NBR 9050 diz que um colaborador o conferiu com o texto da norma. Um responsável técnico precisa conferir qualquer valor antes do uso.
- **Tamanhos:** são estimativas minhas, feitas pela quantidade de partes do Hestia que cada ideia toca.

## Licenças: o que dá para reaproveitar

O Hestia é AGPL-3.0 desde a 0.3.0, e o SDK de plugins é MIT.

| Origem | Código no Hestia | Cuidado |
| --- | --- | --- |
| Lapin (MIT) | Pode | Manter o aviso de autoria |
| BIMCraft de IPedrax (MIT ou Apache-2.0) | Pode, inclusive os dados de normas | Manter avisos e fontes |
| BimCraft da CadCraft (Apache-2.0) | Pode | Manter avisos e indicar o que mudou |
| ConstructCraft e CreaBIM (GPL-3.0) | A licença permite juntar com AGPL | O trecho continua GPL: não cabe no SDK nem numa futura licença comercial |

Para ConstructCraft e CreaBIM, recomendo usar só a ideia e escrever o código do zero. Na prática isso vale para quase tudo, porque eles são em Rust e o Lapin é em C#, enquanto o Hestia é em TypeScript com núcleo em Rust. Isto não é parecer jurídico.

## O que deixei de fora

Cálculo de pressão em redes, dimensionamento estrutural e simulação de energia existem em alguns deles. Ficaram fora porque a decisão registrada é que o Hestia não dimensiona.

## Versões lidas

- **Hestia:** este repositório, main de 29/12/2026 (130bc668), mais os planos em outros ramos
- **ConstructCraft:** francisreboucas/constructcraft, 30/12/2026 (c6e35e5)
- **BIMCraft:** IPedrax/BIMCraft, 30/12/2026 (a8fe4fe8)
- **BimCraft:** getcadcraft/bimcraft, 31/12/2026 (8e0a776c)
- **CreaBIM:** chopinregis/CreaBIM, 28/12/2026 (6a8386e)
- **Lapin:** Ciuntuc-BIM-Studio/lapin, 31/12/2026 (bab0af7)
