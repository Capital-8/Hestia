import type { ReactElement } from 'react';
import { obterEspecieVegetacao } from '@hestia/render';
import { nomeDaEspecie } from './nomes.ts';
import './vegetacao.css';

/** Arquivo da miniatura de uma espécie, relativo à raiz do app. */
export const arquivoDaMiniatura = (especieId: string): string => `miniaturas-vegetacao/${especieId}.webp`;

/** Imagem da espécie, feita do modelo completo com as texturas dele (`scripts/miniaturas-vegetacao.mjs`). */
export function MiniaturaEspecie({ especieId }: { especieId: string }): ReactElement {
  const { id } = obterEspecieVegetacao(especieId);
  return <img className="veg-mini" src={`${import.meta.env?.BASE_URL ?? '/'}${arquivoDaMiniatura(id)}`} alt={nomeDaEspecie(id)} loading="lazy" draggable={false} />;
}
