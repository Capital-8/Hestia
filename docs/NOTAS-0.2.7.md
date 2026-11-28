# Hestia 0.2.7: notas de versão

Esta versão melhora bastante a aba **Render**: a imagem fica mais bonita, mais rápida de mexer e mais parecida com a captura final. Também chegam controles novos de iluminação, texturas e decoração.

## Render em tempo real

- **Refino com a câmera parada.** Quando você para a câmera, a imagem vai ficando mais nítida e detalhada, até ficar igual à captura. Leva de 1 a 3 segundos.
- **Resolução em movimento.** Enquanto você gira ou anda pelo projeto, a imagem é calculada com menos pixels e depois ganha nitidez. Você escolhe o percentual em Qualidade (de 50 % a 100 %; o padrão é 67 %).
- **Nitidez.** Há um controle de nitidez adaptativa com força de 0 a 1 (padrão 0,4). Em movimento a imagem fica mais firme; parada, mais suave.
- **Arestas arredondadas.** As quinas de paredes, móveis e peças ganham um pequeno chanfro de luz, com raio ajustável. Você liga e desliga no grupo "Arestas arredondadas".
- **Sombras mais suaves.** As sombras do sol e das luminárias têm penumbra realista: ficam mais nítidas perto do objeto e mais suaves longe dele.
- **Reflexos.** Superfícies brilhantes, como vidro, metal e piso polido, refletem o ambiente ao redor.
- **Interior de dia.** A luz do sol que entra pela janela fica natural, com uma mancha de sol clara no piso e sem véu branco forte.
- **Junções e teto sem vazamento de luz.** Não aparecem mais faixas claras no pé da parede, na quina com o teto ou no encontro da parede do fundo com o telhado. A parte de baixo da cobertura também recebe luz.
- **Captura instantânea.** Ao clicar em "Capturar imagem", a janela aparece na hora. Com a câmera parada, a captura começa logo. Mexer no painel não trava o programa.

## Iluminação

- **Aba Iluminação.** Reúne num só lugar os controles de luz: luzes artificiais, intensidade das luminárias, luz que rebate (luz indireta), céu, sol, brilho das lâmpadas visíveis e halo.
- **Ligar e desligar luminárias.** Cada luminária pode ser ligada ou desligada separadamente, sem mexer no projeto.
- **Dimmer por luminária.** A intensidade de cada luminária vai de 0 % a 100 %. Se você mudar uma luminária de um grupo, a mudança vale para todas as iguais do grupo.
- **Perfis de luz.** Você escolhe o tipo de feixe: downlight aberto, spot fechado, wall-washer (lava a parede), difuso ou o padrão da família. Também pode importar arquivos de luminária no formato IES, que são os arquivos de fabricantes.
- **Lâmpada visível e halo.** A lâmpada pode aparecer como bulbo ou difusor brilhante, com a cor do difusor que você escolher. O halo é o brilho ao redor da luminária acesa.

## Materiais

- **Texturas reais.** Os materiais usam fotos de texturas livres (licença CC0) com relevo. Madeira, porcelanato, tijolo e outros ficam com aparência natural.
- **Aba Texturas.** No painel Render, você define a qualidade das texturas (automática, 2K, 4K ou 8K), a intensidade do relevo e a anti-repetição geral.
- **Anti-repetição.** Pisos e paredes deixam de mostrar o mesmo desenho repetido em grade. Você pode ligar isso para o projeto inteiro ou só para um material.
- **Veio da madeira.** O veio segue o comprimento da peça, sem listras atravessadas. Escala e rotação do material continuam ajustáveis.

## Biblioteca

Nova categoria **Decoração**, com itens prontos para deixar o ambiente com cara de casa:

- **Plantas:** planta em vaso, planta de chão, planta de mesa, ficus e vasos com erva.
- **Quadros:** quadro pequeno, médio, grande e com moldura.
- **Tapetes:** de sala, de quarto, redondo e de banheiro.
- **Livros:** fileiras de livros para prateleira, em tamanhos diferentes.
- **Cortinas:** de janela, de porta e ampla.
- **Cama e sofá:** mantas, almofadas e pares de cama.
- **Cozinha:** tábuas de corte, fruteiras, porta-temperos, pratos, copos, chaleiras e prensas de café.
- **Banheiro:** toalhas (de rosto, de banho e dobradas), cestos e kits de bancada.

Todos os itens aparecem no 3D e no render.

## Cenas salvas

- Você guarda até 9 cenas, cada uma com o ângulo da câmera e a hora do sol.
- Dá para ir para uma cena, renomear, regravar com a vista atual ou excluir.
- As cenas continuam salvas quando você fecha e abre o projeto.

## Desempenho

- Os controles do painel Render (deslizadores, campos e escolhas) respondem sem travar. Ao arrastar um deslizador, a imagem muda aos poucos e o desfazer volta o arraste inteiro de uma vez.
- Trocar de aba, mover a câmera ou fazer uma captura não deixa o programa parado.

## Experimental

Estes recursos estão na versão, mas ainda **não são de uso normal no trabalho**. Ficam marcados como experimentais:

- **Traçado (path tracing).** É um modo que calcula a luz seguindo os raios de forma mais fiel. Fica no nível máximo do refino em repouso e pode ser lento. Aparece como "Traçado (path tracing) — experimental".
- **Filtro de ruído.** Reduz o chiado da imagem em alguns cálculos de luz. Hoje ele trabalha nos bastidores durante o movimento. O controle "Denoise" da seção Qualidade ainda não está disponível.

Por padrão, nenhum desses recursos experimentais vem ligado. A prévia normal usa o refino até o nível de captura.
