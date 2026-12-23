import type { Id } from './types.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import type { LigacaoInternaQuadro } from './quadroTipos.ts';
import { ehEloDePente, pentesDasLigacoes } from './quadroMontarPente.ts';

/* O que acontece com o pente quando uma peça sai ou muda de lugar. */

const outraPonta = (l: LigacaoInternaQuadro, id: string): string => (l.origem === id ? l.destino : l.origem);

/**
 * Tira os dentes de uma peça sem deixar os vizinhos sem alimentação: o pente é refeito com os dentes que ficam, e o fio
 * que entrava no dente retirado passa para o primeiro da mesma fase.
 */
export function ligacoesSemODente(ligacoes: readonly LigacaoInternaQuadro[], pontos: ReadonlyMap<string, PontoLigacaoQuadro>, moduloId: Id): LigacaoInternaQuadro[] {
  let out = [...ligacoes];
  for (const pente of pentesDasLigacoes(ligacoes, pontos)) {
    if (!pente.modulos.includes(moduloId)) continue;
    const modelo = out.find((l) => l.pente === pente.id)!;
    out = out.filter((l) => l.pente !== pente.id);
    const porFase = new Map<string, PontoLigacaoQuadro[]>();
    const saem = new Map<string, string>();
    for (const id of pente.bornes) {
      const pt = pontos.get(id);
      if (!pt) continue;
      if (pt.moduloId === moduloId) saem.set(id, pt.funcao ?? '');
      else porFase.set(pt.funcao ?? '', [...(porFase.get(pt.funcao ?? '') ?? []), pt]);
    }
    for (const lista of porFase.values()) lista.sort((a, b) => a.posicao[0] - b.posicao[0]);
    for (const [id, fase] of saem) {
      const herdeiro = porFase.get(fase)?.[0]?.id;
      if (herdeiro === undefined) continue;
      out = out.map((l) => {
        if (ehEloDePente(l) || (l.origem !== id && l.destino !== id) || pontos.get(outraPonta(l, id))?.categoria === 'circuito') return l;
        return l.origem === id ? { ...l, origem: herdeiro } : { ...l, destino: herdeiro };
      });
    }
    const ids = new Set(out.map((l) => l.id));
    let n = 1;
    for (const [primeiro, ...demais] of porFase.values()) {
      for (const outro of demais) {
        while (ids.has(`l${n}`)) n += 1;
        ids.add(`l${n}`);
        out.push({ ...modelo, id: `l${n}`, origem: primeiro!.id, destino: outro.id });
      }
    }
  }
  return out;
}

export interface AlimentacoesDesfeitas {
  ligacoes: LigacaoInternaQuadro[];
  /** Peças que perderam o pente ou a alimentação e precisam de outra. */
  modulos: Set<Id>;
}

/**
 * As peças vão mudar de lugar: saem os pentes, os fios que os alimentavam e os fios que `refaz` aponta como a
 * alimentação comum de um disjuntor. `refaz` devolve o disjuntor alimentado pela ligação.
 */
export function desfazerAlimentacoes(
  ligacoes: readonly LigacaoInternaQuadro[],
  pontos: ReadonlyMap<string, PontoLigacaoQuadro>,
  refaz: (l: LigacaoInternaQuadro) => Id | undefined,
): AlimentacoesDesfeitas {
  const pentes = pentesDasLigacoes(ligacoes, pontos);
  const dentes = new Set(pentes.flatMap((x) => x.bornes));
  const modulos = new Set(pentes.flatMap((x) => x.modulos));
  return {
    ligacoes: ligacoes.filter((l) => {
      const alvo = refaz(l);
      if (alvo !== undefined) modulos.add(alvo);
      return alvo === undefined && !ehEloDePente(l) && !dentes.has(l.origem) && !dentes.has(l.destino);
    }),
    modulos,
  };
}
