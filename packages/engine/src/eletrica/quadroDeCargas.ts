import { consultarCircuitos, isComponent, listarQuadros, ROTULO_TIPO_CIRCUITO, type CircuitoConsultado, type Component, type Id, type Project } from '@hestia/model';
import { comprimentoDoCircuito } from './comprimentoCircuito.ts';
import { classeEletrica } from './quantitativosEletricos.ts';

/*
 * QUADRO DE CARGAS (ficha F9): LISTAGEM por quadro de distribuição, uma linha por circuito, com o que o usuário informou
 * (tipo, tensão, pontos por classe, potência em VA = potência × fator, comprimento pelo traçado e cor). Função PURA, sem norma:
 * o programa NÃO dimensiona. Não há corrente, seção, disjuntor, queda de tensão nem demanda aqui, de propósito.
 * Circuito cujo quadro não existe (ou sem quadro) cai no quadro virtual `null` ("Sem quadro").
 */

export interface ContagemDePontosDoQuadro {
  tomadas: number;
  interruptores: number;
  luminarias: number;
  outros: number;
}

export interface LinhaQuadroDeCargas {
  circuitoId: Id;
  /** Nome do circuito (ex.: "C1"). */
  nome: string;
  /** Rótulo do tipo do circuito, em português. */
  tipo: string;
  /** Notas que o usuário deu ao circuito ('' quando não há). */
  notas: string;
  /** Tensão do circuito (V). */
  tensao: number;
  pontos: ContagemDePontosDoQuadro;
  /** Potência instalada (VA): soma de potência × fator dos pontos existentes. */
  potenciaVA: number;
  /** Comprimento (m) até o ponto mais distante ALCANÇADO pelo traçado; `null` = sem caminho até o quadro. */
  comprimentoM: number | null;
  /** Pontos que o traçado não alcança. */
  semCaminho: number;
  /** Cor de destaque (#rrggbb). */
  cor: string;
  /** Alertas de listagem: circuito vazio, ponto órfão, ponto com 0 VA. */
  alertas: string[];
}

export interface QuadroDeCargas {
  /** Id do quadro; `null` é o quadro virtual "Sem quadro". */
  quadroId: Id | null;
  nome: string;
  /** Posições de disjuntor do quadro (parâmetro `posicoes`), ou `null` se não houver. */
  posicoes: number | null;
  linhas: LinhaQuadroDeCargas[];
  /** Total (VA) dos circuitos do quadro. */
  totalVA: number;
  /** Nº de circuitos do quadro. */
  circuitos: number;
  /** Posições livres (posições − circuitos); negativo = mais circuitos que posições. `null` sem posições. */
  posicoesLivres: number | null;
}

/** Opção do seletor de quadros: os quadros do projeto e, se houver circuito sem quadro, "Sem quadro" (`quadroId: null`). */
export interface OpcaoQuadroDeCargas {
  quadroId: Id | null;
  nome: string;
}

export const NOME_SEM_QUADRO = 'Sem quadro';
const NOME_QUADRO_INEXISTENTE = 'Quadro inexistente';

const ordem = (a: CircuitoConsultado, b: CircuitoConsultado): number => a.nome.localeCompare(b.nome) || (a.id < b.id ? -1 : 1);

/** Quadro do circuito se ele existe no projeto; senão `null` (Sem quadro). */
function quadroEfetivo(circuito: CircuitoConsultado, ids: ReadonlySet<Id>): Id | null {
  return circuito.quadroId !== undefined && ids.has(circuito.quadroId) ? circuito.quadroId : null;
}

/** Quadros do projeto na ordem de criação, mais "Sem quadro" quando algum circuito não tem quadro válido. */
export function listarOpcoesQuadroDeCargas(p: Project): OpcaoQuadroDeCargas[] {
  const quadros = listarQuadros(p);
  const ids = new Set(quadros.map((q) => q.id));
  const opcoes: OpcaoQuadroDeCargas[] = quadros.map((q) => ({ quadroId: q.id, nome: q.nome }));
  if (consultarCircuitos(p).circuitos.some((c) => quadroEfetivo(c, ids) === null)) opcoes.push({ quadroId: null, nome: NOME_SEM_QUADRO });
  return opcoes;
}

/**
 * Classe do ponto para a contagem. `classeEletrica` olha a categoria da família (luminária, dispositivo); famílias de outra categoria
 * (ex.: `fam_luminaria_teto`, categoria 'equipamento') não são reconhecidas, então vale o nome da família.
 */
function classeDoPonto(p: Project, e: Component): string | null {
  const k = classeEletrica(p, e);
  if (k === 'tomada' || k === 'interruptor' || k === 'luminaria') return k;
  if (/tomada/.test(e.familyId)) return 'tomada';
  if (/interruptor/.test(e.familyId)) return 'interruptor';
  if (/lumin/.test(e.familyId)) return 'luminaria';
  return k;
}

/** Uma linha por circuito: contagem de pontos pela classe do componente, potência, comprimento pelo traçado e alertas. Nunca lança. */
function linhaDoCircuito(p: Project, c: CircuitoConsultado): LinhaQuadroDeCargas {
  const pontos: ContagemDePontosDoQuadro = { tomadas: 0, interruptores: 0, luminarias: 0, outros: 0 };
  for (const pt of c.pontos) {
    const e = p.elements[pt.componenteId];
    if (!isComponent(e)) continue;
    const classe = classeDoPonto(p, e);
    if (classe === 'tomada') pontos.tomadas++;
    else if (classe === 'interruptor') pontos.interruptores++;
    else if (classe === 'luminaria') pontos.luminarias++;
    else pontos.outros++;
  }
  const alertas: string[] = [];
  if (c.pontos.length === 0) alertas.push('circuito vazio');
  if (c.removidos > 0) alertas.push(`${c.removidos} ponto(s) órfão(s)`);
  const zero = c.pontos.filter((pt) => pt.va === 0).length;
  if (zero > 0) alertas.push(`${zero} ponto(s) com 0 VA`);
  const trajeto = comprimentoDoCircuito(p, c);
  return {
    circuitoId: c.id,
    nome: c.nome,
    tipo: ROTULO_TIPO_CIRCUITO[c.tipo],
    notas: c.notas ?? '',
    tensao: c.tensao,
    pontos,
    potenciaVA: c.totalVA,
    comprimentoM: trajeto.comprimentoM,
    semCaminho: trajeto.semCaminho.length,
    cor: c.cor,
    alertas,
  };
}

/**
 * Quadro de cargas de um quadro (`quadroId`) ou do quadro virtual "Sem quadro" (`null`). Circuito com `quadroId` que não existe
 * no projeto conta como "Sem quadro". Só LISTA o que foi informado: nenhum cálculo elétrico. Não altera o projeto.
 */
export function montarQuadroDeCargas(p: Project, quadroId: Id | null): QuadroDeCargas {
  const quadros = listarQuadros(p);
  const ids = new Set(quadros.map((q) => q.id));
  const consulta = consultarCircuitos(p);
  const alvo = quadroId === null ? undefined : quadros.find((q) => q.id === quadroId);
  if (quadroId !== null && alvo === undefined) {
    return { quadroId, nome: NOME_QUADRO_INEXISTENTE, posicoes: null, linhas: [], totalVA: 0, circuitos: 0, posicoesLivres: null };
  }
  const doQuadro = consulta.circuitos.filter((c) => quadroEfetivo(c, ids) === quadroId).sort(ordem);
  const posicoes = quadroId === null ? undefined : consulta.quadros.find((q) => q.id === quadroId)?.posicoes;
  const linhas = doQuadro.map((c) => linhaDoCircuito(p, c));
  return {
    quadroId,
    nome: alvo?.nome ?? NOME_SEM_QUADRO,
    posicoes: posicoes ?? null,
    linhas,
    totalVA: linhas.reduce((s, l) => s + l.potenciaVA, 0),
    circuitos: linhas.length,
    posicoesLivres: posicoes === undefined ? null : posicoes - linhas.length,
  };
}
