# Frente: esquadrias com vão de forma livre

**Branch de origem:** `origin/claude/lucid-bell-hwk4ln` (78 commits, 280 arquivos; já contém uma mescla da `main` de 2026-11-18). **Sub-branch:** `esquadrias/forma-livre-027` a partir de `integracao/0.2.7`. Porta 4830. NÃO entrou na 0.2.6.
**Leia:** `docs/estudo-esquadrias/PLANO-ESTADO.md`, `FALTA-PARA-PONTA-A-PONTA.md`, `RESUMO-PARA-MESCLAGEM.md` e os docs 28 a 42 (na própria branch de origem).

## O que a branch entrega
Vãos de contorno livre (arco pleno, abatido, ogival, círculo, empena, trapézio, ferradura, polígono) em portas e janelas, furando a parede por booleana 3D em Rust (`manifold-rust`) e acompanhados por peças, planta, corte, elevação, DXF, IFC, quantitativo, quadro e interface; catálogo de 154 para 162 tipos; wasm de 3,0 MB para ~4,1 MB.

## Passos
1. **Mesclar** a branch de origem na sub-branch. Conflitos de `packages/geom/assets/geom_wasm.*` e `esquema.gerado.ts`: REGENERE (`npm run build:wasm`, uma vez), não resolva à mão. Cuidado com `resolveLevel`/`resolveParceiras` (junção entre níveis, 0.2.6): a forma do vão e a promoção de paredes parceiras precisam coexistir; use os testes `resolveParceiras*`, `resolveMotorMultinivel` e `tests/kernel-b-juncao-parceiras.wasm.test.ts`.
2. **Verificar** com os portões e os testes de kernel (um por vez). O wasm/IFC/DXF são os riscos.
3. **Decisões do dono ainda abertas:** teto do `.wasm` em 5 MB; avisos de norma no painel do projeto (porta de 70 cm avisa vão livre < 0,80 m); os 8 tipos novos do catálogo (dimensões ilustrativas); verga e soleira no retorno retangular; import IFC de perfil. Registre a opção profissional e pergunte só o que mudar números ou tamanho de arquivo.
4. **Pendências conhecidas:** parede inclinada com vão de contorno; alças de edição na planta e na elevação; validar o IFC em visualizador; medir desempenho no navegador; traduções sem revisão nativa.

## Divisão de modelos
Mesclagem com conflito, wasm e integração com a junção: Sonnet. Inventário, rodar testes, atualizar contagens de catálogo nos testes e documentar: Haiku.
