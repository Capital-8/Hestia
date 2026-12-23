# Estresse e fluidez da elétrica e do preventivo

Relatório gerado por `packages/render/src/estresseEletricaFluidez.test.ts` (medição pura em CPU, sem navegador).
As cenas têm três pavimentos (elevações 0, 3 e 6 m), cortes e elevações abertos, alternância 2D/3D e sequência de pan/zoom.
Orçamentos literais: cada ferramenta do Modificar sobre até 500 elementos < 250 ms; selecionar 500 < 100 ms; replanejar a vista após pan/zoom < 40 ms com cache quente; razão de tempo n → 4n < 6.
Os números da tabela são medidos depois da pequena correção local descrita adiante; não houve outra alteração de código de produção nesta frente.
A escala pelo gizmo é medida também em `apps/web/src/ui/viewport/eletEstresseEscalaFluidez.test.ts` (500 pontos, outros 499 intactos, orçamento 250 ms).

## Tabela ferramenta × cena

| Cena | Ferramenta | Tempo (ms) | Orçamento (ms) | Aprovado | Observação |
|---|---|---:|---:|---|---|
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.29 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por janela | 55 | 100 | sim | 500 componentes; 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | mover | 91.8 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | girar | 42.77 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | espelhar | 76.73 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | matriz | 215.79 | 250 | sim | 500 selecionados; linear ×3 |
| 500 pontos elétricos mistos (3 pavimentos) | copiar | 120.92 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar | 106.64 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar em níveis | 46.19 | 250 | sim | 500 selecionados; destino lv_1 |
| 500 pontos elétricos mistos (3 pavimentos) | alinhar | 16.29 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 500 pontos elétricos mistos (3 pavimentos) | apagar | 10.23 | 250 | sim | 500 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por filtro | 0.06 | 100 | sim | 100 componentes em 3 níveis |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por janela | 8.44 | 100 | sim | 100 componentes; 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | mover | 133.46 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | girar | 69.62 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | espelhar | 85.76 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | matriz | 186.76 | 250 | sim | 100 selecionados; linear ×3 |
| 100 quadros de 54 módulos (3 pavimentos) | copiar | 117.31 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar | 56.03 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar em níveis | 41.92 | 250 | sim | 100 selecionados; destino lv_1 |
| 100 quadros de 54 módulos (3 pavimentos) | alinhar | 11.47 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 100 quadros de 54 módulos (3 pavimentos) | apagar | 2.68 | 250 | sim | 100 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por filtro | 0.15 | 100 | sim | 300 componentes em 3 níveis |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por janela | 21.48 | 100 | sim | 300 componentes; 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | mover | 59.5 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | girar | 28.19 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | espelhar | 50.53 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | matriz | 108.09 | 250 | sim | 300 selecionados; linear ×3 |
| 300 luminárias de 6 tipos (3 pavimentos) | copiar | 67.03 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar | 65.7 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar em níveis | 16.15 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 luminárias de 6 tipos (3 pavimentos) | alinhar | 9.99 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 luminárias de 6 tipos (3 pavimentos) | apagar | 6.43 | 250 | sim | 300 selecionados |
| 200 caixas de passagem (3 pavimentos) | selecionar por filtro | 0.16 | 100 | sim | 200 componentes em 3 níveis |
| 200 caixas de passagem (3 pavimentos) | selecionar por janela | 12.89 | 100 | sim | 200 componentes; 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | mover | 31.46 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | girar | 21.38 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | espelhar | 39.94 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | matriz | 69.3 | 250 | sim | 200 selecionados; linear ×3 |
| 200 caixas de passagem (3 pavimentos) | copiar | 56 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar | 37.24 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar em níveis | 10.69 | 250 | sim | 200 selecionados; destino lv_1 |
| 200 caixas de passagem (3 pavimentos) | alinhar | 6.38 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 200 caixas de passagem (3 pavimentos) | apagar | 3.95 | 250 | sim | 200 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por filtro | 0.27 | 100 | sim | 330 componentes em 3 níveis |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por janela | 16.12 | 100 | sim | 330 componentes; 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | mover | 85.17 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | girar | 61.29 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | espelhar | 86.53 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | matriz | 156.56 | 250 | sim | 330 selecionados; linear ×3 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | copiar | 120.66 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar | 66.55 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar em níveis | 28.03 | 250 | sim | 330 selecionados; destino lv_1 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | alinhar | 88.47 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | apagar | 7.55 | 250 | sim | 330 selecionados |
| 300 itens do preventivo (3 pavimentos) | selecionar por filtro | 0.2 | 100 | sim | 300 componentes em 3 níveis |
| 300 itens do preventivo (3 pavimentos) | selecionar por janela | 25.25 | 100 | sim | 300 componentes; 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | mover | 57.19 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | girar | 30.59 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | espelhar | 36.38 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | matriz | 96 | 250 | sim | 300 selecionados; linear ×3 |
| 300 itens do preventivo (3 pavimentos) | copiar | 70.58 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar | 49.6 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar em níveis | 14.55 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 itens do preventivo (3 pavimentos) | alinhar | 8.29 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 itens do preventivo (3 pavimentos) | apagar | 5.58 | 250 | sim | 300 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.21 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos em 1 nível | selecionar por janela | 13.8 | 100 | sim | 500 componentes; 500 selecionados na janela |
| 500 pontos elétricos mistos (3 pavimentos) | desfazer/refazer | 0 | — | sim | sem chamada a resolverComponente; os outros elementos mantêm a identidade |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | mover conjunto | 26.92 | 250 | sim | 10 membros + linha-base; outros intactos |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | escalar bloco | 3.85 | 250 | sim | bloco importado: escala 1 → 1,75; 500 pontos e 29 blocos intactos |
| 500 pontos elétricos mistos (3 pavimentos) | escalar | 5.31 | 250 | sim | alvo p0; outros 499 intactos |
| crescimento n → 4n | selecionar por filtro (lote de 20 chamadas) | 1.92 | — | sim | n=125: 1.06 ms; 4n=500: 1.92 ms; razão 1.81 < 6 |
| crescimento n → 4n | planejar a planta (primeiro quadro + 12 pan/zoom) | 4.37 | — | sim | n=125: 2.61 ms; 4n=500: 4.37 ms; razão 1.68 < 6 |
| crescimento n → 4n | mover a seleção inteira (fria: novo projeto por rodada) | 71.23 | — | sim | n=125: 20.64 ms; 4n=500: 71.23 ms; razão 3.45 < 6 |
| 500 pontos elétricos mistos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.02 | 40 | sim | lv_0; quadro inicial 15.91 ms; 0 geometrias refeitas |
| 100 quadros de 54 módulos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 12.26 ms; 0 geometrias refeitas |
| 300 luminárias de 6 tipos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 18.12 ms; 0 geometrias refeitas |
| 200 caixas de passagem (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.03 | 40 | sim | lv_0; quadro inicial 16 ms; 0 geometrias refeitas |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 47.15 ms; 0 geometrias refeitas |
| 300 itens do preventivo (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.07 | 40 | sim | lv_0; quadro inicial 39.16 ms; 0 geometrias refeitas |
| cena combinada (3 pavimentos) · lv_0 | replanejar vista (pan/zoom, cache quente) | 0.09 | 40 | sim | quadro inicial 125.25 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_1 | replanejar vista (pan/zoom, cache quente) | 0.09 | 40 | sim | quadro inicial 216.55 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_2 | replanejar vista (pan/zoom, cache quente) | 0.09 | 40 | sim | quadro inicial 205.65 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina ligada) | 0.14 | 40 | sim | ocultos 225, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina desligada) | 0.46 | 40 | sim | ocultos 1730, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (corte deslocado na planta) | 0.09 | 40 | sim | cut=1,8 m; quadro inicial 49.18 ms |
| cena combinada (3 pavimentos) | replanejar corte-base (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 701.04 ms |
| cena combinada (3 pavimentos) | replanejar corte-deslocado (pan/zoom) | 0 | 40 | sim | montagens 1, reusos 12; inicial 370.75 ms |
| cena combinada (3 pavimentos) | replanejar elevação (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 608.61 ms |
| cena combinada (3 pavimentos) | alternar 2D/3D (quadro 2D + câmera 3D) | 0.33 | 40 | sim | 2D 0.11 ms, 3D 0.33 ms; malhas 3D refeitas 0; inicial 3D 759.78 ms |
| 500 pontos elétricos mistos (3 pavimentos) | 3D: 18 cliques em matrizes de câmera | 3.89 | 40 | sim | sem refazer malha; mediana de 5 passadas; 20 acertos no total |

## Correção local de desempenho (antes × depois)

- `packages/tools/src/componentGhost.ts`: na prévia de translação (matriz/copiar/arrastar), cada pose criava um objeto novo de componente e furava o cache de pegada por instância, refazendo a união das peças de cada cópia a cada movimento do cursor. Agora a translação pura reutiliza a pegada em cache da instância original e desloca os anéis.
- Efeito medido: na `matriz` de 100 quadros de 54 módulos, a linha de base tinha 156,26 ms em execução isolada e pico de 243,23 ms em execução completa (orçamento 250 ms); depois da correção, 155,91 ms isolada e 186.76 ms na execução completa da tabela acima. O custo restante vem do ensaio e da gravação em lote das cópias, não da prévia. Nos 500 pontos a prévia de cópia/matriz também deixa de recalcular pegadas.

## Medições abertas

- 500 pontos elétricos mistos (3 pavimentos) · lv_0: primeiro quadro 15.91 ms (geometria + sobreposição), pan/zoom quente mediano 0.02 ms, sobreposições refeitas 0.
- 100 quadros de 54 módulos (3 pavimentos) · lv_0: primeiro quadro 12.26 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 luminárias de 6 tipos (3 pavimentos) · lv_0: primeiro quadro 18.12 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 200 caixas de passagem (3 pavimentos) · lv_0: primeiro quadro 16 ms (geometria + sobreposição), pan/zoom quente mediano 0.03 ms, sobreposições refeitas 0.
- 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) · lv_0: primeiro quadro 47.15 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 itens do preventivo (3 pavimentos) · lv_0: primeiro quadro 39.16 ms (geometria + sobreposição), pan/zoom quente mediano 0.07 ms, sobreposições refeitas 0.
- Cena combinada · lv_0: primeiro quadro 125.25 ms; pan/zoom quente mediano 0.09 ms.
- Cena combinada · lv_1: primeiro quadro 216.55 ms; pan/zoom quente mediano 0.09 ms.
- Cena combinada · lv_2: primeiro quadro 205.65 ms; pan/zoom quente mediano 0.09 ms.
- Corte/elevação corte-base: primeiro quadro 701.04 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Corte/elevação corte-deslocado: primeiro quadro 370.75 ms; pan/zoom quente mediano 0 ms; montagens 1, reusos 12.
- Corte/elevação elevacao: primeiro quadro 608.61 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Alternância 2D/3D: 3D inicial 759.78 ms (535 malhas de componente); 2D mediano 0.11 ms; câmera 3D mediana 0.33 ms; malhas refeitas na alternância 0; geometria 2D refeita 0 por pavimento.

## Comandos dos roteiros manuais no navegador

Executar manualmente, um por vez, na raiz do repositório (fora do portão; o navegador roda sem GPU):

```bash
node tests/e2e/elet-estresse-modificar.mjs
node tests/e2e/elet-estresse-vistas.mjs
```

## Testes puros (CPU)

```bash
npx vitest run packages/tools/src/eletEstresseFluidez.test.ts packages/render/src/plan/eletEstresseFluidez.test.ts packages/render/src/estresseEletricaFluidez.test.ts apps/web/src/ui/viewport/eletEstresseEscalaFluidez.test.ts --pool=forks --poolOptions.forks.singleFork
```
