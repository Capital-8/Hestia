# Gerador residencial (protótipo)

Protótipo de geração de casas a partir de um pedido em linguagem livre. A IA **traduz** o pedido
em um brief estruturado; um motor determinístico faz a geometria; validadores pontuam e explicam.
A IA nunca posiciona paredes.

```
pedido livre ─► IA ─► brief ─► layout (grafo + geometria) ─► fachada ─► aberturas ─► escadas
                                                    └──────────► validação e pontuação ─► 3–5 variantes
```

Escopo da v1: casas ortogonais de 1 a 2 pavimentos, lote retangular, regras genéricas do padrão
brasileiro (`dados/regras.br-generico.json`, **nenhuma revisada por profissional**).
Fora da v1: terreno irregular, telhados complexos, MEP, curvas.

O resultado é um ponto de partida esquemático. Não verifica legislação municipal nem substitui
projeto de profissional habilitado.

## Estrutura

```
contratos/   esquemas JSON (brief, layout, regras) e exemplos válidos
dados/       regras em dados, sem número no código
src/         módulos ESM puros (ver docs/CONTRATO-MODULOS.md)
testes/      node --test
docs/        contratos de módulo, decisões
```

## Plano e status

| Fase | Conteúdo | Status |
|---|---|---|
| 0 | Contratos, regras-semente, exemplos | feito |
| 1 | Motor de layout (A), fachada (D), regras (H), briefs e testes (I) | feito |
| 2 | Aberturas (B), escadas (C), validação (E), renderização (F) | feito |
| 3 | Camada de IA e chave de API (G) | feito (API real não testada) |
| 4 | Integração e revisão | pendente |
| 4b | Projeto completo (lajes, pisos, forro, telhado, guarda-corpos, estrutura, área externa): ver `docs/COMPLETUDE.md` | pendente |
| 5 | Artifact único com campo de chave | publicado (v1) |
| 6 | Teste real e correções | pendente |
| 7 | Portar para o núcleo do Hestia (Rust/TS) | depois do teste |

Divisão de agentes: lógica e geometria em Sonnet; dados repetitivos, briefs de teste e
documentação em Haiku. O integrador revisa cada entrega.

## Rodar

```bash
cd prototipos/gerador-residencial && node --test "testes/**/*.test.js"
```
