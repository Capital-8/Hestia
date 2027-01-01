# Contas de geometria do protótipo

Código próprio, escrito do zero, em JavaScript puro e sem build.

## Convenções
- mm. x = largura (esquerda para direita), y = profundidade (frente em y=0, fundo em y+), z = altura. Mão direita.
- Cada arquivo funciona no navegador e no Node: `(function(G){ ... })(typeof module!=='undefined'&&module.exports?module.exports:(globalThis.GEO=globalThis.GEO||{}));`
- Malha = {pos:Float32Array, nor:Float32Array, arestas:Float32Array}. Triângulos soltos (9 números por triângulo em pos e em nor), normal para fora, sentido anti-horário visto de fora. Normais suaves em curva, vivas em quina (> 35 graus). `arestas` = pares de pontos (6 números por segmento) das quinas vivas, para desenhar contorno fino.
- Perfil 2D = [[u,v],...] fechado, sem repetir o primeiro ponto, qualquer sentido (a função acerta). Plano por eixo de extrusão: eixo 'x' -> (u,v)=(y,z); 'y' -> (x,z); 'z' -> (x,y).
- Nunca devolver NaN nem lançar por entrada torta (perfil degenerado -> malha vazia). Cada função < 30 ms em tamanho normal, porque roda enquanto a pessoa arrasta.

## Arquivo 1: solido.js
- `suavizar(pontos, fechado, passos=8)`: pontos [[u,v,s]], s=1 curva, s=0 ou ausente quina. Trecho entre duas quinas é reta; trecho que toca ponto curvo é curva que passa pelos pontos (Catmull-Rom centrípeta ou melhor, sem laço nem barriga exagerada). Devolve [[u,v]].
- `prisma({perfil,eixo,de,ate,parede=0,cortes=[{perfil,eixo,de,ate}]})` -> Malha. Sólido puxado de `de` a `ate`. `parede`>0: oco por dentro, fechado, com essa espessura em todas as faces. `cortes`: tira o volume de cada corte (outro prisma, qualquer eixo, podendo passar do sólido), com as paredes internas do corte desenhadas. Sugestão: triangule o perfil, trate material e corte como uniões de prismas convexos, recorte polígonos por planos. Vários cortes em sequência têm de funcionar. Sem frestas visíveis.
- `estofo({perfil,eixo,de,ate,raio=40,volume=20,vivo=0})` -> {corpo:Malha, vivo:Malha|null}. Almofada/espuma com tecido: bordas bem redondas de raio `raio` (limitado ao que cabe), faces com barriga de `volume` mm no meio, tudo suave. `vivo`>0: cordão de raio `vivo` nas duas bordas. Perfil qualquer (retângulo de almofada, círculo de puff, silhueta de braço de sofá de 12 pontos curvos); retângulo deve virar almofada com cantos macios também no perfil. O contorno externo das faces planas laterais fica dentro da caixa, a barriga pode passar até `volume`.
- `giro({perfil,eixo,centro:[x,y,z],seg=56})` -> Malha. Perfil [[r,w]] meio perfil fechado (r>=0 distância ao eixo, w ao longo do eixo a partir do centro), girado 360 graus. Serve para roda e pé torneado.
- `espelhar(malha,eixo,em)` (acerta sentido e normais) e `mover(malha,dx,dy,dz)`, `juntar([malhas])`, `caixa(malha)` -> {min,max}, `volume(malha)` em mm³ (para conferir estanqueidade).

## Arquivo 2: casca.js
- `casca({topo,base,largura,secao,yc,cortes=[],recortes=[]})` -> {corpo:Malha, internas:Malha, recortes:[{tipo,malha,contorno:Float32Array}]}.
  - topo, base: linha do teto e linha de baixo na vista de lado, [[x,z],...] já suavizadas, x crescente. largura: meia largura vista de cima [[x,meia]], yc = y do centro. secao: [[t,f]] com t de 0 (base) a 1 (topo) e f fração da meia largura: é o "corte de frente" que a pessoa ajusta com 4 ou 5 alças.
  - A lateral é um campo y = yc ± h(x,z), o que facilita cortes e recortes projetados. Fechado na frente, atrás e embaixo, com cantos macios (nada de aresta de faca nem bico), liso como lataria.
  - cortes: {perfil:[[x,z]], fundo}: abertura dos dois lados (caixa de roda), entrando `fundo` mm a partir da lateral, com parede interna e fundo em `internas` (material escuro), e um leve lábio na borda se ajudar.
  - recortes: {vista:'lado'|'cima', perfil, tipo:'vidro'|'porta'}: região projetada sobre a superfície, acompanhando a curva, 1 a 2 mm para fora; 'lado' sai nos dois lados; 'cima' serve para para-brisa, vidro de trás e teto. 'porta' só precisa do contorno (friso escuro fino). `contorno` = pares de segmentos.
  - Campos auxiliares exportados: `alturaLateral(params,x,z)` = h, para encostar coisas.
- `CARRO`: dados de um hatch genérico (sem marca, 4000 x 1740 x 1480, entre-eixos 2550, pneus Ø 620) com POUCOS pontos de controle, porque é o que a pessoa vai clicar: topo (até 11 pontos [x,z,s]), base (até 6), largura (até 7, meia), secao (5), caixas de roda (círculos: centro x,z e raio), vidros laterais, para-brisa e vidro traseiro (perfis de 4 a 7 pontos), portas, e meio perfil da roda em duas peças (pneu e aro) para giro. O resultado tem de parecer um carro bonito e proporcional, de qualquer ângulo.

## Testes
`node` puro: volume positivo e próximo do esperado (corte, parede), sem NaN, tempo, malha fechada (cada aresta casada ou fresta < 0,1 mm), entradas tortas (perfil de 2 pontos, autocruzado, corte que cobre tudo, corte rasante numa face).
