import type { ReactElement } from 'react';
import type { CaixaDaSelecao } from '@hestia/tools';
import { caminho } from './fantasma.tsx';
import type { Projetor } from './projecao.ts';

/** Canto da caixa (índice de `pontosDaSelecao`) escondido pela própria caixa: nenhuma das três faces dele olha a câmera. */
export function cantoEscondido(projetor: Projetor, c: CaixaDaSelecao, i: number): boolean {
  const olho = projetor.olho;
  if (!olho || i > 7) return false;
  const canto = c.anel[i % 4]!;
  const vizinhos = [c.anel[(i + 1) % 4]!, c.anel[(i + 3) % 4]!];
  // A face lateral que passa por `canto` e um vizinho tem a normal apontando para longe do outro vizinho.
  const lateral = vizinhos.some((v, k) => {
    const outro = vizinhos[1 - k]!;
    return (olho.x - canto.x) * (canto.x - outro.x) + (olho.y - canto.y) * (canto.y - outro.y) > 0 && v !== outro;
  });
  return !lateral && !(i < 4 ? olho.z < c.z0 : olho.z > c.z1);
}

/** Contorno fino da caixa de onde saem os pontos: retângulo na planta, cubo na 3D. */
export function ContornoDaCaixa({ projetor, caixa }: { projetor: Projetor; caixa: CaixaDaSelecao }): ReactElement {
  const em = (z: number) => caixa.anel.map((q) => projetor.tela(q, z));
  const baixo = em(caixa.z0);
  const cima = projetor.em3d ? em(caixa.z1) : [];
  const d = [caminho(baixo, true), cima.length ? caminho(cima, true) : '', ...cima.map((t, i) => caminho([baixo[i] ?? null, t], false))].join('');
  return <path className="sel-caixa" d={d} />;
}
