# Verificações e quantitativos

Suplemento **declarativo** (só JSON, sem código) com uma verificação e uma tabela.

- **Largura das portas**: avisa portas com menos de 0,80 m. O limite é só um exemplo; mude em `contributes.checks`.
- **Paredes por material**: quantidade, comprimento e área agrupados pelo material do miolo. Paredes cortina não têm miolo e
  aparecem como *Fachada de vidro*, pelo valor reserva de `{ "var": ["material", "..."] }`.

Só lê o modelo. Permissões: `model.read`, `checks.run`, `content.schedules`, `ui.commands` e `ui.ribbon`.
