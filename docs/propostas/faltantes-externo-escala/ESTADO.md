# Garagem, escala e quintal: estado e o que ainda falta

Ramo `feat/faltantes-externo-escala`, a partir de `feat/biblioteca-integrada`. Peças prontas, fora da main; falta juntar com as outras frentes e abrir no programa. Última atualização: 01/01/2027.

## O que já existe
| Peça | Família | Tipos prontos | Triângulos | Situação |
|---|---|---|---|---|
| Pergolado | `fam_pergolado` | 3×3, 4×3, garagem 3×5,5, na parede, ripado, simples | 12 a 30 mil | Pronto |
| Ombrelone central | `fam_ombrelone` | redondo 3,0 e 2,4, quadrado 2,5, alumínio 3,0, fechado | 18 a 23 mil | Pronto |
| Ombrelone lateral | `fam_ombrelone_lateral` | quadrado 3,0, redondo 3,0 e 3,5 | 23 mil | Pronto |
| Bicicleta | `fam_bicicleta` | aro 29, urbana 700, infantil 20 | 41 a 43 mil | Pronta |
| Moto | `fam_moto` | 4 cores | 72 mil | Pronta |
| Scooter | `fam_scooter` | 3 cores | 47 mil | Pronta |
| Homem, mulher, criança | `fam_pessoa_homem`, `_mulher`, `_crianca` | em pé, andando e grisalhos | 38 mil | Prontos |
| Carro | `fam_carro_compacto`, `_seda`, `_utilitario` | 3 cores cada, mais 6 pinturas e 3 rodas por parâmetro | 67 a 69 mil | Prontos |

Registro: `packages/model/src/familia/biblioteca/externoEscala.ts`. Materiais novos: `packages/model/src/catalogoMateriaisEscala.ts`. Referências, medidas e estimativas de cada peça estão no cabeçalho do arquivo dela. Imagens em `imagens/` (traçador próprio, não é o render do programa). Scripts que geram as malhas editáveis em `geradores/`; caminhos fixos neles precisam ser ajustados.

## Pontos fracos conhecidos
- Carro: bom para garagem, fachada e média distância; de perto, faróis e lanternas são peças simples, não há interior (vidro escuro) e a lata não tem dobras marcadas. L, P e A só têm ajuste fino: esticar deforma. As placas passam 1,5 cm do para-choque, fora da medida de fábrica. Peso acima da meta de 40 mil triângulos.
- Pergolado: o veio da mão-francesa não acompanha a inclinação (limite do motor); no detalhe grosso as vigas aparecem 20 mm abaixo; parafuso passante não existe no catálogo de ferragens.
- Ombrelone: o quadrado fechado deixa varetas à mostra e não virou tipo; o lateral só abre.
- Bicicleta: conduítes com curva seca na aro 29; elos da corrente simplificados; em medida extrema o bagageiro passa da caixa.
- Moto: peso acima da meta; sem pedal de partida; pneus sem desenho de banda. Scooter: lateral traseira lisa.
- Pessoas: cerca de 690 KB de dados; rosto de manequim e cabelo liso de perto; L e P são só informativos.

## O que falta
1. Juntar com as outras frentes de peças que faltavam. Arquivos comuns tocados: `biblioteca/index.ts`, `biblioteca/conectores.test.ts`, `catalogoMateriaisUnico.ts`, `tests/ifc-export/biblioteca-classes.json` e o retrato de `resolverCorpos.test.ts`.
2. Abrir no programa: nada disso foi visto na tela do Hestia. As imagens são de um traçador próprio, com as malhas que o Hestia gera.
3. Se o peso incomodar, baixar a subdivisão (`subdivisao`) das carrocerias e das figuras de 2 para 1.

## Testes no ramo juntado
- Passaram: `packages/model/src/familia`, `apps/web/src/ui/familia`, `componentSolids`, catálogo e registro de categorias (5486 testes); `biblioteca`, `simbolosDentroDaPegada`, `bibliotecaChapas`, `resolverCorpos` e outros cinco do motor (1719); classes IFC (2); `tsc -b`, eslint, unidades, fronteiras, paridade.
- Duas falhas de tempo com a máquina cheia (`corposDaLista` e `familiaMiniatura`, teto de 5 s), que passam sozinhas em 2,9 s. Antes destas peças levavam 1,3 s: as doze famílias são pesadas e dobram esse tempo.
- Uma falha que já existia em `feat/biblioteca-integrada`: `corposOtimizacao`, `fam_gerador_cama`.
- Criador: as 12 famílias abrem, 3194 edições (nome, material, posição, medida, parâmetro) gravam e desfazem, o arquivo salvo volta igual e carrega no projeto.

## Como retomar
```
git fetch origin && git switch feat/faltantes-externo-escala && npm ci
npx vitest run packages/engine/src/componentes/biblioteca.test.ts -t fam_moto
```

## Referências principais
- Pergolado: [seções comerciais](https://madeirasamoraes.com.br/pergolados), [vigas de cumaru](https://laporta.com.br/products/cumaru-bruto), [montagem](https://extremehowto.com/how-to-build-a-pergola).
- Ombrelone: desenho cotado do [Classic Garden](https://wupa.com.br/ombrellone-classic-garden); lateral de 2,80 × 2,95 m da MadeiraMadeira.
- Carro: [Polo](https://www.fichacompleta.com.br/carros/comparativo/polo-1-6-2021-vs-polo-1-0-2024-vs-polo-track-1-0-2026), fichas do Corolla 2024 (Toyota) e do Creta Comfort 2024 (Hyundai); largura com espelhos pela ficha do Mini Countryman. Só medidas; o desenho é próprio.
- Bicicleta: tabelas de geometria da [Trek Marlin 5](https://bikeinsights.com/bike-geometries/6444e55bbdc2ee001bdb8986-2022-trek-bikes-marlin-5-m), [Marin Kentfield 1](https://www.marinbikes.com/gb/bikes/2023-kentfield-1) e [Specialized Riprock 20](https://bikeinsights.com/bike-geometries/6a8c7b26707924001a1cf0f6-2022-specialized-bicycles-riprock-20-600mm); [vaga da CET-SP](https://ssl.cetsp.com.br/media/404326/manualparaciclos.pdf).
- Moto: fichas da [CG 160](https://motonline.com.br/guia-de-motos/honda/cg-160-cargo) e da [Fazer 150](https://carzin.com.br/yamaha/motos/ys-150-fazer/2016/ficha-tecnica/). Scooter: [Elite 125](https://motonline.com.br/guia-de-motos/honda/honda-elite-125).
- Pessoas: [IBGE, POF 2008-2009](https://biblioteca.ibge.gov.br/visualizacao/livros/liv45419.pdf) e [tabelas antropométricas da NC State](https://ergocenter.ncsu.edu/wp-content/uploads/sites/358/2026/02/01-Anthropometry-Summary-Tables.pdf).

Medida e proporção vieram dessas páginas; nenhuma malha, textura, marca ou código foi copiado.
