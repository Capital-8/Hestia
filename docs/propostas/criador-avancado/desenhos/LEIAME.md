# Scripts dos desenhos

As formas saem do motor do Hestia, chamado pelas ações do criador. As linhas, setas e etiquetas em volta são a tela proposta. O traçador `pts.rs` é próprio e não é o render do Hestia.

Foram feitos para o ramo `feat/biblioteca-integrada`, commit `72808fc`. Na `main` podem faltar funções. Copie esta pasta para um checkout daquele ramo, no mesmo lugar (`docs/propostas/criador-avancado/desenhos`), e rode tudo da raiz do repositório.

## Preparar uma vez

Precisa de Node com as dependências do Hestia, Python 3 com Pillow, Rust e a fonte Inter em `/usr/share/fonts/opentype/inter`.

```
mkdir -p test-results/criador/{cenas,tex,out,fig}
python3 docs/propostas/criador-avancado/desenhos/texturas.py
rustc --edition 2021 -O -o test-results/criador/pts docs/propostas/criador-avancado/desenhos/pts.rs
```

A saída vai para `test-results/criador`, que o git ignora. Para outro lugar, defina `CRIADOR_SAIDA`.

## Gerar um desenho

Primeiro as cenas, depois a imagem. O número no fim é a qualidade: 32 para rascunho, 96 para a versão final.

```
npx vite-node docs/propostas/criador-avancado/desenhos/sofa/sofa.mts
python3 docs/propostas/criador-avancado/desenhos/sofa/story.py sofa 32
```

| Pasta | Script da cena | Nome do desenho |
| --- | --- | --- |
| `sofa` | `sofa.mts`, `par.mts` | `sofa`, `sofa_parentes` |
| `split` | `split.mts` | `split` |
| `carro` | `carro.mts` | `carro` |
| `armario-cadeira` | `arm.mts`, `cad.mts` | `armario`, `cadeira` |
| `cuba-luminaria` | `cuba.mts`, `luminaria.mts` | `cuba`, `luminaria` |
| `cortina-planta-conjunto` | `cortina.mts`, `planta.mts`, `conjunto.mts` | `cortina`, `planta`, `conjunto` |
| `tela-ponte` | `ponte.mts` | `ponte` |

A tela proposta sai de `python3 …/tela-ponte/tela.py 96`, depois da cena do sofá. Em `cuba-luminaria` e `cortina-planta-conjunto`, `teste.mts` e `testes.mts` conferem a mudança de medida.

## Fazer um desenho novo

Parta de `story.mts`. Ele oferece:

- `bancada()`: chama as ações do criador, como `criador.criar`, `criador.corpo`, `criador.estofado` e `criador.recorte`. `familia()` devolve o móvel.
- `historia(nome, {L,P,A,az,el,zoom})`: cria a sequência. Medidas em milímetros, com x na largura, y na profundidade e z na altura.
- `.quadro({titulo, ferramenta, modo, familia, novo, esconder, anot})`: um quadro. `novo` pinta peças de azul.
- `anot`: `caixa`, `cota`, `seta`, `alca`, `linha`, `plano` e `selo`.
- `.gravar()`: grava as cenas.
