# Estilo de prancha técnica (ramo `feat/estilo-prancha`)

Objetivo: planta, corte e elevação com a aparência de uma prancha de CAD. **Só apresentação**: penas, tracejados,
preenchimentos e hachuras. Geometria, camadas e junções não mudam. Tudo é opt-in por vista; o padrão atual não muda.

## Regras visuais (aceite)

1. **Linha oculta em planta, corte e elevação: sem cor.** Preenchimento branco (cor do papel), só linhas e hachura.
   Cor de material só nos estilos *Sombreado* e *Realista*.
2. **Hierarquia de pena:** plano de corte > projeção > símbolos > móveis > hachura (a mais fina de todas).
3. **Hachura:** cinza escuro neutro (não a cor do material); passo e espessura em mm de papel; mesma densidade em
   qualquer zoom; padrão próprio por material (diagonal, cruzada, alvenaria, concreto, madeira, isolante, terra).
4. **Tracejados nomeados:** eixo (traço-ponto), nível, oculto (curto), cada um com a sua pena.
5. **Conjuntos de penas:** pacote selecionável (tabela de pesos, peso por categoria, tracejados, regra de cor), no
   Gerenciar, com ícone de pena. Aplicável por projeto ou por vista; duplicável.

## Medidas de referência (CreaBIM 1.1.1, SVG exportado, 1:100, parede em camadas)

Referências guardadas fora do repositório em `~/hestia-ssd/estilo-prancha-ref/` (não commitar: só comparação visual).

| Item | Planta 1:100 | Corte 1:100 |
| --- | --- | --- |
| Contorno cortado | 0,50 mm, preto | 0,50 mm, preto |
| Linhas de camada / projeção | 0,13–0,35 mm, cinza escuro | 0,25 mm |
| Hachura | 0,09 mm, cinza escuro (#333) | 0,09 mm |
| Preenchimento do cortado | cinza claro (#e0e0e0) ou branco | #e0e0e0, #999, preto (aço) |
| Tracejado | `4 1` (eixos, níveis) | `4 1` |

Só como régua visual. **Licença:** o CreaBIM é GPL-3 e o Hestia é MIT: nenhum código ou tabela dele é copiado.

## Fases

| Fase | Conteúdo | Quem |
| --- | --- | --- |
| 0 | Referências do CreaBIM e este documento | Claude (feito) |
| 1 | Novos padrões de hachura (modelo, gerador de planta, gerador de folha) | executor barato |
| 2 | Hachura de planta em mm de papel; GPU (shader) dos novos padrões | Claude (validação GPU) |
| 3 | Tabela de penas e regra "linha oculta sem cor" | executor + Claude |
| 3b | Gerenciador de conjuntos de penas (Gerenciar, ícone de pena) | executor + Claude |
| 4 | Menu de hachura com miniatura e padrão por tipo de material | executor |
| 5 | Comparativo final com o CreaBIM (mesma parede em camadas, hachura por camada) | Claude |

## Verificações

- Automáticas (CPU): nenhum preenchimento colorido em linha oculta; razões de espessura na ordem certa; hachura mais
  fina que o contorno; passo em mm igual em dois zooms.
- Snapshots SVG da mesma planta, corte e elevação.
- Comparativo visual lado a lado com as referências (Claude decide, os modelos baratos não).
- GPU só na validação final.
