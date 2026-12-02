// Pedido -> brief usando o recurso `sample` do artifact (pede ao Claude do próprio viewer, sem chave).
// `sample` é injetado: (entrada, opcoes?) -> Promise<{text}>, com `sample.json(entrada)` -> valor.
import { validarBrief } from './validarBrief.js';
import { construirSistema, mensagemPedido, mensagemReparo } from './prompt.js';

function instrucao(schema) {
  return [
    construirSistema(),
    '',
    'FORMATO DE SAÍDA: responda APENAS com um objeto JSON (sem texto antes ou depois, sem cercas de código)',
    'que obedeça exatamente ao JSON Schema abaixo (campo "schema" = "hestia-brief/1").',
    JSON.stringify(schema),
  ].join('\n');
}

export async function pedidoParaBriefAmostra({ pedido, sample, schema, briefAtual, maxTentativas = 3 }) {
  if (typeof pedido !== 'string' || !pedido.trim()) throw new Error('Descreva a casa desejada antes de gerar.');
  if (typeof sample !== 'function') throw new Error('O recurso de IA do artifact não está disponível aqui.');
  const sistema = instrucao(schema);
  let entrada = `${sistema}\n\n---\n${mensagemPedido(pedido, briefAtual)}`;
  let erros = [];
  for (let t = 1; t <= maxTentativas; t++) {
    let brief;
    try {
      brief = await (sample.json ? sample.json(entrada) : JSON.parse((await sample(entrada)).text));
    } catch (e) {
      if (e && (e.code === 'not_granted' || e.code === 'rate_limited')) throw e;
      erros = [`/: a resposta não era um JSON válido (${e?.message ?? e})`];
      entrada = `${sistema}\n\n---\n${mensagemPedido(pedido, briefAtual)}\n\n${mensagemReparo(erros)}`;
      continue;
    }
    const r = validarBrief(brief);
    if (r.ok) return { brief, perguntas: brief.perguntas ?? [], tentativas: t };
    erros = r.erros;
    entrada = `${sistema}\n\n---\n${mensagemPedido(pedido, briefAtual)}\n\nSua resposta anterior:\n${JSON.stringify(brief)}\n\n${mensagemReparo(erros)}`;
  }
  throw new Error(`Não foi possível gerar um brief válido após ${maxTentativas} tentativa(s):\n${erros.map((x) => `- ${x}`).join('\n')}`);
}
