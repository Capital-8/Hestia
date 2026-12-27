/**
 * Busca na internet pelo próprio provedor de IA configurado (sem conta, chave ou serviço extra).
 *
 * O suporte por provedor e modelo reflete apenas o que está confirmado na documentação oficial
 * atual de `/chat/completions`; tudo sem confirmação fica explicitamente como "sem busca".
 * Na consulta seguem apenas fabricante, modelo, ano e tipo de peça — nunca dados do projeto ou da pessoa.
 */

import type { ChatEvent, ChatReferenceBadge, ChatReferenceCard, ChatReferenceItem } from '../chat.ts';
import { isRecord, randomHex } from './util.ts';
import { tratarComoDadoExterno, validarUrlExternaSegura } from './segurancaUrl.ts';

export type FormatoBuscaProvedor =
  | 'openai_web_search_options'
  | 'openrouter_server_tool'
  | 'groq_browser_search'
  | 'deepseek_web_search';

export interface SuporteBuscaProvedor {
  readonly suporta: boolean;
  readonly providerId: string;
  readonly formato?: FormatoBuscaProvedor;
  readonly docUrl: string;
  readonly motivo?: string;
}

const DOCS = {
  openai: 'https://platform.openai.com/docs/guides/tools-web-search',
  openrouter: 'https://openrouter.ai/docs/guides/features/server-tools/web-search',
  groq: 'https://console.groq.com/docs/browser-search',
  deepseek: 'https://api-docs.deepseek.com/guides/build_a_chatbot',
  gemini: 'https://ai.google.dev/gemini-api/docs/openai',
  mistral: 'https://docs.mistral.ai/capabilities/agents/websearch',
  opencode: 'https://opencode.ai/docs/go',
  ollama: 'https://docs.ollama.com/capabilities/web-search',
  lmstudio: 'https://lmstudio.ai/docs/developer/openai-compat/chat-completions',
} as const;

function normalizarBase(baseUrl: string | undefined): string {
  return (baseUrl ?? '').trim().toLowerCase().replace(/\/+$/, '');
}

/** Declara suporte a busca na internet por provedor (baseUrl) e modelo em `/chat/completions`. */
export function suporteBuscaDoProvedor(baseUrl: string | undefined, model: string | undefined): SuporteBuscaProvedor {
  const base = normalizarBase(baseUrl);
  const id = (model ?? '').trim().toLowerCase();

  if (base === 'https://api.openai.com/v1') {
    const ok = id.includes('search-preview');
    return ok
      ? { suporta: true, providerId: 'openai', formato: 'openai_web_search_options', docUrl: DOCS.openai }
      : {
          suporta: false,
          providerId: 'openai',
          docUrl: DOCS.openai,
          motivo: 'em /chat/completions a busca só funciona nos modelos search-preview',
        };
  }
  if (base === 'https://openrouter.ai/api/v1') {
    return id
      ? { suporta: true, providerId: 'openrouter', formato: 'openrouter_server_tool', docUrl: DOCS.openrouter }
      : { suporta: false, providerId: 'openrouter', docUrl: DOCS.openrouter, motivo: 'modelo não informado' };
  }
  if (base === 'https://api.groq.com/openai/v1') {
    const ok = id === 'openai/gpt-oss-20b' || id === 'openai/gpt-oss-120b';
    return ok
      ? { suporta: true, providerId: 'groq', formato: 'groq_browser_search', docUrl: DOCS.groq }
      : {
          suporta: false,
          providerId: 'groq',
          docUrl: DOCS.groq,
          motivo: 'browser_search está confirmado apenas em openai/gpt-oss-20b e openai/gpt-oss-120b',
        };
  }
  if (base === 'https://api.deepseek.com/v1') {
    const ok = id.startsWith('deepseek-flash');
    return ok
      ? { suporta: true, providerId: 'deepseek', formato: 'deepseek_web_search', docUrl: DOCS.deepseek }
      : {
          suporta: false,
          providerId: 'deepseek',
          docUrl: DOCS.deepseek,
          motivo: 'deepseek_web_search está confirmado apenas em deepseek-flash',
        };
  }
  if (base === 'https://generativelanguage.googleapis.com/v1beta/openai') {
    return {
      suporta: false,
      providerId: 'gemini',
      docUrl: DOCS.gemini,
      motivo: 'busca não é suportada no endpoint OpenAI-compatible (/v1beta/openai)',
    };
  }
  if (base === 'https://api.mistral.ai/v1') {
    return {
      suporta: false,
      providerId: 'mistral',
      docUrl: DOCS.mistral,
      motivo: 'busca nativa não está disponível em /v1/chat/completions (somente Agents/Conversations)',
    };
  }
  if (base === 'https://opencode.ai/zen/go/v1' || base === 'https://opencode.ai/zen/v1') {
    return {
      suporta: false,
      providerId: base.includes('/go/') ? 'opencode-go' : 'opencode-zen',
      docUrl: DOCS.opencode,
      motivo: 'sem confirmação oficial de busca em /chat/completions',
    };
  }
  if (base.startsWith('http://127.0.0.1:11434') || base.startsWith('http://localhost:11434')) {
    return {
      suporta: false,
      providerId: 'ollama',
      docUrl: DOCS.ollama,
      motivo: 'busca exige endpoint/chave separados na nuvem',
    };
  }
  if (base.startsWith('http://127.0.0.1:1234') || base.startsWith('http://localhost:1234')) {
    return {
      suporta: false,
      providerId: 'lmstudio',
      docUrl: DOCS.lmstudio,
      motivo: 'servidor local sem busca nativa na internet',
    };
  }
  return {
    suporta: false,
    providerId: 'custom',
    docUrl: '',
    motivo: 'provedor personalizado sem confirmação de busca na internet',
  };
}

export interface PedidoConsultaBusca {
  readonly fabricante?: string;
  readonly modelo?: string;
  readonly ano?: string;
  readonly tipoPeca: string;
}

function sanitizarCampoBusca(valor: string | undefined, max: number): string {
  if (!valor) return '';
  return valor
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
    .replace(/(?:\/[A-Za-z0-9._-]+){2,}/g, '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, max);
}

/** Constrói consulta enviando SÓ fabricante, modelo, ano e tipo de peça (nunca dados do projeto ou da pessoa). */
export function montarConsultaBusca(pedido: PedidoConsultaBusca): string {
  const fabricante = sanitizarCampoBusca(pedido.fabricante, 60);
  const modelo = sanitizarCampoBusca(pedido.modelo, 80);
  const ano = sanitizarCampoBusca(pedido.ano, 20).replace(/[^0-9/\- ]/g, '').trim();
  const tipoPeca = sanitizarCampoBusca(pedido.tipoPeca, 60);
  return [fabricante, modelo, ano, tipoPeca].filter(Boolean).join(' ').slice(0, 200);
}

/** Corpo de requisição `/chat/completions` para uma chamada isolada de busca de referência. */
export function montarCorpoBuscaProvedor(
  suporte: SuporteBuscaProvedor,
  model: string,
  consulta: string,
): Record<string, unknown> {
  if (!suporte.suporta || !suporte.formato) {
    throw new Error(suporte.motivo ?? 'provedor sem busca na internet');
  }
  const base: Record<string, unknown> = {
    model,
    stream: false,
    messages: [
      {
        role: 'system',
        content:
          'Busque ficha técnica oficial e medidas reais (em mm) do item informado. Priorize o site do fabricante. ' +
          'Cite URLs completas e responda em português curto. Nunca invente medidas.',
      },
      { role: 'user', content: consulta },
    ],
  };
  if (suporte.formato === 'openai_web_search_options') {
    base.web_search_options = { search_context_size: 'medium' };
  } else if (suporte.formato === 'openrouter_server_tool') {
    base.tools = [{ type: 'openrouter:web_search' }];
  } else if (suporte.formato === 'groq_browser_search') {
    base.tools = [{ type: 'browser_search' }];
    base.tool_choice = 'required';
  } else if (suporte.formato === 'deepseek_web_search') {
    base.tools = [{ type: 'deepseek_web_search' }];
  }
  return base;
}

function classificarSeloUrl(url: string, fabricante?: string): ChatReferenceBadge {
  if (!fabricante) return 'outra_fonte';
  const slug = fabricante.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (slug.length < 3) return 'outra_fonte';
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/[^a-z0-9]/g, '');
    return host.includes(slug) ? 'fabricante' : 'outra_fonte';
  } catch {
    return 'outra_fonte';
  }
}

export interface FontesExtraidas {
  readonly textoSeguro: string;
  readonly itens: readonly ChatReferenceItem[];
}

function extrairUrlsDeTexto(texto: string): string[] {
  const achadas = texto.match(/https?:\/\/[^\s<>()[\]"']+/g) ?? [];
  return achadas.map((u) => u.replace(/[.,;:]+$/, ''));
}

/** Extrai URLs/fontes de `annotations` (`url_citation`), `executed_tools` ou texto; valida todas contra rede local. */
export function extrairFontesBusca(respostaJson: unknown, pedido: PedidoConsultaBusca): FontesExtraidas {
  const vistos = new Set<string>();
  const itens: ChatReferenceItem[] = [];
  let textoBruto = '';

  const adicionar = (urlBruta: string, titulo?: string, imagemBruta?: string): void => {
    const validada = validarUrlExternaSegura(urlBruta);
    if (!validada.ok || vistos.has(validada.url)) return;
    vistos.add(validada.url);
    const imgCand =
      imagemBruta ??
      (/\.(png|jpe?g|webp)(\?.*)?$/i.test(validada.url) ? validada.url : undefined);
    const imgValida = imgCand ? validarUrlExternaSegura(imgCand) : null;
    itens.push({
      id: `ref_${randomHex(4)}`,
      title: (titulo?.trim() || validada.hostname).slice(0, 140),
      ...(pedido.fabricante ? { fabricante: pedido.fabricante } : {}),
      ...(pedido.modelo ? { modelo: pedido.modelo } : {}),
      ...(pedido.ano ? { ano: pedido.ano } : {}),
      tipoPeca: pedido.tipoPeca,
      url: validada.url,
      ...(imgValida?.ok ? { imageUrl: imgValida.url } : {}),
      selo: classificarSeloUrl(validada.url, pedido.fabricante),
      semImagem: true,
      origem: 'busca',
    });
  };

  if (isRecord(respostaJson) && Array.isArray(respostaJson.choices)) {
    const primeira = respostaJson.choices[0];
    if (isRecord(primeira)) {
      const msg = isRecord(primeira.message) ? primeira.message : undefined;
      if (typeof msg?.content === 'string') textoBruto = msg.content;
      const annotations = Array.isArray(msg?.annotations) ? msg.annotations : [];
      for (const ann of annotations) {
        if (!isRecord(ann) || ann.type !== 'url_citation' || !isRecord(ann.url_citation)) continue;
        const url = typeof ann.url_citation.url === 'string' ? ann.url_citation.url : '';
        const title = typeof ann.url_citation.title === 'string' ? ann.url_citation.title : undefined;
        const imgUrl =
          typeof ann.url_citation.image_url === 'string'
            ? ann.url_citation.image_url
            : typeof ann.url_citation.thumbnail === 'string'
              ? ann.url_citation.thumbnail
              : undefined;
        if (url) adicionar(url, title, imgUrl);
      }
      const executed = Array.isArray(msg?.executed_tools) ? msg.executed_tools : [];
      for (const tool of executed) {
        if (!isRecord(tool) || !isRecord(tool.search_results) || !Array.isArray(tool.search_results.results)) continue;
        for (const r of tool.search_results.results) {
          if (!isRecord(r)) continue;
          const url = typeof r.url === 'string' ? r.url : '';
          const title = typeof r.title === 'string' ? r.title : undefined;
          const imgUrl =
            typeof r.image_url === 'string'
              ? r.image_url
              : typeof r.thumbnail === 'string'
                ? r.thumbnail
                : typeof r.image === 'string'
                  ? r.image
                  : undefined;
          if (url) adicionar(url, title, imgUrl);
        }
      }
    }
  }

  for (const url of extrairUrlsDeTexto(textoBruto)) adicionar(url);

  return {
    textoSeguro: tratarComoDadoExterno('busca_web', textoBruto || 'sem texto retornado pela busca'),
    itens: itens.slice(0, 8),
  };
}

export function montarCartaoSemBusca(pedido: PedidoConsultaBusca, motivo: string): ChatReferenceCard {
  const titulo = montarConsultaBusca(pedido) || pedido.tipoPeca;
  return {
    cardId: `card_${randomHex(4)}`,
    titulo,
    itens: [],
    medidasUsadas: {},
    semBusca: true,
    motivoSemBusca: motivo,
  };
}

interface ConsentimentoPendente {
  readonly threadId: string;
  readonly resolve: (aceito: boolean) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** Aviso de custo antes do primeiro uso da busca na internet pelo provedor. */
export class ControladorConsentimentoBusca {
  private ativo = true;
  private aceito = false;
  private readonly pendentes = new Map<string, ConsentimentoPendente>();
  private seq = 0;
  private readonly instancia = randomHex(4);

  get buscaAtiva(): boolean {
    return this.ativo;
  }

  get avisoAceito(): boolean {
    return this.aceito;
  }

  definirAtiva(valor: boolean): void {
    this.ativo = valor;
  }

  definirAvisoAceito(valor: boolean): void {
    this.aceito = valor;
  }

  async solicitarConsentimento(
    threadId: string,
    provider: string,
    model: string,
    query: string,
    emit: (event: ChatEvent) => void,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (!this.ativo) return false;
    if (this.aceito) return true;
    const consentId = `busca_${this.instancia}_${++this.seq}`;
    const aprovado = await new Promise<boolean>((resolve) => {
      const concluir = (ok: boolean): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', aoAbortar);
        this.pendentes.delete(consentId);
        resolve(ok);
      };
      const aoAbortar = (): void => concluir(false);
      const timer = setTimeout(() => concluir(false), 5 * 60_000);
      this.pendentes.set(consentId, { threadId, resolve: concluir, timer });
      signal.addEventListener('abort', aoAbortar, { once: true });
      emit({ type: 'searchConsent', threadId, consentId, provider, model, query });
    });
    if (aprovado) this.aceito = true;
    return aprovado;
  }

  decidir(consentId: string, aceitar: boolean): boolean {
    const pendente = this.pendentes.get(consentId);
    if (!pendente) return false;
    pendente.resolve(aceitar);
    return true;
  }

  cancelar(threadId: string): void {
    for (const pendente of [...this.pendentes.values()]) {
      if (pendente.threadId === threadId) pendente.resolve(false);
    }
  }
}
