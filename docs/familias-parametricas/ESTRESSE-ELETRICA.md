# Estresse e fluidez da elétrica e do preventivo

Relatório gerado por `packages/render/src/estresseEletricaFluidez.test.ts` (medição pura em CPU, sem navegador).
As cenas têm três pavimentos (elevações 0, 3 e 6 m), cortes e elevações abertos, alternância 2D/3D e sequência de pan/zoom.
Orçamentos literais: cada ferramenta do Modificar sobre até 500 elementos < 250 ms; selecionar 500 < 100 ms; replanejar a vista após pan/zoom < 40 ms com cache quente; razão de tempo n → 4n < 6.
Os números da tabela são medidos depois da pequena correção local descrita adiante; não houve outra alteração de código de produção nesta frente.
A escala pelo gizmo é medida também em `apps/web/src/ui/viewport/eletEstresseEscalaFluidez.test.ts` (500 pontos, outros 499 intactos, orçamento 250 ms).

## Tabela ferramenta × cena

| Cena | Ferramenta | Tempo (ms) | Orçamento (ms) | Aprovado | Observação |
|---|---|---:|---:|---|---|
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.46 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por janela | 30.19 | 100 | sim | 500 componentes; 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | mover | 86.86 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | girar | 40.02 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | espelhar | 60.79 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | matriz | 170.46 | 250 | sim | 500 selecionados; linear ×3 |
| 500 pontos elétricos mistos (3 pavimentos) | copiar | 91.48 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar | 88.62 | 250 | sim | 500 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | colar em níveis | 23.47 | 250 | sim | 500 selecionados; destino lv_1 |
| 500 pontos elétricos mistos (3 pavimentos) | alinhar | 12.48 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 500 pontos elétricos mistos (3 pavimentos) | apagar | 9.26 | 250 | sim | 500 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por filtro | 0.06 | 100 | sim | 100 componentes em 3 níveis |
| 100 quadros de 54 módulos (3 pavimentos) | selecionar por janela | 7 | 100 | sim | 100 componentes; 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | mover | 82.22 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | girar | 53.49 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | espelhar | 75.53 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | matriz | 161.75 | 250 | sim | 100 selecionados; linear ×3 |
| 100 quadros de 54 módulos (3 pavimentos) | copiar | 104.7 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar | 48.73 | 250 | sim | 100 selecionados |
| 100 quadros de 54 módulos (3 pavimentos) | colar em níveis | 26.5 | 250 | sim | 100 selecionados; destino lv_1 |
| 100 quadros de 54 módulos (3 pavimentos) | alinhar | 9.1 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 100 quadros de 54 módulos (3 pavimentos) | apagar | 2.1 | 250 | sim | 100 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por filtro | 0.13 | 100 | sim | 300 componentes em 3 níveis |
| 300 luminárias de 6 tipos (3 pavimentos) | selecionar por janela | 14.61 | 100 | sim | 300 componentes; 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | mover | 43.18 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | girar | 22.82 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | espelhar | 42.3 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | matriz | 96.4 | 250 | sim | 300 selecionados; linear ×3 |
| 300 luminárias de 6 tipos (3 pavimentos) | copiar | 60.67 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar | 76.71 | 250 | sim | 300 selecionados |
| 300 luminárias de 6 tipos (3 pavimentos) | colar em níveis | 16.95 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 luminárias de 6 tipos (3 pavimentos) | alinhar | 8.1 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 luminárias de 6 tipos (3 pavimentos) | apagar | 7.54 | 250 | sim | 300 selecionados |
| 200 caixas de passagem (3 pavimentos) | selecionar por filtro | 0.08 | 100 | sim | 200 componentes em 3 níveis |
| 200 caixas de passagem (3 pavimentos) | selecionar por janela | 9.43 | 100 | sim | 200 componentes; 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | mover | 29.11 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | girar | 14.95 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | espelhar | 24.91 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | matriz | 59.36 | 250 | sim | 200 selecionados; linear ×3 |
| 200 caixas de passagem (3 pavimentos) | copiar | 39.93 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar | 37.37 | 250 | sim | 200 selecionados |
| 200 caixas de passagem (3 pavimentos) | colar em níveis | 14.06 | 250 | sim | 200 selecionados; destino lv_1 |
| 200 caixas de passagem (3 pavimentos) | alinhar | 5.85 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 200 caixas de passagem (3 pavimentos) | apagar | 3.78 | 250 | sim | 200 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por filtro | 0.19 | 100 | sim | 330 componentes em 3 níveis |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | selecionar por janela | 15.42 | 100 | sim | 330 componentes; 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | mover | 66.67 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | girar | 43.55 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | espelhar | 61.35 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | matriz | 144.11 | 250 | sim | 330 selecionados; linear ×3 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | copiar | 96.31 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar | 61.4 | 250 | sim | 330 selecionados |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | colar em níveis | 16.45 | 250 | sim | 330 selecionados; destino lv_1 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | alinhar | 70.2 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | apagar | 6.1 | 250 | sim | 330 selecionados |
| 300 itens do preventivo (3 pavimentos) | selecionar por filtro | 0.13 | 100 | sim | 300 componentes em 3 níveis |
| 300 itens do preventivo (3 pavimentos) | selecionar por janela | 14.4 | 100 | sim | 300 componentes; 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | mover | 37.88 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | girar | 20.19 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | espelhar | 32.07 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | matriz | 88.56 | 250 | sim | 300 selecionados; linear ×3 |
| 300 itens do preventivo (3 pavimentos) | copiar | 62.36 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar | 61.54 | 250 | sim | 300 selecionados |
| 300 itens do preventivo (3 pavimentos) | colar em níveis | 17.38 | 250 | sim | 300 selecionados; destino lv_1 |
| 300 itens do preventivo (3 pavimentos) | alinhar | 9.9 | 250 | sim | referência: eixo de parede horizontal nova; alvo no lv_0 |
| 300 itens do preventivo (3 pavimentos) | apagar | 6.71 | 250 | sim | 300 selecionados |
| 500 pontos elétricos mistos (3 pavimentos) | selecionar por filtro | 0.25 | 100 | sim | 500 componentes em 3 níveis |
| 500 pontos elétricos em 1 nível | selecionar por janela | 15.96 | 100 | sim | 500 componentes; 500 selecionados na janela |
| 500 pontos elétricos mistos (3 pavimentos) | desfazer/refazer | 0 | — | sim | sem chamada a resolverComponente; os outros elementos mantêm a identidade |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | mover conjunto | 30.28 | 250 | sim | 10 membros + linha-base; outros intactos |
| variante de grupos e blocos sobre 500 pontos (3 pavimentos) | escalar bloco | 4.31 | 250 | sim | bloco importado: escala 1 → 1,75; 500 pontos e 29 blocos intactos |
| 500 pontos elétricos mistos (3 pavimentos) | escalar | 3.62 | 250 | sim | alvo p0; outros 499 intactos |
| crescimento n → 4n | selecionar por filtro (lote de 20 chamadas) | 2.39 | — | sim | n=125: 0.71 ms; 4n=500: 2.39 ms; razão 3.35 < 6 |
| crescimento n → 4n | planejar a planta (primeiro quadro + 12 pan/zoom) | 3.97 | — | sim | n=125: 2.58 ms; 4n=500: 3.97 ms; razão 1.54 < 6 |
| crescimento n → 4n | mover a seleção inteira (fria: novo projeto por rodada) | 72.71 | — | sim | n=125: 20.45 ms; 4n=500: 72.71 ms; razão 3.56 < 6 |
| 500 pontos elétricos mistos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.02 | 40 | sim | lv_0; quadro inicial 16.23 ms; 0 geometrias refeitas |
| 100 quadros de 54 módulos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 11.18 ms; 0 geometrias refeitas |
| 300 luminárias de 6 tipos (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 15.29 ms; 0 geometrias refeitas |
| 200 caixas de passagem (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.03 | 40 | sim | lv_0; quadro inicial 9.97 ms; 0 geometrias refeitas |
| 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.01 | 40 | sim | lv_0; quadro inicial 48.36 ms; 0 geometrias refeitas |
| 300 itens do preventivo (3 pavimentos) | replanejar vista (pan/zoom, cache quente) | 0.08 | 40 | sim | lv_0; quadro inicial 46.52 ms; 0 geometrias refeitas |
| cena combinada (3 pavimentos) · lv_0 | replanejar vista (pan/zoom, cache quente) | 0.09 | 40 | sim | quadro inicial 135.4 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_1 | replanejar vista (pan/zoom, cache quente) | 0.09 | 40 | sim | quadro inicial 192.21 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) · lv_2 | replanejar vista (pan/zoom, cache quente) | 0.09 | 40 | sim | quadro inicial 184.42 ms; geometria 0; sobreposição refeita 0 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina ligada) | 0.18 | 40 | sim | ocultos 225, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (disciplina desligada) | 0.47 | 40 | sim | ocultos 1730, meio-tom 18 |
| cena combinada (3 pavimentos) | replanejar vista (corte deslocado na planta) | 0.09 | 40 | sim | cut=1,8 m; quadro inicial 50.89 ms |
| cena combinada (3 pavimentos) | replanejar corte-base (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 607.05 ms |
| cena combinada (3 pavimentos) | replanejar corte-deslocado (pan/zoom) | 0 | 40 | sim | montagens 1, reusos 12; inicial 255.33 ms |
| cena combinada (3 pavimentos) | replanejar elevação (pan/zoom) | 0.01 | 40 | sim | montagens 1, reusos 12; inicial 509.73 ms |
| cena combinada (3 pavimentos) | alternar 2D/3D (quadro 2D + câmera 3D) | 0.38 | 40 | sim | 2D 0.12 ms, 3D 0.38 ms; malhas 3D refeitas 0; inicial 3D 599.23 ms |
| 500 pontos elétricos mistos (3 pavimentos) | 3D: 18 cliques em matrizes de câmera | 4.06 | 40 | sim | sem refazer malha; mediana de 5 passadas; 20 acertos no total |

## Correção local de desempenho (antes × depois)

- `packages/tools/src/componentGhost.ts`: na prévia de translação (matriz/copiar/arrastar), cada pose criava um objeto novo de componente e furava o cache de pegada por instância, refazendo a união das peças de cada cópia a cada movimento do cursor. Agora a translação pura reutiliza a pegada em cache da instância original e desloca os anéis.
- Efeito medido: na `matriz` de 100 quadros de 54 módulos, a linha de base tinha 156,26 ms em execução isolada e pico de 243,23 ms em execução completa (orçamento 250 ms); depois da correção, 155,91 ms isolada e 161.75 ms na execução completa da tabela acima. O custo restante vem do ensaio e da gravação em lote das cópias, não da prévia. Nos 500 pontos a prévia de cópia/matriz também deixa de recalcular pegadas.

## Medições abertas

- 500 pontos elétricos mistos (3 pavimentos) · lv_0: primeiro quadro 16.23 ms (geometria + sobreposição), pan/zoom quente mediano 0.02 ms, sobreposições refeitas 0.
- 100 quadros de 54 módulos (3 pavimentos) · lv_0: primeiro quadro 11.18 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 luminárias de 6 tipos (3 pavimentos) · lv_0: primeiro quadro 15.29 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 200 caixas de passagem (3 pavimentos) · lv_0: primeiro quadro 9.97 ms (geometria + sobreposição), pan/zoom quente mediano 0.03 ms, sobreposições refeitas 0.
- 1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos) · lv_0: primeiro quadro 48.36 ms (geometria + sobreposição), pan/zoom quente mediano 0.01 ms, sobreposições refeitas 0.
- 300 itens do preventivo (3 pavimentos) · lv_0: primeiro quadro 46.52 ms (geometria + sobreposição), pan/zoom quente mediano 0.08 ms, sobreposições refeitas 0.
- Cena combinada · lv_0: primeiro quadro 135.4 ms; pan/zoom quente mediano 0.09 ms.
- Cena combinada · lv_1: primeiro quadro 192.21 ms; pan/zoom quente mediano 0.09 ms.
- Cena combinada · lv_2: primeiro quadro 184.42 ms; pan/zoom quente mediano 0.09 ms.
- Corte/elevação corte-base: primeiro quadro 607.05 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Corte/elevação corte-deslocado: primeiro quadro 255.33 ms; pan/zoom quente mediano 0 ms; montagens 1, reusos 12.
- Corte/elevação elevacao: primeiro quadro 509.73 ms; pan/zoom quente mediano 0.01 ms; montagens 1, reusos 12.
- Alternância 2D/3D: 3D inicial 599.23 ms (535 malhas de componente); 2D mediano 0.12 ms; câmera 3D mediana 0.38 ms; malhas refeitas na alternância 0; geometria 2D refeita 0 por pavimento.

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
