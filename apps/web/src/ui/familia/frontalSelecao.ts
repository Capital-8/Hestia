import type { VaoResolvido } from '@hestia/model';
import type { CamadaFamilia } from './camadas.ts';
import type { PontoMm } from './fachadaDesenho.ts';
import { pecasSobOPonto, vaoFolhaNoPonto, type ClasseFrontal, type PecaFrontal } from './frontalVista.ts';
import type { EspacoSob, PecaSob } from './selecaoClique.ts';

/*
 * Sonda do clique na vista frontal: o que há sob o ponto (peça e espaço), no formato que `decidirSelecao` (o mesmo do 3D)
 * espera. No 3D as distâncias são do raio até o que ele acerta; aqui são a profundidade (m) a partir da peça mais à
 * frente do móvel, o que basta para a regra do fundo ("o vazio de dentro seleciona o espaço").
 */

/** Que peças a camada deixa clicar: o que se vê em destaque é o que se seleciona. */
export function frontalClassesDaCamada(camada: CamadaFamilia): readonly ClasseFrontal[] {
  if (camada === 'fachada') return ['fachada'];
  if (camada === 'interior') return ['interior'];
  return ['caixa', 'interior'];
}

export interface EntradaSonda {
  pecasF: readonly PecaFrontal[];
  vaos: readonly VaoResolvido[];
  classes: readonly ClasseFrontal[];
  p: PontoMm;
  /** Tolerância (mm) para pegar peças finas. */
  tolMm: number;
}

export interface SondaFrontal {
  peca: PecaSob | null;
  espaco: EspacoSob | null;
}

export function sondaDoFrontal(e: EntradaSonda): SondaFrontal {
  const frenteMm = e.pecasF.reduce((m, p) => Math.min(m, p.yMm), Infinity);
  const frente = Number.isFinite(frenteMm) ? frenteMm : 0;
  const sob = pecasSobOPonto(e.pecasF, e.classes, e.p.xMm, e.p.zMm, e.tolMm)[0];
  const vao = vaoFolhaNoPonto(e.vaos, e.p.xMm, e.p.zMm);
  return {
    peca: sob === undefined ? null : { id: sob.id, papel: sob.papel, grupo: sob.grupo ?? undefined, distanciaM: (sob.yMm - frente) / 1000 },
    espaco: vao === null ? null : { vaoId: vao.id, distanciaM: vao.min[1] - frente / 1000 },
  };
}
