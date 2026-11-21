# Validação visual — estratégia adiada para o Windows

**Decisão do dono (2026-11-20):** validar visualmente durante a implementação, mas deixar a **paridade com o Enscape** para o gate final, em uma máquina **Windows com Enscape licenciado**. Não tentar rodar o Enscape no Linux.

## 1. Durante a implementação (sem Enscape)

O dono abre a view `render`, olha o preview/still e dá feedback de gosto/artefato. Não é paridade; é revisão visual e de produto.

Portões locais:

- still determinístico: 3 execuções → mesmo hash;
- sem artefatos grosseiros (z-fighting, acne, ghosting, bordas duras, cores estouradas);
- performance dentro do orçamento da F0.6 na GPU local;
- features de material M1–M6 visíveis e controláveis;
- atmosfera/exposição respondendo aos parâmetros;
- galeria e download funcionando.

O que **não** se valida aqui: cor exata, tonemap exato, nuvens exatas, paridade de materiais/iluminação com o Enscape.

## 2. Gate final no Windows

### 2.1 Kit de validação

- Cena `REF-praca-v1` (geometria, materiais, câmeras S1–S5, sol/data/hora, EV).
- Build do Hestia + renderer (desktop).
- Scripts de captura Hestia (`case.json` + PNG/EXR).
- Protocolo de captura Enscape (CVars, sem UI, 3 repetições, 1080p/4K).
- Ferramenta de comparação (`SSIM`, `ΔE 2000`, histograma, máscaras, heatmap).
- Checklist de aceite por fase.

### 2.2 Fluxo

1. No Windows, abrir a cena no host CAD suportado ou no standalone do Enscape.
2. Fixar câmera/FOV, sol/data/hora/local, EV manual, resolução, sem upscaler/TAA variável.
3. Capturar 3× por case; aceitar só se os hashes coincidirem.
4. Exportar PNG sRGB + EXR linear + `case.json`.
5. Rodar o Hestia na mesma cena/câmera/sol/EV.
6. Comparar com a ferramenta e revisar lado a lado/heatmap.
7. Abrir uma fase de correção focada no que estourar os limites.

### 2.3 O que conta como “validado”

- Still: SSIM/ΔE/histograma/máscaras dentro dos limites da F0.6.
- Atmosfera: perfil vertical, disco solar, nuvens, exposição.
- Materiais: PBR, texturas, alpha, vidro, emissivo, POM.
- Performance: budgets da F0.6 na máquina Windows de referência.
- Revisão humana: sem defeito estrutural; o dono aprova.

## 3. Riscos

| Risco | Mitigação |
|---|---|
| Drift visual durante a implementação | Seguir as constantes/equações exatas extraídas; não inventar tonemap/atmosfera |
| Correção tardia no Windows | Reservar uma fase de correção; não chamar de “v1” antes |
| Cor/tonemap divergentes | Implementar HDR→ACES→sRGB já mapeado; comparar EXR |
| Performance diferente no Windows | Medir nos dois lados; budgets separados |
| Cena Enscape diferente da Hestia | `REF-praca-v1` versionada + `case.json` com hash |

## 4. O que fica fora desta validação

- GI/RT/denoise de alta qualidade (v2/F6).
- Terreno/vegetação/água (F0.15/v2, conforme escopo).
- Vídeo/panorama (v2).
- Paridade byte-a-byte entre GPUs; a meta é perceptual e determinística por build.
