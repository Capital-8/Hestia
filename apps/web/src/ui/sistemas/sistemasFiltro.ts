import type { NoArvore } from '@hestia/engine';

/*
 * Funções PURAS do navegador de sistemas (ficha F7): filtro de texto, quais nós abrem por padrão e o resumo de cada nó.
 * Sem React e sem o editor, para o teste ler direto.
 */

const minusculo = (s: string): string => s.toLocaleLowerCase('pt-BR');

/** Nós que casam com o texto (pelo rótulo, sem diferenciar maiúsculas) ou que têm descendente que casa. Quem casa mostra os filhos inteiros. */
export function filtrarArvore(nos: readonly NoArvore[], texto: string): NoArvore[] {
  const t = minusculo(texto.trim());
  return t === '' ? [...nos] : podar(nos, t);
}

function podar(nos: readonly NoArvore[], t: string): NoArvore[] {
  const out: NoArvore[] = [];
  for (const n of nos) {
    const casa = minusculo(n.rotulo).includes(t);
    const filhos = casa ? n.filhos : podar(n.filhos, t);
    if (casa || filhos.length > 0) out.push({ ...n, filhos });
  }
  return out;
}

/** Chaves dos nós até a profundidade dada (0 = só as raízes). Padrão: raízes e os filhos delas abertos. */
export function abertasPadrao(nos: readonly NoArvore[], profundidade = 1): Set<string> {
  const out = new Set<string>();
  const visita = (lista: readonly NoArvore[], nivel: number): void => {
    for (const n of lista) {
      if (nivel <= profundidade && n.filhos.length > 0) out.add(n.chave);
      if (nivel < profundidade) visita(n.filhos, nivel + 1);
    }
  };
  visita(nos, 0);
  return out;
}

/** Todas as chaves de nós com filhos: usado quando há filtro, para mostrar o caminho inteiro. */
export function todasAsChaves(nos: readonly NoArvore[]): Set<string> {
  const out = new Set<string>();
  const visita = (lista: readonly NoArvore[]): void => {
    for (const n of lista) {
      if (n.filhos.length > 0) out.add(n.chave);
      visita(n.filhos);
    }
  };
  visita(nos);
  return out;
}

const ROTULO_TIPO: Readonly<Record<NoArvore['tipo'], string>> = { grupo: 'Grupo', sistema: 'Sistema', quadro: 'Quadro', circuito: 'Circuito', elemento: 'Elemento' };
export const rotuloTipo = (no: NoArvore): string => ROTULO_TIPO[no.tipo];

/** Contadores do nó como texto: "12 elementos · 34,50 m · 2 problemas" (só mostra o que tem valor). */
export function resumoDoNo(no: NoArvore): string {
  const n = no.ids.length;
  const partes = [`${n} ${n === 1 ? 'elemento' : 'elementos'}`];
  // units-ok: comprimento de tubo em m, só contador do navegador (como o painel Circuitos); não é medida do sistema de unidades do projeto
  if (no.comprimentoM > 0) partes.push(`${no.comprimentoM.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`);
  if (no.problemas > 0) partes.push(`${no.problemas} ${no.problemas === 1 ? 'problema' : 'problemas'}`);
  return partes.join(' · ');
}
