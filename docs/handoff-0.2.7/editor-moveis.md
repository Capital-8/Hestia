# Frente: editor de móveis e componentes (só o editor de famílias)

**Branch base:** `integracao/0.2.7` (sub-branch `moveis/editor-027`). Porta 4820.
**Leia:** `docs/analise-editor-moveis-promob.md` (§3 diagnóstico com arquivo:linha, §5 modelo e regras, §9 decisões do dono e roadmap revisado).

## Escopo
SÓ o editor de famílias (ambiente 3D que ele já tem). O projeto (móveis já colocados, planta, grupos, filas) NÃO muda: "no projeto já está bom". Fora: assistente "Módulo em 2 minutos" e editar módulo colocado por dentro.

## Fases (ordem), com critério de aceite no §9.3 do documento
- **A1** apagar direto com Ctrl+Z (editor, Meus modelos, catálogo; confirmar só família em uso). Haiku.
- **A2** `removerPecaCaixaria`: remover porta/prateleira/tampo/tamponamento remove também o preenchimento do vão (hoje a peça volta por `sincronizarCaixaria`). Sonnet (toca a compilação).
- **A3** dividir vão com preenchimento empurra/limpa; a gaveta respeita a divisória. Sonnet.
- **A4** id único por "Nova caixaria" + aviso antes de sobrescrever família. Haiku.
- **B** medidas finais (bloco "Medidas finais", "Usar prévia como padrão", aviso de faixa). Sonnet.
- **C1** pés comuns configuráveis (padrão 4 nos cantos, +1 a cada 800 mm de largura e 600 mm de profundidade; altura 100 a 150 mm) com geometria, lista e orçamento. Sonnet.
- **C2** sapata de MDF em PEÇA ÚNICA no sentido escolhido; pé com roldana; pés de catálogo para armários (medidas ilustrativas, marcadas como tais). Haiku para o catálogo, Sonnet para a geometria.
- **D1** montagem no 3D do editor: módulos aninhados selecionáveis, gizmo Mover/Redimensionar (reaproveite o do componente: `packages/render/src/model3d/gizmoComponente3d.ts`, Tab), encaixe no vizinho, guias, grava deslocamento do aninhado; rotação só em múltiplos de 90°. Sonnet.
- **D2** alinhar e distribuir aninhados (frente, fundo, base, topo, esquerda, direita, centro; espaços iguais). Haiku com a ficha de funções puras.
- **E1** comando "Fechar" (nunca automático): painéis de topo contínuo, laterais expostas e rodapé corrido como peças da PRÓPRIA família, englobando toda a face alinhada; a lateral duplicada PERMANECE nas listas. Sonnet.

## Decisões fechadas
Apagar direto; rotação só 90°; fechamento por comando; lateral duplicada mantida; pés configuráveis. Perguntas ainda abertas do §7 (porta sobre vão dividido; limites de gaveta por corrediça; "Flexionar" como prévia ou gravar; versão nova ou atualizar instâncias; encaixe no vizinho padrão): proponha o padrão profissional e registre, mas só mude comportamento existente se for aditivo.

## Testes
vitest só nas pastas `packages/model/src/familia`, `packages/engine/src/componentes`, `apps/web/src/ui/familia`, `packages/render/src/familia`, uma de cada vez. Valores de aceite do documento foram calculados à mão: CONFIRA no primeiro teste.
