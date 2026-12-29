import { familiaDaBiblioteca, type Component, type Familia, type Id, type IfcProperty, formatQuantity, unitsOf } from '@hestia/model';
import { t } from '../i18n.ts';
import { bodyFor, levelAt } from './genericImport.ts';
import type { Body } from './geometry.ts';
import type { Ctx } from './mapping.ts';
import { guid } from './mappingUtil.ts';
import type { StepEntity } from './step.ts';
import {
  CLASSES_CONDUTO,
  CLASSES_INSTALACAO,
  CLASSES_LUZ,
  alturaDeBruto,
  chaveReconhecimento,
  normalizarTexto,
  reconhecer,
  type ConfiancaReconhecimento,
  type ResultadoReconhecimento,
} from './reconhecerEletricaRegras.ts';
import {
  analisarSegmentoRetaDoProduto,
  limitesDaRepresentacao,
  limitesDoCorpo,
  paredesDoProjeto,
  placementDoProduto,
  segmentoRetaDaMalha,
  type Limites3D,
  type SegmentoReta,
} from './reconhecerEletricaGeometria.ts';
import {
  criarComponenteDispositivo,
  criarComponenteLuz,
  criarComponenteSegmento,
  lerProduto,
  medidasDeLimites,
  type EscolhaReconhecimento,
  type EscolhasReconhecimento,
  type GrupoReconhecimento,
} from './reconhecerEletricaImportComponentes.ts';
import type { EletricoReconhecido } from './reconhecerEletricaDados.ts';
import { caixaPelaMedida, ehCorpoDeCaixa, filtroDeCaixaComEletrodutos } from './reconhecerEletricaCaixas.ts';
import { cadeiaDoConduto, type CadeiaDeConduto } from './reconhecerEletricaCadeia.ts';
import { reconhecerLigacoesEletricas } from './reconhecerEletricaLigacoes.ts';
import { criarCircuitosEComandos } from './reconhecerEletricaCircuitos.ts';
import { criarModulosDosQuadros } from './reconhecerEletricaQuadros.ts';

export type { EscolhaReconhecimento, EscolhasReconhecimento, GrupoReconhecimento };

const CLASSES_RELATORIO: readonly string[] = [
  ...CLASSES_LUZ,
  ...CLASSES_CONDUTO,
  ...CLASSES_INSTALACAO,
  'IFCCABLESEGMENT',
];

function registrarGrupo(
  grupos: Map<string, GrupoReconhecimento>,
  classe: string,
  texto: string,
  elementoId: Id | readonly Id[],
  familyId: string | null,
  typeId: string | null,
  confianca: ConfiancaReconhecimento,
  motivo: string,
): void {
  const chave = chaveReconhecimento(classe, texto);
  const agg = `${chave}|${familyId ?? ''}|${typeId ?? ''}|${confianca}|${motivo}`;
  // A quantidade é de produtos do arquivo; um produto em vários trechos põe todos os ids no grupo.
  const ids = typeof elementoId === 'string' ? [elementoId] : elementoId;
  const existente = grupos.get(agg);
  if (existente) {
    existente.quantidade++;
    existente.elementoIds.push(...ids);
    return;
  }
  grupos.set(agg, {
    chave,
    texto,
    exemplo: texto,
    classe,
    quantidade: 1,
    elementoIds: [...ids],
    familyId,
    typeId,
    confianca,
    motivo,
  });
}

const RE_QUANTIDADE = /compr|length|longitud|quantid|cantidad|quantit|volume|massa|peso|weight|area/;

function semQuantidades(props: IfcProperty[]): IfcProperty[] {
  return props.filter((p) => !RE_QUANTIDADE.test(normalizarTexto(p.name)));
}

const ehEletroduto = (familyId: string): boolean => familyId.startsWith('fam_eletroduto');

function escolhaPara(escolhas: EscolhasReconhecimento | undefined, classe: string, texto: string): EscolhaReconhecimento | undefined {
  if (!escolhas) return undefined;
  const chave = chaveReconhecimento(classe, texto);
  if (Object.prototype.hasOwnProperty.call(escolhas, chave)) return escolhas[chave];
  // Aceita também a chave exata em texto+classe, para chamadas manuais em testes e integrações.
  const manual = `${classe.toUpperCase()}|${normalizarTexto(texto)}`;
  return escolhas[manual];
}

function resolverEscolha(ctx: Ctx, escolha: { familyId: string; typeId?: string | null }): { familia: Familia; typeId: string | null } | null {
  const familia = ctx.p.componentFamilies?.[escolha.familyId] ?? familiaDaBiblioteca(escolha.familyId);
  if (!familia) return null;
  const typeId = escolha.typeId && familia.tipos.some((t) => t.id === escolha.typeId)
    ? escolha.typeId
    : (familia.tipoPadrao ?? familia.tipos[0]?.id ?? null);
  return { familia, typeId };
}

function classeReconhecida(ctx: Ctx, e: StepEntity): boolean {
  return CLASSES_RELATORIO.includes(e.type) && !ctx.handled.has(e.id);
}

/**
 * Reconhece itens elétricos de um IFC de terceiros e cria componentes nativos quando há certeza. Os duvidosos e os sem
 * correspondência continuam para o caminho genérico; o relatório agrupa as sugestões por texto+classe.
 */
export function reconhecerEletricaImport(ctx: Ctx, escolhas?: EscolhasReconhecimento): void {
  const f = ctx.f;
  let temEletrica = false;
  for (const classe of CLASSES_RELATORIO) {
    if (f.byType(classe).length > 0) {
      temEletrica = true;
      break;
    }
  }
  if (!temEletrica) return;

  const paredes = paredesDoProjeto(ctx.p);
  const grupos = new Map<string, GrupoReconhecimento>();
  const reconhecidos: EletricoReconhecido[] = [];
  const entidades = [...f.step.entities.values()].sort((a, b) => a.id - b.id);
  const registrarReconhecido = (
    e: StepEntity,
    comp: Component,
    conduto: boolean,
    limites: Limites3D | null,
    seg: SegmentoReta | null,
    props: IfcProperty[],
  ): void => {
    const lim = limites ?? (conduto ? null : limitesDaRepresentacao(ctx.f, e));
    reconhecidos.push({
      entidadeId: e.id,
      componenteId: comp.id,
      classe: e.type,
      conduto,
      limites: lim,
      segmento: conduto ? seg : null,
      props,
      nomeIfc: ctx.f.text(e, 2).trim(),
    });
  };

  /** Um componente por trecho; propriedades de circuito e de quantidade contam uma vez só (no primeiro). */
  const criarCadeia = (
    e: StepEntity,
    familia: Familia,
    typeId: string | null,
    result: ResultadoReconhecimento,
    cadeia: CadeiaDeConduto,
    props: IfcProperty[],
  ): Id[] => {
    const ids = cadeia.trechos.map((trecho, i) => {
      const comp = criarComponenteSegmento(ctx, e, familia, typeId, result, trecho, i === 0 ? props : semQuantidades(props));
      ctx.p.elements[comp.id] = comp;
      registrarReconhecido(e, comp, true, null, trecho, i === 0 ? props : []);
      return comp.id;
    });
    ctx.handled.add(e.id);
    ctx.count('eletricos');
    return ids;
  };

  const quadros = entidades
    .filter((e) => e.type === 'IFCELECTRICDISTRIBUTIONBOARD' || e.type === 'IFCELECTRICDISTRIBUTIONPOINT')
    .map((e) => limitesDaRepresentacao(f, e))
    .filter((l) => l !== null);

  /** Caixas sem identificação pelo texto: decididas depois de todos os eletrodutos existirem. */
  const caixas: Array<{ e: StepEntity; texto: string; result: ResultadoReconhecimento; limites: Limites3D; props: IfcProperty[]; body: Body | null }> = [];

  for (const e of entidades) {
    if (!classeReconhecida(ctx, e)) continue;
    const produto = lerProduto(ctx, e);
    const classe = e.type;
    const pre = f.enum(e, 8);
    const escolha = escolhaPara(escolhas, classe, produto.textoPrincipal);

    const ehConduto = CLASSES_CONDUTO.includes(classe as (typeof CLASSES_CONDUTO)[number]);
    const ehLuz = CLASSES_LUZ.includes(classe as (typeof CLASSES_LUZ)[number]);
    let body: Body | null = null;
    let seg: SegmentoReta | null = null;
    let limites: Limites3D | null = null;
    let cadeia: CadeiaDeConduto | null = null;
    if (ehConduto) {
      const analise = analisarSegmentoRetaDoProduto(f, e);
      if (analise.temExtrusoes) {
        seg = analise.segmento;
        if (!seg && classe === 'IFCCABLECARRIERSEGMENT') cadeia = cadeiaDoConduto(f, e, quadros);
      } else {
        body = bodyFor(ctx, e);
        seg = segmentoRetaDaMalha(body);
        limites = limitesDoCorpo(body);
      }
    } else if (!ehLuz) {
      limites = limitesDaRepresentacao(f, e);
      if (!limites) {
        body = bodyFor(ctx, e);
        limites = limitesDoCorpo(body);
      }
    }
    const medidas = medidasDeLimites(limites);
    if (seg) {
      medidas.diametro = seg.diametro;
      medidas.comprimento = seg.comprimento;
    } else if (cadeia) {
      medidas.diametro = cadeia.trechos[0]!.diametro;
      medidas.comprimento = cadeia.comprimentoOriginal;
    }

    const result = reconhecer(classe, pre, produto.textos, produto.props, medidas);
    const alturaDescrita = alturaDeBruto(produto.bruto);
    let alvo = limites?.centro ?? placementDoProduto(f, e).o;
    const nivelAltura = levelAt(ctx, body ? limites?.min.z ?? alvo.z : alvo.z);
    if (result.familyId && alturaDescrita !== null && Math.abs(alvo.z - nivelAltura.elevation - alturaDescrita) > 0.1) {
      ctx.warn(t(ctx.lang, 'io_ifc_warn_altura_divergente', {
        descrita: formatQuantity(unitsOf(ctx.p, ctx.lang), 'length', alturaDescrita, { decimals: 2 }),
        geometria: formatQuantity(unitsOf(ctx.p, ctx.lang), 'length', alvo.z - nivelAltura.elevation, { decimals: 2 }),
      }));
    }

    const classeCabo = classe === 'IFCCABLESEGMENT';
    const precisaLimitesLuz = ehLuz && escolha !== 'generico' && (escolha !== undefined || result.confianca !== 'duvida');
    if (precisaLimitesLuz && !limites) {
      limites = limitesDaRepresentacao(f, e);
      if (!limites) {
        body = bodyFor(ctx, e);
        limites = limitesDoCorpo(body);
      }
      alvo = limites?.centro ?? alvo;
    }

    if (!escolha && (result.confianca === 'duvida' || !result.familyId) && ehCorpoDeCaixa(classe, limites)) {
      caixas.push({ e, texto: produto.textoPrincipal, result, limites, props: produto.props, body });
      continue;
    }

    if (escolha === 'generico' || (!escolha && (result.confianca === 'duvida' || !result.familyId)) || (classeCabo && !escolha)) {
      if (escolha === 'generico') {
        registrarGrupo(grupos, classe, produto.textoPrincipal, `g_${guid(f, e)}`, null, null, 'duvida', 'escolha: genérico');
      } else if (!result.familyId) {
        registrarGrupo(grupos, classe, produto.textoPrincipal, `g_${guid(f, e)}`, null, null, 'duvida', result.motivo);
      } else {
        registrarGrupo(grupos, classe, produto.textoPrincipal, ehLuz ? `lu_${guid(f, e)}` : `g_${guid(f, e)}`, result.familyId, result.typeId, result.confianca, ehLuz ? result.motivo : (ehConduto && !seg && !cadeia ? 'trecho curvo ou composto: continua genérico' : result.motivo));
      }
      // Luminária sem pista continua virando plafon, mas fica como dúvida no relatório.
      if (ehLuz && !escolha && result.familyId) {
        const comp = criarComponenteLuz(ctx, e, result, undefined, limites, produto.props);
        ctx.p.elements[comp.id] = comp;
        if (comp.order + 1 > ctx.order) ctx.order = comp.order + 1;
        registrarReconhecido(e, comp, false, limites, null, produto.props);
        ctx.handled.add(e.id);
        ctx.count('luminarias');
        if (body) ctx.bodies.delete(e.id);
      }
      continue;
    }

    if (typeof escolha === 'object') {
      const alvoEscolha = resolverEscolha(ctx, escolha);
      if (!alvoEscolha) {
        registrarGrupo(grupos, classe, produto.textoPrincipal, `g_${guid(f, e)}`, null, null, 'duvida', 'escolha aponta família inexistente');
        continue;
      }
      const resultEscolha: ResultadoReconhecimento = { familyId: alvoEscolha.familia.id, typeId: alvoEscolha.typeId, valores: {}, confianca: 'certa', motivo: 'escolha do usuário' };
      let comp: Component;
      if (ehLuz) {
        comp = criarComponenteLuz(ctx, e, resultEscolha, escolha, limites, produto.props);
      } else if (ehConduto && seg) {
        comp = criarComponenteSegmento(ctx, e, alvoEscolha.familia, alvoEscolha.typeId, resultEscolha, seg, produto.props);
      } else if (cadeia && ehEletroduto(alvoEscolha.familia.id)) {
        const ids = criarCadeia(e, alvoEscolha.familia, alvoEscolha.typeId, resultEscolha, cadeia, produto.props);
        registrarGrupo(grupos, classe, produto.textoPrincipal, ids, alvoEscolha.familia.id, alvoEscolha.typeId, 'certa', 'escolha do usuário');
        continue;
      } else {
        comp = criarComponenteDispositivo(ctx, e, alvoEscolha.familia, alvoEscolha.typeId, resultEscolha, limites, paredes, produto.props);
      }
      ctx.p.elements[comp.id] = comp;
      registrarReconhecido(e, comp, ehConduto, limites, seg, produto.props);
      ctx.handled.add(e.id);
      if (ehLuz) {
        if (comp.order + 1 > ctx.order) ctx.order = comp.order + 1;
        ctx.count('luminarias');
      } else {
        ctx.count('eletricos');
      }
      if (body) ctx.bodies.delete(e.id);
      registrarGrupo(grupos, classe, produto.textoPrincipal, comp.id, comp.familyId, comp.typeId, 'certa', 'escolha do usuário');
      continue;
    }

    // Sem escolha: resultado certa.
    if (ehLuz) {
      const comp = criarComponenteLuz(ctx, e, result, undefined, limites, produto.props);
      ctx.p.elements[comp.id] = comp;
      if (comp.order + 1 > ctx.order) ctx.order = comp.order + 1;
      registrarReconhecido(e, comp, false, limites, null, produto.props);
      ctx.handled.add(e.id);
      ctx.count('luminarias');
      if (body) ctx.bodies.delete(e.id);
      registrarGrupo(grupos, classe, produto.textoPrincipal, comp.id, comp.familyId, comp.typeId, 'certa', result.motivo);
      continue;
    }

    const familia = ctx.p.componentFamilies?.[result.familyId!] ?? familiaDaBiblioteca(result.familyId!);
    if (!familia) {
      registrarGrupo(grupos, classe, produto.textoPrincipal, `g_${guid(f, e)}`, null, null, 'duvida', 'família não encontrada na biblioteca');
      continue;
    }
    let comp: Component;
    if (ehConduto) {
      if (cadeia && ehEletroduto(familia.id)) {
        const ids = criarCadeia(e, familia, result.typeId, result, cadeia, produto.props);
        registrarGrupo(grupos, classe, produto.textoPrincipal, ids, familia.id, result.typeId, 'certa', result.motivo);
        continue;
      }
      if (!seg) {
        registrarGrupo(grupos, classe, produto.textoPrincipal, `g_${guid(f, e)}`, result.familyId, result.typeId, 'duvida', 'trecho curvo ou composto: continua genérico');
        continue;
      }
      comp = criarComponenteSegmento(ctx, e, familia, result.typeId, result, seg, produto.props);
    } else {
      comp = criarComponenteDispositivo(ctx, e, familia, result.typeId, result, limites, paredes, produto.props);
    }
    ctx.p.elements[comp.id] = comp;
    registrarReconhecido(e, comp, ehConduto, limites, seg, produto.props);
    ctx.handled.add(e.id);
    ctx.count('eletricos');
    if (body) ctx.bodies.delete(e.id);
    registrarGrupo(grupos, classe, produto.textoPrincipal, comp.id, comp.familyId, comp.typeId, 'certa', result.motivo);
  }

  const recebeEletrodutos = filtroDeCaixaComEletrodutos(reconhecidos);
  for (const { e, texto, result, limites, props, body } of caixas) {
    if (!recebeEletrodutos(limites)) {
      registrarGrupo(grupos, e.type, texto, `g_${guid(f, e)}`, result.familyId, result.familyId ? result.typeId : null, 'duvida', result.motivo);
      continue;
    }
    const { familia, resultado } = caixaPelaMedida(limites);
    const comp = criarComponenteDispositivo(ctx, e, familia, resultado.typeId, resultado, limites, paredes, props);
    ctx.p.elements[comp.id] = comp;
    registrarReconhecido(e, comp, false, limites, null, props);
    ctx.handled.add(e.id);
    ctx.count('eletricos');
    if (body) ctx.bodies.delete(e.id);
    registrarGrupo(grupos, e.type, texto, comp.id, comp.familyId, comp.typeId, 'certa', resultado.motivo);
  }

  if (temEletrica) {
    const ligacoes = reconhecerLigacoesEletricas(ctx, reconhecidos);
    const circuitos = criarCircuitosEComandos(ctx, reconhecidos);
    const modulos = criarModulosDosQuadros(ctx, reconhecidos);
    ctx.report.ligacoesFeitas = ligacoes.feitas;
    ctx.report.ligacoesAmbiguas = ligacoes.ambiguas;
    ctx.report.ligacoesSoltas = ligacoes.soltas;
    ctx.report.circuitosCriados = circuitos.circuitosCriados;
    ctx.report.modulosCriados = modulos.modulosCriados;
  }
  if (grupos.size > 0) {
    ctx.report.reconhecimento = [...grupos.values()];
  }
}


export { CLASSES_RELATORIO };
