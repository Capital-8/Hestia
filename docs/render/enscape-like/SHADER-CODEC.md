# SHADER-CODEC — formato e codec dos shaders no pacote do Enscape 4.21.0.1088

> **STATUS: RESOLVIDO (C02).** A lacuna bloqueante nº 4 do `SPEC-ATMOSFERA.md` está **fechada**. O `INVENTARIO §2.1`
> e o `SPEC-ATMOSFERA §6` foram corrigidos. Este documento é normativo para o formato/codec do pacote; não é
> normativo para o comportamento do renderer (isso está na V2/Complemento).
>
> **Task:** F0.9 (formato/codec dos `.glsl` no pacote Solid)
**Data:** 2026-11-20
**Alvo:** `/tmp/opencode/enscape/solid_full.bin` (1.248.843.103 bytes) — pacote Solid do instalador já descomprimido (ver `ANALISE-INSTALADOR.md` §2).
**Branch:** `feat/render-enscape-like` (este documento não altera código de produção)
**Escopo:** descrever o container e o codec. Nenhum shader é copiado para o Hestia.

---

## Resumo executivo

**O codec foi resolvido.** Os shaders não estão comprimidos nem criptografados: estão **deslocados em 10 bytes na tabela ASCII** (`ASCII − 0x0A`), precedidos por um marcador fixo de 2 bytes `43 52` (`"CR"`).

```
texto_glsl = bytes((b + 0x0A) & 0xFF  for b  in payload[2:])     # payload[:2] == b"CR"
```

Resultados verificados:

| Fato | Evidência |
|---|---|
| Todos os **421** `.glsl` do pacote decodificam para GLSL legível | 430 payloads codificados: 421 `.glsl` + 3 `.inl` + 3 `.rgen` + 2 `.h` + 1 `.rint`; **0 bytes não-imprimíveis** após `+0x0A` em todos. (Há ainda um 431º payload que começa com `CR` por coincidência — `profs.txt`, que na verdade começa com `CREATE TABLE` — e que **não** é codificado.) |
| O pacote contém exatamente os 421 `.glsl` + 29 `.spirv` do manifesto | contagem do parse completo × `INVENTARIO.md` §2.1 |
| O container é `[cabeçalho fixo de 616 B][payload de `size` B]`, sem padding | parse sequencial dos **2.710** registros com **0 ressincronizações** |
| O hash do registro é **MD5 do payload armazenado** (não do texto) | 74/74 amostras + 6 shaders conferidos byte a byte |
| **Os literais numéricos sobrevivem intactos** | `6360.000000`, `6420.000000` (raio do planeta/topo da atmosfera), `vec3(0.005802, 0.013558, 0.033100)` (coeficientes de Rayleigh) em `AtmosphereLib.glsl` |
| Os **identificadores** estão renomeados para `EX_<hash>`, mas de forma **estável entre arquivos** | 223/223 IDs de `AtmosphereLib.glsl` aparecem em `SkyAtmosphere.glsl`; 759 IDs únicos em `SkyAtmosphere.glsl` |

**Consequência para o produto:** a lacuna bloqueante nº 4 do `SPEC-ATMOSFERA.md` §6 está **fechada**. As constantes físicas, o número de passos de raymarch, a fase, o mapeamento das LUTs `.raw` e a curva de tonemap são legíveis por leitura binária, **sem Ghidra**. O que **não** se recupera é o nome original dos símbolos (`EX_...` no lugar de `rayleighCoefficient` etc.), mas isso não impede ler comportamento nem números.

**Correção de uma afirmação anterior:** `INVENTARIO.md` §2.1 (nota F0.3) e `SPEC-ATMOSFERA.md` §1.6/§6 dizem "stream 0x00–0x73; sem `#version`/`layout` legíveis". Metade está certa e metade errada:

- **0x00–0x73 está correto e agora explicado:** é exatamente a imagem de `{0x0A..0x7D} − 0x0A`; o mínimo `0x00` é `'\n'` e o máximo `0x73` é `'}'` (a varredura global dos 430 payloads mostra o topo real em `0x74` = `'~'`, §2). Ou seja, o intervalo era a impressão digital do deslocamento de 10.
- **"sem `#version`" está correto, mas não é codec:** o payload é o shader **já pré-processado** (includes expandidos), que começa em `#line 1 1` e `#pragma alreadyincluded start <arquivo>.glsl`. O `#version` é injetado depois pelo front-end do `shaderc`.
- **"sem `layout` legível" está errado:** `layout(` aparece no texto decodificado (ex.: `Fog.glsl` linha 2, `layout( local_size_x = SWRT_GROUPSIZE) in;`).

---

## 1. Layout do registro

O pacote é uma **lista plana de registros**; cada registro é `cabeçalho fixo de 616 bytes` seguido de `size` bytes de payload. Endereços abaixo são relativos ao início do registro (`H`).

| Offset | Bytes | Campo | Valores observados |
|---:|---:|---|---|
| `+0` | 4 | **tag** | `20 00 28 63` = `0x63280020` (registro de arquivo). No fim do pacote: `13 00 28 63` = `0x63280013` (terminador) |
| `+4` | 4 | `size` (u32) | tamanho do payload em bytes (= tamanho do arquivo armazenado) |
| `+8` | 4 | u32 | **sempre 0** em 2.710/2.710 registros |
| `+12` | 8 | `size` (u64) | duplicata do campo `+4`; **0 divergências** |
| `+20` | 4 | flags | `0` em 2.695; `2` em 15 (entradas duplicadas de patch, ex. `…NGESO_Grid_emission_factors_2018…ffd` repetido) |
| `+24` | 16 | **MD5** | `MD5(payload armazenado)`, verificado em amostra de 74 registros + 6 shaders |
| `+40` | 300 | **nome** | basename NUL-padded, até 139 bytes observados; nomes longos **não truncam**, ocupam o campo inteiro |
| `+340` | 276 | **caminho de origem** | ASCII puro, **componentes concatenados sem separador**, NUL-padded, máx. 178 B |
| `+616` | `size` | **payload** | ver §2/§4 |

Fórmula de navegação:

```
H_0 = 0
payload_i   = [H_i + 616 , H_i + 616 + size_i)
H_{i+1}     = H_i + 616 + size_i
```

Verificação da fórmula (início da cadeia, registros do instalador):

```
H=0        size=62       install.log            -> próximo em 678
H=678      size=62       backup.bin             -> próximo em 1356
H=1356     size=631039   Enscape.Installer.xml  -> próximo em 633011 (icon.png)
H=633011   size=901      icon.png               -> próximo em 634528
H=634528   size=6716240  installer.exe          -> próximo em 7351384 (logo.png)
```

E no meio dos shaders:

```
H=493354916 size=145823  AlphaClearCoat.glsl            -> próximo em 493501355
H=493501355 size=1514    AlphaClearCoatPass_Interface  -> próximo em 493503485
H=493503485 size=67671   AlphaCommon.glsl              -> próximo em 493571772
```

O caminho de `+340` é uma forma "achatada" do caminho de origem, útil para mapear o que o instalador grava:

| Arquivo | Caminho em `+340` |
|---|---|
| `install.log` | `.installationinstall.log` |
| `Enscape.Renderer.dll` | `objx64Releasenet10.0win-x64SignedRendererHostRendererBin64Enscape.Renderer.dll` |
| `SkyAtmosphere.glsl` | `CUsersagent.nugetpackagesenscape.rendererapi4.21.10243datacommonSystemDataShadersSkyAtmosphere.glsl` |
| `weather.png` | `CUsersagent.nugetpackages…datacommonSystemDataTexturesEnscapeCommonAtmosphereweather.png` |

**Fim do pacote:** os últimos 616 bytes (`offset 1.248.842.487`) são um registro com tag `0x63280013`, `size = 0`, hash zerado e nome vazio — terminador, não arquivo.

**Nota sobre o magic:** `m.find(0x63280020)` acha 2.713 ocorrências, mas só 2.710 são registros; 3 são coincidências dentro de payloads binários (`installer.exe` etc.). **Não** usar busca crua do magic para inventário — parsear sequencialmente.

---

## 2. Estatística do blob

Medido sobre o payload **sem** o prefixo `CR` (corpo = `payload[2:]`).

| Arquivo | `H` (tag) | `size` | corpo | linhas | entropia (bits/B) | bytes distintos | maior byte |
|---|---:|---:|---:|---:|---:|---:|---:|
| `SkyAtmosphere.glsl` | 512.739.890 | 128.647 | 128.645 | 2.818 | 5,169 | 90 | `0x73` |
| `AtmosphereLib.glsl` | 495.403.206 | 38.569 | 38.567 | 780 | 5,132 | 84 | `0x73` |
| `Fog.glsl` | 500.264.837 | 415.425 | 415.423 | 10.006 | 5,222 | 91 | `0x74` |
| `ToneMapping.glsl` | 514.392.561 | 49.492 | 49.490 | 1.335 | 5,310 | 90 | `0x73` |
| `AutoExposure.glsl` | 495.444.358 | 30.710 | 30.708 | 858 | 5,366 | 89 | `0x73` |
| `CloudShadow.glsl` | 497.715.143 | 90.302 | 90.300 | 1.956 | 5,149 | 89 | `0x73` |

Leitura dos números (todos conferidos por script, §5):

- **Entropia ~5,1–5,4 bits/byte.** Texto GLSL típico fica em 4,5–5,5; qualquer compressor bem-sucedido daria ≥ 7,5. É a entropia de **texto**, não de fluxo comprimido.
- **Zero bytes ≥ 0x80** em todo o corpo (`bytes>=0x80: 0`). Compressão/criptografia modernas produzem ~50 % de bytes altos; a ausência total é incompatível com zlib/zstd/lz4/lzma/brotli e compatível com "ASCII deslocado".
- **0 bytes não-imprimíveis** após `+0x0A` (considerando `\t`, `\n`, `\r` e `0x20–0x7E`). Em 128.645 bytes de `SkyAtmosphere.glsl`, a contagem de fora do conjunto é **zero**.
- **Repetição alta e estrutura de linguagem:** 179 diretivas `#line` em `SkyAtmosphere.glsl`, uma a cada bloco incluído, no formato `#line <linha> <arquivo>` — o texto tem 2.818 linhas físicas.
- **Entropia idêntica antes/depois** (5,169 → 5,169): esperado, o deslocamento é uma bijeção de bytes; a prova de que é texto é a imprimibilidade e o vocabulário GLSL, não a entropia.
- **Faixa global (430 payloads, 20.033.107 bytes): `0x00` a `0x74`.** Ou seja, o texto vai de `0x0A` (`'\n'`) a `0x7E` (`'~'`). O `0x74` é o operador bitwise NOT de GLSL (`& ~128u` em `Fog.glsl`); os docs anteriores citavam `0x00–0x73` porque a amostra não pegou esse operador.

Payloads **não** textuais são armazenados **verbatim** (importante para F1):

| Arquivo | primeiros bytes armazenados | transformação |
|---|---|---|
| `weather.png` | `89 50 4E 47 0D 0A 1A 0A …IHDR` | nenhuma |
| `moonTexture.ktx2` | `AB 4B 54 58 20 32 30 BB …` (`«KTX 20»`) | nenhuma |
| `Enscape.Renderer.dll` | `4D 5A 90 00 …` (`MZ`) | nenhuma |
| `transmittance.raw` | `83 BC 70 3F …` | nenhuma (LUT crua) |
| `Enscape.Installer.xml` | `<ChaosGroupInstallation>` | nenhuma |
| `SkyAtmosphere.glsl` | `43 52 19 62 5F 64 5B …` | `"CR"` + `ASCII−10` |

Ou seja: **só os fontes de shader** (`.glsl`, `.inl`, `.rgen`, `.rint`, `.h` de shader) passam pelo deslocamento. Isso também confirma, por outro caminho, o "sem cabeçalho" das LUTs `.raw` afirmado no `SPEC-ATMOSFERA.md` §1.6.

---

## 3. Hipóteses testadas e resultados

Todas as hipóteses foram testadas **em memória**, com limite, sobre o payload de `SkyAtmosphere.glsl`.

| # | Hipótese | Como foi testado | Resultado |
|---|---|---|---|
| 1 | zlib / deflate / gzip | `zlib.decompress` (wbits 15, −15, 31) em `payload`, `payload[2:]`, `payload[10:]` | **falha** (`zlib.error`) nas 9 combinações |
| 2 | lzma/xz | `lzma.decompress` | **falha** (`LZMAError`); sem magic `FD 37 7A 58 5A` |
| 3 | bzip2 | `bz2.decompress` | **falha** (`OSError`) |
| 4 | zstd | magic `28 B5 2F FD` | **ausente** (busca `-1` no payload inteiro) |
| 5 | lz4 | magic `04 22 4D 18` | **ausente** |
| 6 | brotli | sem magic; descartado por (a) ausência de biblioteca local e (b) o argumento estatístico de §2 (0 % de bytes ≥ 0x80) | **incompatível** |
| 7 | XOR de 1 byte | varredura `k = 0..255`, contando marcadores GLSL (`#line`, `#pragma`, `void main`, `#endif`, `float `, `layout(`) | **0 marcadores** para todos os 256 valores |
| 8 | **soma/deslocamento de 1 byte** | varredura `k = 0..255`, mesma métrica | **`k = +0x0A` é o único que produz marcadores: 792 ocorrências; todos os outros 255 dão 0** |
| 9 | RLE | decodificação par `(count, byte)` | 89 % "imprimível" por acaso, **sem nenhum marcador GLSL** → rejeitado |
| 10 | varint / delta | razão de bytes ≥ 0x80 = **0,0** (varint teria contínuos altos) | rejeitado |
| 11 | offset/stride/blocos | busca por `#version`, `#ifdef _VERTEX_`, `void main` em strides 1..64 | nenhum alinhamento especial; o dado **não** está comprimido em blocos |
| 12 | cabeçalho declarando codec | leitura dos 4 campos antes do nome: `size`, `0`, `size`, `flags` | não há campo de codec/compressão; `size` é o tamanho armazenado (§1, 0 ressincronizações) |

Conclusão da tabela: **não é compressão, não é criptografia, não é RLE, não é varint** — é um deslocamento constante de 1 byte, com prefixo `"CR"` e sem campo de codec no container. O deslocamento funcionou de primeira em 430/430 payloads.

---

## 4. Algoritmo

### 4.1 Decodificação (o que o instalador reverte ao gravar em disco)

```
payload = solid[H+616 : H+616+size]
assert payload[:2] == b"CR"
texto   = bytes((b + 0x0A) & 0xFF for b in payload[2:])
```

- `"CR"`: marcador constante de 2 bytes (`43 52`) em **todas** as 430 entradas textuais (nenhuma variação).
- `+0x0A`: soma módulo 256. Equivalente a `ASCII − 10` na codificação.
- **Não** há compressão, dicionário, tabela de remapeamento, sal, chave ou passo por posição. Um único `bytes.translate` resolve.

Round-trip verificado (encode → decode → encode) em todos os 6 shaders-alvo: **OK**.

### 4.2 O que o payload realmente contém

O payload **não é o `.glsl` original do repositório da Enscape**: é um **dump pré-processado** (includes já expandidos) com identificadores ofuscados. Forma observada:

```
#line 1 1
#pragma alreadyincluded start ShaderLib.glsl
#line 1 2
#ifndef MIN16FLOATDECL_GLSL
#define MIN16FLOATDECL_GLSL
…
#ifdef _VERTEX_        // e/ou _FRAGMENT_, _COMPUTE_
…
void main( void )
```

| Arquivo | `#ifdef _VERTEX_` | `#ifdef _FRAGMENT_` | `_COMPUTE_` | `void main` | `#pragma alreadyincluded` |
|---|---:|---:|---:|---:|---:|
| `SkyAtmosphere.glsl` | 1 | 2 | 0 | 2 | 2 |
| `AtmosphereLib.glsl` | 0 | 0 | 0 | 0 | 0 (é header puro) |
| `Fog.glsl` | 1 | 3 | 1 | 2 | 2 |
| `ToneMapping.glsl` | 1 | 2 | 0 | 2 | 2 |
| `AutoExposure.glsl` | 0 | 1 | 0 | 1 | 2 |
| `CloudShadow.glsl` | 1 | 2 | 0 | 2 | 2 |

Isso confirma a conclusão do `INVENTARIO.md` §2.1: **um `.glsl` por passe, com múltiplos entry points** selecionados por `#ifdef`. Não há `#version` no payload; **[I]** o prólogo por estágio é injetado depois pelo pipeline do `shaderc` (o payload já vem com `#line`/`#pragma` do pré-processador, não com o cabeçalho de versão).

### 4.3 Obfuscação de identificadores (importante para a spec)

- Todo símbolo definido pelo usuário vira `EX_<dígitos>` (ex.: `EX_15996358670584830338`), inclusive campos de struct, funções e variáveis locais.
- Os IDs são **estáveis entre arquivos**: os 223 IDs de `AtmosphereLib.glsl` aparecem **todos** em `SkyAtmosphere.glsl`. A mesma declaração aparece com o mesmo ID nos dois arquivos:

```
AtmosphereLib.glsl:303   Length EX_15996358670584830338(IN(EX_10442633879269183081) EX_1019462588665891285, Length r) {
SkyAtmosphere.glsl:1795  Length EX_15996358670584830338(IN(EX_10442633879269183081) EX_1019462588665891285, Length r) {
```

- **Nomes de tipos, funções da linguagem, macros e literais não são renomeados** (`vec3`, `mix`, `clamp`, `#define ATMOSPHERE_INTERFACE_GLSL`, `6360.000000`).
- Consequência prática: o "significado" de um ID é recuperável por (a) assinatura e tipos, (b) uso no código, (c) correlação com shaders não ofuscados (`cubePreprocess.glsl`, `FXAA`, `Common`) e (d) o vocabulário de parâmetros/UBOs e cvars do renderer (`AtmosphereParams`, `SkyAtmosphereParams`, `SkyCacheParams`, `r_cloud*`, `r_fog*` — `renderer.strings.txt`).

### 4.4 Localizador (algoritmo completo, para reprodução)

```python
import mmap, struct
MAG = b"\x20\x00\x28\x63"          # 0x63280020

f = open("/tmp/opencode/enscape/solid_full.bin", "rb")
m = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)

def records(m):
    H = 0
    while H + 616 <= len(m):
        if m[H:H+4] != MAG:                 # ressincronização defensiva
            H2 = m.find(MAG, H)
            if H2 < 0: return
            H = H2
            continue
        size, = struct.unpack("<I", m[H+4:H+8])
        name = m[H+40:H+340].split(b"\x00")[0]
        yield H, size, name
        H += 616 + size

def text(m, H, size):
    pay = m[H+616:H+616+size]
    return bytes((b + 0x0A) & 0xFF for b in pay[2:]) if pay[:2] == b"CR" else pay
```

---

## 5. Evidências

### 5.1 Os comandos usados (todos read-only)

Todos os comandos abaixo foram executados nesta task e produzem exatamente a saída indicada nos comentários.

```bash
# 1) descobre o layout: acha o nome, valida a tag a até 400 B antes, lê os campos
python3 - <<'EOF'
import mmap, struct
f = open('/tmp/opencode/enscape/solid_full.bin', 'rb')
m = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
MAG = b'\x20\x00\x28\x63'

def find_record(name):
    nm = name.encode()
    i = m.find(nm + b'\x00')
    while i >= 0:
        for H in range(i - 400, i + 1):
            if H >= 0 and m[H:H+4] == MAG and m[H+40:H+40+len(nm)] == nm:
                return H
        i = m.find(nm + b'\x00', i + 1)
    raise KeyError(name)

H = find_record('SkyAtmosphere.glsl')
size, = struct.unpack('<I', m[H+4:H+8])
print(H, size)                       # 512739890 128647
print(m[H+616:H+618])                # b'CR'
print(bytes((b+10) & 0xFF for b in m[H+618:H+640]))
EOF
# -> 512739890 128647
# -> b'CR'
# -> b'#line 1 1\n#pragma alre'
```

```bash
# 2) parse sequencial de todo o pacote (2.710 registros, 0 ressincronizações)
python3 - <<'EOF'
import mmap, struct, collections
f = open('/tmp/opencode/enscape/solid_full.bin', 'rb')
m = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
MAG = b'\x20\x00\x28\x63'
H = n = 0
c = collections.Counter()
while H + 616 <= len(m):
    if m[H:H+4] != MAG:                       # só ressincroniza se a tag não estiver onde se espera
        H2 = m.find(MAG, H)
        if H2 < 0: break
        H = H2
        continue
    size, = struct.unpack('<I', m[H+4:H+8])
    nm = m[H+40:H+340].split(b'\x00')[0]
    c['.' + nm.rsplit(b'.', 1)[1].decode('latin1').lower() if b'.' in nm else '(noext)'] += 1
    n += 1
    H += 616 + size
print(n, H, c['.glsl'], c['.spirv'])          # 2710 1248842487 421 29
EOF
```

```bash
# 3) prova exaustiva de que o codec é +0x0A (e não XOR)
python3 - <<'EOF'
import mmap
f = open('/tmp/opencode/enscape/solid_full.bin', 'rb')
m = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
body = m[512740506:512740506+128647][2:]            # SkyAtmosphere.glsl, sem o prefixo "CR"
MARK = [b'#line', b'#pragma', b'void main', b'#endif', b'float ', b'layout(']
marks = lambda bs: sum(bs.count(k) for k in MARK)
adds = [(marks(bytes((b+k) & 0xFF for b in body)), 'add', k) for k in range(256)]
xors = [(marks(bytes(b ^ k for b in body)), 'xor', k) for k in range(256)]
print(sorted(adds + xors, reverse=True)[:3])        # [(792,'add',10), (0,'xor',255), (0,'xor',254)]
print(sum(1 for b in body if b >= 0x80))            # 0
EOF
```

```bash
# 4) MD5 do registro é o MD5 do payload armazenado (com o prefixo "CR")
python3 - <<'EOF'
import mmap, hashlib, struct
f = open('/tmp/opencode/enscape/solid_full.bin', 'rb')
m = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
H = 512739890
size, = struct.unpack('<I', m[H+4:H+8])
print(hashlib.md5(m[H+616:H+616+size]).digest() == m[H+24:H+40])   # True
EOF
```

### 5.2 Amostras de verificação (trechos curtos, não o shader)

> **Convenção de `arquivo:linha`.** Salvo anotação `(lógica)`, as citações deste documento e das specs que o tomam
> por referência usam a **linha física** do texto decodificado — a que `grep -n` devolve. O payload também contém
> diretivas `#line N 0`, que numeram o arquivo original (linha **lógica**); as duas numerações convivem no mesmo
> dump e descrevem linhas diferentes. Quem citar a lógica deve marcá-la como tal e, sempre que possível, dar a
> física ao lado. `SPEC-GI-RT-SOMBRAS` §Convenção é a exceção declarada: usa a lógica por padrão.

`SkyAtmosphere.glsl` (início e fim do corpo decodificado):

```
#line 1 1
#pragma alreadyincluded start ShaderLib.glsl
#line 1 2
#ifndef MIN16FLOATDECL_GLSL
#define MIN16FLOATDECL_GLSL
```

```
#line 521 0
pixOutput.xyz = EX_17090114100299741897(EX_5374136976715440257(EX_1157621204602344385, EX_14204120509398777459, EX_1295133661307076733, randomState));
}
#endif
#line 525 0
```

`AtmosphereLib.glsl` — literais físicos intactos (linhas 281–288 do texto decodificado; `…` marca elipse do autor, não texto do shader):

```
vec3(1.474000, 1.850400, 1.911980),
0.004675,
6360.000000,
6420.000000,
…
vec3(0.005802, 0.013558, 0.033100),
```

`Fog.glsl` — `layout` presente e multi-estágio (linhas 1–3):

```
#if defined(_COMPUTE_)
layout( local_size_x = SWRT_GROUPSIZE) in;
#endif
```

### 5.3 Hashes de referência (para conferir a extração, sem guardar conteúdo)

MD5 do **payload armazenado** (com `CR`), idêntico ao campo `+24` do registro:

| Arquivo | MD5 |
|---|---|
| `SkyAtmosphere.glsl` | `b44dc926ec19c52384ec338263b86fbe` |
| `AtmosphereLib.glsl` | `3db04c44375f6664775908bc40c31f8a` |
| `Fog.glsl` | `5a7a76aebd217f09477a135d5762f74d` |
| `ToneMapping.glsl` | `64d7c128ad881975b93999967513a700` |
| `AutoExposure.glsl` | `1716e20f29ac657cdb47a0b4b9799d52` |
| `CloudShadow.glsl` | `8f9c53e3003658e90be23c6520281b1a` |

Artefatos de trabalho (fora do repositório, `/tmp` descartável — ver §7):
`/tmp/opencode/f09/dec/*.glsl` (6 shaders decodificados), `/tmp/opencode/f09/*.py` (scripts acima).

---

## 6. Próximo passo para F0.8 (Ghidra)

O codec em si **não precisa de Ghidra**. Ghidra serve para o que está **fora** do payload: dois alvos concretos e uma hipótese já descartada por evidência negativa.

### 6.1 Achar a rotina que materializa os shaders no disco (confirmação do inverso)

O instalador precisa aplicar o inverso (`+0x0A` e remover `CR`) ao gravar `.glsl`. É o caminho mais curto para confirmar o código e descobrir se há variação por versão.

- Ponto de partida já mapeado: `InstallerFileUtils::readStream` (`0x140033b60`), `DecompressHelpers::decompressBlob` (`0x14002e580`) e a factory `FUN_1400b0980` (`SolidHD` + `ZlibSolidDecompressor`) — ver `ANALISE-INSTALADOR.md` §2. O parser do Solid fica **na vizinhança imediata** da factory.
- **Constantes a procurar como imediatas/compares** (busca por valor imediato, não por string):
  - `0x63280020` (tag do registro) e `0x63280013` (terminador);
  - `0x5243` (u16 little-endian de `"CR"`; também aparece como compare de 2 bytes `43 52`);
  - `0x0A` num laço `dst[i] = src[i] + 10` com contador = `size − 2`;
  - `0x268` (616 = tamanho do cabeçalho) e `0x12C`/`0x114` (300 / 276 = campos nome/caminho).
- Assinatura estrutural esperada: uma função que recebe o ponteiro do mapeamento, lê `u32 tag`, compara com `0x63280020`, lê `u32 size`, avança 612 bytes, e devolve `(ptr+616, size)`; e uma segunda que copia `size-2` bytes somando 10.

### 6.2 A obfuscação `EX_<id>` — por que **não** vale procurar em Ghidra

Evidência negativa coletada nesta task:

- `Enscape.Renderer.dll`: 10 ocorrências da substring `EX_`, **todas** dentro de identificadores de macro (`VERTEX_PIPELINE_STORED_AND_ATOMICS`, `RULE_ITER_INDEX_MIN`, `MODEL_VERTEX_FETCH_UVS`, …). Ocorrências da string isolada `EX_` (`EX_\0`) ou do formato `EX_%`: **zero**.
- `install.xml` e o bootstrapper (`head.strings.txt`): **zero** ocorrências de `EX_`.

Conclusão: o renomeio é feito **no build da Enscape**, não em runtime; o loader só precisa do inverso do deslocamento de bytes. Portanto Ghidra nos binários distribuídos provavelmente **não** encontra o gerador.

Alternativa realista (offline, sem Ghidra), se os nomes importarem:

1. Montar um dicionário de candidatos plausíveis (`rayleighCoefficient`, `mieCoefficient`, `sunDir`, `planetRadius`, `rayleighScaleHeight`, …).
2. Calcular hashes comuns sobre cada candidato (`FNV-1a 64`, `xxh64`, `CRC64`, `SipHash`) e comparar com os IDs observados.
3. Se um algoritmo casar para ≥ 3 IDs, está resolvido por dicionário; se nenhum casar, aceitar `EX_…`.
4. Em paralelo, inferir significado por assinatura/tipos/uso, que já é suficiente para a spec.

### 6.3 Correlacionar com o dump em runtime (validação independente)

`r_vkDumpShadersOnPipelineCreationFailure` (cvar registrada em `renderer.strings.txt`) despeja o GLSL pré-processado. Isso permite confirmar, no Windows, que o texto do pacote é **exatamente** o que o `shaderc` recebe, fechando a dúvida "pré-processado vs original".

### 6.4 Ordem recomendada

1. **F0.10 (barato, sem Ghidra):** decodificar os ~37 shaders de atmosfera e extrair constantes/estruturas para a spec (§4.3 e §5.2 já provam que é viável). Isso destrava as lacunas 1, 2, 5, 6 e 7 do `SPEC-ATMOSFERA.md` §6.
2. **F0.8a (Ghidra):** confirmar o inverso em 6.1 (30 min de trabalho, valida o formato de forma independente).
3. **F0.8b (opcional):** dicionário de hashes em 6.2.

---

## 7. O que NÃO copiar

1. **Não copiar shader para o Hestia.** Nem o texto decodificado, nem trechos além dos usados como verificação neste documento (§5.2 tem no máximo 7 linhas curtas por arquivo, todas estruturais ou de constante).
2. **Não commitar os decodificados.** `SkyAtmosphere.glsl` e companhia ficam em `/tmp/opencode/f09/dec/`, artefato descartável. O repositório guarda **este documento**, não o conteúdo.
3. **Não copiar a estrutura de arquivos** (`_Interface.glsl`, `#pragma alreadyincluded`, esquema `#line`) como se fosse design do Hestia — é detalhe do pipeline de build da Enscape.
4. **Não reproduzir a obfuscação `EX_…`** nem tentar "passar por" shader da Enscape. O valor está nos **números e no comportamento**, não na forma.
5. **Da spec, usar apenas:** constantes físicas (raio planetário, coeficientes de espalhamento, escala de alturas), contagens de amostras/passos, fórmulas de fase, mapeamento das LUTs, curva de tonemap e semântica de exposição — sempre reescritos como **parâmetros e comportamento**, com atribuição de que foram derivados por análise estática do produto, e reimplementados do zero no Hestia.
6. **Não redistribuir** `solid_full.bin`, os `.raw`/`.ktx2` extraídos, nem os MD5 acima como se fossem conteúdo próprio (os MD5 servem só para verificar extração local).

---

## Anexo — resumo de confiança

| Afirmação | Nível |
|---|---|
| Container = `[616 B header][size B payload]`, sem padding | **confirmado** (2.710 registros, 0 ressincronizações) |
| Tag `0x63280020`; terminador `0x63280013` | **confirmado** |
| `size` u32 = u64 = tamanho armazenado; `+8` sempre 0 | **confirmado** |
| Hash = MD5 do payload armazenado | **confirmado** (amostra 74 + 6) |
| Texto = `"CR"` + (`byte + 0x0A`) | **confirmado** (430/430 payloads, 0 não-imprimíveis) |
| Não há compressão/criptografia/RLE/varint | **confirmado** (tabela §3, 512 transformações testadas) |
| Payload é shader pré-processado com includes expandidos | **confirmado** (`#pragma alreadyincluded`, `#line N F`) |
| IDs `EX_<hash>` são estáveis entre arquivos | **confirmado** (223/223 compartilhados) |
| Literais numéricos intactos | **confirmado** |
| Significado de cada `EX_…` | **desconhecido** (inferível por uso/assinatura; reversão só por dicionário de hashes — não há gerador nem prefixo `EX_` nos binários distribuídos) |
| Mapa `+340` = caminho de origem sem separadores | **inferido forte** (comparação com `install.xml`) |
| Campo `flags=2` = entrada duplicada de patch | **inferido** (15 casos, todos com nome repetido) |
