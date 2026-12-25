/** Banho da suíte principal leva a mesma marca do quarto: as checagens de fluxo reconhecem o par pelo nome. */
import { areaComodo, type PavimentoPlano, type Planta } from './tipos.ts';

const MARCA = /\s*(\(Master\)|Master)$/;

function pavimentoNomeado(pav: PavimentoPlano): PavimentoPlano {
  const porChave = new Map(pav.comodos.map((c) => [c.chave, c] as const));
  const vizinhos = (chave: string): string[] => pav.ligacoes.flatMap((l) => (l.a === chave ? [l.b] : l.b === chave ? [l.a] : []));
  /** Marca do quarto a que o banho se liga, direto ou pelo closet. */
  const marcaDoDono = (chave: string): string | undefined => {
    const perto = vizinhos(chave);
    const alem = perto.filter((v) => porChave.get(v)?.uso === 'closet').flatMap(vizinhos);
    for (const v of [...perto, ...alem]) {
      const q = porChave.get(v);
      if (q?.uso === 'quarto') return MARCA.exec(q.nome)?.[1];
    }
    return undefined;
  };
  const comodos = pav.comodos.map((c) => {
    if (c.uso !== 'banho' || MARCA.test(c.nome)) return c;
    const marca = marcaDoDono(c.chave);
    return marca ? { ...c, nome: `${c.nome} ${marca}` } : c;
  });
  return { ...pav, comodos };
}

export const nomearSuiteMaster = (planta: Planta): Planta => ({ ...planta, pavimentos: planta.pavimentos.map(pavimentoNomeado) });

/** A suíte principal é a maior: se outra saiu com mais área, as duas trocam de nome (com banho e closet). */
export function batizarSuites(planta: Planta): void {
  const comodos = planta.pavimentos.flatMap((pav) => pav.comodos);
  const suites = comodos.filter((c) => c.uso === 'quarto' && c.suite);
  const mestre = suites.find((c) => c.nome.includes('(Master)'));
  if (!mestre) return;
  const maior = suites.reduce((a, b) => (areaComodo(b) > areaComodo(a) + 0.3 ? b : a), mestre);
  if (maior === mestre) return;
  // Banheiro e closet acompanham o nome do quarto: o par troca de nome inteiro, com o "(Master)".
  const [i, j] = [mestre.nome, maior.nome].map((n) => n.match(/\d+/)?.[0] ?? '');
  for (const peca of ['banho', 'closet']) {
    const [a, b] = [mestre, maior].map((dona) => comodos.find((c) => c.chave === `${peca}_${dona.chave}`));
    if (a && b) [a.nome, b.nome] = [b.nome, a.nome];
    else if (a) a.nome = a.nome.replace(i!, j!);
    else if (b) b.nome = b.nome.replace(j!, i!);
  }
  [mestre.nome, maior.nome] = [maior.nome, mestre.nome];
}
