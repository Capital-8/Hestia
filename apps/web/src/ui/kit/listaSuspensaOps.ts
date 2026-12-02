import type { OpcaoSeletor } from '../SeletorEstavel.tsx';

/** Retângulo em pixels da tela (o que `getBoundingClientRect` devolve, só o que a conta usa). */
export interface CaixaTela {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PosicaoLista {
  left: number;
  top: number;
  /** Largura mínima da lista: a do gatilho. */
  minWidth: number;
  /** Altura máxima que cabe do lado escolhido (a lista rola por dentro). */
  maxHeight: number;
  lado: 'abaixo' | 'acima';
}

/** Folga entre a lista e a borda da janela / o gatilho. */
export const MARGEM_LISTA = 4;

/**
 * Onde abrir a lista de um gatilho: abaixo dele quando cabe; senão ACIMA, se houver mais espaço em cima do que embaixo.
 * Sempre dentro da janela (horizontal e vertical) e sem nunca cobrir o gatilho, para o clique que abriu não cair numa opção.
 */
export function posicionarLista(gatilho: CaixaTela, lista: { largura: number; altura: number }, janela: { largura: number; altura: number }): PosicaoLista {
  const m = MARGEM_LISTA;
  const abaixoLivre = Math.max(0, janela.altura - gatilho.bottom - m * 2);
  const acimaLivre = Math.max(0, gatilho.top - m * 2);
  const lado: 'abaixo' | 'acima' = lista.altura <= abaixoLivre || abaixoLivre >= acimaLivre ? 'abaixo' : 'acima';
  const livre = lado === 'abaixo' ? abaixoLivre : acimaLivre;
  const altura = Math.min(lista.altura, livre);
  const top = lado === 'abaixo' ? gatilho.bottom + m : gatilho.top - m - altura;
  const minWidth = Math.max(0, gatilho.right - gatilho.left);
  const largura = Math.max(lista.largura, minWidth);
  const left = Math.max(m, Math.min(gatilho.left, janela.largura - largura - m));
  return { left, top: Math.max(m, top), minWidth, maxHeight: Math.max(0, livre), lado };
}

/** Índice da opção ativa depois de `tecla`, pulando as desabilitadas; `null` se a tecla não navega. */
export function indiceAposTecla(opcoes: readonly OpcaoSeletor[], atual: number, tecla: string): number | null {
  const ok = (i: number): boolean => i >= 0 && i < opcoes.length && !opcoes[i]!.desabilitada;
  const proximo = (de: number, passo: 1 | -1): number => {
    for (let i = de + passo; i >= 0 && i < opcoes.length; i += passo) if (ok(i)) return i;
    return ok(de) ? de : -1;
  };
  switch (tecla) {
    case 'ArrowDown': return proximo(atual, 1);
    case 'ArrowUp': return proximo(atual < 0 ? opcoes.length : atual, -1);
    case 'Home': return proximo(-1, 1);
    case 'End': return proximo(opcoes.length, -1);
    default: return null;
  }
}

const semAcento = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();

/** Busca por digitação: a próxima opção (depois da atual, com volta) cujo rótulo começa com `texto`; `-1` se nenhuma. */
export function indicePorTexto(opcoes: readonly OpcaoSeletor[], atual: number, texto: string): number {
  const alvo = semAcento(texto);
  if (!alvo) return -1;
  const n = opcoes.length;
  // Letra repetida ("aaa") circula entre as opções da mesma inicial, começando depois da atual.
  const repetida = alvo.length > 1 && [...alvo].every((c) => c === alvo[0]);
  const prefixo = repetida ? alvo[0]! : alvo;
  for (let k = 1; k <= n; k += 1) {
    const i = (atual + k + n) % n;
    const o = opcoes[i]!;
    if (!o.desabilitada && semAcento(o.rotulo).startsWith(prefixo)) return i;
  }
  return -1;
}

/** Estado da lista aberta. `pressionada` = opção em que o botão do mouse foi apertado depois da abertura. */
export interface EstadoLista {
  aberta: boolean;
  ativa: number;
  pressionada: number | null;
}

export type EventoLista =
  | { tipo: 'abrir'; ativa: number }
  | { tipo: 'fechar' }
  | { tipo: 'mover'; ativa: number }
  | { tipo: 'pressionar'; indice: number };

export const LISTA_FECHADA: EstadoLista = { aberta: false, ativa: -1, pressionada: null };

export function reduzirLista(estado: EstadoLista, ev: EventoLista): EstadoLista {
  switch (ev.tipo) {
    case 'abrir': return { aberta: true, ativa: ev.ativa, pressionada: null };
    case 'fechar': return LISTA_FECHADA;
    case 'mover': return estado.aberta ? { ...estado, ativa: ev.ativa } : estado;
    case 'pressionar': return estado.aberta ? { ...estado, ativa: ev.indice, pressionada: ev.indice } : estado;
  }
}

/**
 * Um clique/soltar na opção `indice` escolhe? Só se o botão foi APERTADO nessa mesma opção com a lista já aberta: o soltar do
 * clique que abriu a lista (o aperto foi no gatilho) nunca escolhe nada.
 */
export function cliqueEscolhe(estado: EstadoLista, indice: number, opcoes: readonly OpcaoSeletor[]): boolean {
  return estado.aberta && estado.pressionada === indice && indice >= 0 && indice < opcoes.length && !opcoes[indice]!.desabilitada;
}
