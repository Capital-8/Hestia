# SPEC-ASSETS-TEXTURAS-STREAMING — assets, texturas e streaming no Enscape 4.21.0.1088

**Task:** F0.24 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` (HEAD `be360461`)
**Produto analisado:** Enscape 4.21.0.1088 (`Enscape-4.21.0.1088.exe`, SHA-256 `df339605…cfa6`)
**Método:** descompressão local do pacote Solid (formato de `SHADER-CODEC.md` §1: registro `[616 B header][payload]`), extração **seletiva** de 14 DLLs, 19 `.glsl` e 2 JSON para um diretório de trabalho fora do repositório, e leitura estática (`strings`) — **sem Ghidra**.
**Escopo:** caminho de asset/textura do Enscape — descoberta, import, decode, compressão, upload, mips, streaming, bindless, cache — e o mapa para o Hestia.
**Não-escopo:** código de produção do Hestia (nada foi alterado), cópia de assets/shaders.

> **Convenção de citação.** `renderer.strings.txt:LINHA` = linha do dump `strings -n 5 Enscape.Renderer.dll` (91.492 linhas). `arq.glsl:LINHA` = linha do shader **decodificado** (`+0x0A`, `SHADER-CODEC.md` §4). `<dll>.strings.txt:LINHA` idem para os DLLs do host. **[C]** confirmado · **[I]** inferido · **[?]** desconhecido.

**STATUS:** em preenchimento incremental.

---

## 1. Pipeline

_(a preencher)_

## 2. Formatos e compressão

_(a preencher)_

## 3. Streaming e residência

_(a preencher)_

## 4. Bindless, arrays e limites

_(a preencher)_

## 5. Cache, invalidação, catálogo × projeto

_(a preencher)_

## 6. Mapa Enscape → Hestia

_(a preencher)_

## 7. Proposta original (Rust/WGSL)

_(a preencher)_

## 8. Confiança e lacunas

_(a preencher)_

## 9. O que NÃO copiar

_(a preencher)_
