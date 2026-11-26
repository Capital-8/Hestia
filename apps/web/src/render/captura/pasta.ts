/**
 * Pastas das capturas do render (W35b): a do projeto aberto (`<pasta>/Renders`) e o fallback do
 * app quando o projeto ainda não foi salvo (`Documentos/Hestia/Renderizacoes`).
 *
 * Funções puras, sem I/O: o host cria/valida a pasta de verdade (`render_pasta_capturas`) e o
 * `host.ts` da galeria só repassa o caminho. Manter a decisão aqui deixa o teste com valores
 * literais, inclusive no Windows (o separador vem do próprio caminho de entrada).
 */

/** Projeto aberto na biblioteca: raiz escolhida (ou local do "Salvar como…") + pasta do projeto. */
export interface PastaProjeto {
  raiz: string;
  pasta: string;
}

/** Subpasta de capturas dentro do projeto (o mesmo nome do host Rust). */
export const SUBPASTA_RENDERS = 'Renders';

function separadorDe(caminho: string): '/' | '\\' {
  return caminho.includes('\\') && !caminho.includes('/') ? '\\' : '/';
}

/** Junta dois segmentos preservando o separador do pai e sem duplicar barras. */
export function juntarCaminho(pai: string, filho: string): string {
  const base = pai.replace(/[\\/]+$/, '');
  const nome = filho.replace(/^[\\/]+/, '');
  if (base === '') return nome;
  if (nome === '') return base;
  return `${base}${separadorDe(pai)}${nome}`;
}

/** Segmento de pasta aceito (o mesmo do host): único, sem `..`, separadores ou drive. */
function segmentoValido(pasta: string): boolean {
  return pasta !== '' && pasta !== '.' && pasta !== '..' && !/[\\/:]/.test(pasta);
}

/** `<raiz>/<pasta>/Renders`; `null` quando o projeto ainda não foi salvo ou a pasta é inválida. */
export function pastaDeRendersDoProjeto(projeto: PastaProjeto | null | undefined): string | null {
  if (!projeto || projeto.raiz.trim() === '' || !segmentoValido(projeto.pasta)) return null;
  return juntarCaminho(juntarCaminho(projeto.raiz, projeto.pasta), SUBPASTA_RENDERS);
}

/**
 * Pasta efetiva das capturas: a do projeto quando existe; senão o fallback que o host devolveu
 * (`Documentos/Hestia/Renderizacoes`). Sem os dois, `null` (a captura avisa, como antes).
 */
export function pastaDeCapturas(projeto: PastaProjeto | null | undefined, fallback: string | null): string | null {
  return pastaDeRendersDoProjeto(projeto) ?? (fallback && fallback.trim() !== '' ? fallback : null);
}

/**
 * Pasta inicial do diálogo "Salvar como…": a última usada quando ainda foi informada; senão a pasta
 * de capturas do projeto. O host confere se a última pasta ainda existe antes de abrir o diálogo.
 */
export function pastaInicialSalvar(ultima: string | null | undefined, pastaProjeto: string | null): string | null {
  const lembrada = ultima?.trim();
  return lembrada ? lembrada : pastaProjeto;
}
