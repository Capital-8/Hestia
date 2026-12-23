/** Banho da suíte principal leva a mesma marca do quarto: as checagens de fluxo reconhecem o par pelo nome. */
import type { PavimentoPlano, Planta } from './tipos.ts';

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
