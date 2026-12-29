# Contribuindo com o Hestia

Obrigado pelo interesse. O Hestia é software livre sob a **AGPL-3.0-or-later** e
aceita contribuições de código, testes, documentação e relatos de bug.

## Regras da contribuição

Ao enviar um pull request, você concorda que:

1. A contribuição é sua autoria, ou você tem o direito de enviá-la.
2. A contribuição entra sob a mesma licença da parte que ela altera:
   **AGPL-3.0-or-later** no programa e **MIT** em `sdk/`, `packages/plugin-api/` e
   `plugins-exemplo/`.
3. Você **mantém o copyright** da sua contribuição e pode usá-la onde quiser.
4. Você concede ao mantenedor do Hestia uma permissão não exclusiva, gratuita,
   mundial e permanente para usar, modificar e distribuir a contribuição,
   **inclusive sob outros termos de licença, livres ou comerciais**.
5. Em troca, toda contribuição aceita e publicada no Hestia continua disponível
   sob a licença livre em que foi publicada.
6. **Não há pagamento, royalty ou participação em receita** pela contribuição.
7. A marca “Hestia”, o logo e o domínio `hestiabim.com` não são licenciados junto
   com o código.

A concordância é registrada na caixa correspondente do pull request. Veja
[LICENSING.md](LICENSING.md) e [NOTICE](NOTICE).

## Antes de abrir o PR

- Rode `npm run check` (lint, tipos e testes).
- Mantenha o padrão do projeto: TypeScript, testes para o modelo, arquivos com no
  máximo ~420 linhas e mudanças de esquema com migração.
- Para mudanças grandes, abra uma issue antes para alinhar o escopo.
- Se mexer em exportação IFC ou criar elemento/ferramenta nova, siga [docs/ifc/regras-exportacao.md](docs/ifc/regras-exportacao.md).
- Não envie código de terceiros sem avisar. Diga a origem e a licença: a permissão do item 4 só vale para o que é seu.
- Não inclua credenciais, dados de clientes ou arquivos de projeto reais.

## Como contribuir

1. Faça um fork e crie uma branch curta a partir de `main`.
2. Faça a mudança e os testes.
3. Rode `npm run check`.
4. Abra o PR explicando o problema, a solução e como testar.
5. Se o PR alterar comportamento visível, inclua uma captura ou um teste e2e.

## O que acontece depois

- O mantenedor revisa e pode pedir ajustes.
- Nem todo PR é aceito; o projeto prioriza o roteiro em [docs/04-ROTEIRO.md](docs/04-ROTEIRO.md).
- O merge não cria vínculo de emprego, sociedade ou direito a receita.

## Código de conduta

Siga o [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Relatos de violação são recebidos
pelo formulário privado indicado no documento. Para vulnerabilidades, use
**Security → Report a vulnerability**.
