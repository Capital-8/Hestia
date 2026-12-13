# Desenho no 3D: base comum (0.2.9, ondas 0 e 1)

Esta é a API que as ferramentas de arquitetura no 3D (onda 2: parede, porta, janela, piso, laje, forro, telhado, pilar, viga,
escada, rampa, guarda-corpo, ambiente, abertura em laje) devem usar. Tudo vive em `packages/tools/src`, é puro (sem DOM, sem three)
e está testado; a interface só liga os eventos.

## 1. Um só referencial de Z (`quadroZ.ts`)

* O modelo grava `z` **relativo ao nível** do elemento. A vista 3D (raio, superfícies, prévia) usa z **absoluto**.
* Regra: snap, inferência, cotas e prévia em z ABSOLUTO; a conversão para o z relativo ao nível de gravação só na borda, por
  `paraRelativo(p, nivelId, v)` / `zRelativo(...)`. A volta é `paraAbsoluto` / `zAbsoluto`.
* `posicaoAbsolutaDaLigacao(p, ab)` e `extremosDoTuboAbs(p, c)` dão as posições de portas e tubos já em absoluto.
* Em nível de elevação 0 as duas formas coincidem (projetos antigos abrem iguais).

## 2. Plano de trabalho (`planoTrabalho3d.ts`)

```ts
const plano = resolverPlanoTrabalho(projeto, cfg /* { modo: 'nivel'|'face'|'outroNivel', nivelId? } */, nivelAtivo, ptr, permitido);
const q = pontoNoPlanoDeTrabalho(plano, ptr.ray3d);            // ponto absoluto do raio no plano
const g = registrarNoPlano(projeto, plano, q);                  // { levelId, x, y, z (relativo) }  <- o que gravar
const vis = segmentosDaGrade(plano, q, 0.5, 6, rotuloDoPlano(projeto, plano, lang)); // grade + indicador
```

**Regra de nível:** o elemento é gravado em `plano.nivelId` com `z` relativo a ele. Nunca no nível ativo com z deslocado.
Laje/piso pela cota da face; parede, forro, telhado, peça pelo próprio `levelId`; porta/janela pela parede hospedeira.
A configuração do usuário fica em `ToolOptions.plano3d` (barra no 3D, PageUp/PageDown trocam o nível no modo "outro nível").

## 3. Cálculo único de posição (`calculadorPosicao3d.ts`)

`calcularPonto3d(env, ptr, { plano, ultimoPonto, semSnaps, excluirCompId })` -> `{ plano, ponto (abs), origem, levelId, x, y, z, resultado }`.

* Chame **uma vez por evento** e use o mesmo resultado na prévia e no clique (veja `ComponentTool.instancia3d` e `FurnitureTool`).
* `paredeSobPonteiro3d(env, ptr)` -> parede hospedeira do raio (porta/janela contam como a parede dela; uma laje na frente cancela).
* Para peças hospedadas em parede (ponto elétrico, quadro) a interface usa `pontoDeInsercao3d` (app) + o planejador do motor
  (`planejarPontoNaParede`, `planejarQuadroNaParede`); a prévia lê a pose do **mesmo plano** que grava (`posePrevia`).

## 4. Serviço de snaps e inferência (`servicoSnap3d.ts`)

```ts
const snap = new ServicoSnap3D();               // um por ferramenta
snap.tecla(tecla);                              // setas escolhem o eixo X/Y/Z (Shift trava o último)
const r = snap.resolver(env, ptr, { inicio, plano, tolM, lang });
this.segs3d = r.guias;                          // linha colorida do eixo + marcador com a dica
// gravar: r.levelId, r.x, r.y, r.z   |   r.tipo: porta, tubo, extremidade, meio, interseccao, eixo, paralelo, perpendicular, face...
snap.tab(lang); snap.digitar(env, texto, inicio, cursor, lang);   // Tab: comprimento/ângulo/altura; "x;y;z" relativo
```

`SegmentoPrevia3D.eixo` pinta a guia (X vermelho, Y verde, Z azul); `grade: true` desenha a grade discreta.

## 5. Cotas temporárias (`cotasTemporarias3d.ts`)

`cotasDoPlano(projeto, plano, pontoAbs, { ignorar })` -> distâncias em quatro direções do plano (parede, quina, borda de laje,
peça; na face da parede: quinas, bordas de abertura, piso e topo). `pontoPorCota(cota, valorM)` devolve o ponto que faz a cota
valer o digitado; `ponteiroSobrePonto3d(plano, ponto)` o transforma num ponteiro que a ferramenta trata como clique.
Na interface: `Cotas3DOverlay` (rótulos clicáveis; Enter aplica).

## 6. Contrato de modos (`modosFerramenta.ts`)

Toda ferramenta nova entra em `MODOS_DAS_FERRAMENTAS` (o tipo `Record<ToolId, ...>` obriga):
`planta`, `tresD` (`'sim' | 'abrePlanta' | 'comoSelecao' | 'nao'`) e `corte`. Na onda 2, trocar `'nao'` por `'sim'` e declarar
`pick3d` + `hover3d` + `preview3d` na ferramenta (o teste do contrato confere os dois lados). Com `'nao'` o clique no 3D mostra
o aviso `eds_msg_ferramenta_sem_3d` em vez de selecionar.

## Receita para uma ferramenta da onda 2

1. `readonly pick3d = true; readonly hover3d = true; preview3d()` devolvendo os segmentos.
2. No `move`/`click`: `const r = this.snap.resolver(this.env, p, { inicio, plano: this.env.options().plano3d, lang })`.
3. Gravar com `levelId: r.levelId` e as cotas relativas `r.z` (nunca `env.levelId()` com z deslocado).
4. Prévia = o mesmo `r` (sem recalcular no clique); dica em `r.rotulo`; cotas temporárias vêm da vista (`previaDoPlano3d`).
5. Atualizar `MODOS_DAS_FERRAMENTAS` e o teste da ferramenta no pavimento 2 e 3 (veja `quadroZ3d.test.ts`).
