# Hestia 0.2.7: notas de versão

Esta versão reúne o trabalho de render, iluminação, materiais e cenas, o editor de móveis mais fácil, esquadrias com forma, o novo estilo de prancha e a biblioteca de decoração. A aba **Render** ficou mais bonita, mais rápida de mexer e mais parecida com a captura final.

## 1. Destaques

- **Render que responde.** Com a câmera parada, a imagem vai ficando nítida até ficar igual à captura. Girar e andar pelo projeto continua fluido.
- **Captura que não trava.** A janela de captura começa logo e o programa segue usável enquanto a imagem é calculada.
- **Aparência de foto.** Novos controles de tonalidade, balanço de branco, looks e efeitos de lente na seção Imagem.
- **Iluminação completa.** Aba própria para luz, com liga/desliga e dimmer por luminária, perfis de luz e arquivos IES de fabricantes.
- **Materiais com textura real.** Texturas com relevo, edição de materiais ao vivo e conta-gotas.
- **Cenas com miniatura.** Até 24 cenas salvas, com faixa de miniaturas, e vídeo por cenas.
- **Editor de móveis mais fácil.** Caixaria, divisórias, gavetas, frentes, pés e medidas finais, com muito menos cliques.
- **Estilo de prancha.** Hachuras de materiais, 13 tipos de parede novos, plantas por disciplina e idioma automático.

## 2. Render em tempo real

- **Refino com a câmera parada.** Ao parar, a imagem ganha detalhes até ficar igual à captura final.
- **Captura instantânea.** Ao clicar em "Capturar imagem", a barra de progresso começa logo, sem segundos parados no início. Mexer no painel não trava o programa.
- **Resolução em movimento.** Enquanto você gira ou anda pelo projeto, a imagem é calculada com menos pixels e depois ganha nitidez. Em Qualidade, você escolhe de 50 % a 100 % (padrão 67 %).
- **Nitidez adaptativa.** Controle de 0 a 1 (padrão 0,4). Em movimento a imagem fica mais firme; parada, mais suave.
- **Arestas arredondadas.** As quinas de paredes, móveis e peças ganham um pequeno chanfro de luz, com raio ajustável.
- **Sombras suaves.** As sombras do sol e das luminárias ficam nítidas perto do objeto e mais suaves longe dele.
- **Reflexos.** Vidro, metal e piso polido refletem o ambiente ao redor.
- **Interior de dia.** A luz do sol que entra pela janela fica natural, com mancha de sol no piso e sem véu branco forte perto da janela.
- **Junções e teto sem vazamento de luz.** Não aparecem mais faixas claras no pé da parede, na quina com o teto ou no encontro da parede do fundo com o telhado. A parte de baixo da cobertura também recebe luz.
- **Controles sem travar.** Deslizadores, campos e escolhas do painel Render respondem sem travar. Ao arrastar um deslizador, a imagem muda aos poucos e o desfazer volta o arraste inteiro de uma vez.
- **Envio de cena mais rápido.** Ao abrir o Render, a cena chega muito mais depressa, e as edições feitas no projeto aparecem na prévia sem reenviar tudo.
- **Lateral em abas.** O painel Render ganhou seis abas com ícones: Qualidade e Imagem, Céu e Sol, Iluminação, Materiais, Cenas e Vídeo, e Saída. A última aba aberta é lembrada.

## 3. Aparência de foto (seção Imagem)

- **Tonalidade local.** Ajusta áreas claras e escuras da imagem sem estourar o céu nem apagar as sombras.
- **Balanço de branco.** Corrige a cor da luz para o branco ficar neutro.
- **Curva de cor AgX e looks.** Nova curva de tonalidade para cores mais naturais nas áreas claras, com looks prontos para escolher.
- **Efeitos de lente.** Vinheta, desfoque de profundidade e brilho de luz em objetos claros.

## 4. Iluminação

- **Aba Iluminação.** Reúne os controles de luz: luzes artificiais, intensidade das luminárias, luz que rebate, céu, sol, brilho das lâmpadas visíveis e halo.
- **Liga e desliga por luminária.** Cada luminária pode ser ligada ou desligada separadamente, sem mexer no projeto.
- **Dimmer por luminária.** Intensidade de 0 % a 100 %, por luminária. Ao mudar uma luminária de um grupo, a mudança vale para todas as iguais do grupo.
- **Perfis de luz.** Downlight aberto, spot fechado, wall-washer (lava a parede), difuso ou o padrão da família.
- **Arquivos IES.** Você pode importar arquivos de luminária no formato IES, que são os arquivos de fabricantes.
- **Lâmpada visível e halo.** A lâmpada pode aparecer como bulbo ou difusor brilhante, com a cor do difusor escolhida por você. O halo é o brilho ao redor da luminária acesa.

## 5. Materiais

- **Texturas com relevo.** Os materiais usam fotos de texturas livres (licença CC0), com relevo. Madeira, porcelanato, tijolo e outros ficam com aparência natural.
- **Aba Texturas.** No painel Render, você define a qualidade das texturas (automática, 2K, 4K ou 8K), a intensidade do relevo e a anti-repetição.
- **Anti-repetição.** Pisos e paredes deixam de mostrar o mesmo desenho repetido em grade. Pode ser ligada para o projeto inteiro ou só para um material.
- **Veio da madeira.** O veio segue o comprimento da peça, sem listras atravessadas, inclusive em painéis finos como estantes e armários.
- **Edição de materiais ao vivo.** Ao mudar cor, textura ou brilho de um material, a mudança aparece na hora. Há esferas de prévia e conta-gotas para pegar a cor de qualquer ponto da cena.
- **Tornar único.** Transforma o material usado por um objeto em uma cópia própria, para ajustar esse objeto sem afetar os outros.
- **Editor de materiais por canais.** Organização em canais recolhíveis (Cor/Albedo, Rugosidade, Relevo, Reflexão/Metal, Transparência/Vidro e Emissão), cada mapa com miniatura, troca/remoção, escolha da biblioteca CC0 ou arquivo local, escala/deslocamento/rotação (em mm e graus) e trava de proporção.
- **Tipos de material adaptativos.** Alternar entre Genérico, Vidro, Água, Carpete/Tecido, Vegetação/folhagem, Emissivo (difusor/LED) e Metal mostra apenas os controles pertinentes no modo Básico e abre os ajustes detalhados no modo Avançado, com esfera de prévia em estúdio claro/neutro/escuro e botão de restaurar.

## 6. Cenas e vídeo

- **Faixa de cenas com miniaturas.** Cada cena salva guarda uma miniatura da vista. A faixa aparece abaixo da imagem e pode ser recolhida.
- **Até 24 cenas.** Cada cena guarda o ângulo da câmera e a hora do sol. Dá para ir para uma cena, renomear, regravar com a vista atual ou excluir. As cenas continuam salvas ao fechar e abrir o projeto. Os atalhos Ctrl+1 a Ctrl+9 vão para as nove primeiras.
- **Linha do tempo de vídeo.** Adicione pontos de câmera direto da vista atual, converta cenas salvas em pontos da linha do tempo com um clique, arraste para ajustar tempos e edite duração, suavização (`linear`, `ease-in`, `ease-out`, `ease-in-out`), duplicação e ordem por trecho.
- **Caminho da câmera no palco 3D e trilhas extras.** Visualize e ajuste a curva e os pontos da câmera direto sobre o palco, anime a hora do dia suavemente entre pontos (sem cortes bruscos) e, se desejar, anime foco e abertura (profundidade de campo), com prévia ao vivo na própria barra (`play/pause` e *scrub*).
- **Exportação em linha de montagem (MP4 ou PNG).** Exporta PNG ou MP4 (com o codificador opcional instalado) mantendo a exposição travada entre quadros e processando GPU, remoção de ruído (OIDN) e codificação em paralelo com estimativa de tempo.

## 7. Componentes opcionais baixáveis

O Hestia continua leve. Dois recursos pesados são instalados sob demanda, pelo próprio programa, e ficam guardados fora da pasta de instalação, para sobreviverem às atualizações (também é possível instalar a partir de um arquivo local baixado antes):

- **Remoção de ruído com IA (Intel Open Image Denoise).** Deixa as imagens do render mais limpas com menos amostras. Ocupa cerca de 48 MB no download (~120 MB extraído). No Linux, o extrator lida diretamente com links simbólicos internos de bibliotecas versionadas. No Windows, requer o Microsoft Visual C++ Redistributable (x64) — o diálogo inclui o aviso e link oficial da Microsoft. Sem ele, o render funciona normalmente, só sem a remoção de ruído por IA.
- **Codificador de vídeo (ffmpeg).** Necessário apenas para exportar vídeo em MP4 (cerca de 47 MB no download); sem ele, o Hestia continua salvando as sequências de quadros PNG.

## 8. Editor de móveis

**Montagem, camadas e vistas**

- **Cinco camadas de trabalho.** Alternância clara entre Caixaria, Divisão, Frente/Portas, Gavetas e Acabamento, com painel contextual enxuto no modo Básico e detalhes no Avançado.
- **Vista frontal 2D editável.** Confira e edite vãos, portas, gavetas e cotas direto na elevação frontal do móvel.
- **Caixaria, gavetas completas e internas.** Laterais, fundo, tampos, divisórias, prateleiras, nichos, pés (4, 6 ou 8), gaveteiros externos completos na fachada e gavetas internas com frentes de porta, gaveta ou nicho e folga/sobreposição configurável.
- **Módulos, espelhamento e repetição.** Copie conteúdos entre espaços, espelhe em X, repita módulos aninhados e comece de 8 modelos de partida prontos (balcão, aéreo, torre, roupeiro, painel de TV, nicho, gaveteiro e outros) ou salve os seus.

**Conferência, ferragens, acabamento e medidas finais**

- **Alças L/A/P no 3D e medidas finais.** Alças interativas de largura, altura e profundidade no próprio 3D, medidas usuais em um clique e cadeado de proporção/acompanhamento de tamanho.
- **Conferência automática e lista de corte.** Alerta peças fora do móvel ou em colisão e gera lista de corte com plano de chapa para corte das peças.
- **Ferragens e acabamento completo.** Seleção visual de ferragens por imagem (dobradiças, corrediças, puxadores), conta-gotas/esferas de material por peça ou região integrados ao editor de materiais e configuração de fita de borda por lado.
- **Atalhos e 7 idiomas.** Atalhos de teclado dedicados (incluindo ajuda rápida `?`) e tradução completa nos 7 idiomas suportados (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`).

## 9. Esquadrias

- **Furo com forma.** Portas e janelas podem ter furo com forma real, como janela redonda, arco pleno, abatido, ogival, trapézio e outras. O furo é feito de verdade na parede, e o 3D, a planta, o corte, a elevação e os quantitativos mostram a forma.
- **Paredes inclinadas e curvas.** O furo também funciona em paredes inclinadas e em paredes curvas.
- **Limite desta versão.** Em parede curva e inclinada ao mesmo tempo, esquadrias não são aceitas nesta versão. A parede pode ser criada normalmente; ao tentar inserir uma esquadria nela, o programa avisa. Esquadrias que já estejam nesse tipo de parede continuam no arquivo, marcadas como não suportadas.

## 10. Estilo de prancha

- **Hachuras de materiais.** Novos padrões de hachura para cortes (tijolo, concreto, madeira, isolante, terra, pedra, gesso, aço e outros), com o mesmo visual na tela e na folha impressa.
- **Linha oculta com cara de prancha.** Superfícies em papel, contorno do que é cortado em tinta cheia e arestas de telhado em tinta.
- **Conjuntos de penas.** Padrão, Leve e Forte, além de conjuntos próprios que você grava.
- **13 tipos de parede novos.** Entre eles, o wood frame (madeira, lã mineral e gesso acartonado). Aparecem em projetos novos.
- **Plantas por disciplina.** Cada disciplina tem sua apresentação na planta e no corte, com a opacidade das demais disciplinas ajustada.
- **Prancha base.** Ponto de partida de prancha para começar um projeto já com o estilo pronto.
- **Idioma automático.** O programa abre no idioma do navegador. Se o idioma não for suportado, abre em inglês.
- **Ambientes.** O nome do ambiente aparece na planta de piso.
- **Órbita 3D fluida.** Girar a vista 3D acompanha 60 quadros por segundo nos projetos comuns.

## 11. Biblioteca: categoria Decoração

Nova categoria com 20 famílias prontas, visíveis no 3D e no render:

- **Cozinha:** tábua de corte, fruteira com frutas, porta-temperos, chaleira, cafeteira prensa, pratos empilhados, copos na bandeja e vaso com erva.
- **Banheiro:** toalha dobrada, toalha pendurada, tapete de banheiro, kit de bancada de banheiro e cesto de ripas.
- **Sala e quarto:** planta em vaso, quadro com moldura, tapete, almofadas, manta dobrada, livros e cortina.

## 12. Experimental

Estes recursos estão na versão, mas ainda não são de uso normal no trabalho:

- **Traçado (path tracing).** Modo que calcula a luz seguindo os raios de forma mais fiel. Fica no nível máximo do refino em repouso e pode ser lento. Aparece como "Traçado (path tracing) — experimental". Por padrão, não vem ligado.
- **Filtro de ruído.** Reduz o chiado da imagem em alguns cálculos de luz. Depende do componente opcional da seção 7.
- **Assistente de IA dos Suplementos.** A estrutura está pronta: o assistente propõe uma prévia das alterações, que só é aplicada depois de você confirmar. Ainda não há uma IA real conectada.

## 13. Correções de estabilidade

- **Motor de geometria com muitas paredes de camadas finas.** Projetos com muitas paredes finas e agrupadas são calculados sem áreas erradas.
- **Captura.** A captura não trava mais o programa e começa sem espera visível.
- **Junções de paredes.** Corrigidas as faixas de luz nas junções e o encontro com o telhado.
- **Envio da cena ao render.** Edições feitas no projeto são refletidas na prévia sem reenviar a cena inteira.
- **Componentes e erros.** Falhas de componentes opcionais passam a mostrar mensagem clara, com a opção de instalar a partir de um arquivo.
