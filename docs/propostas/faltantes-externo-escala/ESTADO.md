# Garagem, escala e quintal: estado e plano para terminar

Ramo `feat/faltantes-externo-escala`, a partir de `feat/biblioteca-integrada`. EM ANDAMENTO, fora da main. Última atualização: 01/01/2027.

## O que já existe
| Peça | Família | Tipos prontos | Triângulos | Situação |
|---|---|---|---|---|
| Pergolado | `fam_pergolado` | 3×3, 4×3, garagem 3×5,5, na parede, ripado, simples | 12 a 30 mil | Modelado, falta revisão final |
| Ombrelone central | `fam_ombrelone` | redondo 3,0 e 2,4, quadrado 2,5, alumínio 3,0, fechado | 18 a 23 mil | Modelado, falta revisão final |
| Ombrelone lateral | `fam_ombrelone_lateral` | quadrado 3,0, redondo 3,0 e 3,5 | 23 mil | Modelado, falta revisão final |
| Bicicleta | `fam_bicicleta` | aro 29, urbana 700, infantil 20 | 41 a 43 mil | Modelada, falta revisão final |
| Moto | `fam_moto` | 4 cores | 72 mil | Modelada, falta revisão final |
| Scooter | `fam_scooter` | 3 cores | 47 mil | Modelada, falta revisão final |
| Homem, mulher, criança | `fam_pessoa_homem`, `_mulher`, `_crianca` | em pé, andando e grisalhos | 38 mil | Modelados, falta revisão final |
| Carro | (a fazer) | compacto, médio e utilitário | | Só o teste antigo |

Registro: `packages/model/src/familia/biblioteca/externoEscala.ts`. Materiais novos: `packages/model/src/catalogoMateriaisEscala.ts`. Referências, medidas e estimativas de cada peça estão no cabeçalho do arquivo dela. Imagens em `imagens/` (traçador próprio, não é o render do programa). Scripts que geram as malhas editáveis em `geradores/`; caminhos fixos neles precisam ser ajustados.

## O que falta
1. **Carro:** três famílias de tamanho pronto (esticar deforma). Caminho escolhido: carroceria em `malhaEditavel` com grade que segue janelas, arcos das rodas e faróis, vidro por material de face, subdivisão 2; rodas em revolução; frestas das portas em varredura. Fica leve e editável. O teste antigo, em `geradores/carro-teste`, usa `criador.contornos` e pesa 2,5 MB por carro; serve de referência de proporção (4000 × 1740 × 1480, entre-eixos 2550, roda de 604).
2. **Revisão das peças prontas**, por imagem, e estes pontos fracos conhecidos:
   - Pergolado: o veio da mão-francesa não acompanha a inclinação (limite do motor); no detalhe grosso as vigas aparecem 20 mm abaixo; parafuso passante não existe no catálogo de ferragens.
   - Ombrelone: o quadrado fechado deixa varetas à mostra e não virou tipo; o lateral só abre.
   - Bicicleta: conduítes com curva seca na aro 29; elos da corrente simplificados; em medida extrema o bagageiro passa da caixa.
   - Moto: peso acima da meta de 40 mil; sem pedal de partida; pneus sem desenho de banda. Scooter: lateral traseira lisa.
   - Pessoas: cerca de 690 KB de dados; rosto de manequim e cabelo liso de perto; L e P são só informativos.
3. **Testes na junção:** linhas novas em `tests/ifc-export/biblioteca-classes.json`; impressões de `resolverCorpos.test.ts` com `-u`, conferindo que só entraram famílias novas; extremos da bicicleta levam 4 s com teto de 5 s.
4. **Abrir no programa:** nada disso foi visto na tela do Hestia ainda.

## Testes já rodados em cada peça
Passaram: `biblioteca.test.ts` das famílias novas, `simbolosDentroDaPegada`, `packages/model/src/familia/biblioteca/` (só falhas de tempo em peças antigas, com a máquina cheia, que passaram sozinhas), `tsc -b`, eslint, `check-units` e `check-boundaries`.

## Como retomar
```
git fetch origin && git switch feat/faltantes-externo-escala && npm ci
npx vitest run packages/engine/src/componentes/biblioteca.test.ts -t fam_moto
```

## Referências principais
- Pergolado: [seções comerciais](https://madeirasamoraes.com.br/pergolados), [vigas de cumaru](https://laporta.com.br/products/cumaru-bruto), [montagem](https://extremehowto.com/how-to-build-a-pergola).
- Ombrelone: desenho cotado do [Classic Garden](https://wupa.com.br/ombrellone-classic-garden); lateral de 2,80 × 2,95 m da MadeiraMadeira.
- Bicicleta: tabelas de geometria da [Trek Marlin 5](https://bikeinsights.com/bike-geometries/6444e55bbdc2ee001bdb8986-2022-trek-bikes-marlin-5-m), [Marin Kentfield 1](https://www.marinbikes.com/gb/bikes/2023-kentfield-1) e [Specialized Riprock 20](https://bikeinsights.com/bike-geometries/6a8c7b26707924001a1cf0f6-2022-specialized-bicycles-riprock-20-600mm); [vaga da CET-SP](https://ssl.cetsp.com.br/media/404326/manualparaciclos.pdf).
- Moto: fichas da [CG 160](https://motonline.com.br/guia-de-motos/honda/cg-160-cargo) e da [Fazer 150](https://carzin.com.br/yamaha/motos/ys-150-fazer/2016/ficha-tecnica/). Scooter: [Elite 125](https://motonline.com.br/guia-de-motos/honda/honda-elite-125).
- Pessoas: [IBGE, POF 2008-2009](https://biblioteca.ibge.gov.br/visualizacao/livros/liv45419.pdf) e [tabelas antropométricas da NC State](https://ergocenter.ncsu.edu/wp-content/uploads/sites/358/2026/02/01-Anthropometry-Summary-Tables.pdf).

Medida e proporção vieram dessas páginas; nenhuma malha, textura, marca ou código foi copiado.
