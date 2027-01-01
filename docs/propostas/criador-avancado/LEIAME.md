# Criador Avançado: proposta e protótipo

Material guardado para decidir depois. **Nada daqui faz parte do Hestia:** a pasta fica fora do build, do lint e dos testes do programa, e nenhum arquivo do programa muda neste ramo.

| Pasta ou arquivo | O que é |
| --- | --- |
| [proposta.md](proposta.md) | A proposta: modo Fácil e modo Avançado, como se monta cada tipo de objeto, etapas e regra da troca |
| [prototipo/](prototipo/LEIAME.md) | Página para montar um sofá, um ar-condicionado e um carro com as próprias mãos |
| [desenhos/](desenhos/LEIAME.md) | Scripts que geraram as imagens da proposta com o motor do Hestia |
| [teste-12-moveis/](teste-12-moveis/LEIAME.md) | Scripts que mediram quantos passos 12 móveis reais pedem hoje |
| [correcao-separar-por-cor/](correcao-separar-por-cor/LEIAME.md) | Correção pronta da lista de peças, não aplicada |

## Para retomar

1. Abra `prototipo/index.html` e monte o sofá. A pergunta em aberto é se o gesto é natural.
2. Se for, leia em `proposta.md` a seção "As etapas" e comece pela etapa 1.
3. Toda conta nova nasce em Rust. O JavaScript do protótipo é descartável e não deve ser levado para o programa.

Base dos testes: ramo `feat/biblioteca-integrada`, commit `72808fc`. Os 12 móveis foram contados no commit `3206949`.
