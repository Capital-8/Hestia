import {
  avisosDeOcupacao, comandosDoPlano, diametroDoCabo, dimensionarProjeto, eixoDoTrecho, fiacaoDoProjeto, interruptoresDoComando, planejarLigacaoDeTodos,
  planejarPontoNaParede, resolverComponente,
} from '../../engine/src/index.ts';
import { gravarLigacoes } from './ligarQuadro.ts';
import { isComponent, type Id, type Project, type ProjectStore } from '../../model/src/index.ts';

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

/**
 * O flexível é um só tubo de caixa a caixa: as peças unidas entre si ficam com o maior DN entre elas. Devolve quantas mudaram.
 */
export function uniformizarBitolas(store: ProjectStore): number {
  const tubo = (id: Id): boolean => {
    const e = store.project.elements[id];
    return isComponent(e) && /^fam_eletroduto_corrugado/.test(e.familyId);
  };
  const vistos = new Set<Id>();
  let mudaram = 0;
  for (const id of Object.keys(store.project.elements)) {
    if (vistos.has(id) || !tubo(id)) continue;
    const cadeia = [id];
    vistos.add(id);
    for (let i = 0; i < cadeia.length; i++) {
      const c = store.project.elements[cadeia[i]!];
      if (!isComponent(c)) continue;
      for (const l of Object.values(c.ligacoes ?? {})) {
        if (vistos.has(l.componenteId) || !tubo(l.componenteId)) continue;
        vistos.add(l.componenteId);
        cadeia.push(l.componenteId);
      }
    }
    const pecas = cadeia.map((k) => store.project.elements[k]).filter(isComponent);
    const dn = Math.max(...pecas.map((c) => Number(c.values?.DN ?? 0)));
    for (const c of pecas) {
      if (Number(c.values?.DN) === dn) continue;
      store.exec({ type: 'updateComponent', id: c.id, patch: { values: { ...c.values, DN: dn } } });
      mudaram++;
    }
  }
  return mudaram;
}

/** Peças de eletroduto por onde não passa fio nenhum: desenhadas, leriam como trecho sem indicação. */
export function eletrodutosVazios(p: Project): Id[] {
  const { trechos } = fiacaoDoProjeto(p);
  return Object.values(p.elements)
    .filter((e) => isComponent(e) && /^fam_eletr(ica|oduto)_(tubo|curva|luva|rigido|corrugado)/.test(e.familyId) && !trechos[e.id]?.condutores.length)
    .map((e) => e.id);
}

/** Apaga o traçado que sobrou sem fio e devolve quantas peças saíram. */
export function removerEletrodutosVazios(store: ProjectStore): number {
  const ids = eletrodutosVazios(store.project);
  if (ids.length > 0) store.exec({ type: 'deleteElements', ids });
  return ids.length;
}

/** Deslocamentos (m) ao longo da parede tentados para o ponto cujo traçado foi recusado. */
const DESLOCAMENTOS_M = [0.4, -0.4, 0.8] as const;

/**
 * Ponto de parede que ficou sem eletroduto (a ferramenta recusou a rota por falta de altura para as duas curvas): é posto de novo
 * um pouco ao lado, no mesmo circuito, e a ferramenta traça só o que falta. Devolve quantos foram reposicionados.
 */
export function religarSoltos(store: ProjectStore, levelId: Id, grupos: ReadonlyMap<Id, string> = new Map()): number {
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
      store.exec({ type: 'removePontoCircuito', componenteId });
      store.exec({ type: 'deleteElements', ids: [componenteId] });
      for (const comando of comandosDoPlano(plano)) store.exec(comando);
      store.exec({ type: 'assignPontoCircuito', circuitoId, ponto: { componenteId: plano.dispositivoId, potenciaVA: ponto.potenciaVA } });
      movidos++;
    }
    gravarLigacoes(store, levelId, planejarLigacaoDeTodos(store.project, { grupoDoCircuito: (id) => grupos.get(id) ?? '' }));
  }
  return movidos;
}

/**
 * Área de cobre com capa (mm²) por grupo. Fica abaixo dos 385 mm² que o DN 32 admite porque a seção de alguns circuitos cresce
 * depois que o traçado dá o comprimento real; a conferência no fim confirma o resultado.
 */
const AREA_DO_GRUPO_MM2 = 220;

/**
 * Divide os circuitos de cada quadro em grupos que cabem num eletroduto, contando o pior trecho de cada um: todos os fios do
 * circuito juntos (fase, neutro, terra e um retorno por comando). Primeiro os maiores, cada um no primeiro grupo com lugar.
 */
export function agruparCircuitos(p: Project): Map<Id, string> {
  const dim = dimensionarProjeto(p);
  const comandos = Object.values(p.comandosEletricos ?? {});
  const itens = Object.values(p.circuitosEletricos ?? {}).map((c) => {
    const pontos = new Set(c.pontos.map((x) => x.componenteId));
    const retornos = comandos.filter((k) => k.luminariaIds.some((l) => pontos.has(l))).reduce((s, k) => s + Math.max(1, 2 * (interruptoresDoComando(k).length - 1)), 0);
    const secao = dim[c.id]?.final.secaoSugeridaMm2 ?? dim[c.id]?.final.secaoMinimaMm2 ?? 2.5;
    const fios = (c.tensao >= 200 ? 4 : 3) + retornos;
    return { id: c.id, quadro: c.quadroId ?? '', area: fios * Math.PI * (diametroDoCabo(secao) / 2) ** 2 };
  }).sort((a, b) => b.area - a.area || a.id.localeCompare(b.id));
  const grupos: { quadro: string; area: number }[] = [];
  const out = new Map<Id, string>();
  for (const item of itens) {
    let i = grupos.findIndex((g) => g.quadro === item.quadro && g.area + item.area <= AREA_DO_GRUPO_MM2);
    if (i < 0) i = grupos.push({ quadro: item.quadro, area: 0 }) - 1;
    grupos[i]!.area += item.area;
    out.set(item.id, `g${i + 1}`);
  }
  return out;
}

/** Distância mínima em planta entre dois símbolos de parede. */
const MIN_ENTRE_SIMBOLOS_M = 0.35;

/**
 * O que não pode sair em folha: trecho acima da ocupação (com os circuitos dele), eletroduto com diâmetro que a biblioteca não
 * tem (não desenharia, e o DN escrito não seria o do modelo) e ponto sem caminho.
 */
export function conferirVitrine(p: Project): string[] {
  const fiacao = fiacaoDoProjeto(p);
  const nome = (id: Id): string => p.circuitosEletricos?.[id]?.nome ?? id;
  const out = avisosDeOcupacao(p).map((a) => `trecho ${a.elementId}: ${[...new Set(fiacao.trechos[a.elementId]!.condutores.map((c) => nome(c.circuitoId)))].join(' ')}, ocupação ${a.valor}%`);
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || !/^fam_eletr(ica|oduto)_(tubo|curva|corrugado)/.test(e.familyId)) continue;
    const dn = e.values?.DN;
    if (eixoDoTrecho(p, e) === null && !resolverComponente(p, e).corpos?.length) out.push(`peça ${e.id}: DN ${String(dn)} fora da biblioteca`);
  }
  // Símbolo de parede sobre símbolo de parede (interruptor, tomada, TV, arandela) não se lê.
  const deParede = Object.values(p.elements).filter(isComponent).filter((c) => /^fam_(interruptor|tomada|ponto_tv|luz_arandela)/.test(c.familyId));
  for (const [i, a] of deParede.entries()) {
    for (const b of deParede.slice(i + 1)) {
      if (a.levelId === b.levelId && Math.hypot(a.x - b.x, a.y - b.y) < MIN_ENTRE_SIMBOLOS_M) out.push(`símbolos sobrepostos: ${a.familyId} ${a.id} e ${b.familyId} ${b.id}`);
    }
  }
  const vazios = eletrodutosVazios(p);
  if (vazios.length > 0) out.push(`${vazios.length} peças de eletroduto sem fio`);
  // Um comando só pode ter luminárias de um circuito.
  const circuitoDe = new Map(Object.values(p.circuitosEletricos ?? {}).flatMap((c) => c.pontos.map((x): [Id, Id] => [x.componenteId, c.id])));
  for (const k of Object.values(p.comandosEletricos ?? {})) {
    const dele = [...new Set(k.luminariaIds.map((l) => circuitoDe.get(l) ?? ''))];
    if (dele.length > 1) out.push(`comando ${k.id}: luminárias em ${dele.map(nome).join(' e ')}`);
  }
  for (const s of fiacao.semCaminho) out.push(`${nome(s.circuitoId)}: ${s.componenteId} sem caminho`);
  return out;
}
