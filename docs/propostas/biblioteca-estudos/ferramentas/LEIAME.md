# Ferramentas para desenhar e conferir as peças

Scripts usados para fazer as imagens e as conferências dos estudos. Não fazem parte do aplicativo e não entram em nenhum build ou teste
do repositório. O traçador de imagem (`imagens/pt.rs`) é próprio; ele não é o render do Hestia, então cores e brilho diferem um pouco
da tela.

## Pastas

| Pasta | Para que serve |
| --- | --- |
| `imagens/` | Exportar uma peça, renderizar, montar o quadro de antes e depois e a folha de plantas |
| `malhas/` | Geradores das formas de louça e de roupa de cama gravadas como dado. `roupaDeCama.mts` é histórico: o edredom hoje vem da colcha do criador |
| `marcenaria/` | Conferir peças atravessadas, lista de corte, chapa e fita de borda |
| `auditoria-criador/` | Abrir cada família no estado do criador, editar, desfazer, salvar e reler; os `.json` são as listas e os resultados |
| `plantas-de-parede/` | Listas de cena e folha de plantas das peças de cobertura e entrada |
| `inventario-da-main.json` | As 467 famílias da `main` em 31/12/2026, com medidas, parâmetros, peças e corpos |
| `junta-conflitos.py` | Resolve os conflitos esperados ao juntar duas frentes; `72808fccd` é o ancestral comum |
| `bateria-em-partes.sh` | Roda a bateria completa em dez partes; se parar no meio, continua de onde estava |

## Montagem

Os scripts usam a pasta fixa `/tmp/oficina`. Para usar outra, troque o caminho com um `sed` em todos.

```
mkdir -p /tmp/oficina/{ferr/malhas,cenas,tex,out,fig2}
F=docs/propostas/biblioteca-estudos/ferramentas          # a partir da raiz deste ramo
cp $F/imagens/* $F/marcenaria/* $F/plantas-de-parede/* $F/auditoria-criador/* /tmp/oficina/ferr/
cp $F/malhas/* /tmp/oficina/ferr/malhas/; cp $F/bateria-em-partes.sh /tmp/oficina/ferr/
OFICINA=/tmp/oficina python3 $F/imagens/texturas.py      # usa as texturas CC0 que já estão em apps/web/public/texturas-basicas
rustc --edition 2021 -O -C target-cpu=native -o /tmp/oficina/ferr/pt /tmp/oficina/ferr/pt.rs
git worktree add /tmp/oficina/hestia origin/main                          # o "antes"
git worktree add /tmp/oficina/obra origin/feat/biblioteca-integrada       # o "depois": o ramo em que você trabalha
(cd /tmp/oficina/hestia && npm ci --ignore-scripts); (cd /tmp/oficina/obra && npm ci --ignore-scripts)
```

Precisa de Node, Rust e Python com Pillow e NumPy. Use árvores de verdade, como acima, e não atalhos de pasta: os scripts gravam em `../cenas`
e `../tex` a partir de onde rodam. Receita conferida em 01/01/2027 com a mesa de jantar e o sofá.

## Uso, sempre a partir de `/tmp/oficina`

- **Lista:** `ferr/x.json`, com `[{"id":"fam_geladeira"},{"id":"fam_x","tipo":"id_do_tipo","nome":"apelido","valores":{"base":"cruz"}},
  {"id":"fam_x","nome":"x_dentro","estrutura":true,"semIds":["peca"]}]`. Com `estrutura`, aparecem só as peças da lista de corte.
- **Antes:** `cd hestia && npx vite-node ../ferr/exportar.mts -- /tmp/oficina/ferr/x.json` grava `cenas/<nome>`.
- **Depois:** `bash ferr/ver.sh x` grava `cenas/d_<nome>`.
- **Folha rápida:** `python3 ferr/folha.py out/a.png COLUNAS LARGURA ALTURA AMOSTRAS 'd_fam_x|rótulo|azimute|elevação|zoom'`. Um bom começo é
  `30|18|1.1`, com 48 amostras para olhar e 128 para publicar.
- **Antes e depois:** `python3 ferr/ad.py fig2/n.png 640 460 128 'Antes,Depois,Por dentro' 'Rótulo|fam_x|d_fam_x|d_x_dentro|30|20|1.05'`.
- **Planta:** `planta.mts` (em `hestia`) e `plantaD.mts` (em `obra`) com `-- id1,id2`; depois `planta2.py planta.json plantaD.json saida.png
  "id=Rótulo"`.
- **Conferência:** em `obra`, `npx vite-node ../ferr/caixa.mts -- id1,id2` mostra validação, caixa dos corpos e das peças, triângulos e
  achados.
- **Auditoria do criador:** copie `aud2.test.ts` a `aud5.test.tsx` para `apps/web/src/` da árvore de trabalho, rode com `npx vitest run`, e
  apague antes de gravar.
