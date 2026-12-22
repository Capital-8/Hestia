import {
  findBeamType,
  findColumnType,
  findFootingType,
  apoiosIntermediariosDaViga,
  findPileType,
  footingTypeMap,
  grausDirecaoLaje,
  isBeam,
  isColumn,
  isFooting,
  isPile,
  isSlab,
  penTableOf,
  type ElementoEstrutural,
  type Id,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import {
  ajustesDePenas,
  aplicarPenas,
  coresDasPenas,
  detalharBloco,
  detalharEstaca,
  detalharLaje,
  detalharPilar,
  detalharSapata,
  detalharViga,
  marcasDeExibicao,
  type DetalheElemento,
  type OpcoesDetalhe,
} from '@hestia/render';

/** Categoria estrutural detalhável no navegador e na aba de desenho. */
export type TipoDetalhamento = 'viga' | 'pilar' | 'sapata' | 'bloco' | 'estaca' | 'laje';

export interface ItemDetalhamento {
  id: Id;
  tipo: TipoDetalhamento;
  marca: string;
  elemento: ElementoEstrutural;
}

/** Tipos estruturais que o detalhamento cobre (viga, pilar, sapata/bloco, estaca e laje). */
export function ehElementoDetalhavel(e: unknown): e is ElementoEstrutural {
  const el = e as Parameters<typeof isBeam>[0];
  return isBeam(el) || isColumn(el) || isFooting(el) || isPile(el) || isSlab(el);
}

export type EstadoDetalhe = 'atualizado' | 'desatualizado' | 'naoGerado';

/** Registro do último detalhe gerado, ligado ao próprio objeto do elemento (cache por objeto do gerador). */
interface RegistroDetalhe {
  resultado: DetalheElemento;
  deps: readonly unknown[];
  assinatura: string;
}

const GERADOS = new WeakMap<ElementoEstrutural, RegistroDetalhe>();

let geracoes = 0;
let versao = 0;
const ouvintes = new Set<() => void>();

/** Assina a mudança dos registros de detalhamento (o navegador atualiza o indicador sem recalcular). */
export function assinarDetalhamento(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

/** Versão monotônica dos registros; serve de snapshot para `useSyncExternalStore`. */
export function versaoDetalhamento(): number {
  return versao;
}

/** Avisa os assinantes que um detalhe foi gerado ou atualizado. */
export function notificarDetalhamento(): void {
  versao += 1;
  for (const ouvinte of ouvintes) ouvinte();
}

/** Quantidade de chamadas ao gerador (instrumentação dos testes de fluidez). */
export function estatisticasDetalhamento(): { geracoes: number } {
  return { geracoes };
}

export function zerarEstatisticasDetalhamento(): void {
  geracoes = 0;
}

/** Marca estrutural exibida: a automática do projeto (L1, L2…), a marca, o `mark` ou o id sem projeto. */
export function marcaDoElementoDetalhavel(elemento: ElementoEstrutural, project?: Project): string {
  if (project) {
    const auto = marcasDeExibicao(project).get(elemento.id);
    if (auto) return auto;
  }
  const marca = typeof elemento.marca === 'string' ? elemento.marca.trim() : '';
  if (marca !== '') return marca;
  const mark = typeof (elemento as { mark?: unknown }).mark === 'string' ? (elemento as { mark: string }).mark.trim() : '';
  return mark || elemento.id;
}

/** Tipo detalhável do elemento (viga, pilar, sapata, bloco, estaca, laje), ou null para os demais. */
export function tipoDetalhavelDoElemento(project: Project, elemento: ElementoEstrutural): TipoDetalhamento | null {
  if (isBeam(elemento)) return 'viga';
  if (isColumn(elemento)) return 'pilar';
  if (isFooting(elemento)) return footingTypeMap(project)[elemento.typeId]?.shape === 'blocoEstaca' ? 'bloco' : 'sapata';
  if (isPile(elemento)) return 'estaca';
  if (isSlab(elemento)) return 'laje';
  return null;
}

/** Elementos estruturais detalháveis do projeto na ordem natural (`order`, depois id), sem gerar nenhum desenho. */
export function listarDetalhamentos(project: Project): ItemDetalhamento[] {
  const out: ItemDetalhamento[] = [];
  for (const e of Object.values(project.elements)) {
    if (!e || !ehElementoDetalhavel(e)) continue;
    const tipo = tipoDetalhavelDoElemento(project, e);
    if (!tipo) continue;
    out.push({ id: e.id, tipo, marca: marcaDoElementoDetalhavel(e, project), elemento: e });
  }
  out.sort((a, b) => (a.elemento.order ?? 0) - (b.elemento.order ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

/** Dependências baratas lidas pelo gerador (referências dos objetos; nada é recalculado). */
function depsDoElemento(project: Project, elemento: ElementoEstrutural): readonly unknown[] {
  const tipo = tipoDetalhavelDoElemento(project, elemento);
  if (tipo === 'viga' && isBeam(elemento)) {
    // Os apoios intermediários (pilares e vigas de apoio) mudam o desenho: mover/remover um deles deixa o detalhe desatualizado.
    const apoios = apoiosIntermediariosDaViga(project, elemento).map((a) => `${a.id}@${a.s.toFixed(3)}`).join('|');
    return [findBeamType(project, elemento.typeId), project.levels, project.columnTypes, apoios];
  }
  if (tipo === 'pilar' && isColumn(elemento)) return [findColumnType(project, elemento.typeId), project.levels];
  if (tipo === 'estaca' && isPile(elemento)) return [findPileType(project, elemento.typeId), project.levels];
  if (tipo === 'laje' && isSlab(elemento)) return [project.slabTypes[elemento.typeId], project.levels, grausDirecaoLaje(project, elemento)];
  if (tipo === 'bloco' && isFooting(elemento)) {
    const ft = findFootingType(project, elemento.typeId);
    const pilares = (ft.piles ?? []).map((p) => project.pileTypes?.[p.pileTypeId]);
    return [ft, project.levels, ...pilares];
  }
  if (isFooting(elemento)) {
    const ft = findFootingType(project, elemento.typeId);
    const coluna = elemento.columnId ? project.elements[elemento.columnId] : undefined;
    return [ft, coluna, project.levels, project.columnTypes];
  }
  return [project.levels];
}

function depsIguais(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
}

/**
 * Peças já desenhadas nesta sessão: editar uma delas cria um objeto novo e é isso que a marca como desatualizada. A
 * chave é o mapa de materiais, que atravessa as edições de elementos e muda quando outro projeto é aberto.
 */
const JA_GERADOS = new WeakMap<object, Set<Id>>();

/**
 * Estado do detalhe sem gerar nada: atualizado quando o mesmo objeto do elemento e as dependências que o gerador lê
 * continuam os do último desenho; qualquer edição no elemento cria um objeto novo e o item fica desatualizado.
 */
export function estadoDetalhe(project: Project, elementoId: Id): EstadoDetalhe {
  const e = project.elements[elementoId];
  if (!e || !ehElementoDetalhavel(e)) return 'desatualizado';
  const reg = GERADOS.get(e);
  // nunca desenhado não é "desatualizado" (o desenho sai do modelo quando pedido); já desenhado e editado depois é
  if (!reg) return JA_GERADOS.get(project.materials)?.has(elementoId) ? 'desatualizado' : 'naoGerado';
  return depsIguais(reg.deps, depsDoElemento(project, e)) ? 'atualizado' : 'desatualizado';
}

/** Chamadas ao gerador do módulo, conforme a categoria estrutural. */
function gerarDoElemento(project: Project, elemento: ElementoEstrutural, tipo: TipoDetalhamento, opcoes: OpcoesDetalhe): DetalheElemento {
  geracoes += 1;
  switch (tipo) {
    case 'viga':
      return detalharViga(project, elemento.id, opcoes);
    case 'pilar':
      return detalharPilar(project, elemento.id, opcoes);
    case 'sapata':
      return detalharSapata(project, elemento.id, opcoes);
    case 'bloco':
      return detalharBloco(project, elemento.id, opcoes);
    case 'estaca':
      return detalharEstaca(project, elemento.id, opcoes);
    case 'laje':
      return detalharLaje(project, elemento.id, opcoes);
  }
}

/**
 * Gera (ou reutiliza pelo cache do gerador) o detalhamento de um elemento. Só é chamado ao abrir a aba ou ao pedir
 * "Atualizar"; o navegador e o pan/zoom nunca passam por aqui. Registra o resultado para o indicador de estado.
 */
export function gerarDetalhe(store: ProjectStore, elementoId: Id, opcoes: OpcoesDetalhe = {}, forcar = false): DetalheElemento | null {
  const project = store.project;
  const e = project.elements[elementoId];
  if (!e || !ehElementoDetalhavel(e)) return null;
  const tipo = tipoDetalhavelDoElemento(project, e);
  if (!tipo) return null;
  const deps = depsDoElemento(project, e);
  // Penas do projeto: só o que mudou em relação ao padrão entra (e na assinatura, para o cache refazer ao mudar a pena).
  const ajustes = ajustesDePenas(penTableOf(project), opcoes.perfil ?? 'mono');
  const coresTraco = coresDasPenas(ajustes);
  const assinatura = `${opcoes.lang ?? project.lang ?? 'pt'}|${opcoes.perfil ?? 'mono'}|${JSON.stringify(ajustes)}|${opcoes.escalaElevacao ?? 0}|${opcoes.escalaCorte ?? 0}|${(opcoes.marcasIguais ?? []).join('=')}|${opcoes.perdaPct ?? 0}`;
  const anterior = GERADOS.get(e);
  if (!forcar && anterior && anterior.assinatura === assinatura && depsIguais(anterior.deps, deps)) return anterior.resultado;
  const opcoesComCores: OpcoesDetalhe = Object.keys(coresTraco).length > 0 ? { ...opcoes, coresTraco } : opcoes;
  const resultado = aplicarPenas(gerarDoElemento(project, e, tipo, opcoesComCores), ajustes);
  GERADOS.set(e, { resultado, deps, assinatura });
  const gerados = JA_GERADOS.get(project.materials) ?? new Set<Id>();
  JA_GERADOS.set(project.materials, gerados.add(elementoId));
  return resultado;
}

/** Texto legível de um código de aviso do gerador. */
export function avisoDetalhamento(codigo: string, traduzir: (chave: 'det031_aviso_sem_armadura' | 'det031_aviso_nao_suportado' | 'det031_aviso_negativa_sem_apoio' | 'det031_aviso_negativa_apoio_movido') => string): string {
  if (codigo === 'sem-armadura') return traduzir('det031_aviso_sem_armadura');
  if (codigo === 'negativa-sem-apoio') return traduzir('det031_aviso_negativa_sem_apoio');
  if (codigo === 'negativa-apoio-movido') return traduzir('det031_aviso_negativa_apoio_movido');
  if (codigo.startsWith('nao-e-')) return traduzir('det031_aviso_nao_suportado');
  return codigo;
}
