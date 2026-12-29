/**
 * Regras puras da faixa "Ajude o Hestia": endereços oficiais fixos, endereço do formulário de erro
 * (sempre limitado ao repositório oficial e com encodeURIComponent), texto completo para cópia,
 * instruções de correção e abertura externa validada pelo mesmo caminho do catálogo.
 */
import { t as traduzir, type Dict, type Lang } from '../../editor/i18n.ts';
import { versaoDoApp } from '../../editor/atualizacao/versao.ts';
import { abrirEnderecoExterno } from '../../plugins/catalogSubmit.ts';
import { localeDe } from './modelo.ts';

export const REPOSITORIO_OFICIAL_URL = 'https://github.com/engdennylsonsantos-cloud/Hestia';
export const URL_LICENCA = `${REPOSITORIO_OFICIAL_URL}/blob/main/LICENSE`;
export const URL_CODIGO_FONTE_BASE = `${REPOSITORIO_OFICIAL_URL}/tree/v`;
export const URL_FORMULARIO_ERRO = `${REPOSITORIO_OFICIAL_URL}/issues/new`;
export const URL_CONTRIBUIDORES = `${REPOSITORIO_OFICIAL_URL}/graphs/contributors`;
export const URL_GUIA_CONTRIBUICAO = `${REPOSITORIO_OFICIAL_URL}/blob/main/CONTRIBUTING.md`;
/** Teto do endereço (o mesmo limite do abridor nativo); acima disso o relato é cortado com aviso na janela. */
export const LIMITE_URL_RELATO = 2000;

/** Endereço do código-fonte da versão em uso (etiqueta `v<versão>`); sem versão, o repositório principal. */
export function urlCodigoFonte(versao: string): string {
  const v = versao.trim();
  return v ? `${URL_CODIGO_FONTE_BASE}${v}` : REPOSITORIO_OFICIAL_URL;
}

/** Destinos permitidos para os links da janela "Sobre": código-fonte, repositório, licença e contribuidores oficiais. */
export function destinosPermitidosSobre(versao: string): readonly string[] {
  return [REPOSITORIO_OFICIAL_URL, urlCodigoFonte(versao), URL_LICENCA, URL_CONTRIBUIDORES];
}

export interface ResultadoAberturaSobre {
  ok: boolean;
  url: string;
}

/** Abre um endereço oficial da janela "Sobre" pelo abridor validado (desktop e navegador). */
export async function abrirLinkSobre(
  url: string,
  versao: string,
  abrir: (endereco: string, permitidos: readonly string[]) => Promise<boolean> = abrirEnderecoExterno,
): Promise<ResultadoAberturaSobre> {
  const ok = await abrir(url, destinosPermitidosSobre(versao));
  return { ok, url };
}

export type Tradutor = (key: keyof Dict, args?: Record<string, string | number>) => string;

export interface RelatoErro {
  aconteceu: string;
  passos: string;
  ambiente: string;
}

export interface UrlRelato {
  url: string;
  cortado: boolean;
}

/** Sistema lido do ambiente real do programa (navegador ou app instalado), sem lista fixa de países. */
export function sistemaDoPrograma(): string {
  try {
    const nav = typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & { userAgentData?: { platform?: string } });
    const bruto = String(nav?.userAgentData?.platform ?? nav?.platform ?? nav?.userAgent ?? '').trim();
    if (/windows|win32|win64/i.test(bruto)) return 'Windows';
    if (/iphone|ipad|ipod/i.test(bruto)) return 'iOS';
    if (/android/i.test(bruto)) return 'Android';
    if (/mac|darwin/i.test(bruto)) return 'macOS';
    if (/cros|chromeos/i.test(bruto)) return 'ChromeOS';
    if (/linux|x11/i.test(bruto)) return 'Linux';
    return bruto.split(/[;()]/)[0]?.trim() || 'Linux';
  } catch {
    return 'Linux';
  }
}

/** Nome do idioma ativo escrito no próprio idioma (via Intl), sem marca de terceiros. */
export function nomeDoIdioma(lang: Lang): string {
  try {
    const nome = new Intl.DisplayNames([localeDe(lang)], { type: 'language' }).of(lang);
    return nome || lang;
  } catch {
    return lang;
  }
}

/** Linha "Vai junto" exibida na janela e enviada ao formulário: versão, sistema e idioma reais. */
export function ambienteDoPrograma(lang: Lang): string {
  return `Hestia ${versaoDoApp()}, ${sistemaDoPrograma()}, ${nomeDoIdioma(lang)}`;
}

const codificar = (texto: string): string => encodeURIComponent(texto);

/** Recorta o texto cru para que a codificação URL não passe do orçamento, sem partir caractere nem escape. */
function cortarCodificado(texto: string, maxCodificado: number): string {
  if (maxCodificado <= 0 || !texto) return '';
  if (codificar(texto).length <= maxCodificado) return texto;
  let saida = '';
  let usado = 0;
  for (const ch of Array.from(texto)) {
    const parte = codificar(ch);
    if (usado + parte.length > maxCodificado) break;
    saida += ch;
    usado += parte.length;
  }
  return saida;
}

/** Monta o formulário público de erro com template=bug.yml e os ids aconteceu, passos e ambiente. */
export function montarUrlRelato(entrada: RelatoErro, limite: number = LIMITE_URL_RELATO): UrlRelato {
  const prefixo = `${URL_FORMULARIO_ERRO}?template=bug.yml&aconteceu=`;
  const meio = '&passos=';
  const cauda = `&ambiente=${codificar(entrada.ambiente)}`;
  const disponivel = Math.max(0, limite - prefixo.length - meio.length - cauda.length);
  const aOriginal = codificar(entrada.aconteceu);
  const pOriginal = codificar(entrada.passos);
  const total = aOriginal.length + pOriginal.length;
  let aconteceu = entrada.aconteceu;
  let passos = entrada.passos;
  let cortado = false;
  if (total > disponivel) {
    cortado = true;
    const orcamentoA = total > 0 ? Math.floor((disponivel * aOriginal.length) / total) : 0;
    aconteceu = cortarCodificado(entrada.aconteceu, orcamentoA);
    passos = cortarCodificado(entrada.passos, Math.max(0, disponivel - codificar(aconteceu).length));
  }
  return {
    url: `${prefixo}${codificar(aconteceu)}${meio}${codificar(passos)}${cauda}`,
    cortado,
  };
}

/** Campo "O que aconteceu?" é obrigatório (só espaço não vale). */
export function relatoValido(entrada: Pick<RelatoErro, 'aconteceu'>): boolean {
  return entrada.aconteceu.trim().length > 0;
}

/** Relato completo em texto (nunca cortado) para copiar quando o endereço corta ou o navegador não abre. */
export function textoCompletoRelato(
  entrada: RelatoErro,
  rotulos?: { aconteceu?: string; passos?: string },
): string {
  return [
    `${rotulos?.aconteceu ?? traduzir('pt', 'home_ajuda_relatar_oque')}\n${entrada.aconteceu}`,
    `${rotulos?.passos ?? traduzir('pt', 'home_ajuda_relatar_como')}\n${entrada.passos}`,
    entrada.ambiente,
  ].join('\n\n');
}

/** Instruções da janela "Corrigir e enviar", no idioma ativo, com os endereços oficiais do repositório e do guia. */
export function textoInstrucoes(t: Tradutor): string {
  return t('home_ajuda_instrucoes', {
    repo: REPOSITORIO_OFICIAL_URL,
    guia: URL_GUIA_CONTRIBUICAO,
  });
}

/** Copia texto pela área de transferência do ambiente; devolve false (nunca lança) quando não há ou falha. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== 'function') return false;
    await clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** Abre o formulário de erro somente se o destino for o formulário oficial já montado. */
export function abrirFormularioRelato(url: string): Promise<boolean> {
  return abrirEnderecoExterno(url, [URL_FORMULARIO_ERRO]);
}

/** Abre o guia de contribuição oficial no navegador padrão. */
export function abrirGuiaContribuicao(): Promise<boolean> {
  return abrirEnderecoExterno(URL_GUIA_CONTRIBUICAO, [URL_GUIA_CONTRIBUICAO]);
}

export interface ResultadoEnvioRelato {
  ok: boolean;
  url: string;
  cortado: boolean;
}

/** Fluxo completo do "Continuar no navegador": valida o obrigatório, monta o endereço e só então tenta abrir. */
export async function enviarRelato(
  entrada: RelatoErro,
  abrir: (url: string) => Promise<boolean> = abrirFormularioRelato,
  limite: number = LIMITE_URL_RELATO,
): Promise<ResultadoEnvioRelato> {
  if (!relatoValido(entrada)) return { ok: false, url: '', cortado: false };
  const { url, cortado } = montarUrlRelato(entrada, limite);
  const ok = await abrir(url);
  return { ok, url, cortado };
}
