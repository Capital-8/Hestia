# Protótipo do modo Avançado

**Para abrir:** baixe a pasta `prototipo` inteira e dê dois cliques em `index.html`. Não precisa instalar nada nem abrir servidor. Use o computador, com mouse.

Sem internet, só a fonte da tela muda. O que você monta fica guardado apenas no seu navegador.

## O que dá para fazer

- Montar com guia na tela: sofá (14 passos), ar-condicionado (10) e carro (13).
- Escolher **Vazio** e modelar sem guia.
- Desenhar, puxar, cortar, encostar, repetir, girar um perfil, estofar e fazer a carroceria por três linhas.
- Mudar largura, profundidade e altura depois. As peças acompanham sem fórmula.
- Desfazer, refazer e recomeçar.

## O que ainda é simulado ou falta

- Faróis, lanternas, placas, aro das rodas e o miolo escuro do ar-condicionado entram prontos.
- Não há lista de corte, furação, pontos de ligação nem como girar uma peça solta.
- O corte só funciona em peça puxada, antes de estofar.
- As contas são em JavaScript, feitas para jogar fora. No Hestia nasceriam em Rust.

## O que foi testado

Os três roteiros, do começo ao fim, com mouse simulado por programa, com a mão tremendo 5 pixels e no tamanho de um celular. Também desfazer e refazer tudo, montar do vazio e milhares de ações ao acaso.

**Não foi aberto num navegador de verdade.** Falta ver se a cena fica fluida, se o gesto é confortável e como fica num celular real.

Para rodar os testes, copie a pasta `prototipo` para fora do repositório e, dentro dela:

```
npm install
npm test
```

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `index.html`, `estilo.css`, `app.js` | Tela, mouse, painéis e desenho das guias |
| `modelo.js` | Peças, relações entre elas e mudança de medida |
| `roteiros.js` | Os passos do sofá, do ar-condicionado e do carro |
| `solido.js` | Puxar, cortar, esvaziar, estofar e girar |
| `casca.js` | Carroceria por linhas |
| `three.min.js` | Three.js r160, biblioteca de terceiros com licença MIT, sem mudança. Ver `three.LICENSE.txt` |
| `testes/` | Testes em Node |

As regras de cada conta estão em [CONTAS.md](CONTAS.md).
