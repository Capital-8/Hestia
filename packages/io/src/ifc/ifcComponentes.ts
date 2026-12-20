import {
  classeIfcDaFamilia, desenhoDaFamilia, varianteDeTipo, dadosAnotacaoEmergencia, dadosPlacaDesenho,
  ehFamiliaPlacaDePlanta, ehFamiliaPreventivoComChamada, numeroChamadaPreventivo, textoAnotacaoEmergencia,
  isComponent, levelElevation, MAPA_ACABAMENTOS, MATERIAIS_INSTALACOES, matrizDoComponente,
  resolverFonteDeLuz, resolverMaterialVisualCorpo, sistemaPadraoDoDominio,
  type Component, type DadosPlacaDesenho, type Familia, type FonteDeLuz, type Project,
} from '@hestia/model';
import { caixaDoComponente, malhaDoComponente, malhaDosCorpos, resolverComponente, type Malha, type ResolucaoFamilia } from '@hestia/engine';
import { gid, langOf, optStr, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { faceSetOf, tessellatedShape } from './ifcGeneric.ts';
import { addPropertySet, type PropValue } from './ifcProperties.ts';
import { localPlacement } from './ifcSolids.ts';
import { addConexoesDePortas, addPortas } from './ifcPortas.ts';
import { addSistemasECircuitos } from './ifcSistemas.ts';
import { predefinidoDoComponente, propriedadesComuns, psetComumDaClasse, tipoIfcDaClasse } from './ifcMep.ts';
import { en, list, num, OMIT, ref, stepString } from './ifcStep.ts';

/** Nome do property set dos componentes de marcenaria e equipamentos colocados no projeto. */
const PSET_NAME = 'Hestia_Componente';
/** Property set dos dados próprios da placa de sinalização (conteúdo, textos, tecnologia, tamanho e altura). */
export const PSET_PLACA = 'Hestia_Placa';
/** Property set dos dados próprios dos itens do preventivo (número da chamada e anotação de emergência). */
export const PSET_PREVENTIVO = 'Hestia_Preventivo';

/** Propriedades da placa para o IFC: conteúdo, textos, modo, tecnologia, face, montagem, tamanho, altura e anotação. */
export function propriedadesDaPlaca(d: DadosPlacaDesenho, numeroChamada?: number): Array<[string, PropValue]> {
  const props: Array<[string, PropValue]> = [
    ['Conteudo', d.conteudo],
    ['Texto', d.texto],
    ['Texto2', d.texto2 ?? ''],
    ['Modo', d.modo],
    ['Tecnologia', d.tecnologia],
    ['Face', d.face],
    ['Montagem', d.montagem],
    ['Largura', d.larguraMm],
    ['Altura', d.alturaMm],
    ['AlturaBase', d.baseMm],
    ['AlturaAnotacao', d.alturaAnotacaoM],
    ['Fluxo', d.fluxoLm],
    ['Potencia', d.potenciaW],
  ];
  if (d.seta !== null) props.push(['Seta', d.seta]);
  if (numeroChamada !== undefined) props.push(['NumeroChamada', numeroChamada]);
  return props;
}

/** Property set próprio da luminária (`LUMINARIA §5 L6`): fluxo, temperatura, feixe, fontes e sombra. */
export const PSET_LUZ = 'Pset_LightFixtureTypeCommon';

/** `PredefinedType` do IFC4 para cada tipo de fonte de luz (spot = fonte direcional; as demais, pontual). */
const PREDEFINIDO_DA_LUZ: Record<FonteDeLuz['tipo'], string> = {
  pontual: 'POINTSOURCE',
  spot: 'DIRECTIONSOURCE',
  hemisferica: 'POINTSOURCE',
  area: 'POINTSOURCE',
};

/** `PredefinedType` vem como enum IFC (ex.: `BEND`); texto livre ou fora desse formato sai omitido, para o arquivo continuar válido. */
const TIPO_PREDEFINIDO = /^[A-Z][A-Z_]*$/;

/** Nome do produto: o nome da família e a marca, quando a instância tem uma. */
function nomeDoComponente(p: Project, comp: Component): string {
  const familia = p.componentFamilies?.[comp.familyId]?.nome ?? comp.familyId;
  const marca = comp.mark.trim();
  return marca ? `${familia} ${marca}` : familia;
}

/** Propriedades do componente: família, tipo, marca, dimensões da caixa (mm) e a quantidade de peças não vazias. */
function propriedadesDoComponente(p: Project, comp: Component, res: ResolucaoFamilia): Array<[string, PropValue]> {
  const props: Array<[string, PropValue]> = [
    ['Familia', comp.familyId],
    ['Tipo', comp.typeId ?? 'padrao'],
    ['Marca', comp.mark],
    ['Pecas', res.pecas.filter((q) => !q.vazio).length],
  ];
  if (comp.modulos && comp.modulos.length > 0) {
    props.push(['ModulosQuantidade', comp.modulos.length], ['ModulosJSON', JSON.stringify(comp.modulos)]);
  }
  if (comp.trilhosQuadro && comp.trilhosQuadro.length > 0) {
    props.push(['TrilhosQuadroQuantidade', comp.trilhosQuadro.length], ['TrilhosQuadroJSON', JSON.stringify(comp.trilhosQuadro)]);
  }
  if (comp.barramentosQuadro && comp.barramentosQuadro.length > 0) {
    props.push(['BarramentosQuadroJSON', JSON.stringify(comp.barramentosQuadro)]);
  }
  if (comp.ligacoesQuadro && comp.ligacoesQuadro.length > 0) {
    props.push(['LigacoesQuadroJSON', JSON.stringify(comp.ligacoesQuadro)]);
  }
  if (comp.fiosQuadro && comp.fiosQuadro.length > 0) {
    props.push(['FiosQuadroQuantidade', comp.fiosQuadro.length], ['FiosQuadroJSON', JSON.stringify(comp.fiosQuadro)]);
  }
  if (comp.configFiacaoQuadro) {
    props.push(['ConfigFiacaoQuadroJSON', JSON.stringify(comp.configFiacaoQuadro)]);
  }
  if (comp.pentesQuadro && comp.pentesQuadro.length > 0) {
    props.push(['PentesQuadroJSON', JSON.stringify(comp.pentesQuadro)]);
  }
  const caixa = caixaDoComponente(p, comp, res);
  if (caixa) {
    // A caixa vem em metros; o pset publica as três medidas em milímetros, como o resto da família.
    props.push(
      ['Largura', (caixa.max[0] - caixa.min[0]) * 1000],
      ['Altura', (caixa.max[2] - caixa.min[2]) * 1000],
      ['Profundidade', (caixa.max[1] - caixa.min[1]) * 1000],
    );
  }
  const tipoId = comp.typeId ?? p.componentFamilies?.[comp.familyId]?.tipoPadrao;
  const desenho = desenhoDaFamilia(p, p.settings.conjuntoSimbolosId, comp.familyId, varianteDeTipo(comp.familyId, tipoId));
  if (desenho) {
    props.push(['SimboloId', desenho.id], ['SimboloNome', desenho.nome]);
  }
  return props;
}

/** Propriedades da luminária: referência da família/tipo e a fotometria efetiva da instância (lm, K, °). */
export function propriedadesDaLuz(comp: Component, luz: FonteDeLuz): Array<[string, PropValue]> {
  const props: Array<[string, PropValue]> = [
    ['Reference', comp.familyId],
    ['Familia', comp.familyId],
    ['Tipo', comp.typeId ?? 'padrao'],
    ['LightType', luz.tipo],
    ['NumberOfSources', 1],
    ['LuminousFlux', luz.fluxoLm],
    ['CastsShadow', luz.projetaSombra],
  ];
  if (luz.cor.modo === 'kelvin' && typeof luz.cor.kelvin === 'number') props.push(['ColorTemperature', luz.cor.kelvin]);
  else if (typeof luz.cor.rgb === 'string') props.push(['ColorRgb', luz.cor.rgb]);
  if (luz.conesGraus) props.push(['BeamAngle', luz.conesGraus.externo], ['InnerBeamAngle', luz.conesGraus.interno]);
  if (luz.forma) props.push(['Shape', luz.forma]);
  return props;
}

/**
 * Malha do componente em coordenadas LOCAIS da família (m): desfaz a translação, a rotação e o espelho de
 * `malhaDoComponente` (que devolve o mundo), para o `IfcLocalPlacement` carregar posição e rotação de verdade — é o que
 * permite ler a instância de volta sem a extensão Hestia.
 */
function malhaLocal(malha: { positions: ArrayLike<number>; indices: ArrayLike<number> }, comp: Component, elev: number): { positions: number[]; indices: ArrayLike<number> } {
  const cos = Math.cos(comp.rotation);
  const sen = Math.sin(comp.rotation);
  const baseZ = elev + comp.z;
  const positions = new Array<number>(malha.positions.length);
  for (let i = 0; i < malha.positions.length; i += 3) {
    const dx = malha.positions[i]! - comp.x;
    const dy = malha.positions[i + 1]! - comp.y;
    const rx = dx * cos + dy * sen;
    const ry = -dx * sen + dy * cos;
    positions[i] = comp.mirrored ? -rx : rx;
    positions[i + 1] = ry;
    positions[i + 2] = malha.positions[i + 2]! - baseZ;
  }
  return { positions, indices: malha.indices };
}

/**
 * Luminária (família com bloco `luz`): `IFCLIGHTFIXTURE` (IFC4) com `ObjectType` = família, `PredefinedType` coerente
 * com o tipo (spot = `.DIRECTIONSOURCE.`, demais = `.POINTSOURCE.`), posição/rotação no `IfcLocalPlacement` e o corpo
 * local. O `Pset_LightFixtureTypeCommon` leva fluxo (lm), temperatura (K), feixe (°), fontes (1) e sombra.
 */
function addLuminaria(c: IfcCtx, comp: Component, luz: FonteDeLuz, res: ResolucaoFamilia): number | undefined {
  const st = storeyOf(c, comp.levelId);
  if (!st) return undefined;
  const malha = malhaDoComponenteParaIfc(c.p, comp, res);
  const faceSet = faceSetOf(c.w, malhaLocal(malha, comp, st.elev), 0);
  const shape = faceSet === null ? OMIT : ref(tessellatedShape(c.w, c.ctx, faceSet));
  const place = localPlacement(c.w, st.place, [comp.x, comp.y, comp.z], { x: Math.cos(comp.rotation), y: Math.sin(comp.rotation) });
  const produto = c.w.add('IFCLIGHTFIXTURE', [
    gid(`component:${comp.id}`),
    OMIT,
    stepString(nomeDoComponente(c.p, comp)),
    OMIT,
    stepString(comp.familyId),
    ref(place),
    shape,
    optStr(comp.mark.trim() || undefined),
    en(PREDEFINIDO_DA_LUZ[luz.tipo]),
  ]);
  st.contained.push(produto);
  addPropertySet(c, `pset:component:${comp.id}`, PSET_NAME, propriedadesDoComponente(c.p, comp, res), produto);
  addPropertySet(c, `pset:luz:${comp.id}`, PSET_LUZ, propriedadesDaLuz(comp, luz), produto);
  finalizarProdutoMep(c, comp, 'IFCLIGHTFIXTURE', res, faceSet, produto);
  return produto;
}

/** Malha no mundo com a transformação da instância (`matrizDoComponente`, coluna a coluna); espelho troca dois índices, como em `malhaDoComponente`. */
function malhaNoMundo(local: Malha, mat: readonly number[], espelha: boolean): Malha {
  const g = (i: number): number => mat[i] ?? 0;
  const positions = new Array<number>(local.positions.length);
  for (let i = 0; i < local.positions.length; i += 3) {
    const x = local.positions[i]!;
    const y = local.positions[i + 1]!;
    const z = local.positions[i + 2]!;
    positions[i] = g(0) * x + g(4) * y + g(8) * z + g(12);
    positions[i + 1] = g(1) * x + g(5) * y + g(9) * z + g(13);
    positions[i + 2] = g(2) * x + g(6) * y + g(10) * z + g(14);
  }
  const normals = new Array<number>(local.normals.length);
  for (let i = 0; i < local.normals.length; i += 3) {
    const x = local.normals[i]!;
    const y = local.normals[i + 1]!;
    const z = local.normals[i + 2]!;
    normals[i] = g(0) * x + g(4) * y + g(8) * z;
    normals[i + 1] = g(1) * x + g(5) * y + g(9) * z;
    normals[i + 2] = g(2) * x + g(6) * y + g(10) * z;
  }
  const indices = local.indices.slice();
  if (espelha) {
    for (let i = 0; i < indices.length; i += 3) {
      const troca = indices[i]!;
      indices[i] = indices[i + 1]!;
      indices[i + 1] = troca;
    }
  }
  return { positions, normals, indices, pecaDoTriangulo: local.pecaDoTriangulo.slice() };
}

/**
 * Malha sólida da instância no mundo: as peças (`malhaDoComponente`) e, quando a família tem corpos, a malha deles pela mesma
 * matriz. Sem corpos devolve a malha das peças como está (a saída das famílias antigas não muda).
 */
function malhaDoComponenteParaIfc(p: Project, comp: Component, res: ResolucaoFamilia): Malha {
  const pecas = malhaDoComponente(p, comp, res).solidas;
  const corpos = res.corpos ?? [];
  if (corpos.length === 0) return pecas;
  const mat = matrizDoComponente({ ...comp, z: levelElevation(p, comp.levelId) + comp.z });
  const dosCorpos = malhaNoMundo(malhaDosCorpos(corpos).solidas, mat, comp.mirrored);
  const base = pecas.positions.length / 3;
  return {
    positions: [...pecas.positions, ...dosCorpos.positions],
    normals: [...pecas.normals, ...dosCorpos.normals],
    indices: [...pecas.indices, ...dosCorpos.indices.map((i) => i + base)],
    pecaDoTriangulo: [...pecas.pecaDoTriangulo, ...dosCorpos.pecaDoTriangulo],
  };
}

/** Categorias que existiam antes da ADR 0061: a exportação delas continua `IFCFURNITURE` (decisão do orquestrador, 2026-11-24). */
const CATEGORIAS_ANTIGAS = new Set(['marcenaria', 'mobiliario', 'decoracao', 'loucas', 'equipamento', 'generico']);

/**
 * Cor neutra de fallback dos estilos de produto (cinza claro). Só entra quando o material não está no projeto nem nos
 * catálogos de instalação/acabamento.
 */
const COR_NEUTRA = '#b0b0b0';

/** Canais RGB normalizados (0..1) de uma cor `#rrggbb`; fora do formato, cinza neutro. */
function rgbDaCor(cor: string): readonly [number, number, number] {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(cor.trim());
  if (!m) return [0.690196, 0.690196, 0.690196];
  const v = Number.parseInt(m[1]!, 16);
  return [((v >>> 16) & 0xff) / 255, ((v >>> 8) & 0xff) / 255, (v & 0xff) / 255];
}

/** Material visual resolvido para o IFC: id do catálogo, nome e cor, como o 3D do Hestia mostra. */
interface MaterialVisual {
  id: string;
  nome: string;
  cor: string;
}

/**
 * Material do corpo/peça resolvido como no 3D (`resolverMaterialVisualCorpo`): id do projeto, id `comp_*` de instalações
 * ou acabamento, apelido `mat_*`; o nome e a cor saem do projeto ou do catálogo que define o id.
 */
function materialVisual(c: IfcCtx, material: string): MaterialVisual {
  const id = resolverMaterialVisualCorpo(material, c.p.materials, (x) => MAPA_ACABAMENTOS[x] !== undefined);
  const doProjeto = c.p.materials[id];
  if (doProjeto) return { id, nome: doProjeto.name, cor: doProjeto.color || COR_NEUTRA };
  const instalacao = MATERIAIS_INSTALACOES.find((m) => m.id === id);
  if (instalacao) return { id, nome: instalacao.nome, cor: instalacao.cor };
  const acabamento = MAPA_ACABAMENTOS[id];
  if (acabamento) return { id, nome: acabamento.nome, cor: acabamento.cor };
  return { id, nome: material, cor: COR_NEUTRA };
}

/** Materiais dos corpos sólidos (ou, sem corpos, das peças não vazias), na ordem da família e sem repetir. */
function materiaisDoComponente(res: ResolucaoFamilia): string[] {
  const ids: string[] = [];
  for (const corpo of res.corpos ?? []) {
    if (!corpo.vazio && corpo.material) ids.push(corpo.material);
  }
  if (ids.length === 0) {
    for (const peca of res.pecas) {
      if (!peca.vazio && peca.material) ids.push(peca.material);
    }
  }
  return [...new Set(ids)];
}

/** Sistema (e sua cor) que a instância realmente usa: primeiro `sistemaId` gravado nas conexões, em ordem de id. */
function sistemaDoComponente(c: IfcCtx, comp: Component): { cor: string; nome: string } | undefined {
  const ids = [...new Set(Object.values(comp.ligacoes ?? {}).flatMap((l) => (l.sistemaId ? [l.sistemaId] : [])))].sort();
  for (const id of ids) {
    const sistema = c.p.sistemasMep?.[id];
    if (!sistema) continue;
    return { cor: sistema.cor ?? sistemaPadraoDoDominio(sistema.dominio)?.cor ?? COR_NEUTRA, nome: sistema.nome };
  }
  return undefined;
}

/**
 * Cor e nome do estilo do produto MEP: o sistema ligado ao componente manda (cor do sistema ou a do domínio); sem sistema,
 * vale a cor padrão do domínio da primeira ligação; sem ligação, a cor do material da família/tipo.
 */
function corDoProduto(c: IfcCtx, comp: Component, res: ResolucaoFamilia): { cor: string; nome: string } | undefined {
  const sistema = sistemaDoComponente(c, comp);
  if (sistema) return sistema;
  const dominio = res.ligacoes?.find((l) => l.dominio !== 'estrutural')?.dominio;
  const padrao = dominio === undefined ? undefined : sistemaPadraoDoDominio(dominio);
  if (padrao) return { cor: padrao.cor, nome: padrao.nome };
  const material = materiaisDoComponente(res)[0];
  if (material === undefined) return undefined;
  const visual = materialVisual(c, material);
  return { cor: visual.cor, nome: visual.nome };
}

/** `IFCSURFACESTYLE` + `IFCSTYLEDITEM` do item de geometria do produto (o visualizador pinta o corpo MEP com a cor do sistema). */
function addEstiloDoItem(c: IfcCtx, item: number, cor: string, nome: string): void {
  const [r, g, b] = rgbDaCor(cor);
  const colour = c.w.add('IFCCOLOURRGB', [OMIT, num(r), num(g), num(b)]);
  const rendering = c.w.add('IFCSURFACESTYLERENDERING', [ref(colour), num(0), ref(colour), OMIT, OMIT, OMIT, OMIT, OMIT, en('NOTDEFINED')]);
  const style = c.w.add('IFCSURFACESTYLE', [stepString(nome), en('BOTH'), list([ref(rendering)])]);
  c.w.add('IFCSTYLEDITEM', [ref(item), list([ref(style)]), OMIT]);
}

/**
 * `IFCMATERIAL` de cada material resolvido do produto (reaproveitado por id visual) + `IFCRELASSOCIATESMATERIAL`. Um
 * material só liga direto; dois ou mais (corpo e difusor, por exemplo) vão num `IFCMATERIALCONSTITUENTSET`.
 */
function addMaterialDoProduto(c: IfcCtx, comp: Component, res: ResolucaoFamilia, produto: number): void {
  const vistos = new Set<string>();
  const materiais: MaterialVisual[] = [];
  for (const bruto of materiaisDoComponente(res)) {
    const visual = materialVisual(c, bruto);
    if (vistos.has(visual.id)) continue;
    vistos.add(visual.id);
    materiais.push(visual);
  }
  if (materiais.length === 0) return;
  const refs = materiais.map((m) => {
    const known = c.materials.get(m.id);
    if (known !== undefined) return ref(known);
    const id = c.w.add('IFCMATERIAL', [stepString(m.nome), OMIT, OMIT]);
    c.materials.set(m.id, id);
    return ref(id);
  });
  // IfcMaterialList é obsoleto no IFC4: vários materiais da peça vão como constituintes de um IfcMaterialConstituentSet.
  const relacionado =
    refs.length === 1
      ? refs[0]!
      : ref(
          c.w.add('IFCMATERIALCONSTITUENTSET', [
            stepString(comp.id),
            OMIT,
            list(materiais.map((m, i) => ref(c.w.add('IFCMATERIALCONSTITUENT', [stepString(m.nome), OMIT, refs[i]!, OMIT, OMIT])))),
          ]),
        );
  c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:component:${comp.id}`), OMIT, OMIT, OMIT, list([ref(produto)]), relacionado]);
}

/**
 * Cor por sistema/material e material por trecho/peça dos produtos MEP. O mobiliário antigo (`IFCFURNITURE`) fica
 * exatamente como antes: sem estilo nem material associado.
 */
function finalizarProdutoMep(
  c: IfcCtx,
  comp: Component,
  classe: string,
  res: ResolucaoFamilia,
  item: number | null,
  produto: number,
): void {
  if (classe === 'IFCFURNITURE') return;
  const cor = corDoProduto(c, comp, res);
  if (item !== null && cor !== undefined) addEstiloDoItem(c, item, cor.cor, cor.nome);
  addMaterialDoProduto(c, comp, res, produto);
}

/**
 * Classe do produto: família antiga (categoria antiga, sem `ifc`, sem corpos e sem ligações) mantém `IFCFURNITURE` — o arquivo IFC dos
 * projetos existentes não muda. Com `ifc` explícito, corpos, ligações ou categoria nova vale `classeIfcDaFamilia` (CONTRATO §6).
 */
function classeDoProduto(f: Familia): string {
  const antiga = CATEGORIAS_ANTIGAS.has(f.categoria) && f.ifc === undefined && (f.corpos ?? []).length === 0 && (f.ligacoes ?? []).length === 0;
  return antiga ? 'IFCFURNITURE' : classeIfcDaFamilia(f);
}

/**
 * Componente colocado vira o produto IFC da classe da família (`classeIfcDaFamilia`; sem família no projeto, `IFCFURNITURE`):
 * `ObjectType` = id da família, `Name` = nome da família com a marca, `PredefinedType` = `Familia.ifc.tipoPredefinido` quando
 * existe (senão a tabela de `ifcMep`) e o corpo em `IFCTRIANGULATEDFACESET` com a malha das peças e dos corpos sólidos (metros, cota local do
 * nível). Componente sem malha sai como produto sem forma. Família com ligações ganha `Pset_HestiaFamilia` e as portas.
 */
function addComponente(c: IfcCtx, comp: Component, portas: Map<string, number>, tipos: Map<string, { id: number; membros: number[] }>): number | undefined {
  const st = storeyOf(c, comp.levelId);
  if (!st) return undefined;
  const familia = c.p.componentFamilies?.[comp.familyId];
  const res = resolverComponente(c.p, comp);
  if (familia?.luz) return addLuminaria(c, comp, resolverFonteDeLuz(familia, comp.values), res);
  const malha = malhaDoComponenteParaIfc(c.p, comp, res);
  const faceSet = faceSetOf(c.w, malha, st.elev);
  const shape = faceSet === null ? OMIT : ref(tessellatedShape(c.w, c.ctx, faceSet));
  const place = localPlacement(c.w, st.place, [0, 0, 0]);
  const classe = familia ? classeDoProduto(familia) : 'IFCFURNITURE';
  const tipo = familia ? predefinidoDoComponente(familia, classe) : undefined;
  const produto = c.w.add(classe, [
    gid(`component:${comp.id}`),
    OMIT,
    stepString(nomeDoComponente(c.p, comp)),
    OMIT,
    stepString(comp.familyId),
    ref(place),
    shape,
    optStr(comp.mark.trim() || undefined),
    tipo !== undefined && TIPO_PREDEFINIDO.test(tipo) ? en(tipo) : OMIT,
  ]);
  st.contained.push(produto);
  addPropertySet(c, `pset:component:${comp.id}`, PSET_NAME, propriedadesDoComponente(c.p, comp, res), produto);
  const numeroChamada = numeroChamadaPreventivo(c.p, comp.id, { levelId: comp.levelId });
  if (familia && ehFamiliaPlacaDePlanta(familia)) {
    const dados = dadosPlacaDesenho(familia, res.env, langOf(c));
    if (dados) addPropertySet(c, `pset:placa:${comp.id}`, PSET_PLACA, propriedadesDaPlaca(dados, numeroChamada ?? undefined), produto);
  } else if (familia && ehFamiliaPreventivoComChamada(comp.familyId)) {
    const props: Array<[string, PropValue]> = [
      ['Familia', comp.familyId],
      ['Tipo', comp.typeId ?? 'padrao'],
      ['NumeroChamada', numeroChamada ?? 0],
    ];
    const dadosEmerg = dadosAnotacaoEmergencia(familia, res.env, langOf(c));
    if (dadosEmerg) {
      props.push(
        ['NivelIluminacao', dadosEmerg.nivelLx],
        ['Potencia', dadosEmerg.potenciaW],
        ['AlturaAnotacao', Number(dadosEmerg.alturaM.toFixed(3))],
        ['MostrarAnotacao', dadosEmerg.mostrar],
        ['Anotacao', textoAnotacaoEmergencia(dadosEmerg, langOf(c))],
      );
    }
    addPropertySet(c, `pset:preventivo:${comp.id}`, PSET_PREVENTIVO, props, produto);
  }
  if (familia) addTipoDoComponente(c, comp, familia, classe, res, produto, tipos);
  addPortas(c, comp, res, st, produto, portas, classe);
  finalizarProdutoMep(c, comp, classe, res, faceSet, produto);
  return produto;
}

/** Nome do tipo: nome da família com o nome do tipo, quando o tipo tem um nome próprio (senão só a família). */
function nomeDoTipo(familia: Familia, comp: Component): string {
  const tipo = familia.tipos.find((t) => t.id === (comp.typeId ?? familia.tipoPadrao));
  return tipo && tipo.nome !== familia.nome ? `${familia.nome} - ${tipo.nome}` : familia.nome;
}

/**
 * `IfcTypeObject` da família + tipo, criado uma vez e ligado às ocorrências por `IFCRELDEFINESBYTYPE` (escrito no fim de
 * `addComponents`). O tipo leva o `Pset_*TypeCommon` com `Reference` e o diâmetro nominal; classe sem tipo IFC (mobiliário)
 * não escreve nada. A ocorrência continua com `ObjectType` = família, para os leitores que não seguem o tipo.
 */
function addTipoDoComponente(
  c: IfcCtx,
  comp: Component,
  familia: Familia,
  classe: string,
  res: ResolucaoFamilia,
  produto: number,
  tipos: Map<string, { id: number; membros: number[] }>,
): void {
  const classeDoTipo = tipoIfcDaClasse(classe);
  if (classeDoTipo === undefined) return;
  const chave = `${familia.id}:${comp.typeId ?? 'padrao'}`;
  let registro = tipos.get(chave);
  if (registro === undefined) {
    const predefinido = predefinidoDoComponente(familia, classe);
    const id = c.w.add(classeDoTipo, [
      gid(`tipo:${chave}`),
      OMIT,
      stepString(nomeDoTipo(familia, comp)),
      OMIT,
      OMIT,
      OMIT,
      OMIT,
      optStr(comp.typeId ?? familia.tipoPadrao),
      OMIT,
      // PredefinedType é obrigatório nos tipos IFC4: sem valor conhecido, NOTDEFINED.
      predefinido !== undefined && TIPO_PREDEFINIDO.test(predefinido) ? en(predefinido) : en('NOTDEFINED'),
    ]);
    const pset = psetComumDaClasse(classe);
    if (pset !== undefined) addPropertySet(c, `pset:tipo:${chave}`, pset, propriedadesComuns(classe, familia, res), id);
    registro = { id, membros: [] };
    tipos.set(chave, registro);
  }
  registro.membros.push(produto);
}

/** Ordem estável dos componentes: a ordem de criação e, no empate, o id. */
const byOrderAndId = (a: Component, b: Component): number => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Componentes do projeto, depois dos elementos nativos e dos importados, contidos no pavimento pelo exportador. */
export function addComponents(c: IfcCtx): void {
  const portas = new Map<string, number>();
  const produtos = new Map<string, number>();
  const tipos = new Map<string, { id: number; membros: number[] }>();
  for (const comp of Object.values(c.p.elements).filter(isComponent).sort(byOrderAndId)) {
    const produto = addComponente(c, comp, portas, tipos);
    if (produto !== undefined) produtos.set(comp.id, produto);
  }
  for (const [chave, tipo] of tipos) {
    if (tipo.membros.length === 0) continue;
    c.w.add('IFCRELDEFINESBYTYPE', [gid(`tipo-rel:${chave}`), OMIT, OMIT, OMIT, list(tipo.membros.map(ref)), ref(tipo.id)]);
  }
  addConexoesDePortas(c, portas);
  // Sistemas, circuitos e caixas (ficha M80): agrupam os produtos já escritos; sem sistema, circuito nem caixa não escrevem nada.
  addSistemasECircuitos(c, produtos);
}
