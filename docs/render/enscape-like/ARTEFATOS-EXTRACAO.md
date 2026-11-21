# ARTEFATOS-EXTRACAO — como reextrair os artefatos do Enscape para um diretório estável

**Data:** 2026-11-21
**Task:** F0.25 (reextração dos artefatos do instalador para fora do git)
**Branch:** `feat/render-enscape-like` (este documento não altera código de produção)
**Normativo para o formato/codec:** `ANALISE-INSTALADOR.md` (pacote Solid) e `SHADER-CODEC.md` (codec `CR` + `0x0A`).

> **AVISO — artefatos efêmeros, fora do git.** Tudo listado aqui é dado
> **proprietário** do Enscape/Chaos. Os arquivos ficam só em
> `/run/media/dennylson/HD_1TB/enscape-artifacts/`, **nunca** são copiados para o
> Hestia, **nunca** são commitados, e podem ser apagados a qualquer momento (é
> só reexecutar o comando abaixo para recriá-los). O repositório guarda **apenas**
> o script `scripts/dev/extract-enscape.py`, este documento e o `MANIFEST.md`
> não — nem hashes de conteúdo de shader devem ir para o git.

---

## 1. Comando

```bash
python3 scripts/dev/extract-enscape.py \
  "/home/dennylson/Downloads/Chaos Enscape 4.21.0.1088 (x64)/Enscape-4.21.0.1088.exe" \
  /run/media/dennylson/HD_1TB/enscape-artifacts
```

- **Entradas:** caminho do instalador (argumento 1) e destino (argumento 2). Não há
  mais nada hardcoded; o script valida o SHA-256 do instalador contra o esperado
  para a 4.21.0.1088 e avisa se divergir.
- **Idempotente:** se `solid_full.bin` já existe com o tamanho correto, a etapa de
  descompressão é pulada (reexecuções são rápidas: só reparse + redecodificação).
- **Sem dados proprietários no repo:** o script só lê o instalador local e grava
  no destino. Nenhum shader/DLL/asset é gerado dentro do Hestia.

## 2. O que o script faz

1. Localiza o cabeçalho `SolidHD` no PE (versão 100, magic `0x20121111`, 8 stripes;
   offsets da tabela são relativos ao cabeçalho) e descomprime stripe a stripe em
   `solid_full.bin` (**1.248.843.103 bytes**), validando `produced/consumed` de cada
   stripe contra a tabela.
2. Faz o parse sequencial dos **2.710** registros (`[616 B cabeçalho][size B payload]`,
   tag `0x63280020`, com ressincronização defensiva — 0 ressincronizações na 4.21).
3. Seleciona os payloads com extensão de shader (`.glsl .inl .rgen .rint .h`) **e**
   prefixo `b"CR"`, e decodifica com `payload[2:].translate(+0x0A)` → `shaders/`.
   O MD5 do payload é conferido contra o campo `+24` de cada registro.
4. Roda `strings -n 5` nas DLLs do pacote → `strings/`.
5. Grava `MANIFEST.md` (contagens, tamanhos, SHA-256 de tudo).

## 3. Destino

```
/run/media/dennylson/HD_1TB/enscape-artifacts/
├── solid_full.bin        1.248.843.103 B   (pacote Solid descomprimido)
├── shaders/                    430 arquivos, 20.033.107 B decodificados
├── strings/
│   ├── renderer.strings.txt     2.025.014 B  (Enscape.Renderer.dll)
│   └── settings-ascii.txt         159.683 B  (Enscape.Settings.dll)
└── MANIFEST.md                  (contagens, tamanhos, hashes)
```

Fora do git, em disco local com ~896 GB livres. O `/tmp` **não** é usado de
proposito: ele foi perdido uma vez já (reinício de servidor), e este diretório
sobrevive.

## 4. Verificação (executada nesta task, 2026-11-21)

| Verificação | Esperado | Obtido | Status |
|---|---|---|---|
| SHA-256 do instalador | `df339605…fcfa6` | idêntico | confere |
| `solid_full.bin` | 1.248.843.103 B | 1.248.843.103 B | confere |
| Registros no pacote | 2.710 | 2.710 | confere |
| Ressincronizações do parser | 0 | 0 | confere |
| **Shaders decodificados** | **430** | **430** | **confere (0 de divergência)** |
| Por extensão | 421 `.glsl`, 3 `.inl`, 3 `.rgen`, 2 `.h`, 1 `.rint` | idêntico | confere |
| MD5 do payload ≠ campo do registro | 0 | 0 | confere |
| Bytes não-imprimíveis após `+0x0A` | 0 | 0 | confere |
| Payloads `CR` fora das extensões de shader | 1 (`profs.txt`, falso positivo do `CR`) | 1 | confere |
| Extensões de shader **sem** `CR` | 0 | 0 | confere |

Amostras de sanidade do conteúdo decodificado:
`SkyAtmosphere.glsl` começa com `#line 1 1` / `#pragma alreadyincluded`;
`AtmosphereLib.glsl` contém os literais físicos `6360.000000`/`6420.000000`;
`Fog.glsl` contém `layout( local_size_x = …` — tudo conforme `SHADER-CODEC.md` §5.2.

Conferência de hashes: o `MANIFEST.md` no destino lista SHA-256 dos 430 arquivos
decodificados, mais o SHA-256 do `solid_full.bin`
(`e33953454257ddb2d7bbfc4fb76c5d9a6e04ada497f07e4496800a299f47a4de`).
Para revalidar sem reextrair:

```bash
cd /run/media/dennylson/HD_1TB/enscape-artifacts
ls shaders | wc -l                      # 430
sha256sum solid_full.bin                # bate com o MANIFEST.md
```

## 5. Tempo

| Etapa | Tempo |
|---|---|
| SHA-256 do instalador (830 MB) + leitura | ~10 s |
| Descompressão das 8 stripes → 1,25 GB | 36,1 s |
| Parse dos 2.710 registros + decodificação de 430 shaders | ~5 s |
| `strings` das duas DLLs | ~2 s |
| **Total (máquina fria, disco HD)** | **52,8 s** |

Reexecução com `solid_full.bin` já presente: só as etapas 2–5 (~15 s).

## 6. Divergências reportadas

**Nenhuma.** Contagem exata de **430 shaders** (421 `.glsl` + 3 `.inl` + 3 `.rgen`
+ 2 `.h` + 1 `.rint`), batendo com `SHADER-CODEC.md` §resumo executivo e com o
manifesto do instalador. Os 29 `.spirv` do manifesto **não** entram em `shaders/`
porque não passam pelo codec `CR` (payloads verbatim; ver `SHADER-CODEC.md` §2) —
se um dia forem necessários, extraem-se do `solid_full.bin` sem decodificação.

## 7. O que NÃO fazer

1. **Não copiar** `solid_full.bin`, `shaders/`, `strings/` nem o `MANIFEST.md`
   para o Hestia — nem parcialmente, nem "só para referência".
2. **Não commitar** nada gerado por este script (o `.gitignore` não cobre o
   destino porque o destino está fora do repo; a garantia é procedural).
3. **Não redistribuir** os artefatos fora desta máquina (licença do Enscape).
4. Usar os artefatos só como **gabarito de análise** (constantes, estrutura de
   passes, vocabulário de cvars), reescrevendo tudo de zero no Hestia — ver
   `SHADER-CODEC.md` §7.
