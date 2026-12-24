import { notaDe, type Id, type Project } from '@hestia/model';
import { cargasDosTubosHidraulicos, type CargaDoTubo } from './dimensionamentoHidraulicoRede.ts';
import {
  DOMINIOS_HIDRAULICOS,
  LIMITES_UD_ESGOTO,
  limiteUdDe,
  notaHidraulicaDe,
  type DominioHidraulico,
} from './dimensionamentoHidraulicoTipos.ts';

/*
 * Dimensionamento hidráulico simplificado (frente c-dimens), só como SUGESTÃO editável e com aviso de conferência do
 * responsável técnico: o esgoto escolhe o DN pela soma de unidades de descarga acumuladas e a declividade pela tabela do
 * projeto; a água escolhe o DN pela vazão (coeficiente × raiz do peso) e pela velocidade máxima. Não calcula perda de carga,
 * pressão, bomba nem reservatório, e não substitui a conferência de quem assina o projeto.
 */

export type StatusLinhaHidraulica = 'ok' | 'dn_menor' | 'velocidade' | 'sem_dn';

export interface LinhaDimensionamentoHidraulico {
  tuboId: Id;
  /** Número legível do trecho (1..N), o mesmo em todas as tabelas. */
  numero: number;
  /** Nome curto da família do tubo, para a tabela. */
  familia: string;
  dominio: DominioHidraulico;
  comprimentoM: number;
  /** Esgoto: UD acumulada. Água: peso acumulado. */
  acumulado: number;
  vazaoLps: number;
  velocidadeMs: number;
  dnAtual: number | null;
  dnCalculado: number | null;
  declividadeAtual: number | null;
  /** Declividade sugerida (%); só no esgoto. */
  declividadeSugerida: number | null;
  status: StatusLinhaHidraulica;
  /** O DN atual é menor que o calculado (é o que o botão "Aplicar bitola" troca). */
  subdimensionado: boolean;
}

export interface ResultadoDimensionamentoHidraulico {
  linhas: LinhaDimensionamentoHidraulico[];
  subdimensionados: number;
}

/** Bitola mínima do domínio (nota editável). */
function dnMinimoDe(p: Project, dominio: DominioHidraulico): number {
  return dominio === 'esgoto' ? notaHidraulicaDe(p, 'hidro.esgoto.dnMinimo') : notaHidraulicaDe(p, 'hidro.agua.dnMinimo');
}

/** Menor bitola da lista que atende ao limite de UD (e ao mínimo do domínio); sem nenhuma, a maior da lista. */
function dnPorUnidadeDeDescarga(p: Project, ud: number, bitolas: readonly number[], minimo: number): number | null {
  if (bitolas.length === 0) return null;
  const uteis = LIMITES_UD_ESGOTO.map((l) => ({ dn: l.dn, limite: limiteUdDe(p, l) })).sort((a, b) => a.dn - b.dn);
  const candidatas = bitolas.filter((dn) => dn >= minimo);
  const lista = candidatas.length > 0 ? candidatas : bitolas;
  for (const dn of lista) {
    const limite = uteis.filter((l) => l.dn <= dn).at(-1)?.limite ?? 0;
    if (ud <= limite + 1e-9) return dn;
  }
  return lista[lista.length - 1] ?? null;
}

/** Menor bitola da lista que atende à velocidade máxima (e ao mínimo do domínio); sem nenhuma, a maior da lista. */
function dnPorVazao(vazaoLps: number, velocidadeMax: number, bitolas: readonly number[], minimo: number): number | null {
  if (bitolas.length === 0) return null;
  const diametroM = vazaoLps > 0 && velocidadeMax > 0 ? Math.sqrt((4 * (vazaoLps / 1000)) / (Math.PI * velocidadeMax)) : 0;
  const necessario = Math.max(diametroM * 1000, minimo);
  return bitolas.find((dn) => dn + 1e-9 >= necessario) ?? bitolas[bitolas.length - 1] ?? null;
}

/** Velocidade (m/s) da vazão no DN nominal (mm); o DN é tratado como diâmetro interno nesta fase. */
function velocidadeNoDn(vazaoLps: number, dn: number | null): number {
  if (dn === null || !(dn > 0) || !(vazaoLps > 0)) return 0;
  const areaM2 = Math.PI * (dn / 2000) ** 2;
  return areaM2 > 0 ? vazaoLps / 1000 / areaM2 : 0;
}

/** Declividade sugerida (%) do esgoto: a nota do projeto para a faixa do DN calculado. */
function declividadeSugeridaDe(p: Project, dn: number | null): number {
  const chave = (dn ?? 100) <= 75 ? 'decl.esgoto.ateDn75' : 'decl.esgoto.dn100ouMais';
  const v = notaDe(p, chave);
  return Number.isFinite(v) ? v : (dn ?? 100) <= 75 ? 2 : 1;
}

/** Limite de UD do maior diâmetro da tabela que não passa do DN (0 quando o DN é menor que o primeiro da tabela). */
function limiteUdNoDn(p: Project, dn: number): number {
  const limite = LIMITES_UD_ESGOTO.filter((l) => l.dn <= dn).at(-1);
  return limite ? limiteUdDe(p, limite) : 0;
}

function linhaDe(p: Project, tuboId: Id, carga: CargaDoTubo): LinhaDimensionamentoHidraulico {
  const vazaoLps = carga.dominio === 'esgoto'
    ? carga.acumulado * notaHidraulicaDe(p, 'hidro.esgoto.vazaoPorUd')
    : notaHidraulicaDe(p, 'hidro.agua.coeficienteVazao') * Math.sqrt(Math.max(0, carga.acumulado));
  const velocidadeMs = velocidadeNoDn(vazaoLps, carga.dnAtual);
  const dnCalculado = carga.dominio === 'esgoto'
    ? dnPorUnidadeDeDescarga(p, carga.acumulado, carga.bitolas, dnMinimoDe(p, carga.dominio))
    : dnPorVazao(vazaoLps, notaHidraulicaDe(p, 'hidro.agua.velocidadeMax'), carga.bitolas, dnMinimoDe(p, carga.dominio));
  const dnAtual = carga.dnAtual;
  const limiteAtual = carga.dominio === 'esgoto' && dnAtual !== null ? limiteUdNoDn(p, dnAtual) : Number.POSITIVE_INFINITY;
  const excedeVelocidade = carga.dominio !== 'esgoto' && carga.dnAtual !== null
    && velocidadeMs > notaHidraulicaDe(p, 'hidro.agua.velocidadeMax') + 1e-9;
  const status: StatusLinhaHidraulica = dnAtual === null
    ? 'sem_dn'
    : excedeVelocidade
      ? 'velocidade'
      : carga.acumulado > limiteAtual + 1e-9 || (dnCalculado !== null && dnAtual < dnCalculado - 0.5)
        ? 'dn_menor'
        : 'ok';
  return {
    tuboId,
    numero: 0,
    familia: '',
    dominio: carga.dominio,
    comprimentoM: carga.comprimentoM,
    acumulado: carga.acumulado,
    vazaoLps,
    velocidadeMs,
    dnAtual,
    dnCalculado,
    declividadeAtual: carga.declividade,
    declividadeSugerida: carga.dominio === 'esgoto' ? declividadeSugeridaDe(p, dnCalculado ?? dnAtual) : null,
    status,
    subdimensionado: status === 'dn_menor' || status === 'velocidade',
  };
}

/** Ordem fixa das linhas: esgoto, água fria, água quente; dentro do domínio, pelo id do tubo. */
function ordemDasLinhas(a: LinhaDimensionamentoHidraulico, b: LinhaDimensionamentoHidraulico): number {
  const da = DOMINIOS_HIDRAULICOS.indexOf(a.dominio);
  const db = DOMINIOS_HIDRAULICOS.indexOf(b.dominio);
  return da - db || a.tuboId.localeCompare(b.tuboId);
}

/**
 * Resultado do dimensionamento hidráulico simplificado do projeto (por trecho). Nunca lança; projeto sem tubo hidráulico devolve
 * lista vazia. Os números são sugestões: o painel mostra o aviso de conferência do responsável técnico.
 */
export function dimensionamentoHidraulicoDoProjeto(p: Project): ResultadoDimensionamentoHidraulico {
  const cargas = cargasDosTubosHidraulicos(p);
  const linhas: LinhaDimensionamentoHidraulico[] = [];
  for (const [tuboId, carga] of cargas) {
    const linha = linhaDe(p, tuboId, carga);
    const e = p.elements[tuboId];
    linha.familia = e?.kind === 'component' ? (p.componentFamilies?.[e.familyId]?.nome ?? e.familyId) : tuboId;
    linhas.push(linha);
  }
  linhas.sort(ordemDasLinhas);
  linhas.forEach((l, i) => { l.numero = i + 1; });
  return { linhas, subdimensionados: linhas.filter((l) => l.subdimensionado).length };
}
