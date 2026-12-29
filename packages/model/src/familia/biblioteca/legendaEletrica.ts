import type { Component, Project } from '../../types.ts';
import { planOf } from '../../planView.ts';
import { varianteDeTipo } from '../../conjuntosSimbolos.ts';
import { classeDoComponenteEletroduto, ehEletrodutoEletrico } from '../../eletrodutoPlanta.ts';
import { SISTEMAS_PADRAO } from '../../sistemasPadrao.ts';

/*
 * Legenda dos símbolos elétricos (ficha M57): as famílias de ponto e de caixa da 0.2.9 ganham um rótulo curto para a legenda da
 * prancha e para o texto de quantitativo. A legenda do projeto traz só as linhas cujas famílias aparecem em algum componente,
 * na ordem fixa abaixo. Símbolo é texto curto de desenho; a descrição é uma linha em português, sem norma.
 *
 * Na legenda da vista, as tomadas são abertas por VARIANTE usada (baixa, média, alta) e trazem a altura de instalação em
 * milímetros; o desenho de cada linha é o do conjunto ativo naquela variante (resolvido no render). A tradução dos nomes dos
 * desenhos fica no dicionário do pacote de render, pela chave `familiaId` ou `familiaId#variante`.
 */

export type VarianteTomadaLegenda = 'baixa' | 'media' | 'alta';
export type VarianteTipoLegenda = 'duplo' | 'triplo' | 'intermediario';
export type VarianteLegendaEletrica = VarianteTomadaLegenda | VarianteTipoLegenda | 'sobrepor' | 'geral' | 'geral-sobrepor';

export interface ItemLegendaEletrica {
  familiaId: string;
  rotulo: string;
  simbolo: string;
  descricao: string;
  /** Chave estável do desenho (`familiaId` ou `familiaId#variante`), usada para traduzir o nome na prancha. */
  chave?: string;
  /** Variante usada da tomada ou do tipo do interruptor; ausente = desenho base. */
  variante?: VarianteLegendaEletrica;
  /** Altura de instalação (mm) da variante: a primeira encontrada em `alturasMm`. */
  alturaMm?: number;
  /** Alturas de instalação distintas (mm) usadas na mesma variante, ordenadas. */
  alturasMm?: number[];
  /** Linha de eletroduto: contínua (teto ou parede) ou tracejada (piso); ausente nas linhas de símbolo. */
  linha?: 'continua' | 'tracejada';
  /** Cor do sistema hidrossanitário / de ar (linha da legenda na cor do sistema); ausente nas linhas elétricas. */
  cor?: string;
  /** Diâmetro nominal (mm) da linha de eletroduto; ausente nas demais linhas. */
  dnMm?: number;
  /** Traço próprio da linha (mm de papel): igual ao da rede da planta; ausente = contínuo. */
  dashMm?: [number, number];
  /** Diâmetro nominal (mm) posto depois do nome traduzido da peça hidráulica. */
  sufixoDnMm?: number;
}

/** Linha da legenda com a descrição montada a partir do rótulo. */
function item(familiaId: string, rotulo: string, simbolo: string, chave = familiaId): ItemLegendaEletrica {
  return { familiaId, rotulo, simbolo, descricao: `${rotulo} de instalação elétrica embutida`, chave };
}

/** Linhas da legenda elétrica, na ordem de desenho (pontos, quadro e caixas). */
export const LEGENDA_ELETRICA: readonly ItemLegendaEletrica[] = [
  item('fam_tomada_2p_t', 'Tomada', 'TOM'),
  item('fam_tomada_dupla', 'Tomada dupla', 'TOM2'),
  item('fam_tomada_especifica', 'Tomada de uso específico', 'TUE'),
  item('fam_interruptor_simples', 'Interruptor simples', 'S'),
  item('fam_interruptor_paralelo', 'Interruptor paralelo', 'S3'),
  item('fam_ponto_tv', 'Ponto de TV', 'TV'),
  item('fam_ponto_dados', 'Ponto de dados', 'D'),
  item('fam_ponto_telefone', 'Ponto de telefone', 'T'),
  item('fam_sensor_presenca', 'Sensor de presença', 'SP'),
  item('fam_quadro_distribuicao_eletrico', 'Quadro de distribuição', 'QD'),
  item('fam_caixa_4x2', 'Caixa 4×2', '4x2'),
  item('fam_caixa_4x4', 'Caixa 4×4', '4x4'),
  item('fam_caixa_octogonal', 'Caixa octogonal', 'OCT'),
  item('fam_caixa_passagem', 'Caixa de passagem', 'CP'),
];

/** Legenda do projeto: só as linhas cuja família aparece em algum componente, na ordem de `LEGENDA_ELETRICA` e com as demais elétricas. */
export function legendaDoProjeto(p: Project): ItemLegendaEletrica[] {
  return legendaDaVista(p);
}

const SUFIXO_VARIANTE: Readonly<Record<VarianteLegendaEletrica, string>> = {
  baixa: 'baixa',
  media: 'média',
  alta: 'alta',
  duplo: '2 teclas',
  triplo: '3 teclas',
  intermediario: 'intermediário',
  sobrepor: 'de sobrepor',
  geral: 'geral',
  'geral-sobrepor': 'geral de sobrepor',
};

/** Rótulos completos das variantes de tipo (os nomes traduzidos vêm do dicionário do render pela chave). */
const ROTULO_VARIANTE: Readonly<Record<string, Readonly<Partial<Record<VarianteTipoLegenda, string>>>>> = {
  fam_interruptor_simples: { duplo: 'Interruptor 2 teclas', triplo: 'Interruptor 3 teclas' },
  fam_interruptor_paralelo: { intermediario: 'Interruptor intermediário' },
};

const ORDEM_VARIANTES: readonly VarianteLegendaEletrica[] = ['baixa', 'media', 'alta', 'duplo', 'triplo', 'intermediario', 'sobrepor', 'geral', 'geral-sobrepor'];

function rotuloDaVariante(base: ItemLegendaEletrica, variante: VarianteLegendaEletrica): string {
  if (variante === 'geral') return 'Quadro geral';
  if (variante === 'geral-sobrepor') return 'Quadro geral de sobrepor';
  return ROTULO_VARIANTE[base.familiaId]?.[variante as VarianteTipoLegenda] ?? `${base.rotulo} ${SUFIXO_VARIANTE[variante]}`;
}

/** Texto de altura em metros com duas casas e vírgula (português), para `legendaEletricaTexto`. */
function alturaTexto(mm: number): string {
  return `${(mm / 1000).toFixed(2).replace('.', ',')} m`; // units-ok: texto montado só para testes e usos sem tela; nenhum chamador na interface
}

/** Texto da legenda: uma linha "<símbolo> - <rótulo>" por item; vazio quando não há itens. */
export function legendaEletricaTexto(itens: ItemLegendaEletrica[]): string {
  return itens
    .map((i) => {
      const alturas = i.alturasMm ?? (i.alturaMm === undefined ? [] : [i.alturaMm]);
      const sufixo = i.variante !== undefined && alturas.length > 0 ? ` (${alturas.map(alturaTexto).join(' / ')})` : '';
      return `${i.simbolo} - ${i.rotulo}${sufixo}`;
    })
    .join('\n');
}

/**
 * Variante de desenho da tomada pela altura de instalação (mm): até 800 baixa; até 1650 média; acima alta. Mesmos limites
 * literais do motor (`varianteDaAltura`); as demais famílias não têm variante.
 */
export function varianteDeAlturaLegenda(familiaId: string, hInstMm: number | undefined): VarianteTomadaLegenda | undefined {
  if (!/^fam_tomada_(2p_t|dupla|especifica)$/.test(familiaId)) return undefined;
  if (typeof hInstMm !== 'number' || !Number.isFinite(hInstMm)) return undefined;
  if (hInstMm <= 800) return 'baixa';
  if (hInstMm <= 1650) return 'media';
  return 'alta';
}

/** Variante de legenda pelo TIPO da peça (interruptor de 2/3 teclas e intermediário). */
export function varianteDeTipoLegenda(familiaId: string, tipoId: string | null | undefined): VarianteTipoLegenda | undefined {
  const v = varianteDeTipo(familiaId, tipoId);
  return v === 'duplo' || v === 'triplo' || v === 'intermediario' ? v : undefined;
}

/** Altura de instalação efetiva (mm) do componente: instância → tipo → parâmetro padrão da família. */
function dnDaInstancia(p: Project, c: Component): number | null {
  const direto = c.values?.DN;
  if (typeof direto === 'number' && Number.isFinite(direto) && direto > 0) return Math.round(direto);
  const familia = p.componentFamilies?.[c.familyId];
  const tipoId = c.typeId ?? familia?.tipoPadrao;
  if (tipoId === undefined) return null;
  const doTipo = familia?.tipos.find((t) => t.id === tipoId)?.valores?.DN;
  if (typeof doTipo === 'number' && Number.isFinite(doTipo) && doTipo > 0) return Math.round(doTipo);
  const m = /^dn(\d+)$/i.exec(tipoId);
  return m ? Number(m[1]) : null;
}

const CACHE_DN_PREDOMINANTE = new WeakMap<object, { familias: unknown; dn: number | null }>();

/** Diâmetro de eletroduto com mais metros no projeto (empate: o menor): o "sem indicação" da planta e da legenda elétrica. */
export function dnPredominanteDoEletroduto(p: Project): number | null {
  const guardado = CACHE_DN_PREDOMINANTE.get(p.elements);
  if (guardado && guardado.familias === p.componentFamilies) return guardado.dn;
  const metros = new Map<number, number>();
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || classeDoComponenteEletroduto(e, p.componentFamilies?.[e.familyId]) === null) continue;
    const dn = dnDaInstancia(p, e);
    const L = e.values?.L;
    if (dn !== null && typeof L === 'number' && L > 0) metros.set(dn, (metros.get(dn) ?? 0) + L / 1000);
  }
  const dn = [...metros].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
  CACHE_DN_PREDOMINANTE.set(p.elements, { familias: p.componentFamilies, dn });
  return dn;
}

function alturaInstalacaoMm(p: Project, c: Component): number | undefined {
  if (!/^fam_tomada_(2p_t|dupla|especifica)$/.test(c.familyId)) return undefined;
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia) return undefined;
  const tipo = familia.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao));
  const bruto = c.values?.hInst ?? tipo?.valores?.hInst ?? familia.parametros.find((q) => q.id === 'hInst')?.padrao;
  return typeof bruto === 'number' && Number.isFinite(bruto) ? bruto : undefined;
}

/** O quadro de sobrepor tem desenho próprio (sem a linha de embutir) e linha própria na legenda. */
function varianteDeMontagemLegenda(p: Project, c: Component): 'sobrepor' | 'geral' | 'geral-sobrepor' | undefined {
  if (c.familyId !== 'fam_quadro_distribuicao_eletrico') return undefined;
  const padrao = p.componentFamilies?.[c.familyId]?.parametros.find((q) => q.id === 'montagem')?.padrao;
  const sobrepor = (c.values?.montagem ?? padrao) === 'sobrepor';
  if (p.quadrosEletricos?.[c.id]?.uso === 'geral') return sobrepor ? 'geral-sobrepor' : 'geral';
  return sobrepor ? 'sobrepor' : undefined;
}

const CATEGORIAS_DE_SIMBOLO: Readonly<Record<string, string>> = {
  luminaria: 'LUM',
  iluminacao: 'LUM',
  eletroduto: 'ELE',
  dispositivo_eletrico: 'DIS',
};

/**
 * Legenda automática de UMA vista (`levelId`): as linhas fixas cujas famílias têm componente no nível e, para as demais
 * famílias elétricas usadas (luminárias, eletrodutos e dispositivos fora da lista fixa), uma linha derivada do nome da
 * família. Sem `levelId`, vale o projeto inteiro (comportamento de `legendaDoProjeto`). `planId` fica reservado para a
 * planta de disciplina; a legenda lê os componentes do nível, que é o que a vista desenha.
 *
 * As tomadas saem uma linha por variante usada (baixa, média, alta), com a altura de instalação. O texto dos nomes é
 * traduzido no render pela `chave` do item; aqui o rótulo fica em português.
 */
const ITEM_ELETRODUTO_TETO_PAREDE: ItemLegendaEletrica = {
  familiaId: 'eletroduto_teto_parede',
  rotulo: 'Eletroduto no teto ou parede',
  simbolo: 'ELE',
  descricao: 'Eletroduto no teto ou parede de instalação elétrica',
  chave: 'eletroduto_teto_parede',
  linha: 'continua',
};

const ITEM_ELETRODUTO_PISO: ItemLegendaEletrica = {
  familiaId: 'eletroduto_piso',
  rotulo: 'Eletroduto no piso',
  simbolo: 'ELE',
  descricao: 'Eletroduto no piso de instalação elétrica',
  chave: 'eletroduto_piso',
  linha: 'tracejada',
};

const CACHE_LEGENDA_ELETRICA = new WeakMap<object, Map<string, { familias: unknown; itens: ItemLegendaEletrica[] }>>();
const estatisticasLegenda = { calculos: 0, acertos: 0 };

/** Contadores para os testes de fluidez: quantas vezes a legenda elétrica foi recalculada e quantas veio do cache. */
export function estatisticasLegendaEletrica(): { calculos: number; acertos: number } {
  return { ...estatisticasLegenda };
}

export function zerarEstatisticasLegendaEletrica(): void {
  estatisticasLegenda.calculos = 0;
  estatisticasLegenda.acertos = 0;
}

interface UsoDeFamilia {
  variantes: Map<string, Set<number>>;
}

function itemComVariante(base: ItemLegendaEletrica, variante: VarianteLegendaEletrica, alturas: number[]): ItemLegendaEletrica {
  const rotulo = rotuloDaVariante(base, variante);
  return {
    ...base,
    rotulo,
    ...(variante === 'geral' || variante === 'geral-sobrepor' ? { simbolo: 'QG' } : {}),
    descricao: `${rotulo} de instalação elétrica ${variante === 'sobrepor' ? 'aparente' : 'embutida'}`,
    chave: `${base.familiaId}#${variante}`,
    variante,
    ...(alturas.length > 0 ? { alturaMm: alturas[0]!, alturasMm: alturas } : {}),
  };
}

function itensDaFamilia(base: ItemLegendaEletrica, uso: UsoDeFamilia, prefixo?: string, numero?: number): ItemLegendaEletrica[] {
  const out: ItemLegendaEletrica[] = [];
  const temBase = uso.variantes.has('');
  if (temBase) {
    if (prefixo !== undefined && numero !== undefined) {
      out.push({ familiaId: base.familiaId, rotulo: base.rotulo, simbolo: `${prefixo}${numero}`, descricao: base.descricao, chave: base.familiaId });
    } else {
      out.push(base);
    }
  }
  for (const variante of ORDEM_VARIANTES) {
    const alturas = uso.variantes.get(variante);
    if (!alturas) continue;
    const ordenadas = [...alturas].sort((a, b) => a - b);
    if (prefixo !== undefined && numero !== undefined) {
      const rotulo = rotuloDaVariante(base, variante);
      const item: ItemLegendaEletrica = {
        familiaId: base.familiaId,
        rotulo,
        simbolo: `${prefixo}${numero}`,
        descricao: base.descricao,
        chave: `${base.familiaId}#${variante}`,
        variante,
        ...(ordenadas.length > 0 ? { alturaMm: ordenadas[0]!, alturasMm: ordenadas } : {}),
      };
      out.push(item);
    } else {
      out.push(itemComVariante(base, variante, ordenadas));
    }
  }
  return out;
}

/** Grupo de peça hidráulica para a legenda, pelo nome/categoria da família; null fora de tubo/conexão. */
function grupoHidroLegenda(familiaId: string, nome: string | undefined): string | null {
  const t = `${familiaId} ${nome ?? ''}`.toLowerCase();
  if (/reduc|bucha/.test(t)) return 'reducao';
  if (/juncao|junção/.test(t)) return 'juncao45';
  if (/joelho|curva/.test(t)) return /45/.test(t) ? 'curva45' : 'curva90';
  if (/\bte\b|tê/.test(t)) return 'te';
  if (/luva|uniao|união/.test(t)) return 'luva';
  if (/tampao|tampão|\bcap\b/.test(t)) return 'tampao';
  if (/tubo/.test(t)) return 'tubo';
  return null;
}

const DASH_HIDRO_LEGENDA: Readonly<Record<string, [number, number]>> = {
  agua_quente: [8, 4], gas: [4, 3], ventilacao: [2, 3], incendio: [10, 4], pluvial: [10, 4],
  ar_insuflamento: [8, 4], ar_retorno: [2, 3],
};

export function legendaDaVista(p: Project, levelId?: string, planId?: string): ItemLegendaEletrica[] {
  void planId;
  // O uso do quadro mora fora de `p.elements`, a chave do cache: entra aqui.
  const gerais = Object.values(p.quadrosEletricos ?? {}).filter((q) => q.uso === 'geral').map((q) => q.id).join(',');
  const chave = `${levelId ?? '*'}|${planId ?? ''}|${gerais}`;
  let porChave = CACHE_LEGENDA_ELETRICA.get(p.elements);
  if (!porChave) {
    porChave = new Map();
    CACHE_LEGENDA_ELETRICA.set(p.elements, porChave);
  }
  const guardada = porChave.get(chave);
  if (guardada && guardada.familias === p.componentFamilies) {
    estatisticasLegenda.acertos += 1;
    return guardada.itens;
  }
  estatisticasLegenda.calculos += 1;
  const usos = new Map<string, UsoDeFamilia>();
  const nomesDeFamilia = new Map<string, string>();
  let temEletrodutoTetoParede = false;
  let temEletrodutoPiso = false;
  let temEletricoNaVista = false;
  const dominiosUsados = new Set<string>();
  const diametersDeEletroduto = new Set<number>();
  const pecasHidraulicas = new Map<string, { dominio: string; grupo: string; dn: number | null }>();
  const temCircuitoEletrico = Object.keys(p.circuitosEletricos ?? {}).length > 0;
  // Planta de outra disciplina (hidráulica, incêndio, arquitetura…) não desenha condutores elétricos, mesmo que o
  // pavimento tenha componentes elétricos no modelo.
  const disciplinaDaPlanta = levelId !== undefined && planId !== undefined ? planOf(p, levelId, planId).discipline : undefined;
  const vistaPodeDesenharEletrico = disciplinaDaPlanta === undefined || disciplinaDaPlanta === 'eletrico';
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component') continue;
    if (levelId !== undefined && e.levelId !== levelId) continue;
    const familia = p.componentFamilies?.[e.familyId];
    if (familia?.nome) nomesDeFamilia.set(e.familyId, familia.nome);
    if (
      vistaPodeDesenharEletrico &&
      familia?.disciplina === 'eletrico' &&
      !/^fam_inc_/.test(familia.id)
    ) temEletricoNaVista = true;
    const dominio = familia?.ligacoes?.find((l) => l.dominio)?.dominio;
    if (dominio) dominiosUsados.add(dominio);
    if (familia && dominio && (familia.categoria === 'tubulacao' || familia.categoria === 'conexao_tubo')) {
      const grupo = grupoHidroLegenda(familia.id, familia.nome);
      if (grupo) {
        const dn = dnDaInstancia(p, e);
        const chavePeca = `${dominio}|${grupo}|${dn ?? ''}`;
        if (!pecasHidraulicas.has(chavePeca)) pecasHidraulicas.set(chavePeca, { dominio, grupo, dn });
      }
    }
    const classeEletroduto = vistaPodeDesenharEletrico ? classeDoComponenteEletroduto(e, familia) : null;
    if (classeEletroduto !== null) {
      const dn = dnDaInstancia(p, e);
      if (dn !== null) diametersDeEletroduto.add(dn);
    }
    if (classeEletroduto === 'piso') temEletrodutoPiso = true;
    else if (classeEletroduto === 'continuo') temEletrodutoTetoParede = true;
    else if (classeEletroduto === 'misto') {
      temEletrodutoPiso = true;
      temEletrodutoTetoParede = true;
    }
    let uso = usos.get(e.familyId);
    if (!uso) {
      uso = { variantes: new Map() };
      usos.set(e.familyId, uso);
    }
    const hInst = alturaInstalacaoMm(p, e);
    const tipoId = e.typeId ?? familia?.tipoPadrao;
    const variante = varianteDeAlturaLegenda(e.familyId, hInst) ?? varianteDeTipoLegenda(e.familyId, tipoId) ?? varianteDeMontagemLegenda(p, e);
    const chaveVariante = variante ?? '';
    let alturas = uso.variantes.get(chaveVariante);
    if (!alturas) {
      alturas = new Set();
      uso.variantes.set(chaveVariante, alturas);
    }
    if (variante !== undefined && hInst !== undefined) alturas.add(Math.round(hInst * 1000) / 1000);
  }
  const fixas: ItemLegendaEletrica[] = [];
  const fixasIds = new Set<string>();
  for (const base of LEGENDA_ELETRICA) {
    fixasIds.add(base.familiaId);
    const uso = usos.get(base.familiaId);
    if (!uso) continue;
    fixas.push(...itensDaFamilia(base, uso));
  }
  const eletrodutos: ItemLegendaEletrica[] = [];
  if (temEletrodutoTetoParede) eletrodutos.push(ITEM_ELETRODUTO_TETO_PAREDE);
  if (temEletrodutoPiso) eletrodutos.push(ITEM_ELETRODUTO_PISO);
  const diâmetros: ItemLegendaEletrica[] = [...diametersDeEletroduto].sort((a, b) => a - b).map((dn) => ({
    familiaId: `eletroduto_dn:${dn}`,
    rotulo: `Eletroduto DN ${dn}`,
    simbolo: 'ELE',
    descricao: `Eletroduto DN ${dn} de instalação elétrica embutida`,
    chave: 'eletroduto_dn',
    linha: 'continua',
    dnMm: dn,
  }));
  const condutores: ItemLegendaEletrica[] = temCircuitoEletrico && temEletricoNaVista
    ? [
      { familiaId: 'condutor_fase', rotulo: 'Fase', simbolo: 'F', descricao: 'Condutor de fase', chave: 'condutor_fase', linha: 'continua', cor: '#c62828' },
      { familiaId: 'condutor_neutro', rotulo: 'Neutro', simbolo: 'N', descricao: 'Condutor neutro', chave: 'condutor_neutro', linha: 'continua', cor: '#1565c0' },
      { familiaId: 'condutor_terra', rotulo: 'Terra', simbolo: 'T', descricao: 'Condutor de proteção (terra)', chave: 'condutor_terra', linha: 'continua', cor: '#2e7d32' },
      { familiaId: 'condutor_retorno', rotulo: 'Retorno', simbolo: 'R', descricao: 'Condutor de retorno', chave: 'condutor_retorno', linha: 'continua', cor: '#8a5a00' },
    ]
    : [];
  const extras: ItemLegendaEletrica[] = [];
  let n = 0;
  for (const familiaId of [...usos.keys()].sort()) {
    if (fixasIds.has(familiaId)) continue;
    const familia = p.componentFamilies?.[familiaId];
    if (ehEletrodutoEletrico(familia)) continue;
    const prefixo = familia ? CATEGORIAS_DE_SIMBOLO[familia.categoria] : undefined;
    if (!prefixo) continue;
    n += 1;
    const uso = usos.get(familiaId)!;
    const rotulo = nomesDeFamilia.get(familiaId)?.trim() || 'Símbolo elétrico';
    const base: ItemLegendaEletrica = {
      familiaId,
      rotulo,
      simbolo: `${prefixo}${n}`,
      descricao: `${rotulo} de instalação elétrica embutida`,
      chave: familiaId,
    };
    extras.push(...itensDaFamilia(base, uso, prefixo, n));
  }
  const hidrossanitarios: ItemLegendaEletrica[] = [];
  for (const sistema of SISTEMAS_PADRAO) {
    if (!dominiosUsados.has(sistema.dominio)) continue;
    if (sistema.dominio === 'eletroduto' || sistema.dominio === 'eletrocalha' || sistema.dominio === 'eletrica_forca') continue;
    const dash = DASH_HIDRO_LEGENDA[sistema.dominio];
    hidrossanitarios.push({
      familiaId: `sistema:${sistema.dominio}`,
      rotulo: sistema.nome,
      simbolo: sistema.sigla,
      descricao: `${sistema.nome}: linha na cor do sistema`,
      chave: `sistema:${sistema.dominio}`,
      cor: sistema.cor,
      ...(dash ? { dashMm: dash } : {}),
    });
  }
  const ordemGrupo = ['tubo', 'curva90', 'curva45', 'te', 'juncao45', 'luva', 'reducao', 'tampao'];
  const pecas = [...pecasHidraulicas.entries()]
    .sort((a, b) => ordemGrupo.indexOf(a[1].grupo) - ordemGrupo.indexOf(b[1].grupo)
      || a[1].dominio.localeCompare(b[1].dominio)
      || (a[1].dn ?? 0) - (b[1].dn ?? 0));
  for (const [, peca] of pecas) {
    const sistema = SISTEMAS_PADRAO.find((x) => x.dominio === peca.dominio);
    const dash = DASH_HIDRO_LEGENDA[peca.dominio];
    hidrossanitarios.push({
      familiaId: `sistema:peca:${chave}`,
      rotulo: `${peca.grupo}${peca.dn === null ? '' : ` DN ${peca.dn}`}`,
      simbolo: sistema?.sigla ?? '',
      descricao: `${peca.grupo}: peça da rede ${sistema?.nome ?? peca.dominio}`,
      chave: `hidro:${peca.grupo}`,
      cor: sistema?.cor ?? '#5b6169',
      ...(dash ? { dashMm: dash } : {}),
      ...(peca.dn !== null ? { sufixoDnMm: peca.dn } : {}),
    });
  }
  const itens = [...fixas, ...eletrodutos, ...diâmetros, ...condutores, ...hidrossanitarios, ...extras];
  porChave.set(chave, { familias: p.componentFamilies, itens });
  return itens;
}
