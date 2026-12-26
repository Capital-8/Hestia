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
  isStair,
  penTableOf,
  type ElementoEstrutural,
  type Stair,
  type Id,
  type Project,
  type ProjectStore,
  ehEscadaDeRampa,
  projetoComRampas,
} from '@hestia/model';
import {
  ajustesDePenas,
  aplicarPenas,
  blocosDaPrancha,
  configuracaoEscalasDaPeca,
  coresDasPenas,
  detalharBloco,
  detalharEstaca,
  detalharLaje,
  detalharPilar,
  detalharSapata,
  detalharEscada,
  detalharViga,
  escalaPropriaDoDesenho,
  escalasDetalhamentoDaPeca,
  opcoesComEscalasDaPeca,
  opcoesComEscalasDoDesenho,
  marcasDeExibicao,
  type DetalheElemento,
  type OpcoesDetalhe,
} from '@hestia/render';

/** Categoria estrutural detalhável no navegador e na aba de desenho. */
export type TipoDetalhamento = 'viga' | 'pilar' | 'sapata' | 'bloco' | 'estaca' | 'laje' | 'escada' | 'rampa';

export interface ItemDetalhamento {
  id: Id;
  tipo: TipoDetalhamento;
  marca: string;
  elemento: ElementoEstrutural | Stair;
}

/** Tipos estruturais que o detalhamento cobre (viga, pilar, sapata/bloco, estaca e laje). */
export function ehElementoDetalhavel(e: unknown): e is ElementoEstrutural | Stair {
  const el = e as Parameters<typeof isBeam>[0];
  return isBeam(el) || isColumn(el) || isFooting(el) || isPile(el) || isSlab(el) || isStair(el);
}

export type EstadoDetalhe = 'atualizado' | 'desatualizado' | 'naoGerado';

/** Registro do último detalhe gerado, ligado ao próprio objeto do elemento (cache por objeto do gerador). */
interface RegistroDetalhe {
  resultado: DetalheElemento;
  deps: readonly unknown[];
  assinatura: string;
  escalas: string;
}

function chaveEscalasDaPeca(project: Project, elementoId: Id): string {
  const e = escalasDetalhamentoDaPeca(project, elementoId);
  const desenhos = configuracaoEscalasDaPeca(project, elementoId).desenhos ?? null;
  return `${e.elevacao ?? ''}|${e.corte ?? ''}|${e.forma ?? ''}|${e.ganchos ?? ''}|${e.planta ?? ''}|${JSON.stringify(desenhos)}`;
}

const GERADOS = new WeakMap<ElementoEstrutural | Stair, RegistroDetalhe>();
/** Cache por escala/assinatura (limitado) para voltar a uma escala já gerada sem refazer o desenho. */
const GERADOS_POR_ASSINATURA = new WeakMap<ElementoEstrutural | Stair, Map<string, RegistroDetalhe>>();
const MAX_POR_ASSINATURA = 16;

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
export function marcaDoElementoDetalhavel(elemento: ElementoEstrutural | Stair, project?: Project): string {
  if (project) {
    const auto = marcasDeExibicao(project).get(elemento.id);
    if (auto) return auto;
  }
  const marca = typeof (elemento as { marca?: unknown }).marca === 'string' ? ((elemento as { marca: string }).marca).trim() : '';
  if (marca !== '') return marca;
  const mark = typeof (elemento as { mark?: unknown }).mark === 'string' ? (elemento as { mark: string }).mark.trim() : '';
  return mark || elemento.id;
}

/** Tipo detalhável do elemento (viga, pilar, sapata, bloco, estaca, laje), ou null para os demais. */
export function tipoDetalhavelDoElemento(project: Project, elemento: ElementoEstrutural | Stair): TipoDetalhamento | null {
  if (isBeam(elemento)) return 'viga';
  if (isColumn(elemento)) return 'pilar';
  if (isFooting(elemento)) return footingTypeMap(project)[elemento.typeId]?.shape === 'blocoEstaca' ? 'bloco' : 'sapata';
  if (isPile(elemento)) return 'estaca';
  if (isSlab(elemento)) {
    const tipo = project.slabTypes[elemento.typeId];
    if (!tipo) return 'laje';
    // Claraboia e demais lajes sem camada estrutural (ex.: só vidro/acabamento) não entram na lista de detalhamentos.
    const estrutural = tipo.estrutural === true || tipo.layers.some((l) => l.function === 'structure');
    return estrutural ? 'laje' : null;
  }
  if (isStair(elemento)) return ehEscadaDeRampa(elemento) ? 'rampa' : 'escada';
  return null;
}

/** Elementos estruturais detalháveis do projeto na ordem natural (`order`, depois id), sem gerar nenhum desenho. */
export function listarDetalhamentos(project: Project): ItemDetalhamento[] {
  // As rampas retas entram como escadas sem degraus.
  project = projetoComRampas(project);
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
function depsDoElemento(project: Project, elemento: ElementoEstrutural | Stair): readonly unknown[] {
  const tipo = tipoDetalhavelDoElemento(project, elemento);
  if (tipo === 'viga' && isBeam(elemento)) {
    // Os apoios intermediários (pilares e vigas de apoio) mudam o desenho: mover/remover um deles deixa o detalhe desatualizado.
    const apoios = apoiosIntermediariosDaViga(project, elemento).map((a) => `${a.id}@${a.s.toFixed(3)}`).join('|'); // units-ok: assinatura de cache dos apoios, nunca exibida
    return [findBeamType(project, elemento.typeId), project.levels, project.columnTypes, apoios];
  }
  if (tipo === 'pilar' && isColumn(elemento)) return [findColumnType(project, elemento.typeId), project.levels];
  if (tipo === 'estaca' && isPile(elemento)) return [findPileType(project, elemento.typeId), project.levels];
  if (tipo === 'laje' && isSlab(elemento)) return [project.slabTypes[elemento.typeId], project.levels, grausDirecaoLaje(project, elemento)];
  if ((tipo === 'escada' || tipo === 'rampa') && isStair(elemento)) return [project.stairTypes[elemento.typeId], project.levels, elemento.components];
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
  project = projetoComRampas(project);
  const e = project.elements[elementoId];
  if (!e || !ehElementoDetalhavel(e)) return 'desatualizado';
  const reg = GERADOS.get(e);
  // nunca desenhado não é "desatualizado" (o desenho sai do modelo quando pedido); já desenhado e editado depois é
  if (!reg) return JA_GERADOS.get(project.materials)?.has(elementoId) ? 'desatualizado' : 'naoGerado';
  return depsIguais(reg.deps, depsDoElemento(project, e)) && reg.escalas === chaveEscalasDaPeca(project, elementoId) ? 'atualizado' : 'desatualizado';
}

/**
 * Um desenho da peça pode ter escala própria (o "só este desenho" da prancha). O conjunto é regerado na escala do
 * bloco e, para os desenhos com escala própria, o bloco é substituído pelo regerado naquela escala.
 */
function comEscalasPropriasDosDesenhos(
  project: Project,
  elemento: ElementoEstrutural | Stair,
  tipo: TipoDetalhamento,
  base: DetalheElemento,
  opcoes: OpcoesDetalhe,
): DetalheElemento {
  const desenhosCfg = configuracaoEscalasDaPeca(project, elemento.id).desenhos;
  if (!desenhosCfg || Object.keys(desenhosCfg).length === 0) return base;
  const desenhos: DetalheElemento['desenhos'] = [];
  let mudou = false;
  for (const b of blocosDaPrancha(base)) {
    if (escalaPropriaDoDesenho(project, elemento.id, b.desenho) === undefined) {
      desenhos.push(...b.desenhos);
      continue;
    }
    const regerado = gerarDoElemento(project, elemento, tipo, opcoesComEscalasDoDesenho(project, elemento.id, b.desenho, opcoes));
    const bloco = blocosDaPrancha(regerado).find((x) => x.desenho === b.desenho);
    desenhos.push(...(bloco?.desenhos ?? b.desenhos));
    mudou = true;
  }
  if (!mudou) return base;
  const { composicao: _composicao, ...resto } = base;
  return { ...resto, desenhos };
}

/** Chamadas ao gerador do módulo, conforme a categoria estrutural. */
function gerarDoElemento(project: Project, elemento: ElementoEstrutural | Stair, tipo: TipoDetalhamento, opcoes: OpcoesDetalhe): DetalheElemento {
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
    case 'escada':
    case 'rampa':
      return detalharEscada(project, elemento.id, opcoes);
  }
}

/**
 * Gera (ou reutiliza pelo cache do gerador) o detalhamento de um elemento. Só é chamado ao abrir a aba ou ao pedir
 * "Atualizar"; o navegador e o pan/zoom nunca passam por aqui. Registra o resultado para o indicador de estado.
 */
export function gerarDetalhe(store: ProjectStore, elementoId: Id, opcoes: OpcoesDetalhe = {}, forcar = false): DetalheElemento | null {
  const project = projetoComRampas(store.project);
  const e = project.elements[elementoId];
  if (!e || !ehElementoDetalhavel(e)) return null;
  const tipo = tipoDetalhavelDoElemento(project, e);
  if (!tipo) return null;
  const deps = depsDoElemento(project, e);
  // Penas do projeto: só o que mudou em relação ao padrão entra (e na assinatura, para o cache refazer ao mudar a pena).
  const ajustes = ajustesDePenas(penTableOf(project), opcoes.perfil ?? 'mono');
  const coresTraco = coresDasPenas(ajustes);
  const efetivas = opcoesComEscalasDaPeca(project, elementoId, opcoes);
  const escalas = chaveEscalasDaPeca(project, elementoId);
  const assinatura = `${efetivas.lang ?? project.lang ?? 'pt'}|${efetivas.perfil ?? 'mono'}|${JSON.stringify(ajustes)}|${efetivas.escalaElevacao ?? 0}|${efetivas.escalaCorte ?? 0}|${efetivas.escalaForma ?? 0}|${efetivas.escalaGanchos ?? 0}|${efetivas.escalaPlanta ?? 0}|${(efetivas.marcasIguais ?? []).join('=')}|${efetivas.perdaPct ?? 0}|${escalas}`;
  const anterior = GERADOS.get(e);
  if (!forcar && anterior && anterior.assinatura === assinatura && depsIguais(anterior.deps, deps)) return anterior.resultado;
  if (!forcar) {
    const cache = GERADOS_POR_ASSINATURA.get(e);
    const salvo = cache?.get(assinatura);
    if (salvo && depsIguais(salvo.deps, deps)) {
      GERADOS.set(e, salvo);
      return salvo.resultado;
    }
  }
  const opcoesComCores: OpcoesDetalhe = Object.keys(coresTraco).length > 0 ? { ...efetivas, coresTraco } : efetivas;
  const base = gerarDoElemento(project, e, tipo, opcoesComCores);
  const resultado = aplicarPenas(comEscalasPropriasDosDesenhos(project, e, tipo, base, opcoesComCores), ajustes);
  const registro: RegistroDetalhe = { resultado, deps, assinatura, escalas };
  GERADOS.set(e, registro);
  if (!forcar) {
    let cache = GERADOS_POR_ASSINATURA.get(e);
    if (!cache) {
      cache = new Map();
      GERADOS_POR_ASSINATURA.set(e, cache);
    }
    cache.delete(assinatura);
    cache.set(assinatura, registro);
    while (cache.size > MAX_POR_ASSINATURA) {
      const primeira = cache.keys().next().value;
      if (primeira === undefined) break;
      cache.delete(primeira);
    }
  }
  const gerados = JA_GERADOS.get(project.materials) ?? new Set<Id>();
  JA_GERADOS.set(project.materials, gerados.add(elementoId));
  return resultado;
}

/** Texto legível de um código de aviso do gerador. */
export function avisoDetalhamento(codigo: string, traduzir: (chave: 'det031_aviso_sem_armadura' | 'det031_aviso_sem_arranque' | 'det031_aviso_nao_suportado' | 'det031_aviso_negativa_sem_apoio' | 'det031_aviso_negativa_apoio_movido' | 'det031_aviso_escada_leque' | 'det031_aviso_rampa_nao_reta' | 'det031_aviso_escada_negativa_repetida') => string): string {
  if (codigo === 'sem-armadura') return traduzir('det031_aviso_sem_armadura');
  if (codigo === 'sem-arranque') return traduzir('det031_aviso_sem_arranque');
  if (codigo === 'negativa-escada-repetida') return traduzir('det031_aviso_escada_negativa_repetida');
  if (codigo === 'escada-leque-caracol') return traduzir('det031_aviso_escada_leque');
  if (codigo === 'rampa-nao-reta') return traduzir('det031_aviso_rampa_nao_reta');
  if (codigo === 'negativa-sem-apoio') return traduzir('det031_aviso_negativa_sem_apoio');
  if (codigo === 'negativa-apoio-movido') return traduzir('det031_aviso_negativa_apoio_movido');
  if (codigo.startsWith('nao-e-')) return traduzir('det031_aviso_nao_suportado');
  return codigo;
}
