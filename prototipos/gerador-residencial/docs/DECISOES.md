# Decisões

- **2026-12-02**: protótipo em JavaScript puro (ESM, sem dependências) para validar o motor
  rápido e embutir em um artifact único. Portar para Rust/TS só depois de o contrato estabilizar.
- **2026-12-02**: a IA só gera o brief; geometria e regras são determinísticas.
- **2026-12-02**: regras genéricas do padrão brasileiro, todas marcadas `revisada: false`.
- **2026-12-02**: v1 ortogonal, 1 a 2 pavimentos. O vazio da escada é reservado como cômodo
  `tipo: "escada"` já na etapa de layout, para o encontro entre pavimentos fechar.
- **2026-12-02 (orientação)**: `parede.orientacao`, `eixos[].face` e `orientacao_preferida` são
  sempre a face REAL (já considerando `lote.norte_graus`). `lote.rua` é o lado do lote no plano.
  Face real = lado do plano girado por `norte_graus`, arredondado a 90°. A `posicao` do eixo
  segue a geometria da parede (x se a parede é horizontal, y se vertical), não o rótulo.
  Quem rotula paredes (layout) e quem lê (fachada, aberturas, validação) segue esta regra.
- **2026-12-02 (regras faltantes)**: constantes `// TODO regra` do módulo de fachada
  (`fachada.modulo_ritmo`, razões de vidro, proteção solar, etc.) devem migrar para
  `dados/regras.br-generico.json` na integração.
