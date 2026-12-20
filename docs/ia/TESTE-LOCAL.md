# Teste local (localhost)

Tudo roda na mesma máquina: app no Vite, bridge/WS em `127.0.0.1:8791`, plugin instalado no app.

## Antes

```bash
npm install
npm run dev          # app em http://localhost:5173 (confira a porta no terminal)
```

Em outro terminal, para o chat e/ou agente:

```bash
bash scripts/ia/ponte-local.sh
```

Token padrão do script: `dev-local-hestia-token`. Para trocar: `HESTIA_AGENT_TOKEN='...' bash scripts/ia/ponte-local.sh`.
**Use um bridge só por vez** na porta 8791 (manual *ou* dentro do cliente MCP — nunca os dois).

### Chat com modelo local (sem chave de nuvem)

Se tiver Ollama:

```bash
ollama serve
ollama pull llama3.2
HESTIA_CHAT_BASE_URL='http://127.0.0.1:11434/v1' \
HESTIA_CHAT_MODEL='llama3.2' \
HESTIA_CHAT_API_KEY='local' \
bash scripts/ia/ponte-local.sh
```

Qualquer provedor OpenAI-compatible serve (`/chat/completions` com `stream:true`).

### Caminho rápido (provedor pelo próprio painel)

```bash
bash scripts/ia/assistente.sh
```

Sobe app + bridge e abre `http://127.0.0.1:5173/?agent=1&token=<token>&port=8791`. O painel lê os parâmetros (só em
localhost), conecta uma vez e **não** pede porta/token; o token não é logado nem gravado. Se o pareamento falhar, o
erro aparece normalmente e os campos continuam para a conexão manual.

## Teste 1 — chat

1. Abra `http://localhost:5173/?agent=1` (ou rode o launcher acima).
2. Clique em **Arquiteto** (barra de título).
3. **Conecte**: com o launcher, a conexão já está pronta; senão porta `8791` e token `dev-local-hestia-token`.
4. Se o wizard abrir (“modelo não configurado”), escolha o provedor (OpenAI/OpenRouter/Ollama/LM Studio/Custom),
   confira o modelo e cole a chave — em Ollama/LM Studio ela pode ficar vazia. **Salvar** deve mostrar
   “Configurado: <modelo>” no cabeçalho e fechar o formulário. A engrenagem (⚙) reabre; “configurar depois” fecha.
   - Clique em **Buscar modelos**: o botão mostra “Buscando…” e depois a contagem (“12 modelos”). Digite no campo de
     modelo para **filtrar** a lista e escolha um item; **Atualizar** refaz a consulta. A busca não acontece sozinha ao
     abrir o painel. Em Ollama/LM Studio ela funciona sem chave; em OpenAI/OpenRouter, informe a chave antes.
   - Se a busca falhar (provedor sem `/models`, chave errada, bridge fora), o erro aparece e o campo **continua
     aceitando o nome digitado**: digite-o e salve normalmente.
5. Envie “Olá, o que você consegue fazer?”. A resposta deve aparecer **aos poucos** (streaming).
6. Recarregue a página: a conversa deve voltar (histórico por projeto). O campo da chave nunca volta preenchido; se o
   **bridge** reiniciou, cole a chave de novo (URL base e modelo são lembrados pelo app).
7. **Exportar** deve baixar um `.md`; **Apagar sessão** apaga só a sessão aberta; **Nova sessão** abre outra no mesmo projeto; trocar/criar projeto mostra só as sessões dele.
8. Se aparecer “modelo não configurado”, configure pelo wizard (ou, sem painel, use `HESTIA_CHAT_MODEL`/
   `HESTIA_CHAT_API_KEY` no bridge).

## Teste 2 — plugin

```bash
npm run suplementos:empacotar -- plugins-exemplo/assistente-ambientes
```

1. No app: **Suplementos › Gerenciar suplementos** (Alt+Shift+P).
2. Instale `plugins-exemplo/dist/assistente-ambientes.hestiapkg`.
3. Conceda as permissões pedidas e ative.
4. Rode **“Assistente: criar ambiente…”**: sala 4 × 5, pé-direito 2,8, porta e janela ligadas.
5. Deve aparecer a prévia (4 paredes, piso, laje, ambiente, porta, janela, cotas). **Aplicar** e conferir no 3D/planta.
6. **Desfazer** uma vez remove o lote inteiro.

## Teste 3 — agente por MCP (opcional)

No seu cliente MCP (opencode/Claude), configure um servidor local que roda:

```bash
bash /caminho/para/Hestia/scripts/ia/ponte-local.sh
```

Depois, no app `http://localhost:5173/?agent=1`, conecte o painel de agentes com a mesma porta/token.
Peça: “crie uma sala 4×5 no térreo com porta e janela”. O agente deve usar `parede.criar`, `abertura.criar` etc.;
o cursor aparece; a prévia pede confirmação. Use `capture` para receber planta/3D.

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| “Token inválido/ausente” | token do painel diferente do `HESTIA_AGENT_TOKEN` |
| “Já existe conexão” | dois bridges na mesma porta; feche um |
| “Modelo não configurado” | use a engrenagem (⚙) e o wizard; sem painel, falta `HESTIA_CHAT_MODEL`/`HESTIA_CHAT_API_KEY` no bridge |
| Nada acontece ao conectar | bridge não está rodando ou porta diferente |
| Chat responde mas não mexe no projeto | o modelo precisa de tool calling; confira o modelo escolhido e se o cartão "Confirmar antes de aplicar" está esperando você |
| "Nenhum bridge atende" ao recarregar | só uma conexão por bridge: a aba/janela anterior ainda segura a vaga; feche-a (ou reinicie o bridge) |
| 404 no console | favicon; ignorar |

> Tudo é loopback. O token prova identidade, não cifra o canal. Não use o token de teste em produção.
