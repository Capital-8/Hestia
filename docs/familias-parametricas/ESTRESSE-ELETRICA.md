# Estresse e fluidez da elétrica e do preventivo

Relatório gerado por `packages/render/src/estresseEletricaFluidez.test.ts` (medição pura em CPU, sem navegador).
As cenas têm três pavimentos (elevações 0, 3 e 6 m), cortes e elevações abertos, alternância 2D/3D e sequência de pan/zoom.
Orçamentos literais: cada ferramenta do Modificar sobre até 500 elementos < 250 ms; selecionar 500 < 100 ms; replanejar a vista após pan/zoom < 40 ms com cache quente; razão de tempo n → 4n < 6.
Os números da tabela são medidos depois da pequena correção local descrita adiante; não houve outra alteração de código de produção nesta frente.
A escala pelo gizmo é medida também em `apps/web/src/ui/viewport/eletEstresseEscalaFluidez.test.ts` (500 pontos, outros 499 intactos, orçamento 250 ms).

## Tabela ferramenta × cena

| Cena | Ferramenta | Tempo (ms) | Orçamento (ms) | Aprovado | Observação |
|---|---|---:|---:|---|---|
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.5 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por janela | 44.86 | 100 | sim | 500 componentes; 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | mover | 222.72 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | girar | 95.5 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | espelhar | 92.86 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | matriz | 363.39 | 250 | não | 500 selecionados; linear ×3 |
| 500 pontos elétricos mistos (3 pavimentos) | copiar | 231.89 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar | 160.78 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar em níveis | 48.47 | 250 | sim | 500 selecionados; destino lv_1 |
| 500 pontos elétricos mistos (3 pavimentos) | alinhar | 34.48 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 500 pontos elétricos mistos (3 pavimentos) | apagar | 12.33 | 250 | sim | 500 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por filtro | 0.08 | 100 | sim | 100 componentes em 3 níveis |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por janela | 15.15 | 100 | sim | 100 componentes; 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | mover | 133.25 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | girar | 94.06 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | espelhar | 167.37 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | matriz | 286.91 | 250 | não | 100 selecionados; linear ×3 |
| 100 quadros de 54 módulos (3 pavimentos) | copiar | 212.9 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar | 51.74 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar em níveis | 28.11 | 250 | sim | 100 selecionados; destino lv_1 |
| 100 quadros de 54 módulos (3 pavimentos) | alinhar | 17 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 100 quadros de 54 módulos (3 pavimentos) | apagar | 3.59 | 250 | sim | 100 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por filtro | 0.25 | 100 | sim | 300 componentes em 3 níveis |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por janela | 28.71 | 100 | sim | 300 componentes; 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | mover | 136.55 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | girar | 58.53 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | espelhar | 109.16 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | matriz | 207.68 | 250 | sim | 300 selecionados; linear ×3 |
| 300 luminárias de 6 tipos (3 pavimentos) | copiar | 96.84 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar | 94.06 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar em níveis | 27.4 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 luminárias de 6 tipos (3 pavimentos) | alinhar | 19.72 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 luminárias de 6 tipos (3 pavimentos) | apagar | 9.05 | 250 | sim | 300 selecionados |
| 200 caixas de passagem (3 pavimentos) | selecionar por filtro | 0.16 | 100 | sim | 200 componentes em 3 níveis |
| 200 caixas de passagem (3 pavimentos) | selecionar por janela | 17.8 | 100 | sim | 200 componentes; 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | mover | 93.92 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | girar | 36.8 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | espelhar | 69.15 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | matriz | 151.25 | 250 | sim | 200 selecionados; linear ×3 |
| 200 caixas de passagem (3 pavimentos) | copiar | 84.91 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar | 54.79 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar em níveis | 14.7 | 250 | sim | 200 selecionados; destino lv_1 |
| 200 caixas de passagem (3 pavimentos) | alinhar | 14.4 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 200 caixas de passagem (3 pavimentos) | apagar | 4.35 | 250 | sim | 200 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por filtro | 0.21 | 100 | sim | 330 componentes em 3 níveis |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por janela | 17.32 | 100 | sim | 330 componentes; 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | mover | 122.2 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | girar | 61.83 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | espelhar | 93.51 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | matriz | 234.99 | 250 | sim | 330 selecionados; linear ×3 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | copiar | 157.96 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar | 63.5 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar em níveis | 18.56 | 250 | sim | 330 selecionados; destino lv_1 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | alinhar | 139.73 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | apagar | 7.42 | 250 | sim | 330 selecionados |
| 300 itens do preventivo (3 pavimentos) | selecionar por filtro | 0.16 | 100 | sim | 300 componentes em 3 níveis |
| 300 itens do preventivo (3 pavimentos) | selecionar por janela | 16.22 | 100 | sim | 300 componentes; 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | mover | 123.98 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | girar | 57.52 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | espelhar | 64.08 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | matriz | 198.48 | 250 | sim | 300 selecionados; linear ×3 |
| 300 itens do preventivo (3 pavimentos) | copiar | 119.16 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar | 51.81 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar em níveis | 15.8 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 itens do preventivo (3 pavimentos) | alinhar | 19.85 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 itens do preventivo (3 pavimentos) | apagar | 8.41 | 250 | sim | 300 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.22 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos em 1 nível | selecionar por janela | 16.65 | 100 | sim | 500 componentes; 500 selecionados na janela |
| 500 pontos elétricos mistos (3 pavimentos) | desfazer/refazer | 0 | — | sim | sem chamada a resolverComponente; os outros elementos mantêm a identidade |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | mover conjunto | 28.46 | 250 | sim | 10 membros + linha-base; outros intactos |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | escalar bloco | 5.81 | 250 | sim | bloco importado: escala 1 → 1,75; 500 pontos e 29 blocos intactos |
| 500 pontos elétricos mistos (3 pavimentos) | escalar | 3.31 | 250 | sim | alvo p0; outros 499 intactos |
| crescimento n → 4n | selecionar por filtro (lote de 20 chamadas) | 3.46 | — | sim | n=125: 1.18 ms; 4n=500: 3.46 ms; razão 2.93 < 6 |
| crescimento n → 4n | planejar a planta (primeiro quadro + 12 pan/zoom) | 4.28 | — | sim | n=125: 3.1 ms; 4n=500: 4.28 ms; razão 1.38 < 6 |
| crescimento n → 4n | mover a seleção inteira (fria: novo projeto por rodada) | 171.28 | — | sim | n=125: 47.9 ms; 4n=500: 171.28 ms; razão 3.58 < 6 |
| 500 pontos elétricos mistos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.02 | 40 | sim | lv_0; quadro inicial 17.91 ms; 0 geometrias refeitas |
| 100 quadros de 54 módulos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 10.58 ms; 0 geometrias refeitas |
| 300 luminárias de 6 tipos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 15.1 ms; 0 geometrias refeitas |
| 200 caixas de passagem (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.03 | 40 | sim | lv_0; quadro inicial 10.36 ms; 0 geometrias refeitas |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 16.84 ms; 0 geometrias refeitas |
| 300 itens do preventivo (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.07 | 40 | sim | lv_0; quadro inicial 46.02 ms; 0 geometrias refeitas |
| cena combinada (3 pavimentos) · lv_0 | replanejar vista (pan/zoom, cache quente) | 0.23 | 40 | sim | quadro inicial 118.05 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_1 | replanejar vista (pan/zoom, cache quente) | 0.1 | 40 | sim | quadro inicial 112.68 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_2 | replanejar vista (pan/zoom, cache quente) | 0.11 | 40 | sim | quadro inicial 77.91 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina ligada) | 0.13 | 40 | sim | ocultos 225, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina desligada) | 0.46 | 40 | sim | ocultos 1730, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (corte deslocado na planta) | 0.09 | 40 | sim | cut=1,8 m; quadro inicial 70.53 ms |
| cena combinada (3 pavimentos) | replanejar corte-base (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 750.61 ms |
| cena combinada (3 pavimentos) | replanejar corte-deslocado (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 307.27 ms |
| cena combinada (3 pavimentos) | replanejar elevação (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 562.5 ms |
| cena combinada (3 pavimentos) | alternar 2D/3D (quadro 2D + câmera 3D) | 0.34 | 40 | sim | 2D 0.12 ms, 3D 0.34 ms; malhas 3D refeitas 0; inicial 3D 785.78 ms |
| 500 pontos elétricos mistos (3 pavimentos) | 3D: 18 cliques em matrizes de câmera | 6.66 | 40 | sim | sem refazer malha; mediana de 5 passadas; 20 acertos no total |

## Correção local de desempenho (antes × depois)

- `packages/tools/src/componentGhost.ts`: na prévia de translação (matriz/copiar/arrastar), cada pose criava um objeto novo de componente e furava o cache de pegada por instância, refazendo a união das peças de cada cópia a cada movimento do cursor. Agora a translação pura reutiliza a pegada em cache da instância original e desloca os anéis.
- Efeito medido: na `matriz` de 100 quadros de 54 módulos, a linha de base tinha 156,26 ms em execução isolada e pico de 243,23 ms em execução completa (orçamento 250 ms); depois da correção, 155,91 ms isolada e 286.91 ms na execução completa da tabela acima. O custo restante vem do ensaio e da gravação em lote das cópias, não da prévia. Nos 500 pontos a prévia de cópia/matriz também deixa de recalcular pegadas.

## Medições abertas

- 500 pontos elétricos mistos (3 pavimentos) · lv_0: primeiro quadro 17.91 ms (geometria + sobreposição), pan/zoom quente mediano 0.02 ms, sobreposições refeitas 0.
- 100 quadros de 54 módulos (3 pavimentos) · lv_0: primeiro quadro 10.58 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 luminárias de 6 tipos (3 pavimentos) · lv_0: primeiro quadro 15.1 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 200 caixas de passagem (3 pavimentos) · lv_0: primeiro quadro 10.36 ms (geometria + sobreposição), pan/zoom quente mediano 0.03 ms, sobreposições refeitas 0.
- 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) · lv_0: primeiro quadro 16.84 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 itens do preventivo (3 pavimentos) · lv_0: primeiro quadro 46.02 ms (geometria + sobreposição), pan/zoom quente mediano 0.07 ms, sobreposições refeitas 0.
- Cena combinada · lv_0: primeiro quadro 118.05 ms; pan/zoom quente mediano 0.23 ms.
- Cena combinada · lv_1: primeiro quadro 112.68 ms; pan/zoom quente mediano 0.1 ms.
- Cena combinada · lv_2: primeiro quadro 77.91 ms; pan/zoom quente mediano 0.11 ms.
- Corte/elevação corte-base: primeiro quadro 750.61 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Corte/elevação corte-deslocado: primeiro quadro 307.27 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Corte/elevação elevacao: primeiro quadro 562.5 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Alternância 2D/3D: 3D inicial 785.78 ms (516 malhas de componente); 2D mediano 0.12 ms; câmera 3D mediana 0.34 ms; malhas refeitas na alternância 0; geometria 2D refeita 0 por pavimento.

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
