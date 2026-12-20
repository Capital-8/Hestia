import { planejarEncaixeDoTuboNaPorta, resolverComponente, type PortaConector } from '@hestia/engine';
import { isComponent, type Id } from '@hestia/model';
import { ehFamiliaDeTrechoDeTubo } from './tuboApoio.ts';
import type { ToolEnv } from './types.ts';

/*
 * Encaixe de bitola na porta (decisão do dono na 0.2.9): sempre que um tubo chega a uma porta de ligação de QUALQUER família
 * (aparelho sanitário, ralo, engate, caixa, válvula, tê, joelho, equipamento, caixa de eletroduto, marcador de prumada) com DN
 * diferente, o tubo mantém o DN e entram as reduções/ampliações junto da porta. Aqui é a ponte entre as ferramentas de ligação e o
 * planejador puro do motor (`planejarEncaixeDoTuboNaPorta`); tudo roda na transação aberta pelo chamador.
 */

export interface ResultadoEncaixeDn {
  /** `true` = a porta foi tratada: ou o encaixe foi gravado, ou a recusa (com motivo) foi avisada — não ligue direto. */
  tratado: boolean;
  aviso?: string;
}

/**
 * tenta encaixar o tubo `tuboId` (ponta `tuboLigacaoId`) na porta `alvo`. Devolve `{ tratado: false }` quando o DN coincide (a
 * ligação direta de sempre vale) ou quando o dono é um tubo (o motor de ângulo/corrida trata esse caso). Quando o DN difere e há
 * redução, grava os comandos; sem peça possível, devolve `tratado: true` com o motivo para a ferramenta avisar sem ligar.
 */
export function encaixarDnNaPorta(env: Pick<ToolEnv, 'project' | 'exec'>, tuboId: Id, tuboLigacaoId: string, alvo: PortaConector): ResultadoEncaixeDn {
  const p = env.project();
  const dono = p.elements[alvo.componenteId];
  if (!isComponent(dono)) return { tratado: false };
  const fam = p.componentFamilies?.[dono.familyId];
  if (!fam || ehFamiliaDeTrechoDeTubo(fam)) return { tratado: false };
  // Porta retangular (eletrocalha/leito/duto) casa pela seção, não por DN nominal: liga direto quando a seção confere.
  const porta = resolverComponente(p, dono).ligacoes?.find((l) => l.id === alvo.ligacaoId);
  if (porta !== undefined && porta.secao !== 'redonda') return { tratado: false };
  const plano = planejarEncaixeDoTuboNaPorta(p, alvo, tuboId, tuboLigacaoId);
  if (!plano.ok) return { tratado: true, ...(plano.motivo ? { aviso: plano.motivo } : {}) };
  if (plano.reducoes === 0) return { tratado: false };
  for (const c of plano.comandos) env.exec(c);
  return { tratado: true };
}
