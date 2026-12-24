import { avisosDeOcupacao, comandosDoPlano, fiacaoDoProjeto, planejarLigacaoDeTodos, planejarPontoNaParede } from '../../engine/src/index.ts';
import { gravarLigacoes } from './ligarQuadro.ts';
import { isComponent, type Id, type ProjectStore } from '../../model/src/index.ts';

/* Acertos depois do traçado da vitrine: ponto que a ferramenta não alcançou e diâmetro dos eletrodutos. */

/*
 * Diâmetro dos eletrodutos da vitrine pela ocupação que o próprio programa calcula: o trecho acima do limite sobe de DN até
 * caber. O que não couber nem no maior DN é devolvido para ser dividido à mão.
 */

// A biblioteca de eletroduto rígido vai até DN 32.
const DIAMETROS_MM = [25, 32] as const;

export interface ResultadoBitolas {
  porDn: Record<number, number>;
  aindaAcima: { trechoId: string; condutores: number; pct: number }[];
}

export function ajustarBitolas(store: ProjectStore): ResultadoBitolas {
  const escolhido = new Map<string, number>();
  for (const dn of DIAMETROS_MM) {
    for (const aviso of avisosDeOcupacao(store.project)) {
      const peca = store.project.elements[aviso.elementId];
      if (!isComponent(peca)) continue;
      store.exec({ type: 'updateComponent', id: peca.id, patch: { values: { ...peca.values, DN: dn } } });
      escolhido.set(peca.id, dn);
    }
  }
  const porDn: Record<number, number> = {};
  for (const dn of escolhido.values()) porDn[dn] = (porDn[dn] ?? 0) + 1;
  const trechos = fiacaoDoProjeto(store.project).trechos;
  const aindaAcima = avisosDeOcupacao(store.project).map((a) => ({ trechoId: a.elementId, condutores: trechos[a.elementId]!.condutores.length, pct: a.valor }));
  return { porDn, aindaAcima };
}

/** Deslocamentos (m) ao longo da parede tentados para o ponto cujo traçado foi recusado. */
const DESLOCAMENTOS_M = [0.4, -0.4, 0.8] as const;

/**
 * Ponto de parede que ficou sem eletroduto (a ferramenta recusou a rota por falta de altura para as duas curvas): é posto de novo
 * um pouco ao lado, no mesmo circuito, e a ferramenta traça só o que falta. Devolve quantos foram reposicionados.
 */
export function religarSoltos(store: ProjectStore, levelId: Id): number {
  let movidos = 0;
  for (const deslocamento of DESLOCAMENTOS_M) {
    const soltos = fiacaoDoProjeto(store.project).semCaminho;
    if (soltos.length === 0) break;
    for (const { circuitoId, componenteId } of soltos) {
      const c = store.project.elements[componenteId];
      if (!isComponent(c) || c.hospedeiro?.tipo !== 'parede') continue;
      const ponto = store.project.circuitosEletricos?.[circuitoId]?.pontos.find((x) => x.componenteId === componenteId);
      if (!ponto) continue;
      const plano = planejarPontoNaParede(store.project, {
        paredeId: c.hospedeiro.id, posicaoAoLongo: c.hospedeiro.aoLongo + deslocamento, nivelId: c.levelId, lado: c.hospedeiro.lado!, familiaId: c.familyId, agrupar: false,
      });
      if (!plano.ok || plano.dispositivoId === undefined) continue;
      store.exec({ type: 'removePontoCircuito', circuitoId, componenteId });
      store.exec({ type: 'deleteElements', ids: [componenteId] });
      for (const comando of comandosDoPlano(plano)) store.exec(comando);
      store.exec({ type: 'assignPontoCircuito', circuitoId, ponto: { componenteId: plano.dispositivoId, potenciaVA: ponto.potenciaVA } });
      movidos++;
    }
    gravarLigacoes(store, levelId, planejarLigacaoDeTodos(store.project));
  }
  return movidos;
}
