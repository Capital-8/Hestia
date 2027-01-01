# Notas técnicas da biblioteca e do criador

O que foi descoberto fazendo as peças, para ninguém precisar descobrir de novo. Vale para `feat/biblioteca-integrada` em `72808fccd` e
para as frentes que saíram dele. Caminhos a partir da raiz do repositório.

## Como uma peça é feita

- Cada família é paramétrica, em `packages/model/src/familia/biblioteca/`. Tem `pecas` (o que vai para a lista de corte), `corpos` (a forma
  3D), ferragens e símbolo de planta.
- Nas famílias com `corpos` e `corposSubstituemPecas3d`, o 3D mostra os corpos, e a lista de corte continua saindo das peças.
- Item comprado pronto, como eletro, louça e metal, não deve sair como chapa na lista de corte.
- Id, parâmetros e medidas nominais não mudam. Assim os projetos salvos continuam abrindo.
- O projeto guarda a própria cópia das famílias que usa. Mudar a biblioteca não muda projeto salvo. A peça nova só entra em projeto que
  ainda não tem a família, ou quando ela é carregada de novo.
- Família nova entra em arquivo próprio e num agregador por frente: `faltantesBanhoCozinha.ts`, `faltantesQuartosSala.ts`,
  `coberturaEntrada.ts`. Em `index.ts` ficam poucas linhas.
- Ajudantes prontos: `moveisMadeira.ts` (`madeira`, `emPe`, `veioEmPe`) e `moveisSimbolos.ts` (`simboloPlantaMovel`).

## O que os testes cobram

- As peças não podem se atravessar pela caixa, nem nos mínimos e máximos de cada parâmetro.
- A caixa das peças é a medida nominal da família.
- Ferragem só com id do catálogo padrão, que é travado por teste: `cavilha`, `pe`, `minifix`, `pino`, `dobradica`, `corredica`, `puxador` e
  os de `FERRAGENS_MOVEIS`.
- O símbolo de planta fica dentro da pegada das peças, com 2 cm de folga.
- Porta, frente e fundo de chapa precisam de chapa definida (`bibliotecaChapas.test.ts`).
- Material é id do catálogo único ou parâmetro da família.
- Toda família elétrica precisa de uma ligação `eletroduto`. `auditoriaLigacoes` não mede perfil `contorno`.
- Ao mudar uma família, refaça a impressão A7 com
  `npx vitest run -u packages/engine/src/componentes/resolverCorpos.test.ts` e confira que só as suas mudaram.
- A tabela de classes do IFC, `tests/ifc-export/biblioteca-classes.json`, se refaz com `HESTIA_GRAVAR_TABELA_IFC=1`.

Para uma entrega parcial, rode: `packages/engine/src/componentes`, `packages/model/src/familia`, os testes do criador e da lista de corte em
`apps/web`, `npx tsc -b`, `npx eslint . --max-warnings 0`, `node scripts/check-units.mjs` e `node scripts/check-boundaries.mjs`.

## Limites do motor

- `corpos` de família aninhada não são resolvidos: só as peças dela aparecem. Por isso os conjuntos de mesa copiam os corpos da filha por
  código (`corposAninhados.ts`) e não acompanham mudança feita na mesa.
- Peça aninhada girada 90° não gira a fita (`aninhados.ts`).
- `vazio` corta todos os sólidos que toca, e custa caro em malha.
- `secoes` exige posição crescente. `transicao` corta cantos; para canto vivo, use `secoes` com `suave: false`.
- `grelha` passa de 100 ms em peça com muitas aletas.
- Arquivo exportado acima de 5 milhões de caracteres é recusado ao abrir (`ARQUIVO_MAX_CARACTERES`). Pano com receita passa disso.
- `variarVeio: 'cruzado'` põe o veio em pé num corpo. Peça antiga sem corpo mostra o veio seguindo o X do mundo.

## Limites do criador

- Perfil `contorno` só aparece para leitura.
- Corpo com `furar` não pode ser editado, porque `editarCorpo` valida o corpo sozinho. As peças novas evitam `furar`.
- Louça em malha editável muda por vértice, sem gerador.
- O botão que refaz o estofado apaga detalhes das almofadas decorativas dos sofás.
- As ações da IA não criam peça de lista de corte, símbolo, ferragem nem repetição por fórmula. Isso só pela tela ou carregando a família.

## Fita de borda

- Lado da frente: eixo x, `o`; eixo z, `s`. Eixo y: `n` é o topo. A tabela única está em `apps/web/src/ui/familia/ladosFita.ts`.
- Sem fita: pedra, vidro, rodapé encoberto e borda virada para o chão.
- No criador, `caixariaCompilar.ts` e `caixariaPreenchimentos.ts` põem fita em toda borda à vista. Fita escolhida à mão prevalece, e móvel
  salvo não recompila sozinho.
- O erro do desconto está em `medidaDeCorteDaLinha`, em `planoCorte.ts`, e `listaPecasFita.test.ts` fixa o valor errado. Os dois mudam
  juntos.
- `fita_pvc` tem 22 mm. Falta fita mais larga para borda de 25 e 30 mm.

## Peças na parede

- A parede fica em y = P só para a categoria `loucas`, que `pecasHospedadas.ts` encosta pelo fundo.
- Quadro e persiana usam y de −P a 0, com a parede em y = 0, e entram do lado certo.
- Exaustor de parede também tem a parede em y = 0. O varal sanfonado ficou em `loucas` por causa dessa regra.

## Materiais e classes que faltam

- **Materiais:** barro natural (o filtro usa `comp_pvc_marrom`) e tecidos em azul, verde e vermelho.
- **Classes IFC:** `IfcRailing` para barras de apoio, `IfcFan` para exaustor e `IfcFilter` para filtro.
- **Catálogo de ferragens:** mão-francesa e suporte invisível de prateleira.

## A conferir antes de usar em obra ou oficina

- Berço: as medidas vêm de artigos e da tabela europeia. A NBR 15860 não foi lida.
- Barras de apoio: seguem a NBR 9050:2020. Não foi confirmado se há edição posterior.
- Padrão de entrada, carregador e cobertura: há comentários `CONFERIR` no código onde a medida foi estimada.
- Cabideiro: medidas quase todas estimadas.

## Achados sem correção

- Placas de tomada dupla e tripla (`fam_tomada_dupla_4x2`): parafuso sobre os pinos. Um teste prende a medida atual.
- Vaso sanitário e lavatório: faces coincidentes entre o aro e a caixa, e entre a saia e o engate.
- A versão antiga de `corposMaquinaLavar`, em `mepCorposAcessorios.ts`, ficou sem uso. A que vale está em `eletroLavanderia.ts`.
- `VERSAO_GERADOR_PROCEDURAL` continua 1. Textura em cache pode ficar antiga depois da mudança dos metais.
- `fam_cama` leva cerca de 33 ms para resolver, por causa do edredom.
- O modo de fórmulas está decidido em TypeScript no registro 0049, e a regra atual do projeto é cálculo novo em Rust. Precisa de um
  registro novo antes da etapa 1 do modo Avançado.

## Rodar a bateria completa

Use `ferramentas/bateria-em-partes.sh`. Ela demora e, com a máquina cheia, testes de velocidade estouram o tempo: rode sozinhos os que
falharem e compare com a `main` antes de concluir que algo quebrou. Os testes de estresse regravam
`docs/familias-parametricas/ESTRESSE-ELETRICA.md`; desfaça essa mudança antes de gravar.

## Modelos novos das quatro frentes, por id

O arquivo é o que define a família, em `packages/model/src/familia/biblioteca/`. Todos estão em
`feat/biblioteca-completa`.

### `feat/faltantes-banho-cozinha`

| Id | Arquivo |
| --- | --- |
| `fam_barra_apoio` | `barrasApoioReta.ts` |
| `fam_barra_apoio_l` | `barrasApoioReta.ts` |
| `fam_barra_apoio_lateral` | `barrasApoioLateral.ts` |
| `fam_barra_apoio_lavatorio` | `barrasApoioLavatorio.ts` |
| `fam_cabide_banheiro` | `cabideBanheiro.ts` |
| `fam_cabideiro_ganchos` | `cabideBanheiro.ts` |
| `fam_dispenser_sabonete` | `saboneteiraDispenser.ts` |
| `fam_exaustor_banheiro` | `exaustorBanheiro.ts` |
| `fam_exaustor_banheiro_teto` | `exaustorBanheiro.ts` |
| `fam_filtro_barro` | `filtroBarro.ts` |
| `fam_purificador_agua` | `purificadorAgua.ts` |
| `fam_saboneteira` | `saboneteira.ts` |
| `fam_tanquinho` | `tanquinho.ts` |
| `fam_varal_chao` | `varalChao.ts` |
| `fam_varal_sanfonado` | `varalSanfonado.ts` |
| `fam_varal_teto` | `varalTeto.ts` |

### `feat/faltantes-quartos-sala`

| Id | Arquivo |
| --- | --- |
| `fam_berco` | `quartoBerco.ts` |
| `fam_cadeira_escritorio` | `escritorioCadeira.ts` |
| `fam_penteadeira` | `quartoPenteadeira.ts` |
| `fam_persiana_rolo` | `salaPersianaRolo.ts` |
| `fam_quadro` | `salaQuadro.ts` |
| `fam_rede` | `salaRede.ts` |
| `fam_tapete` | `salaTapete.ts` |

### `feat/faltantes-cobertura-entrada`

| Id | Arquivo |
| --- | --- |
| `fam_boiler_solar` | `coberturaSolarTermico.ts` |
| `fam_camera_seguranca` | `entradaRecargaPortaria.ts` |
| `fam_carregador_veicular` | `entradaRecargaPortaria.ts` |
| `fam_coletor_solar` | `coberturaSolarTermico.ts` |
| `fam_inversor_solar` | `coberturaFotovoltaicoInversor.ts` |
| `fam_padrao_entrada_energia` | `entradaPadraoEnergia.ts` |
| `fam_placa_fotovoltaica` | `coberturaFotovoltaico.ts` |
| `fam_videoporteiro_externo` | `entradaRecargaPortaria.ts` |
| `fam_videoporteiro_interno` | `entradaRecargaPortaria.ts` |

### `feat/faltantes-externo-escala`

| Id | Arquivo |
| --- | --- |
| `fam_carro_compacto`, `fam_carro_seda`, `fam_carro_utilitario` | `carros.ts` |
| `fam_moto`, `fam_scooter` | `moto.ts` |
| `fam_bicicleta` | `bicicleta.ts` |
| `fam_pessoa_homem`, `fam_pessoa_mulher`, `fam_pessoa_crianca` | `pessoas.ts` |
| `fam_pergolado` | `pergolado.ts` |
| `fam_ombrelone` | `ombrelone.ts` |
| `fam_ombrelone_lateral` | `ombreloneLateral.ts` |
