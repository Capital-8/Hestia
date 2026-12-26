# Estresse e fluidez da elétrica e do preventivo

Relatório gerado por `packages/render/src/estresseEletricaFluidez.test.ts` (medição pura em CPU, sem navegador).
As cenas têm três pavimentos (elevações 0, 3 e 6 m), cortes e elevações abertos, alternância 2D/3D e sequência de pan/zoom.
Orçamentos literais: cada ferramenta do Modificar sobre até 500 elementos < 250 ms; selecionar 500 < 100 ms; replanejar a vista após pan/zoom < 40 ms com cache quente; razão de tempo n → 4n < 6.
Os números da tabela são medidos depois da pequena correção local descrita adiante; não houve outra alteração de código de produção nesta frente.
A escala pelo gizmo é medida também em `apps/web/src/ui/viewport/eletEstresseEscalaFluidez.test.ts` (500 pontos, outros 499 intactos, orçamento 250 ms).

## Tabela ferramenta × cena

| Cena | Ferramenta | Tempo (ms) | Orçamento (ms) | Aprovado | Observação |
|---|---|---:|---:|---|---|
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.35 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por janela | 27.11 | 100 | sim | 500 componentes; 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | mover | 67.49 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | girar | 38.03 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | espelhar | 61.57 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | matriz | 154.45 | 250 | sim | 500 selecionados; linear ×3 |
| 500 pontos elétricos mistos (3 pavimentos) | copiar | 89.58 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar | 93.18 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar em níveis | 23.45 | 250 | sim | 500 selecionados; destino lv_1 |
| 500 pontos elétricos mistos (3 pavimentos) | alinhar | 15.48 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 500 pontos elétricos mistos (3 pavimentos) | apagar | 9.32 | 250 | sim | 500 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por filtro | 0.06 | 100 | sim | 100 componentes em 3 níveis |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por janela | 7.09 | 100 | sim | 100 componentes; 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | mover | 82.77 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | girar | 53.37 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | espelhar | 74.28 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | matriz | 189.23 | 250 | sim | 100 selecionados; linear ×3 |
| 100 quadros de 54 módulos (3 pavimentos) | copiar | 99.52 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar | 50.72 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar em níveis | 29.26 | 250 | sim | 100 selecionados; destino lv_1 |
| 100 quadros de 54 módulos (3 pavimentos) | alinhar | 8.72 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 100 quadros de 54 módulos (3 pavimentos) | apagar | 2.07 | 250 | sim | 100 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por filtro | 0.16 | 100 | sim | 300 componentes em 3 níveis |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por janela | 14.38 | 100 | sim | 300 componentes; 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | mover | 43.31 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | girar | 22.53 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | espelhar | 41.23 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | matriz | 113.59 | 250 | sim | 300 selecionados; linear ×3 |
| 300 luminárias de 6 tipos (3 pavimentos) | copiar | 73.02 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar | 54.6 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar em níveis | 14.67 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 luminárias de 6 tipos (3 pavimentos) | alinhar | 9.1 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 luminárias de 6 tipos (3 pavimentos) | apagar | 5.47 | 250 | sim | 300 selecionados |
| 200 caixas de passagem (3 pavimentos) | selecionar por filtro | 0.07 | 100 | sim | 200 componentes em 3 níveis |
| 200 caixas de passagem (3 pavimentos) | selecionar por janela | 8.74 | 100 | sim | 200 componentes; 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | mover | 25.66 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | girar | 14.47 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | espelhar | 24.05 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | matriz | 57.01 | 250 | sim | 200 selecionados; linear ×3 |
| 200 caixas de passagem (3 pavimentos) | copiar | 37.53 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar | 33.2 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar em níveis | 10.19 | 250 | sim | 200 selecionados; destino lv_1 |
| 200 caixas de passagem (3 pavimentos) | alinhar | 5.77 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 200 caixas de passagem (3 pavimentos) | apagar | 3.81 | 250 | sim | 200 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por filtro | 0.18 | 100 | sim | 330 componentes em 3 níveis |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por janela | 15.28 | 100 | sim | 330 componentes; 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | mover | 67.03 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | girar | 41.8 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | espelhar | 58.95 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | matriz | 139.27 | 250 | sim | 330 selecionados; linear ×3 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | copiar | 92.14 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar | 60.81 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar em níveis | 16.79 | 250 | sim | 330 selecionados; destino lv_1 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | alinhar | 67.06 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | apagar | 8.79 | 250 | sim | 330 selecionados |
| 300 itens do preventivo (3 pavimentos) | selecionar por filtro | 0.2 | 100 | sim | 300 componentes em 3 níveis |
| 300 itens do preventivo (3 pavimentos) | selecionar por janela | 12.88 | 100 | sim | 300 componentes; 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | mover | 39.45 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | girar | 23.38 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | espelhar | 40.87 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | matriz | 91.45 | 250 | sim | 300 selecionados; linear ×3 |
| 300 itens do preventivo (3 pavimentos) | copiar | 57.89 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar | 47.95 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar em níveis | 14.05 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 itens do preventivo (3 pavimentos) | alinhar | 7.63 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 itens do preventivo (3 pavimentos) | apagar | 5.45 | 250 | sim | 300 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.21 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos em 1 nível | selecionar por janela | 13.52 | 100 | sim | 500 componentes; 500 selecionados na janela |
| 500 pontos elétricos mistos (3 pavimentos) | desfazer/refazer | 0 | — | sim | sem chamada a resolverComponente; os outros elementos mantêm a identidade |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | mover conjunto | 25.42 | 250 | sim | 10 membros + linha-base; outros intactos |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | escalar bloco | 3.56 | 250 | sim | bloco importado: escala 1 → 1,75; 500 pontos e 29 blocos intactos |
| 500 pontos elétricos mistos (3 pavimentos) | escalar | 3 | 250 | sim | alvo p0; outros 499 intactos |
| crescimento n → 4n | selecionar por filtro (lote de 20 chamadas) | 1.92 | — | sim | n=125: 0.57 ms; 4n=500: 1.92 ms; razão 3.34 < 6 |
| crescimento n → 4n | planejar a planta (primeiro quadro + 12 pan/zoom) | 5.85 | — | sim | n=125: 3.49 ms; 4n=500: 5.85 ms; razão 1.68 < 6 |
| crescimento n → 4n | mover a seleção inteira (fria: novo projeto por rodada) | 69.41 | — | sim | n=125: 23.76 ms; 4n=500: 69.41 ms; razão 2.92 < 6 |
| 500 pontos elétricos mistos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.02 | 40 | sim | lv_0; quadro inicial 18 ms; 0 geometrias refeitas |
| 100 quadros de 54 módulos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.02 | 40 | sim | lv_0; quadro inicial 12.24 ms; 0 geometrias refeitas |
| 300 luminárias de 6 tipos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 19.8 ms; 0 geometrias refeitas |
| 200 caixas de passagem (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.03 | 40 | sim | lv_0; quadro inicial 10.85 ms; 0 geometrias refeitas |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 56.73 ms; 0 geometrias refeitas |
| 300 itens do preventivo (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.08 | 40 | sim | lv_0; quadro inicial 50.91 ms; 0 geometrias refeitas |
| cena combinada (3 pavimentos) · lv_0 | replanejar vista (pan/zoom, cache quente) | 0.12 | 40 | sim | quadro inicial 148.54 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_1 | replanejar vista (pan/zoom, cache quente) | 0.12 | 40 | sim | quadro inicial 198.88 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_2 | replanejar vista (pan/zoom, cache quente) | 0.1 | 40 | sim | quadro inicial 187.46 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina ligada) | 0.14 | 40 | sim | ocultos 225, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina desligada) | 0.43 | 40 | sim | ocultos 1730, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (corte deslocado na planta) | 0.1 | 40 | sim | cut=1,8 m; quadro inicial 62.17 ms |
| cena combinada (3 pavimentos) | replanejar corte-base (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 255.74 ms |
| cena combinada (3 pavimentos) | replanejar corte-deslocado (pan/zoom) | 0 | 40 | sim | montagens 1, reusos 12; inicial 172.47 ms |
| cena combinada (3 pavimentos) | replanejar elevação (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 299.69 ms |
| cena combinada (3 pavimentos) | alternar 2D/3D (quadro 2D + câmera 3D) | 0.13 | 40 | sim | 2D 0.13 ms, 3D 0.13 ms; malhas 3D refeitas 0; inicial 3D 1432.2 ms |
| 500 pontos elétricos mistos (3 pavimentos) | 3D: 18 cliques em matrizes de câmera | 6.42 | 40 | sim | sem refazer malha; mediana de 5 passadas; 20 acertos no total |

## Correção local de desempenho (antes × depois)

- `packages/tools/src/componentGhost.ts`: na prévia de translação (matriz/copiar/arrastar), cada pose criava um objeto novo de componente e furava o cache de pegada por instância, refazendo a união das peças de cada cópia a cada movimento do cursor. Agora a translação pura reutiliza a pegada em cache da instância original e desloca os anéis.
- Efeito medido: na `matriz` de 100 quadros de 54 módulos, a linha de base tinha 156,26 ms em execução isolada e pico de 243,23 ms em execução completa (orçamento 250 ms); depois da correção, 155,91 ms isolada e 189.23 ms na execução completa da tabela acima. O custo restante vem do ensaio e da gravação em lote das cópias, não da prévia. Nos 500 pontos a prévia de cópia/matriz também deixa de recalcular pegadas.

## Medições abertas

- 500 pontos elétricos mistos (3 pavimentos) · lv_0: primeiro quadro 18 ms (geometria + sobreposição), pan/zoom quente mediano 0.02 ms, sobreposições refeitas 0.
- 100 quadros de 54 módulos (3 pavimentos) · lv_0: primeiro quadro 12.24 ms (geometria + sobreposição), pan/zoom quente mediano 0.02 ms, sobreposições refeitas 0.
- 300 luminárias de 6 tipos (3 pavimentos) · lv_0: primeiro quadro 19.8 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 200 caixas de passagem (3 pavimentos) · lv_0: primeiro quadro 10.85 ms (geometria + sobreposição), pan/zoom quente mediano 0.03 ms, sobreposições refeitas 0.
- 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) · lv_0: primeiro quadro 56.73 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 itens do preventivo (3 pavimentos) · lv_0: primeiro quadro 50.91 ms (geometria + sobreposição), pan/zoom quente mediano 0.08 ms, sobreposições refeitas 0.
- Cena combinada · lv_0: primeiro quadro 148.54 ms; pan/zoom quente mediano 0.12 ms.
- Cena combinada · lv_1: primeiro quadro 198.88 ms; pan/zoom quente mediano 0.12 ms.
- Cena combinada · lv_2: primeiro quadro 187.46 ms; pan/zoom quente mediano 0.1 ms.
- Corte/elevação corte-base: primeiro quadro 255.74 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Corte/elevação corte-deslocado: primeiro quadro 172.47 ms; pan/zoom quente mediano 0 ms; montagens 1, reusos 12.
- Corte/elevação elevacao: primeiro quadro 299.69 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Alternância 2D/3D: 3D inicial 1432.2 ms (1655 malhas de componente); 2D mediano 0.13 ms; câmera 3D mediana 0.13 ms; malhas refeitas na alternância 0; geometria 2D refeita 0 por pavimento.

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
