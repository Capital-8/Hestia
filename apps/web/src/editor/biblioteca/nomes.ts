/**
 * Regras de nomes da biblioteca: nome de pasta seguro, único, cópia, lixeira e validação de caminho.
 *
 * Alguns sistemas de arquivos (inclusive sem diferenciar maiúsculas) têm regras que quebram um nome "bonito":
 * caracteres proibidos, ponto ou espaço no fim, nomes reservados e limite de caminho. Aqui o nome do projeto (que o
 * usuário digita livremente) vira um nome de pasta seguro — e único dentro da raiz.
 */

// eslint-disable-next-line no-control-regex -- \u0000-\u001F são exatamente os caracteres de controle proibidos em nomes.
const PROIBIDOS = /[<>:"/\\|?*\u0000-\u001F]/g;
const RESERVADOS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
export const MAX_NOME_PASTA = 64;

/** Nome de pasta seguro para o projeto. Vazio (ou só inválido) cai em `Projeto`. */
export function nomeDePasta(nome: string): string {
  const limpo = nome
    .replace(PROIBIDOS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, MAX_NOME_PASTA)
    .replace(/^[. ]+|[. ]+$/g, '');
  if (!limpo) return 'Projeto';
  const base = limpo.split('.')[0] ?? limpo;
  return RESERVADOS.test(base) ? `_${limpo}`.slice(0, MAX_NOME_PASTA) : limpo;
}

/** Segmento simples (sem `..`, separadores, dois-pontos ou vazio). Usado em toda operação que recebe pasta/nome da lixeira. */
export function pastaValida(pasta: unknown): pasta is string {
  return typeof pasta === 'string' && pasta.length > 0 && pasta !== '.' && pasta !== '..' && pasta !== '.lixeira' && !pasta.includes('/') && !pasta.includes('\\') && !pasta.includes(':') && !pasta.includes('\0');
}

/** Nome único entre os já ocupados, comparando sem diferenciar maiúsculas. */
export function nomeDePastaUnico(nome: string, ocupados: readonly string[]): string {
  const base = nomeDePasta(nome);
  const usados = new Set(ocupados.map((n) => n.toLocaleLowerCase()));
  if (!usados.has(base.toLocaleLowerCase())) return base;
  for (let i = 2; i < 1000; i += 1) {
    const candidato = `${base} (${i})`.slice(0, MAX_NOME_PASTA);
    if (!usados.has(candidato.toLocaleLowerCase())) return candidato;
  }
  return `${base} (${Date.now().toString(36)})`.slice(0, MAX_NOME_PASTA);
}

/** Nome do projeto a partir do nome da pasta, quando o documento não traz um. */
export function nomeDoProjeto(pasta: string): string {
  const semSufixo = pasta.replace(/\s*\(\d+\)$/, '').trim();
  return semSufixo || pasta;
}

export function novoNomeDePasta(atual: string, nome: string, ocupados: readonly string[]): string | null {
  const minusculo = (s: string): string => s.toLocaleLowerCase();
  const base = minusculo(nomeDePasta(nome));
  if (minusculo(atual) === base || minusculo(atual.replace(/ \(\d+\)$/, '')) === base) return null;
  const alvo = nomeDePastaUnico(nome, ocupados.filter((p) => minusculo(p) !== minusculo(atual)));
  return minusculo(alvo) === minusculo(atual) ? null : alvo;
}

/** Nome de uma cópia: "Casa" vira "Casa (cópia)" e, se ocupado, "Casa (cópia) (2)"… */
export function nomeDeCopia(nome: string, ocupados: readonly string[]): string {
  const base = nome.trim() || 'Projeto';
  const primeiro = `${base} (cópia)`;
  const unico = nomeDePastaUnico(primeiro, ocupados);
  return unico;
}

/**
 * Nome único dentro de `.lixeira`: `${pasta}__${carimbo}` (sem separadores). O carimbo vem do relógio, mas o resultado
 * nunca repete um nome já ocupado (acrescenta `(2)`, `(3)`…).
 */
export function nomeNaLixeira(pasta: string, ocupados: readonly string[], agora: number = Date.now()): string {
  const base = `${nomeDePasta(pasta)}__${Math.max(0, Math.floor(agora)).toString(36)}`;
  const usados = new Set(ocupados.map((n) => n.toLocaleLowerCase()));
  if (!usados.has(base.toLocaleLowerCase())) return base;
  for (let i = 2; i < 1000; i += 1) {
    const c = `${base}_${i}`;
    if (!usados.has(c.toLocaleLowerCase())) return c;
  }
  return `${base}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Nome original de um item da lixeira (tira o carimbo `__…` do fim). */
export function nomeOriginalDaLixeira(nomeLixeira: string): string {
  const i = nomeLixeira.lastIndexOf('__');
  const base = i > 0 ? nomeLixeira.slice(0, i) : nomeLixeira;
  return nomeDePasta(base);
}
