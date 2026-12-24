import { safeGet, safeSet } from '../../editor/storage.ts';
import type { Lang } from '../../editor/i18n.ts';
import type { ProjetoDaBiblioteca } from '../../editor/biblioteca/tipos.ts';

/** Seções do menu lateral da tela de projetos. */
export type SecaoHome = 'inicio' | 'projetos' | 'aprender';
/** Forma de mostrar os projetos (lembrada no navegador). */
export type VistaHome = 'grade' | 'lista';
/** Ordenação da lista de projetos (lembrada no navegador). */
export type OrdemHome = 'data-desc' | 'data-asc' | 'nome-asc' | 'nome-desc';
export type CategoriaPlural = 'one' | 'few' | 'many' | 'other';

export const CHAVE_VISTA_HOME = 'hestia.home.vista';
export const CHAVE_ORDEM_HOME = 'hestia.home.ordem';

const LOCALES: Record<Lang, string> = {
  pt: 'pt-BR',
  en: 'en-US',
  es: 'es-ES',
  de: 'de-DE',
  fr: 'fr-FR',
  it: 'it-IT',
  pl: 'pl-PL',
};

/** Formatação de datas é cara em lista grande: reaproveita por idioma (o mesmo texto para o mesmo instante). */
const formatadores = new Map<string, Intl.RelativeTimeFormat | Intl.DateTimeFormat>();
function formatadorRelativo(locale: string): Intl.RelativeTimeFormat {
  const chave = `r:${locale}`;
  let f = formatadores.get(chave) as Intl.RelativeTimeFormat | undefined;
  if (!f) {
    f = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    formatadores.set(chave, f);
  }
  return f;
}
function formatadorData(locale: string, opcoes: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const chave = `d:${locale}:${JSON.stringify(opcoes)}`;
  let f = formatadores.get(chave) as Intl.DateTimeFormat | undefined;
  if (!f) {
    f = new Intl.DateTimeFormat(locale, opcoes);
    formatadores.set(chave, f);
  }
  return f;
}

export const localeDe = (lang: Lang): string => LOCALES[lang];

/** Forma a categoria de plural do idioma (cai em `other` quando o idioma não usa a categoria). */
export function categoriaPlural(n: number, lang: Lang): CategoriaPlural {
  const c = new Intl.PluralRules(localeDe(lang)).select(n);
  return c === 'one' || c === 'few' || c === 'many' ? c : 'other';
}

/** Lê a preferência de exibição; valor desconhecido cai em cartões. */
export function lerVistaHome(): VistaHome {
  return safeGet(CHAVE_VISTA_HOME) === 'lista' ? 'lista' : 'grade';
}

export function gravarVistaHome(vista: VistaHome): void {
  safeSet(CHAVE_VISTA_HOME, vista);
}

/** Lê a ordenação lembrada; valor desconhecido cai em mais recentes. */
export function lerOrdemHome(): OrdemHome {
  const v = safeGet(CHAVE_ORDEM_HOME);
  return v === 'data-asc' || v === 'nome-asc' || v === 'nome-desc' ? v : 'data-desc';
}

export function gravarOrdemHome(ordem: OrdemHome): void {
  safeSet(CHAVE_ORDEM_HOME, ordem);
}

/** Minúsculas sem acentos, para a busca achar "residencia" em "Residência". */
export function normalizarBusca(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
}

/** Filtra por nome do projeto ou cliente; busca vazia devolve a mesma lista. */
export function filtrarProjetos(projetos: readonly ProjetoDaBiblioteca[], busca: string): ProjetoDaBiblioteca[] {
  const q = normalizarBusca(busca.trim());
  if (!q) return [...projetos];
  return projetos.filter((p) => normalizarBusca(p.nome).includes(q) || (p.cliente !== undefined && normalizarBusca(p.cliente).includes(q)));
}

function tempoDe(p: ProjetoDaBiblioteca): number | null {
  if (!p.modificadoEm) return null;
  const ms = Date.parse(p.modificadoEm);
  return Number.isFinite(ms) ? ms : null;
}

/** Ordena com fixados primeiro e, dentro deles, pelo critério escolhido. */
export function ordenarProjetosHome(
  projetos: readonly ProjetoDaBiblioteca[],
  ordem: OrdemHome,
  lang: Lang,
): ProjetoDaBiblioteca[] {
  const porNome = (a: ProjetoDaBiblioteca, b: ProjetoDaBiblioteca): number =>
    a.nome.localeCompare(b.nome, localeDe(lang), { sensitivity: 'base', numeric: true });
  const porData = (a: ProjetoDaBiblioteca, b: ProjetoDaBiblioteca, direcao: 1 | -1): number => {
    const ta = tempoDe(a);
    const tb = tempoDe(b);
    if (ta === null && tb === null) return porNome(a, b);
    if (ta === null) return 1; // data ausente/inválida fica no fim, sem inventar data
    if (tb === null) return -1;
    return (ta - tb) * direcao || porNome(a, b);
  };
  return [...projetos].sort((a, b) => {
    if ((a.fixado === true) !== (b.fixado === true)) return a.fixado === true ? -1 : 1;
    if (ordem === 'data-desc') return porData(a, b, -1);
    if (ordem === 'data-asc') return porData(a, b, 1);
    const pelaData = porData(a, b, -1);
    const porNomeEste = porNome(a, b);
    return (ordem === 'nome-desc' ? -porNomeEste : porNomeEste) || pelaData;
  });
}

/** Projeto mais recente para o cartão "Continuar de onde parou" (fixar não muda quem foi o último). */
export function projetoMaisRecente(projetos: readonly ProjetoDaBiblioteca[]): ProjetoDaBiblioteca | null {
  let melhor: ProjetoDaBiblioteca | null = null;
  let melhorTempo = -Infinity;
  for (const p of projetos) {
    const t = tempoDe(p);
    if (t === null) continue;
    if (t > melhorTempo) {
      melhor = p;
      melhorTempo = t;
    }
  }
  if (melhor) return melhor;
  return projetos[0] ?? null;
}

/** Data em linguagem comum no idioma ativo; ausente ou inválida devolve `null` (não aparece na tela). */
export function dataRelativa(iso: string | undefined | null, lang: Lang, agora: number = Date.now()): string | null {
  if (!iso) return null;
  const quando = new Date(iso);
  const ms = quando.getTime();
  if (!Number.isFinite(ms)) return null;
  const locale = LOCALES[lang];
  const rtf = formatadorRelativo(locale);
  let diff = agora - ms;
  const futuro = diff < 0;
  if (diff < 0) diff = 0;
  const minuto = 60_000;
  const hora = 60 * minuto;
  const dia = 24 * hora;

  // Dia civil local: "ontem" só quando o calendário mudou de fato (mesmo que faça poucas horas).
  const a = new Date(agora);
  const d0 = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const d1 = Date.UTC(quando.getFullYear(), quando.getMonth(), quando.getDate());
  const dias = Math.round((d0 - d1) / dia);
  if (!futuro && dias === 1) {
    const horaTexto = formatadorData(locale, { hour: '2-digit', minute: '2-digit' }).format(quando);
    return `${rtf.format(-1, 'day')}, ${horaTexto}`;
  }
  if (!futuro && dias > 1 && dias < 7) return rtf.format(-dias, 'day');

  if (futuro || diff < minuto) return rtf.format(0, 'second');
  if (diff < hora) return rtf.format(-Math.max(1, Math.round(diff / minuto)), 'minute');
  if (diff < dia) return rtf.format(-Math.max(1, Math.round(diff / hora)), 'hour');
  if (quando.getFullYear() === a.getFullYear()) {
    return formatadorData(locale, { day: 'numeric', month: 'long' }).format(quando);
  }
  return formatadorData(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(quando);
}

/** Tipo de arquivo aceito pelo "Abrir arquivo" da tela de projetos. */
export type TipoArquivoHome = 'projeto' | 'ifc' | 'dxf';

export function tipoArquivoHome(nome: string): TipoArquivoHome | null {
  const n = nome.trim().toLocaleLowerCase();
  if (n.endsWith('.ifc')) return 'ifc';
  if (n.endsWith('.dxf')) return 'dxf';
  if (n.endsWith('.json') || n.endsWith('.hestia')) return 'projeto';
  return null;
}

/** Próximo item focado no menu (setas circulam; Home/End vão às pontas). `null` se a tecla não navega. */
export function proximoItemMenu(atual: number, total: number, tecla: string): number | null {
  if (total <= 0) return null;
  if (tecla === 'ArrowDown') return atual < 0 ? 0 : (atual + 1) % total;
  if (tecla === 'ArrowUp') return atual < 0 ? total - 1 : (atual - 1 + total) % total;
  if (tecla === 'Home') return 0;
  if (tecla === 'End') return total - 1;
  return null;
}

/** Posiciona o menu fixo sem sair da janela (medidas do menu em px). */
export function posicaoMenu(
  x: number,
  y: number,
  largura: number,
  altura: number,
  larguraJanela: number,
  alturaJanela: number,
): { x: number; y: number } {
  const margem = 6;
  return {
    x: Math.max(margem, Math.min(x, Math.max(margem, larguraJanela - largura - margem))),
    y: Math.max(margem, Math.min(y, Math.max(margem, alturaJanela - altura - margem))),
  };
}
