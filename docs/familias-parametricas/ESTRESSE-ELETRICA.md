# Estresse e fluidez da elétrica e do preventivo

Relatório gerado por `packages/render/src/estresseEletricaFluidez.test.ts` (medição pura em CPU, sem navegador).
As cenas têm três pavimentos (elevações 0, 3 e 6 m), cortes e elevações abertos, alternância 2D/3D e sequência de pan/zoom.
Orçamentos literais: cada ferramenta do Modificar sobre até 500 elementos < 250 ms; selecionar 500 < 100 ms; replanejar a vista após pan/zoom < 40 ms com cache quente; razão de tempo n → 4n < 6.
Os números da tabela são medidos depois da pequena correção local descrita adiante; não houve outra alteração de código de produção nesta frente.
A escala pelo gizmo é medida também em `apps/web/src/ui/viewport/eletEstresseEscalaFluidez.test.ts` (500 pontos, outros 499 intactos, orçamento 250 ms).

## Tabela ferramenta × cena

| Cena | Ferramenta | Tempo (ms) | Orçamento (ms) | Aprovado | Observação |
|---|---|---:|---:|---|---|
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.33 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por janela | 31.99 | 100 | sim | 500 componentes; 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | mover | 89.28 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | girar | 49.75 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | espelhar | 85.03 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | matriz | 182.88 | 250 | sim | 500 selecionados; linear ×3 |
| 500 pontos elétricos mistos (3 pavimentos) | copiar | 120.8 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar | 97.68 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar em níveis | 27.73 | 250 | sim | 500 selecionados; destino lv_1 |
| 500 pontos elétricos mistos (3 pavimentos) | alinhar | 14.82 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 500 pontos elétricos mistos (3 pavimentos) | apagar | 10.05 | 250 | sim | 500 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por filtro | 0.06 | 100 | sim | 100 componentes em 3 níveis |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por janela | 7.3 | 100 | sim | 100 componentes; 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | mover | 90.59 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | girar | 56.62 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | espelhar | 85.54 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | matriz | 168.69 | 250 | sim | 100 selecionados; linear ×3 |
| 100 quadros de 54 módulos (3 pavimentos) | copiar | 104.27 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar | 52.18 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar em níveis | 28.16 | 250 | sim | 100 selecionados; destino lv_1 |
| 100 quadros de 54 módulos (3 pavimentos) | alinhar | 8.96 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 100 quadros de 54 módulos (3 pavimentos) | apagar | 2.17 | 250 | sim | 100 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por filtro | 0.17 | 100 | sim | 300 componentes em 3 níveis |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por janela | 14.87 | 100 | sim | 300 componentes; 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | mover | 45.64 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | girar | 23.62 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | espelhar | 42.48 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | matriz | 101.2 | 250 | sim | 300 selecionados; linear ×3 |
| 300 luminárias de 6 tipos (3 pavimentos) | copiar | 74.7 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar | 58.69 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar em níveis | 15.87 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 luminárias de 6 tipos (3 pavimentos) | alinhar | 9.52 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 luminárias de 6 tipos (3 pavimentos) | apagar | 6.08 | 250 | sim | 300 selecionados |
| 200 caixas de passagem (3 pavimentos) | selecionar por filtro | 0.08 | 100 | sim | 200 componentes em 3 níveis |
| 200 caixas de passagem (3 pavimentos) | selecionar por janela | 10.02 | 100 | sim | 200 componentes; 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | mover | 28.39 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | girar | 19.26 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | espelhar | 25.68 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | matriz | 62.96 | 250 | sim | 200 selecionados; linear ×3 |
| 200 caixas de passagem (3 pavimentos) | copiar | 42.28 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar | 35.04 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar em níveis | 11.75 | 250 | sim | 200 selecionados; destino lv_1 |
| 200 caixas de passagem (3 pavimentos) | alinhar | 6.02 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 200 caixas de passagem (3 pavimentos) | apagar | 3.99 | 250 | sim | 200 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por filtro | 0.18 | 100 | sim | 330 componentes em 3 níveis |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por janela | 18.41 | 100 | sim | 330 componentes; 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | mover | 76.88 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | girar | 46.81 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | espelhar | 66.08 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | matriz | 167.19 | 250 | sim | 330 selecionados; linear ×3 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | copiar | 106.94 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar | 63.42 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar em níveis | 18.12 | 250 | sim | 330 selecionados; destino lv_1 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | alinhar | 72.52 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | apagar | 6.37 | 250 | sim | 330 selecionados |
| 300 itens do preventivo (3 pavimentos) | selecionar por filtro | 0.16 | 100 | sim | 300 componentes em 3 níveis |
| 300 itens do preventivo (3 pavimentos) | selecionar por janela | 15.98 | 100 | sim | 300 componentes; 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | mover | 41.26 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | girar | 21.18 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | espelhar | 36.57 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | matriz | 92.89 | 250 | sim | 300 selecionados; linear ×3 |
| 300 itens do preventivo (3 pavimentos) | copiar | 64.02 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar | 50.15 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar em níveis | 16.16 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 itens do preventivo (3 pavimentos) | alinhar | 8.46 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 itens do preventivo (3 pavimentos) | apagar | 6.35 | 250 | sim | 300 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.21 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos em 1 nível | selecionar por janela | 14.98 | 100 | sim | 500 componentes; 500 selecionados na janela |
| 500 pontos elétricos mistos (3 pavimentos) | desfazer/refazer | 0 | — | sim | sem chamada a resolverComponente; os outros elementos mantêm a identidade |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | mover conjunto | 29.31 | 250 | sim | 10 membros + linha-base; outros intactos |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | escalar bloco | 4.98 | 250 | sim | bloco importado: escala 1 → 1,75; 500 pontos e 29 blocos intactos |
| 500 pontos elétricos mistos (3 pavimentos) | escalar | 5.45 | 250 | sim | alvo p0; outros 499 intactos |
| crescimento n → 4n | selecionar por filtro (lote de 20 chamadas) | 2.22 | — | sim | n=125: 0.67 ms; 4n=500: 2.22 ms; razão 3.3 < 6 |
| crescimento n → 4n | planejar a planta (primeiro quadro + 12 pan/zoom) | 5.17 | — | sim | n=125: 3.56 ms; 4n=500: 5.17 ms; razão 1.45 < 6 |
| crescimento n → 4n | mover a seleção inteira (fria: novo projeto por rodada) | 73.31 | — | sim | n=125: 20.62 ms; 4n=500: 73.31 ms; razão 3.55 < 6 |
| 500 pontos elétricos mistos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.02 | 40 | sim | lv_0; quadro inicial 21.64 ms; 0 geometrias refeitas |
| 100 quadros de 54 módulos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 13.2 ms; 0 geometrias refeitas |
| 300 luminárias de 6 tipos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 20.33 ms; 0 geometrias refeitas |
| 200 caixas de passagem (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.03 | 40 | sim | lv_0; quadro inicial 12.99 ms; 0 geometrias refeitas |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 69.71 ms; 0 geometrias refeitas |
| 300 itens do preventivo (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.08 | 40 | sim | lv_0; quadro inicial 59.93 ms; 0 geometrias refeitas |
| cena combinada (3 pavimentos) · lv_0 | replanejar vista (pan/zoom, cache quente) | 0.19 | 40 | sim | quadro inicial 132.2 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_1 | replanejar vista (pan/zoom, cache quente) | 0.1 | 40 | sim | quadro inicial 269 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_2 | replanejar vista (pan/zoom, cache quente) | 0.21 | 40 | sim | quadro inicial 253.55 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina ligada) | 0.13 | 40 | sim | ocultos 225, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina desligada) | 0.49 | 40 | sim | ocultos 1730, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (corte deslocado na planta) | 0.09 | 40 | sim | cut=1,8 m; quadro inicial 55.65 ms |
| cena combinada (3 pavimentos) | replanejar corte-base (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 286.58 ms |
| cena combinada (3 pavimentos) | replanejar corte-deslocado (pan/zoom) | 0 | 40 | sim | montagens 1, reusos 12; inicial 182.27 ms |
| cena combinada (3 pavimentos) | replanejar elevação (pan/zoom) | 0 | 40 | sim | montagens 1, reusos 12; inicial 287.73 ms |
| cena combinada (3 pavimentos) | alternar 2D/3D (quadro 2D + câmera 3D) | 0.38 | 40 | sim | 2D 0.13 ms, 3D 0.38 ms; malhas 3D refeitas 0; inicial 3D 639.97 ms |
| 500 pontos elétricos mistos (3 pavimentos) | 3D: 18 cliques em matrizes de câmera | 4.57 | 40 | sim | sem refazer malha; mediana de 5 passadas; 20 acertos no total |

## Correção local de desempenho (antes × depois)

- `packages/tools/src/componentGhost.ts`: na prévia de translação (matriz/copiar/arrastar), cada pose criava um objeto novo de componente e furava o cache de pegada por instância, refazendo a união das peças de cada cópia a cada movimento do cursor. Agora a translação pura reutiliza a pegada em cache da instância original e desloca os anéis.
- Efeito medido: na `matriz` de 100 quadros de 54 módulos, a linha de base tinha 156,26 ms em execução isolada e pico de 243,23 ms em execução completa (orçamento 250 ms); depois da correção, 155,91 ms isolada e 168.69 ms na execução completa da tabela acima. O custo restante vem do ensaio e da gravação em lote das cópias, não da prévia. Nos 500 pontos a prévia de cópia/matriz também deixa de recalcular pegadas.

## Medições abertas

- 500 pontos elétricos mistos (3 pavimentos) · lv_0: primeiro quadro 21.64 ms (geometria + sobreposição), pan/zoom quente mediano 0.02 ms, sobreposições refeitas 0.
- 100 quadros de 54 módulos (3 pavimentos) · lv_0: primeiro quadro 13.2 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 luminárias de 6 tipos (3 pavimentos) · lv_0: primeiro quadro 20.33 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 200 caixas de passagem (3 pavimentos) · lv_0: primeiro quadro 12.99 ms (geometria + sobreposição), pan/zoom quente mediano 0.03 ms, sobreposições refeitas 0.
- 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) · lv_0: primeiro quadro 69.71 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 itens do preventivo (3 pavimentos) · lv_0: primeiro quadro 59.93 ms (geometria + sobreposição), pan/zoom quente mediano 0.08 ms, sobreposições refeitas 0.
- Cena combinada · lv_0: primeiro quadro 132.2 ms; pan/zoom quente mediano 0.19 ms.
- Cena combinada · lv_1: primeiro quadro 269 ms; pan/zoom quente mediano 0.1 ms.
- Cena combinada · lv_2: primeiro quadro 253.55 ms; pan/zoom quente mediano 0.21 ms.
- Corte/elevação corte-base: primeiro quadro 286.58 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Corte/elevação corte-deslocado: primeiro quadro 182.27 ms; pan/zoom quente mediano 0 ms; montagens 1, reusos 12.
- Corte/elevação elevacao: primeiro quadro 287.73 ms; pan/zoom quente mediano 0 ms; montagens 1, reusos 12.
- Alternância 2D/3D: 3D inicial 639.97 ms (535 malhas de componente); 2D mediano 0.13 ms; câmera 3D mediana 0.38 ms; malhas refeitas na alternância 0; geometria 2D refeita 0 por pavimento.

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
