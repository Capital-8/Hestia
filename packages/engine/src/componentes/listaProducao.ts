/* eslint-disable max-lines -- contrato único da lista de produção (tipos, grupos, totais e CSV) para tela e exportação. */
import { CATALOGO_PADRAO, type Catalogo } from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import type { CorpoResolvido } from './corposTipos.ts';
import { SOBRA_FITA_CURVA_PADRAO_MM, listaDePecas, resumirLista, type CurvaNaLista, type LadoFita, type LinhaLista, type ResumoLista, type VeioNaLista } from './listaPecas.ts';
import { numeroComCasas, numeroSemZeros } from './listaPecasNumero.ts';
import { volumeDaMalha } from './malha.ts';
import type { FerragemResolvida, PecaResolvida } from './pecas.ts';

/*
 * Lista de produção (0.3.0, etapa E parte 1): chapas, peças curvas (laminadas/MDF flexível), fita por tipo (com o
 * comprimento REAL do arco e sobra), estofados como peça de serviço (tecido m² e metros lineares; espuma m³) e ferragens. // units-ok: comentário do código, não é texto de interface
 * Tudo é calculado uma vez e fica congelado nas linhas; nenhuma malha é refeita a cada renderização — as medidas dos
 * estofados ficam em cache por malha (WeakMap) e a UI usa memo.
 */

export { SOBRA_FITA_CURVA_PADRAO_MM };
export const MARGEM_TECIDO_PADRAO = 0.15;
export const LARGURA_ROLO_PADRAO_M = 1.4;
export const DENSIDADE_ESPUMA_PADRAO_KG_M3 = 28;

export interface OpcoesProducao {
  catalogo?: Catalogo;
  /** Acréscimo de sobra (mm) em cada aresta curva com fita; padrão 50 mm. */
  sobraFitaMm?: number;
  /** Margem de costura/perda do tecido (fração, ex.: 0,15 = 15%). */
  margemTecido?: number;
  /** Largura do rolo de tecido (m); padrão 1,4 m. */
  larguraRoloM?: number;
  /** Densidade da espuma (kg/m³) informada na lista; padrão 28 kg/m³ (valor típico de mercado, conferir). */ // units-ok: comentário do código, não é texto de interface
  densidadeEspumaKgM3?: number;
  /** Espessura da espuma (mm); ausente = altura da malha estofada. */
  espessuraEspumaMm?: number;
  /** Raio mínimo de curvatura (mm) por id de chapa/material, sobrepondo o catálogo. */
  raioMinimoPorMaterial?: Readonly<Record<string, number>>;
}

export interface AvisoProducao {
  codigo: 'raio_abaixo_minimo';
  nome: string;
  ids: string[];
  raio: number;
  raioMinimo: number;
}

export interface LinhaCurvaProducao extends LinhaLista {
  curva: CurvaNaLista;
  raioMinimoMm: number | null;
  avisoRaioMinimo: { raio: number; raioMinimo: number } | null;
}

export interface ItemFitaProducao {
  fita: string;
  /** Total de metros (reto + curvo + sobra). */
  metros: number;
  metrosReto: number;
  metrosCurvo: number;
  sobraMetros: number;
}

export interface ItemEstofadoProducao {
  nome: string;
  nomes: string[];
  quantidade: number;
  material: string | null;
  larguraMm: number;
  profundidadeMm: number;
  alturaMm: number;
  /** Área da malha fechada (m²), sem margem. */ // units-ok: comentário do código, não é texto de interface
  areaMalhaM2: number;
  /** Área de tecido com a margem de costura/perda (m²). */ // units-ok: comentário do código, não é texto de interface
  tecidoM2: number;
  /** Metros lineares de tecido para a largura de rolo configurada. */
  tecidoLinearM: number;
  /** Volume da malha fechada (m³). */ // units-ok: comentário do código, não é texto de interface
  espumaM3: number;
  densidadeKgM3: number;
  espessuraEspumaMm: number;
  massaEspumaKg: number;
  ids: string[];
}

export type GrupoProducao = 'chapas' | 'pecas_curvas' | 'fita' | 'estofados' | 'ferragens';

/** Linha única da lista de produção: as MESMAS colunas servem à tela e ao CSV. */
export interface LinhaProducao {
  grupo: GrupoProducao;
  grupoRotulo: string;
  quantidade: number;
  nome: string;
  nomes: string[];
  papel: string;
  codigo: string | null;
  chapa: string | null;
  material: string | null;
  comprimento: number | null;
  largura: number | null;
  espessura: number | null;
  veio: VeioNaLista;
  fita: Record<LadoFita, string | null>;
  furos: number;
  rasgos: number;
  recortes: number;
  area: number | null;
  raio: number | null;
  angulo: number | null;
  comprimentoArco: number | null;
  raioMinimo: number | null;
  aviso: string;
  fitaTipo: string;
  metrosFita: number | null;
  tecidoM2: number | null;
  tecidoLinearM: number | null;
  espumaM3: number | null;
  densidadeKgM3: number | null;
  espessuraEspumaMm: number | null;
  ids: string[];
}

export interface TotaisProducao {
  totalPecasChapas: number;
  areaChapasM2: number;
  totalPecasCurvas: number;
  areaCurvasM2: number;
  comprimentoCurvasM: number;
  totalFitaMetros: number;
  totalEstofados: number;
  tecidoM2: number;
  tecidoLinearM: number;
  espumaM3: number;
  totalFerragens: number;
}

export interface ProducaoLista {
  chapas: { linhas: LinhaLista[]; totalPecas: number; areaM2: number; porChapa: ResumoLista['porChapa'] };
  pecasCurvas: { linhas: LinhaCurvaProducao[]; totalPecas: number; areaM2: number; comprimentoM: number };
  fita: { itens: ItemFitaProducao[]; totalMetros: number };
  estofados: { itens: ItemEstofadoProducao[]; totalItens: number; tecidoM2: number; tecidoLinearM: number; espumaM3: number; massaKg: number };
  ferragens: { itens: FerragemResolvida[]; totalItens: number };
  avisos: AvisoProducao[];
  linhas: LinhaProducao[];
  totais: TotaisProducao;
}

/** Medidas de uma malha fechada (estofado), em metros. */
export interface MedidasMalhaFechada {
  areaM2: number;
  volumeM3: number;
  larguraM: number;
  profundidadeM: number;
  alturaM: number;
}

/** Cache explícito (opcional) das medidas de estofado; reutiliza malhas que não mudaram entre edições. */
export interface CacheProducao {
  estofados: WeakMap<object, { chave: string; medidas: MedidasMalhaFechada }>;
  estatisticas: { medicoesEstofado: number };
}

export function criarCacheProducao(): CacheProducao {
  return { estofados: new WeakMap(), estatisticas: { medicoesEstofado: 0 } };
}

function medirMalha(posicoes: readonly number[], indices: readonly number[]): MedidasMalhaFechada {
  let area = 0;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const ia = indices[t]! * 3;
    const ib = indices[t + 1]! * 3;
    const ic = indices[t + 2]! * 3;
    const ax = posicoes[ia] ?? 0, ay = posicoes[ia + 1] ?? 0, az = posicoes[ia + 2] ?? 0;
    const bx = posicoes[ib] ?? 0, by = posicoes[ib + 1] ?? 0, bz = posicoes[ib + 2] ?? 0;
    const cx = posicoes[ic] ?? 0, cy = posicoes[ic + 1] ?? 0, cz = posicoes[ic + 2] ?? 0;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    area += Math.hypot(nx, ny, nz) / 2;
  }
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < posicoes.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = posicoes[i + k] ?? 0;
      if (v < min[k]!) min[k] = v;
      if (v > max[k]!) max[k] = v;
    }
  }
  const volume = Math.abs(volumeDaMalha({ positions: [...posicoes], normals: [], indices: [...indices], pecaDoTriangulo: [] }));
  const larguraM = posicoes.length >= 3 ? max[0] - min[0] : 0;
  const profundidadeM = posicoes.length >= 3 ? max[1] - min[1] : 0;
  const alturaM = posicoes.length >= 3 ? max[2] - min[2] : 0;
  return { areaM2: area, volumeM3: volume, larguraM, profundidadeM, alturaM };
}

/** Mede área e volume da malha fechada de um estofado, com cache por malha (não recalcula malhas iguais). */
export function medidasEstofado(corpo: CorpoResolvido, cache?: CacheProducao): MedidasMalhaFechada {
  const f = corpo.forma;
  const chave = `${f.tipo}|${f.tipo === 'malha' ? `${f.largura}|${f.profundidade}|${f.altura}|${f.indices.length}` : JSON.stringify(corpo.origem)}`;
  const objeto: object = f.tipo === 'malha' ? f.posicoes : f;
  const guardado = cache?.estofados.get(objeto);
  if (guardado !== undefined && guardado.chave === chave) return guardado.medidas;
  const malha = malhaDosCorpos([corpo], { semCortes: true }).solidas;
  const medidas = medirMalha(malha.positions, malha.indices);
  if (cache !== undefined) {
    cache.estatisticas.medicoesEstofado++;
    cache.estofados.set(objeto, { chave, medidas });
  }
  return medidas;
}

interface OpcoesNormalizadas {
  catalogo: Catalogo;
  sobraFitaMm: number;
  margemTecido: number;
  larguraRoloM: number;
  densidadeEspumaKgM3: number;
  espessuraEspumaMm?: number;
  raioMinimoPorMaterial?: Readonly<Record<string, number>>;
}

function normalizarOpcoes(opcoes: OpcoesProducao): OpcoesNormalizadas {
  const numero = (v: number | undefined, padrao: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : padrao);
  return {
    catalogo: opcoes.catalogo ?? CATALOGO_PADRAO,
    sobraFitaMm: Math.max(0, numero(opcoes.sobraFitaMm, SOBRA_FITA_CURVA_PADRAO_MM)),
    margemTecido: Math.max(0, numero(opcoes.margemTecido, MARGEM_TECIDO_PADRAO)),
    larguraRoloM: Math.max(0.001, numero(opcoes.larguraRoloM, LARGURA_ROLO_PADRAO_M)),
    densidadeEspumaKgM3: Math.max(0, numero(opcoes.densidadeEspumaKgM3, DENSIDADE_ESPUMA_PADRAO_KG_M3)),
    espessuraEspumaMm: opcoes.espessuraEspumaMm,
    raioMinimoPorMaterial: opcoes.raioMinimoPorMaterial,
  };
}

function raioMinimoDoMaterial(linha: LinhaLista, opcoes: OpcoesNormalizadas): number | null {
  const mapa = opcoes.raioMinimoPorMaterial;
  const direto = (id: string | null): number | undefined => (id === null ? undefined : mapa?.[id]);
  const chapa = opcoes.catalogo.chapas.find((c) => c.id === linha.chapa) ?? opcoes.catalogo.chapas.find((c) => c.id === linha.material);
  const porChapa = direto(linha.chapa) ?? direto(linha.material);
  const porMaterial = chapa === undefined ? undefined : direto(chapa.material);
  const valor = porChapa ?? porMaterial ?? chapa?.raioCurvaturaMm;
  return typeof valor === 'number' && Number.isFinite(valor) && valor > 0 ? valor : null;
}

const LADOS: readonly LadoFita[] = ['c1', 'c2', 'l1', 'l2'];

function linhasDeFita(linhas: readonly LinhaLista[], sobraPadraoMm: number): ItemFitaProducao[] {
  const porFita = new Map<string, ItemFitaProducao>();
  const somar = (fita: string, metros: number, campos: { reto?: number; curvo?: number; sobra?: number }): void => {
    const item = porFita.get(fita) ?? { fita, metros: 0, metrosReto: 0, metrosCurvo: 0, sobraMetros: 0 };
    item.metros += metros;
    item.metrosReto += campos.reto ?? 0;
    item.metrosCurvo += campos.curvo ?? 0;
    item.sobraMetros += campos.sobra ?? 0;
    porFita.set(fita, item);
  };
  for (const l of linhas) {
    for (const lado of LADOS) {
      const fita = l.fita[lado];
      if (fita === null) continue;
      const aoLongo = lado === 'c1' || lado === 'c2';
      const base = aoLongo ? l.comprimento : l.largura;
      if (aoLongo && l.curva !== undefined) {
        const sobra = l.curva.sobraFita ?? sobraPadraoMm;
        const metrosCurvo = (l.quantidade * base) / 1000;
        const sobraMetros = (l.quantidade * sobra) / 1000;
        somar(fita, metrosCurvo + sobraMetros, { curvo: metrosCurvo, sobra: sobraMetros });
      } else {
        somar(fita, (l.quantidade * base) / 1000, { reto: (l.quantidade * base) / 1000 });
      }
    }
  }
  return [...porFita.values()].sort((a, b) => a.fita.localeCompare(b.fita));
}

const mm = (v: number): number => Math.round(v * 1e3) / 1e3;

function linhaDaChapa(l: LinhaLista): LinhaProducao {
  return {
    grupo: 'chapas', grupoRotulo: 'Chapas', quantidade: l.quantidade, nome: l.nome, nomes: l.nomes, papel: l.papel, codigo: null,
    chapa: l.chapa, material: l.material, comprimento: l.comprimento, largura: l.largura, espessura: l.espessura, veio: l.veio,
    fita: l.fita, furos: l.furos, rasgos: l.rasgos, recortes: l.recortes, area: l.area,
    raio: null, angulo: null, comprimentoArco: null, raioMinimo: null, aviso: '',
    fitaTipo: '', metrosFita: null, tecidoM2: null, tecidoLinearM: null, espumaM3: null, densidadeKgM3: null, espessuraEspumaMm: null,
    ids: l.ids,
  };
}

function linhaDaCurva(l: LinhaCurvaProducao): LinhaProducao {
  const aviso = l.avisoRaioMinimo === null ? '' : 'raio abaixo do mínimo';
  return {
    grupo: 'pecas_curvas', grupoRotulo: 'Peças curvas', quantidade: l.quantidade, nome: l.nome, nomes: l.nomes, papel: l.papel, codigo: null,
    chapa: l.chapa, material: l.material, comprimento: l.comprimento, largura: l.largura, espessura: l.espessura, veio: l.veio,
    fita: l.fita, furos: l.furos, rasgos: l.rasgos, recortes: l.recortes, area: l.area,
    raio: l.curva.raio, angulo: l.curva.angulo, comprimentoArco: l.curva.arco, raioMinimo: l.raioMinimoMm, aviso,
    fitaTipo: '', metrosFita: null, tecidoM2: null, tecidoLinearM: null, espumaM3: null, densidadeKgM3: null, espessuraEspumaMm: null,
    ids: l.ids,
  };
}

function linhaDaFita(item: ItemFitaProducao): LinhaProducao {
  return {
    grupo: 'fita', grupoRotulo: 'Fita', quantidade: 1, nome: item.fita, nomes: [item.fita], papel: 'fita', codigo: null,
    chapa: null, material: null, comprimento: null, largura: null, espessura: null, veio: null,
    fita: { c1: null, c2: null, l1: null, l2: null }, furos: 0, rasgos: 0, recortes: 0, area: null,
    raio: null, angulo: null, comprimentoArco: null, raioMinimo: null, aviso: '',
    fitaTipo: item.fita, metrosFita: item.metros, tecidoM2: null, tecidoLinearM: null, espumaM3: null, densidadeKgM3: null, espessuraEspumaMm: null,
    ids: [item.fita],
  };
}

function linhaDoEstofado(item: ItemEstofadoProducao): LinhaProducao {
  return {
    grupo: 'estofados', grupoRotulo: 'Estofados', quantidade: item.quantidade, nome: item.nome, nomes: item.nomes, papel: 'estofado', codigo: null,
    chapa: null, material: item.material, comprimento: item.larguraMm, largura: item.profundidadeMm, espessura: null, veio: null,
    fita: { c1: null, c2: null, l1: null, l2: null }, furos: 0, rasgos: 0, recortes: 0, area: item.areaMalhaM2,
    raio: null, angulo: null, comprimentoArco: null, raioMinimo: null, aviso: '',
    fitaTipo: '', metrosFita: null, tecidoM2: item.tecidoM2, tecidoLinearM: item.tecidoLinearM, espumaM3: item.espumaM3,
    densidadeKgM3: item.densidadeKgM3, espessuraEspumaMm: item.espessuraEspumaMm,
    ids: item.ids,
  };
}

function linhaDaFerragem(f: FerragemResolvida): LinhaProducao {
  return {
    grupo: 'ferragens', grupoRotulo: 'Ferragens', quantidade: f.quantidade, nome: f.nome, nomes: [f.nome], papel: 'ferragem', codigo: f.codigo,
    chapa: null, material: null, comprimento: null, largura: null, espessura: null, veio: null,
    fita: { c1: null, c2: null, l1: null, l2: null }, furos: 0, rasgos: 0, recortes: 0, area: null,
    raio: null, angulo: null, comprimentoArco: null, raioMinimo: null, aviso: '',
    fitaTipo: '', metrosFita: null, tecidoM2: null, tecidoLinearM: null, espumaM3: null, densidadeKgM3: null, espessuraEspumaMm: null,
    ids: [f.id],
  };
}

/**
 * Monta a lista de produção inteira. `pecas` e `corpos` são a resolução da família; `ferragens` (opcional) entra no grupo
 * Ferragens. A ordem dos grupos é Chapas, Peças curvas, Fita, Estofados, Ferragens; dentro de cada grupo a ordenação segue
 * a lista de peças existente (material/chapa, espessura, comprimento, largura, nome). Função pura, não altera a entrada.
 */
export function listaProducao(
  pecas: readonly PecaResolvida[],
  corpos: readonly CorpoResolvido[] = [],
  ferragens: readonly FerragemResolvida[] = [],
  opcoes: OpcoesProducao = {},
  cache?: CacheProducao,
): ProducaoLista {
  const o = normalizarOpcoes(opcoes);
  const todas = listaDePecas(pecas, corpos);
  const chapas = todas.filter((l) => l.papel !== 'estofado' && l.curva === undefined);
  const curvasBase = todas.filter((l) => l.papel !== 'estofado' && l.curva !== undefined);
  const avisos: AvisoProducao[] = [];
  const curvas: LinhaCurvaProducao[] = curvasBase.map((l) => {
    const curva = l.curva!;
    const raioMinimoMm = raioMinimoDoMaterial(l, o);
    const abaixo = raioMinimoMm !== null && curva.raio < raioMinimoMm - 1e-6;
    const avisoRaioMinimo = abaixo ? { raio: curva.raio, raioMinimo: raioMinimoMm } : null;
    if (avisoRaioMinimo !== null) {
      avisos.push({ codigo: 'raio_abaixo_minimo', nome: l.nome, ids: [...l.ids], raio: curva.raio, raioMinimo: avisoRaioMinimo.raioMinimo });
    }
    return { ...l, curva, raioMinimoMm, avisoRaioMinimo };
  });

  const itensFita = linhasDeFita([...chapas, ...curvas], o.sobraFitaMm);

  const estofadosPorChave = new Map<string, ItemEstofadoProducao>();
  for (const corpo of corpos) {
    if (corpo.vazio || corpo.papel !== 'estofado') continue;
    const medidas = medidasEstofado(corpo, cache);
    const larguraMm = mm(medidas.larguraM * 1000);
    const profundidadeMm = mm(medidas.profundidadeM * 1000);
    const alturaMm = mm(medidas.alturaM * 1000);
    const espessuraEspumaMm = o.espessuraEspumaMm !== undefined && Number.isFinite(o.espessuraEspumaMm) && o.espessuraEspumaMm > 0
      ? mm(o.espessuraEspumaMm)
      : alturaMm;
    const tecidoM2 = medidas.areaM2 * (1 + o.margemTecido);
    const tecidoLinearM = tecidoM2 / o.larguraRoloM;
    const espumaM3 = medidas.volumeM3;
    const chave = JSON.stringify([corpo.material, larguraMm, profundidadeMm, alturaMm, Math.round(medidas.areaM2 * 1e6), Math.round(espumaM3 * 1e6)]);
    const existente = estofadosPorChave.get(chave);
    if (existente !== undefined) {
      existente.quantidade++;
      if (!existente.nomes.includes(corpo.nome)) existente.nomes.push(corpo.nome);
      existente.ids.push(corpo.id);
      continue;
    }
    estofadosPorChave.set(chave, {
      nome: corpo.nome,
      nomes: [corpo.nome],
      quantidade: 1,
      material: corpo.material,
      larguraMm,
      profundidadeMm,
      alturaMm,
      areaMalhaM2: medidas.areaM2,
      tecidoM2,
      tecidoLinearM,
      espumaM3,
      densidadeKgM3: o.densidadeEspumaKgM3,
      espessuraEspumaMm,
      massaEspumaKg: espumaM3 * o.densidadeEspumaKgM3,
      ids: [corpo.id],
    });
  }
  const itensEstofado = [...estofadosPorChave.values()].sort((a, b) => a.nome.localeCompare(b.nome));

  const linhas: LinhaProducao[] = [
    ...chapas.map(linhaDaChapa),
    ...curvas.map(linhaDaCurva),
    ...itensFita.map(linhaDaFita),
    ...itensEstofado.map(linhaDoEstofado),
    ...ferragens.map(linhaDaFerragem),
  ];

  const resumoChapas = resumirLista(chapas, { sobraFitaMm: o.sobraFitaMm });
  const areaChapasM2 = chapas.reduce((soma, l) => soma + l.quantidade * l.area, 0);
  const areaCurvasM2 = curvas.reduce((soma, l) => soma + l.quantidade * l.area, 0);
  const comprimentoCurvasM = curvas.reduce((soma, l) => soma + (l.quantidade * l.curva.arco) / 1000, 0);
  const totalPecasCurvas = curvas.reduce((soma, l) => soma + l.quantidade, 0);
  const totalEstofados = itensEstofado.reduce((soma, i) => soma + i.quantidade, 0);
  const tecidoM2 = itensEstofado.reduce((soma, i) => soma + i.quantidade * i.tecidoM2, 0);
  const tecidoLinearM = itensEstofado.reduce((soma, i) => soma + i.quantidade * i.tecidoLinearM, 0);
  const espumaM3 = itensEstofado.reduce((soma, i) => soma + i.quantidade * i.espumaM3, 0);
  const massaKg = itensEstofado.reduce((soma, i) => soma + i.quantidade * i.massaEspumaKg, 0);
  const totalFitaMetros = itensFita.reduce((soma, i) => soma + i.metros, 0);
  const totalFerragens = ferragens.reduce((soma, f) => soma + f.quantidade, 0);

  return {
    chapas: { linhas: chapas, totalPecas: resumoChapas.totalPecas, areaM2: areaChapasM2, porChapa: resumoChapas.porChapa },
    pecasCurvas: { linhas: curvas, totalPecas: totalPecasCurvas, areaM2: areaCurvasM2, comprimentoM: comprimentoCurvasM },
    fita: { itens: itensFita, totalMetros: totalFitaMetros },
    estofados: { itens: itensEstofado, totalItens: totalEstofados, tecidoM2, tecidoLinearM, espumaM3, massaKg },
    ferragens: { itens: [...ferragens], totalItens: totalFerragens },
    avisos,
    linhas,
    totais: {
      totalPecasChapas: resumoChapas.totalPecas,
      areaChapasM2,
      totalPecasCurvas,
      areaCurvasM2,
      comprimentoCurvasM,
      totalFitaMetros,
      totalEstofados,
      tecidoM2,
      tecidoLinearM,
      espumaM3,
      totalFerragens,
    },
  };
}

/** Cabeçalho único da lista de produção (tela e CSV usam exatamente estas colunas, nesta ordem). */
export const COLUNAS_PRODUCAO = [
  'Grupo', 'Qtd', 'Peça', 'Papel', 'Chapa', 'Material', 'Comprimento', 'Largura', 'Espessura', 'Veio',
  'Fita C1', 'Fita C2', 'Fita L1', 'Fita L2', 'Furos', 'Rasgos', 'Recortes', 'Área',
  'Raio', 'Ângulo', 'Comp. arco', 'Raio mín.', 'Aviso', 'Fita tipo', 'Metros fita',
  'Tecido m²', 'Tecido linear m', 'Espuma m³', 'Densidade kg/m³', 'Espessura espuma mm', 'Código', // units-ok: cabeçalho do CSV de produção, com valores em SI na unidade escrita
] as const;

export const CABECALHO_PRODUCAO = COLUNAS_PRODUCAO.join(';');

function campoCsv(valor: string): string {
  if (!/[;"\n\r]/.test(valor)) return valor;
  return `"${valor.replace(/"/g, '""')}"`;
}

const num = (v: number | null, casas: number): string => (v === null ? '' : numeroSemZeros(v, casas));
const numFixo = (v: number | null, casas: number): string => (v === null ? '' : numeroComCasas(v, casas));

/** CSV da lista de produção inteira, com as mesmas colunas da tela (separador `;`, decimal com vírgula, quebra `\n`). */
export function listaProducaoCsv(entrada: ProducaoLista | readonly LinhaProducao[]): string {
  const linhas = Array.isArray(entrada) ? entrada : (entrada as ProducaoLista).linhas;
  const corpo = linhas.map((l) => {
    const campos = [
      l.grupoRotulo,
      String(l.quantidade),
      l.nomes.join(' / '),
      l.papel,
      l.chapa ?? '',
      l.material ?? '',
      num(l.comprimento, 3),
      num(l.largura, 3),
      num(l.espessura, 3),
      l.veio ?? '',
      l.fita.c1 ?? '',
      l.fita.c2 ?? '',
      l.fita.l1 ?? '',
      l.fita.l2 ?? '',
      String(l.furos),
      String(l.rasgos),
      String(l.recortes),
      numFixo(l.area, 4),
      num(l.raio, 3),
      num(l.angulo, 3),
      num(l.comprimentoArco, 3),
      num(l.raioMinimo, 3),
      l.aviso,
      l.fitaTipo,
      num(l.metrosFita, 3),
      numFixo(l.tecidoM2, 4),
      num(l.tecidoLinearM, 3),
      numFixo(l.espumaM3, 4),
      num(l.densidadeKgM3, 2),
      num(l.espessuraEspumaMm, 3),
      l.codigo ?? '',
    ];
    return campos.map(campoCsv).join(';');
  });
  return [CABECALHO_PRODUCAO, ...corpo].join('\n');
}
