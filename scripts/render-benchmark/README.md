# Bancada de comparação com o ConstructCraft (W6)

Régua externa de imagem do renderizador (RETOMADA §9, item 7): converte uma cena nossa, renderiza o
mesmo enquadramento no ConstructCraft e mede a diferença com a nossa ferramenta (`scripts/render-compare`).
Esta pasta é **só Node puro** (sem dependências novas): não compila o ConstructCraft e só o executa
quando `--constructcraft` é passado.

## Licença — leia antes de usar

O ConstructCraft é **GPL-3.0-or-later** (© Francis Rebouças). Aqui ele é usado **apenas como régua de imagem**:

- **nunca** copie código, texto, assets ou trechos do repositório dele para o nosso;
- compile e rode o ConstructCraft numa **pasta separada, fora deste repositório**, e não versione o binário,
  o projeto `.ccad` nem as imagens geradas;
- os artefatos desta bancada (`preparado/`, `constructcraft/`, `comparacao/`, `placar.*`) são saída de
  execução: não entram no commit;
- a licença dos nossos scripts é a do Hestia; a dos binários e projetos do ConstructCraft continua GPL-3.0.

## Fluxo completo

```sh
# 1. Preparar e converter (não executa nada externo)
node scripts/render-benchmark/rodar.mjs \
  --cena tests/render/reference/scenes/REF-praca-v1.json \
  --shot S1-frontal \
  --out /tmp/bench/S1

# 2. Com o ConstructCraft compilado (ver abaixo), renderizar e comparar com a nossa imagem
node scripts/render-benchmark/rodar.mjs \
  --cena tests/render/reference/scenes/REF-praca-v1.json \
  --shot S1-frontal \
  --out /tmp/bench/S1 \
  --constructcraft /caminho/constructcraft/target/release/ccad \
  --nossa /tmp/nossas/S1-frontal.png
```

Opções:

| Opção | Efeito |
|---|---|
| `--cena <json>` | cena no formato `SceneSnapshot` (aceita o envelope `{ snapshot }` dos fixtures) |
| `--shot <id>` | `id` do shot em `tests/render/reference/shots.json` (ou o `caseId` completo) |
| `--out <pasta>` | pasta de saída (criada se faltar) |
| `--constructcraft <bin>` | binário `ccad`; sem ele, só prepara os arquivos |
| `--nossa <png>` | nossa imagem para o SSIM/ΔE/histograma (mesmo tamanho do render deles) |
| `--shots <json>` | outro arquivo de câmeras (padrão: `tests/render/reference/shots.json`) |
| `--sol <json>` | sol no formato do `case.json` (`date`/`hour`/`lat`/`lon`/`tz`/`trueNorthDeg`) |
| `--tempo-limite <s>` | limite de parede do processo deles (0 = sem limite) |
| `--help` | mostra o uso |

Saídas em `--out`:

```
preparado/cena.obj                 cena convertida (metros, Z para cima)
preparado/cena.mtl                 materiais (Kd em sRGB, Ks/Ns aproximando gloss/metalness)
preparado/cena-texturas/           texturas de cor copiadas (map_Kd relativo)
preparado/<shot>.comandos.jsonl    roteiro do ccad (comentários no topo)
preparado/<shot>.camera.jsonl      view_set opcional com a pose (campo a confirmar)
preparado/<shot>.vista.json        câmera/sol/resolução/saídas (fonte da verdade)
constructcraft/<shot>.png|.exr     render deles
constructcraft/<shot>.ccad         projeto salvo (para reabrir e ajustar a câmera)
comparacao/metrics.json|report.html|deltaE-heatmap.png   saída do render-compare
preparo.json                       manifesto do que foi preparado
placar.json / placar.md            o placar (métricas + checklist vazio)
```

Códigos de saída: `0` ok; `1` erro de uso/IO; `2` o ConstructCraft falhou ou não gravou o PNG
(o `placar.json` fica com o erro e o tempo medido).

## Como o ConstructCraft é chamado

O roteiro é JSONL, o formato do `ccad script` (um `{"command": ..., "args": {...}}` por linha; `//` é
comentário):

```
project_new            template=metric
obj_import             path=<cena.obj>, merge=true, units=m, z_up=true
view_create            kind=three_d
view_set               sun={date,time,latitude,longitude,utc_offset}, render={width,height,fov_deg,exposure,tone_map}
project_save           path=<shot>.ccad
view_render            path=<shot>.png
view_render            path=<shot>.exr
```

`merge=true` é obrigatório: sem ele o `obj_import` reposiciona cada objeto pelo centro da planta e
pelo fundo da extensão, o que desalinha a câmera. O `.exr` é luz linear (sem tone map); a comparação
usa o PNG.

**Câmera (limitação conhecida):** a API de comandos documentada do ConstructCraft guarda a câmera na
vista 3D e o `view_render` usa a pose que estiver nela, mas não documenta um comando para defini-la.
A pose exata fica em `preparado/<shot>.vista.json` e no comentário `Câmera (JSON)` do roteiro. O arquivo
`preparado/<shot>.camera.jsonl` traz um `view_set` **opcional** com `params.camera` — esse campo **não
está documentado**; confira antes com `ccad schema view_set`. Se ele for aceito:

```sh
<ccad> -p /tmp/bench/S1/constructcraft/S1-frontal.ccad script /tmp/bench/S1/preparado/S1-frontal.camera.jsonl
<ccad> -p /tmp/bench/S1/constructcraft/S1-frontal.ccad \
  run view_render path=/tmp/bench/S1/constructcraft/S1-frontal.png view=bench-S1-frontal
```

Se o campo for recusado, abra o `.ccad` salvo no painel 3D, aplique a pose e repita o `view_render`.
Sem a pose aplicada, o render sai "fitted" (enquadrado pelo modelo) e SSIM/ΔE não valem — o placar
lista a ressalva em "Avisos"/"Diferenças inevitáveis".

## Convenções que precisam bater

- **Unidades/eixos:** metros, Z para cima (X leste, Y norte, Z cima), igual ao nosso contrato; a
  importação usa `units=m` e `z_up=true`.
- **Cor:** o `color` do `SceneSnapshot` é `#rrggbb` **sRGB** (CONTRATO-CENA §2.4). Decodificamos com a
  EOTF exata para o linear-sRGB de trabalho e recodificamos em sRGB para o `Kd` do MTL (convenção do
  MTL); nada de `pow(2.2)`. O ConstructCraft pode tratar `Kd` como linear — confira nas primeiras
  imagens antes de dar nota de exposição/cor.
- **Material:** o MTL clássico não tem metalness/roughness. `Ks = 0,04·(1−metalness) + Kd·metalness` e
  `Ns = 1000·gloss²` são aproximações; `d` só aparece com `opacity < 1`.
- **Sol:** o mesmo sol físico do benchmark — 21/mar, 15:00, lat −23,55, lon −46,63, UTC−3, norte
  verdadeiro 0° (BENCHMARK §1.2 e `case.example.json`). O ConstructCraft deriva azimute/elevação
  desses campos; confira com `ccad run sun_position`. Norte verdadeiro ≠ 0 vira aviso (o `view_set`
  deles não tem esse campo).
- **Céu e tonemap são diferentes por construção** (céu físico 4D nosso × procedural deles; ACES Hill
  nosso × Filmic deles). O placar registra isso nas "Diferenças inevitáveis" para a revisão.
- **Normais:** o `obj_import` deles ignora `vn` e calcula a normal por face; esferas e cilindros saem
  facetados no lado deles. O nosso usa as normais suaves do snapshot.
- **Determinismo:** OBJ/MTL/roteiro/vista são gerados por ordem de entrada, sem data/hora, `Map`
  aleatório ou aleatoriedade. O tempo de parede é uma medição e varia entre execuções.

## Compilar o ConstructCraft numa pasta separada

**Nunca** dentro deste repositório e **nunca** durante outras frentes pesadas. A máquina tem 7,7 GB de
RAM; exija **≥ 4 GB livres** antes de começar (`free -g`) e pare se cair disso.

```sh
mkdir -p ~/constructcraft && cd ~/constructcraft
git clone --depth 1 https://github.com/francisreboucas/constructcraft.git fonte
cd fonte
free -g                                   # livre >= 4 GB, senão espere
CARGO_BUILD_JOBS=2 cargo build --release  # primeira compilação: dezenas de minutos
./target/release/ccad --version
```

O binário fica em `~/constructcraft/fonte/target/release/ccad`. Use esse caminho em
`--constructcraft`. Não copie o binário para o repositório; se precisar de um atalho, aponte para a
pasta externa. Para conferir o comando e os campos da vista antes de rodar:

```sh
./target/release/ccad commands | grep -E 'view_render|obj_import|view_set'
./target/release/ccad schema view_set
```

## Placar e checklist

`placar.json` traz `estado` (`preparado`/`renderizado`/`comparado`), `tempoDoRenderDelesMs`, `ssim`,
`deltaE` (média/P95/máximo), `histograma` (Bhattacharyya e percentis em stops, B−A), o checklist com
sete itens vazios e `notas` (`dupla`, `dono`, `media`). `placar.md` é a versão para leitura.

O checklist (nota **0–5** por item) é preenchido depois:

| Item | O que julgar |
|---|---|
| Sombras suaves | penumbra, contato no chão, cascatas sem emenda |
| Luz indireta / cor que rebate | oclusão e sangramento de cor nas junções |
| Vidro | transmissão, reflexo, refração sem leite |
| Textura | nitidez e escala do `map_Kd`, sem esticamento |
| Ruído em tempo igual | ruído no tempo de parede medido, não em amostras iguais |
| Exposição / cor | branco, saturação e balanço sem estourar |
| Nitidez de bordas | serrilhado/aliasing e fantasma de TAA |

A dupla `revisar-imagem.sh` (deepseek-v4.1-flash + qwen3.8-flash, regra 16) preenche nota e observação;
a decisão final é do dono (Haiku/Sonnet ou coordenador). Anote também o tempo e a resolução usados.

## Testes

```sh
node --test scripts/render-benchmark/*.test.mjs
~/hestia-tools/pesado.sh npx eslint scripts/render-benchmark
```

Os testes usam valores literais: quadrado 1×1 m → 4 `v`, 1 `vn (0,0,1)`, 2 faces, `Kd 1.000 0.000 0.000`;
translação (2,0,0); dois materiais e `map_Kd`; câmera (0,−10,2)→(0,0,1), FOV 60°, 1280×720; binário falso
que grava um PNG 16×16 e devolve SSIM 1 / ΔE 0 para a mesma imagem.
