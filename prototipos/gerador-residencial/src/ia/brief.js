// Pedido em linguagem livre -> brief validado, via API de Mensagens da Anthropic.
// `fetch` é injetado. A chave só vai no header x-api-key; nunca em log nem em erro.
import { validarBrief } from './validarBrief.js';
import { construirSistema, construirFerramenta, mensagemPedido, mensagemReparo, NOME_FERRAMENTA } from './prompt.js';

const URL_API = 'https://api.anthropic.com/v1/messages';
const MODELOS = ['claude-sonnet-5-5', 'claude-haiku-5-5'];

function limpar(texto, chave) {
  let s = String(texto ?? '');
  if (chave) s = s.split(chave).join('[chave omitida]');
  return s;
}

function erroHttp(status, corpo, chave) {
  if (status === 401 || status === 403) return 'Chave de API inválida ou sem permissão. Confira a chave informada e tente novamente.';
  if (status === 429) return 'Limite de uso da API atingido (muitas requisições). Aguarde um instante e tente novamente.';
  if (status === 529) return 'A API está sobrecarregada no momento. Tente novamente em alguns instantes.';
  if (status >= 500) return `A API da Anthropic está com problemas (erro ${status}). Tente novamente em alguns instantes.`;
  if (status === 400) {
    const msg = limpar(corpo?.error?.message, chave).slice(0, 300);
    return `A API recusou a requisição (400)${msg ? `: ${msg}` : ''}.`;
  }
  return `Erro inesperado da API (HTTP ${status}).`;
}

async function chamar({ fetch, chave, corpo }) {
  let resp;
  try {
    resp = await fetch(URL_API, {
      method: 'POST',
      headers: {
        'x-api-key': chave,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(corpo),
    });
  } catch {
    throw new Error('Falha de rede ao contatar a API da Anthropic. Verifique sua conexão e tente novamente.');
  }
  let dados = null;
  try { dados = await resp.json(); } catch { /* corpo não-JSON */ }
  if (!resp.ok) throw new Error(erroHttp(resp.status, dados, chave));
  if (!dados) throw new Error('Resposta da API ilegível (não é JSON).');
  return dados;
}

export async function pedidoParaBrief({ pedido, chave, modelo = 'claude-sonnet-5-5', fetch, schema, historico, maxTentativas = 3, maxTokens = 4096 } = {}) {
  if (typeof pedido !== 'string' || !pedido.trim()) throw new Error('Descreva a casa desejada antes de gerar.');
  if (typeof chave !== 'string' || !chave.trim()) throw new Error('Informe a chave de API da Anthropic.');
  if (typeof fetch !== 'function') throw new Error('pedidoParaBrief: é preciso injetar a função fetch.');
  if (!schema || typeof schema !== 'object') throw new Error('pedidoParaBrief: é preciso injetar o schema do brief.');
  if (!MODELOS.includes(modelo)) throw new Error(`Modelo não suportado: ${modelo}. Use ${MODELOS.join(' ou ')}.`);

  const briefAnterior = Array.isArray(historico)
    ? [...historico].reverse().map((h) => h?.brief).find(Boolean)
    : historico?.brief;

  const sistema = construirSistema();
  const ferramenta = construirFerramenta(schema);
  const mensagens = [{ role: 'user', content: mensagemPedido(pedido, briefAnterior) }];
  const uso = { input_tokens: 0, output_tokens: 0 };
  let erros = [];

  for (let tentativa = 1; tentativa <= Math.max(1, maxTentativas); tentativa++) {
    const dados = await chamar({
      fetch, chave,
      corpo: {
        model: modelo, max_tokens: maxTokens, system: sistema, messages: mensagens,
        tools: [ferramenta], tool_choice: { type: 'tool', name: NOME_FERRAMENTA },
      },
    });
    uso.input_tokens += dados.usage?.input_tokens ?? 0;
    uso.output_tokens += dados.usage?.output_tokens ?? 0;

    const bloco = (dados.content ?? []).find((b) => b.type === 'tool_use' && b.name === NOME_FERRAMENTA);
    if (!bloco) {
      erros = ['/: a resposta não trouxe o bloco tool_use "emitir_brief"'];
      mensagens.push({ role: 'assistant', content: dados.content?.length ? dados.content : [{ type: 'text', text: '(sem brief)' }] });
      mensagens.push({ role: 'user', content: mensagemReparo(erros) + '\nUse a ferramenta emitir_brief.' });
      continue;
    }

    const brief = bloco.input;
    const r = validarBrief(brief);
    if (r.ok) return { brief, perguntas: brief.perguntas ?? [], tentativas: tentativa, uso };

    erros = r.erros;
    mensagens.push({ role: 'assistant', content: dados.content });
    mensagens.push({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: bloco.id, is_error: true, content: mensagemReparo(erros) }],
    });
  }
  throw new Error(`Não foi possível gerar um brief válido após ${maxTentativas} tentativa(s). Erros finais:\n${erros.map((x) => `- ${x}`).join('\n')}`);
}
