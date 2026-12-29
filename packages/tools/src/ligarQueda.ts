import type { Project } from '@hestia/model';
import { declividadeDaLigacao, type AlternativaLigacao } from './ligarRota.ts';
import { dnDaPortaNoMundo, type LigacaoAberta } from './tuboApoio.ts';
import { familiaDeTuboParaDominio } from './tuboOrigem.ts';

/*
 * Esgoto e pluvial escoam por gravidade: o caminho de uma ligação não pode subir no sentido do fluxo. O sentido e a declividade são
 * os da ferramenta Ligar (`declividadeDaLigacao`); água, gás e eletroduto não têm essa regra.
 */

const POR_GRAVIDADE = new Set(['esgoto', 'pluvial']);
/** Folga (m) para arredondamento de cota. */
const FOLGA_M = 0.005;

/** O trecho previsto sobe em algum ponto, no sentido em que o líquido corre. */
export function sobeContraOFluxo(p: Project, origem: LigacaoAberta, alvo: LigacaoAberta, alternativa: AlternativaLigacao): boolean {
  const { dominio, fluxo } = origem.lig;
  if (!POR_GRAVIDADE.has(dominio) || alternativa.bloqueado !== undefined) return false;
  const familia = familiaDeTuboParaDominio(p, dominio);
  const declividade = familia ? declividadeDaLigacao(p, familia, dnDaPortaNoMundo(origem.lig), dominio, fluxo, alvo.lig.fluxo) : 0;
  if (declividade === 0) return false;
  // Declividade negativa: desce no sentido do traçado (o líquido vai da origem ao destino).
  const [de, ate] = declividade < 0 ? [origem, alvo] : [alvo, origem];
  const zDe = de.lig.posicaoMundo[2];
  const zAte = ate.lig.posicaoMundo[2];
  const maisBaixo = Math.min(...alternativa.fantasmas.flatMap((f) => [f.a[2], f.b[2]]));
  return zAte > zDe + FOLGA_M || maisBaixo < zAte - FOLGA_M;
}

/** As alternativas com queda vêm antes das que sobem; a ordem dentro de cada grupo não muda. */
export function comQuedaPrimeiro(p: Project, origem: LigacaoAberta, alvo: LigacaoAberta, alternativas: AlternativaLigacao[]): AlternativaLigacao[] {
  const marcadas = alternativas.map((a) => ({ a, sobe: sobeContraOFluxo(p, origem, alvo, a) }));
  return [...marcadas.filter((m) => !m.sobe), ...marcadas.filter((m) => m.sobe)].map((m) => m.a);
}
