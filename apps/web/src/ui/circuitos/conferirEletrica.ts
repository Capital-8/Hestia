import {
  ambienteDoComponente, diagnosticarEletrica, resolveRooms, textoDoAvisoLimite, verificarComandos, verificarLimitesDeCircuitos, verificarRedeEletrica, classeEletrica, avisosDeOcupacao, interruptoresSemLigacao,
} from '@hestia/engine';
import { isComponent, type Id, type Project } from '@hestia/model';
import { fmtNum, t as traduzir, type Lang } from '../../editor/i18n.ts';

/*
 * Conferir elétrica (ficha M58): UMA lista com tudo que a parte elétrica pede de atenção, juntando `diagnosticarEletrica`, a rede
 * física (`verificarRedeEletrica`, M59), os limites dos circuitos (`verificarLimitesDeCircuitos`, M52) e os comandos
 * (`verificarComandos`, M56). Só AVISOS: nada bloqueia nem corrige sozinho; a sugestão vem em texto. Os limites vêm das notas de
 * projeto (valores típicos de mercado, a conferir). Sem dimensionamento (fica no Quadro de cargas).
 */

export type Gravidade = 'erro' | 'aviso' | 'info';

export interface ItemConferir {
  /** Código unificado (ex.: `dispositivo_sem_caixa`, `muitos_pontos`). */
  codigo: string;
  gravidade: Gravidade;
  elementId?: Id;
  circuitoId?: Id;
  texto: string;
  /** Nome do elemento para o usuário (marca ou nome da família), quando o aviso aponta uma peça. */
  nome?: string;
  /** Ambiente (nome do espaço) onde a peça está, quando há. */
  ambiente?: string;
}

/** Avisos iguais (mesmo código e mesmo texto) agrupados numa linha, com a lista de elementos afetados. */
export interface GrupoConferir {
  codigo: string;
  gravidade: Gravidade;
  texto: string;
  itens: ItemConferir[];
}

const ORDEM: Record<Gravidade, number> = { erro: 0, aviso: 1, info: 2 };

const textos = (codigo: string, lang: Lang, valor?: number, limite?: number): { gravidade: Gravidade; texto: string } | null => {
  const texto = (chave: Parameters<typeof traduzir>[1], args?: Record<string, string | number>): string => traduzir(lang, chave, args);
  const numeros = { valor: valor ?? 0, limite: limite ?? 0 };
  switch (codigo) {
    case 'dispositivo_sem_caixa':
      return { gravidade: 'aviso', texto: texto('m58_dispositivo_sem_caixa') };
    case 'caixa_vazia':
      return { gravidade: 'info', texto: texto('m58_caixa_vazia') };
    case 'caixa_acima_do_limite':
      return { gravidade: 'aviso', texto: texto('m58_caixa_acima_do_limite', numeros) };
    case 'eletroduto_acima_do_limite':
      return { gravidade: 'aviso', texto: texto('m58_eletroduto_acima_do_limite', numeros) };
    case 'caixa_passagem_acima_do_limite':
      return { gravidade: 'aviso', texto: texto('m58_caixa_passagem_acima_do_limite', numeros) };
    case 'trecho_sem_caixa_longo':
      return { gravidade: 'aviso', texto: texto('m58_trecho_sem_caixa_longo', numeros) };
    case 'curvas_entre_caixas':
      return { gravidade: 'aviso', texto: texto('m58_curvas_entre_caixas', numeros) };
    case 'caixa_sem_eletroduto':
      return { gravidade: 'aviso', texto: texto('m58_caixa_sem_eletroduto') };
    case 'circuito_sem_quadro':
      return { gravidade: 'aviso', texto: texto('m58_circuito_sem_quadro') };
    case 'ponto_sem_eletroduto':
      return { gravidade: 'aviso', texto: texto('m58_ponto_sem_eletroduto') };
    case 'quadro_sem_posicao':
      return { gravidade: 'erro', texto: texto('m58_quadro_sem_posicao', numeros) };
    case 'ponto_potencia_zero':
      return { gravidade: 'info', texto: texto('m58_ponto_potencia_zero') };
    case 'luminaria_sem_comando':
      return { gravidade: 'aviso', texto: texto('m58_luminaria_sem_comando') };
    case 'interruptor_sem_eletroduto':
      return { gravidade: 'aviso', texto: texto('m58_interruptor_sem_eletroduto') };
    case 'dr_abaixo_carga': {
      const fmt = (v: number): string => fmtNum(v, Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 1, lang);
      return { gravidade: 'aviso', texto: traduzir(lang, 'm58_dr_abaixo_carga', { valor: fmt(valor ?? 0), limite: fmt(limite ?? 0) }) };
    }
    default:
      return null;
  }
};

/** Resultado por projeto imutável e idioma: abrir a janela de novo com o mesmo projeto não refaz a conferência inteira. */
const memoConferir = new WeakMap<Project, Map<Lang, ItemConferir[]>>();

/** Junta todas as fontes numa lista única, sem repetir `(codigo, elementId, circuitoId)`, ordenada por gravidade, tipo e elemento. */
export function conferirEletrica(p: Project, lang: Lang = 'pt'): ItemConferir[] {
  let porLang = memoConferir.get(p);
  if (!porLang) {
    porLang = new Map();
    memoConferir.set(p, porLang);
  }
  const guardado = porLang.get(lang);
  if (guardado) return guardado;
  const resultado = conferirEletricaCalculada(p, lang);
  porLang.set(lang, resultado);
  return resultado;
}

function conferirEletricaCalculada(p: Project, lang: Lang): ItemConferir[] {
  const itens: ItemConferir[] = [];
  const vistos = new Set<string>();
  const adicionar = (codigo: string, elementId: Id | undefined, circuitoId: Id | undefined, valor?: number, limite?: number): void => {
    const t = textos(codigo, lang, valor, limite);
    if (!t) return;
    const chave = `${codigo}|${elementId ?? ''}|${circuitoId ?? ''}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    itens.push({ codigo, gravidade: t.gravidade, ...(elementId !== undefined ? { elementId } : {}), ...(circuitoId !== undefined ? { circuitoId } : {}), texto: t.texto });
  };

  for (const d of diagnosticarEletrica(p)) {
    const e = p.elements[d.elementId];
    if (d.codigo === 'dispositivo_sem_eletroduto') {
      // Dispositivo dentro de caixa não precisa de eletroduto próprio (a caixa leva); fora de caixa o aviso é o de "sem caixa".
      if (isComponent(e) && classeEletrica(p, e) === 'caixa') adicionar('caixa_sem_eletroduto', d.elementId, undefined);
      continue;
    }
    adicionar(d.codigo, d.elementId, d.circuitoId, d.valor, d.limite);
  }
  for (const a of verificarRedeEletrica(p)) adicionar(a.codigo, a.elementId, a.circuitoId, a.valor, a.limite);
  // Fiação: eletroduto com mais condutores do que o limite de ocupação do projeto (só avisa).
  for (const a of avisosDeOcupacao(p)) {
    const chave = `${a.codigo}|${a.elementId}|`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    itens.push({ codigo: a.codigo, gravidade: 'aviso', elementId: a.elementId, texto: traduzir(lang, 'fio_conferir_ocupacao', { n: a.condutores, pct: fmtNum(a.valor, 1, lang), limite: a.limite }) });
  }
  for (const a of verificarLimitesDeCircuitos(p)) {
    const chave = `${a.codigo}|${a.elementId}|${a.circuitoId}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const nome = p.circuitosEletricos?.[a.circuitoId]?.nome ?? a.circuitoId;
    itens.push({ codigo: a.codigo, gravidade: 'aviso', elementId: a.elementId, circuitoId: a.circuitoId, texto: `${nome}: ${textoDoAvisoLimite(a)}` });
  }
  for (const a of verificarComandos(p)) adicionar(a.codigo, a.elementId, undefined);
  for (const a of interruptoresSemLigacao(p)) {
    // O diagnóstico geral pode já ter apontado a mesma peça como "sem eletroduto": fica o aviso que diz a consequência.
    const i = itens.findIndex((x) => x.elementId === a.elementId && x.codigo === 'caixa_sem_eletroduto');
    if (i >= 0) itens.splice(i, 1);
    adicionar(a.codigo, a.elementId, undefined);
  }

  const salasPorNivel: SalasPorNivel = new Map();
  const identificados = itens.map((i) => identificar(p, i, salasPorNivel));
  return identificados.sort((a, b) => ORDEM[a.gravidade] - ORDEM[b.gravidade] || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0) || (a.elementId ?? '').localeCompare(b.elementId ?? ''));
}

/** Salas resolvidas por nível, para identificar centenas de avisos sem refazer a geometria dos ambientes a cada um. */
type SalasPorNivel = Map<Id, ReturnType<typeof resolveRooms>>;

/** Acrescenta nome e ambiente do elemento apontado, para a lista dizer QUAL caixa ou ponto (vistoria 11/12, A8). */
function identificar(p: Project, item: ItemConferir, salasPorNivel: SalasPorNivel): ItemConferir {
  const e = item.elementId !== undefined ? p.elements[item.elementId] : undefined;
  if (!isComponent(e)) return item;
  const nome = e.mark.trim() !== '' ? e.mark : p.componentFamilies?.[e.familyId]?.nome ?? e.familyId;
  let salas = salasPorNivel.get(e.levelId);
  if (!salas) { salas = resolveRooms(p, e.levelId); salasPorNivel.set(e.levelId, salas); }
  const ambiente = ambienteDoComponente(p, e, salas) ?? undefined;
  return { ...item, nome, ...(ambiente ? { ambiente } : {}) };
}

/** Agrupa os avisos com o mesmo código e o mesmo texto (ex.: 15 "Caixa sem eletroduto ligado") numa linha só. Função pura. */
export function agruparConferir(itens: readonly ItemConferir[]): GrupoConferir[] {
  const grupos = new Map<string, GrupoConferir>();
  for (const i of itens) {
    const chave = `${i.codigo}\u0000${i.texto}`;
    const g = grupos.get(chave) ?? { codigo: i.codigo, gravidade: i.gravidade, texto: i.texto, itens: [] };
    g.itens.push(i);
    grupos.set(chave, g);
  }
  return [...grupos.values()];
}

/** Quantos itens pedem atenção (erro e aviso; a informação não conta). */
export const contarAvisos = (itens: readonly ItemConferir[]): number => itens.filter((i) => i.gravidade !== 'info').length;

/** "3 avisos", "1 aviso", "Sem avisos". */
export function textoDoContador(itens: readonly ItemConferir[], lang: Lang = 'pt'): string {
  const n = contarAvisos(itens);
  return n === 0 ? traduzir(lang, 'm58_contador_sem') : n === 1 ? traduzir(lang, 'm58_contador_um') : traduzir(lang, 'm58_contador_n', { n });
}

/** Rótulo da gravidade na lista ("Erros", "Avisos", "Informações"). */
export const rotuloGravidade = (g: Gravidade, lang: Lang = 'pt'): string =>
  traduzir(lang, g === 'erro' ? 'm58_gravidade_erro' : g === 'aviso' ? 'm58_gravidade_aviso' : 'm58_gravidade_info');
