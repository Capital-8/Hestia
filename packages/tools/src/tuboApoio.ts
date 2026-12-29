import type { Vec2 } from '@hestia/geom';
import { categoriaDaFamilia, comprimentoDoSegmento, dnNominalDaPorta, encaixarLigacoes, ligacoesDoComponenteNoMundo, regrasDeTracadoDoTuboParaDn, regrasDoTuboParaDn, resolverComponente, resolverFamiliaEmCache, type LigacaoNoMundo, type LigacaoResolvida, type PontoSegmento, type RegrasConexao, type SecaoDuto } from '@hestia/engine';
import { formatQuantity, isComponent, tentar, unitsOf, type Familia, type Id, type Project, type Valor } from '@hestia/model';
import type { PreviewItem } from './types.ts';

/* Apoio do traçado de tubulação (extraído do `tuboTool.ts` na ficha C3, para a ferramenta Eletroduto reaproveitar o motor sem duplicar). */

/** DN nominal (mm) de uma ligação no mundo: o declarado pela família ou, sem ele, a medida da seção. */
export function dnDaPortaNoMundo(l: Pick<LigacaoResolvida, 'diametro'> & { dnNominal?: number }): number {
  return typeof l.dnNominal === 'number' ? l.dnNominal : Math.round(l.diametro * 1000);
}

/**
 * As duas pontas do tubo: a ligação do início (menor z local) e a do fim (maior z local). O DN nominal pode vir da família ou
 * do painel da ferramenta (o trecho em curso nasce com o DN escolhido, como as portas no mundo).
 */
export interface PontasDoTubo {
  inicio: LigacaoResolvida & { dnNominal?: number };
  fim: LigacaoResolvida & { dnNominal?: number };
}

/** Contexto da ferramenta: a família do tubo e as pontas dela. */
export interface ContextoTraco {
  familia: Familia;
  pontas: PontasDoTubo;
  /**
   * Traçado de Tubo (não Eletroduto): num tipo `semConexoes` com peças rígidas na biblioteca (corrugado, ficha 031), usa essas
   * peças. A ferramenta Eletroduto continua no modo flexível, sem peças.
   */
  conexoesCorrugado?: boolean;
  /** Duto: seção L × A (mm) do trecho em curso (redondo: L = A = diâmetro). */
  secaoDuto?: SecaoDuto;
}

/**
 * Família que é TUBO/eletroduto: pela categoria própria ou, numa família antiga de amostra sem tipo próprio, quando os corpos são
 * somente tubo. Corpos `tubo` de fiação de quadro não fazem do quadro um tubo; marcadores (`conexao_tubo`) continuam entrando.
 */
export function ehFamiliaDeTubo(f: Pick<Familia, 'categoria' | 'corpos'>): boolean {
  if (f.categoria === 'tubulacao' || f.categoria === 'eletroduto') return true;
  const corpos = f.corpos ?? [];
  if (!corpos.some((c) => c.papel === 'tubo')) return false;
  return f.categoria === 'conexao_tubo' || corpos.every((c) => c.papel === 'tubo');
}

/**
 * Família que é um TRECHO de tubo/eletroduto pela categoria própria (ou família antiga de trecho cujos corpos são só `tubo`).
 * Marcadores e peças que também têm corpo `tubo` (prumada, luva...) não entram: são PORTA de encaixe e recebem redução, como
 * qualquer aparelho; fiação de quadro também não converte o quadro em trecho. Conexões do tipo (curva, luva, tê...) também
 * não são trecho mesmo quando a família usa a mesma categoria de disciplina do tubo (caso das famílias elétricas do catálogo).
 */
export function ehFamiliaDeTrechoDeTubo(f: Pick<Familia, 'id' | 'categoria' | 'corpos'>): boolean {
  if (categoriaDaFamilia(f.id) !== null) return false;
  if (f.categoria === 'conexao_tubo') return false;
  const corpos = f.corpos ?? [];
  // Família antiga de conexão (curva, luva, tê) fora das regras: todos os corpos são de conexão, não de trecho.
  if (corpos.length > 0 && corpos.every((c) => c.papel === 'conexao')) return false;
  if (f.categoria === 'tubulacao' || f.categoria === 'eletroduto') return true;
  return corpos.length > 0 && corpos.every((c) => c.papel === 'tubo');
}

/** A porta deste componente aceita receber um tubo de DN diferente (há encaixe por redução)? Tudo que não é tubo/eletroduto. */
export function podeEncaixeDnNaPorta(p: Project, componentId: Id): boolean {
  const c = p.elements[componentId];
  if (!isComponent(c)) return false;
  const fam = p.componentFamilies?.[c.familyId];
  return fam !== undefined && !ehFamiliaDeTubo(fam);
}

/** Regras de conexão do trecho: as do tipo de tubulação da família para o DN, com as edições do projeto (ficha M30), ou as fixas do domínio; null se não há. */
const REGRAS_DO_DOMINIO = new WeakMap<Project, Map<string, RegrasConexao | null>>();

export function regrasDoDominio(ctx: ContextoTraco, p: Project, dn: number): RegrasConexao | null {
  const chave = `${ctx.familia.id}|${ctx.pontas.inicio.dominio}|${dn}|${ctx.conexoesCorrugado === true ? 'r' : 'f'}`;
  let porChave = REGRAS_DO_DOMINIO.get(p);
  if (!porChave) {
    porChave = new Map();
    REGRAS_DO_DOMINIO.set(p, porChave);
  }
  if (porChave.has(chave)) return porChave.get(chave) ?? null;
  const regras = ctx.conexoesCorrugado === true ? regrasDeTracadoDoTuboParaDn(ctx.familia.id, ctx.pontas.inicio.dominio, dn, p) : regrasDoTuboParaDn(ctx.familia.id, ctx.pontas.inicio.dominio, dn, p);
  porChave.set(chave, regras);
  return regras;
}

/** Verdadeiro se o projeto tem alguma família de conexão (não o tubo) das regras. */
export function temConexoes(p: Project, r: RegrasConexao): boolean {
  return Object.entries(r).some(([k, id]) => k !== 'tubo' && id !== '' && p.componentFamilies?.[id] !== undefined);
}

/** Ligação aberta de uma instância do projeto, já no mundo. */
export interface LigacaoAberta {
  componentId: Id;
  lig: LigacaoNoMundo;
}

/**
 * DN nominal (mm) da porta, para o eletroduto nascer no DN da porta (decisão do dono 11/12): a porta resolvida já traz o DN quando a
 * família o declara; senão vale o DN da instância (caixa 4×2 de parede, por exemplo, tem porta medida pelo `De` do tipo, mas o DN
 * nominal da entrada é o `DN` da instância). Só sem DN nenhum cai no diâmetro medido do conector.
 */
export function dnNominalDaPonta(p: Project, l: LigacaoAberta): number {
  if (typeof l.lig.dnNominal === 'number') return l.lig.dnNominal;
  const c = p.elements[l.componentId];
  if (isComponent(c)) {
    const res = resolverComponente(p, c);
    const daPorta = dnNominalDaPorta(res, l.lig);
    if (typeof daPorta === 'number') return daPorta;
    // Porta com diâmetro próprio (entrada de ralo/caixa, por exemplo): vale a medida da própria porta, não o DN da instância.
    const medida = Math.round(l.lig.diametro * 1000);
    if (medida > 0) return medida;
    const dn = res.env.DN;
    if (typeof dn === 'number' && Number.isFinite(dn) && dn > 0) return dn;
  }
  return Math.round(l.lig.diametro * 1000);
}

/** Número de um valor de tipo/parâmetro: literal numérico ou expressão avaliada pelo avaliador da biblioteca. */
function numeroDoValor(v: Valor | undefined, padrao: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const r = tentar(v, {});
    if (r.ok && typeof r.valor === 'number' && Number.isFinite(r.valor)) return r.valor;
  }
  return padrao;
}

/** Seção real do duto pela família e pelas opções (redondo: diâmetro em DN; retangular: largura × altura). */
export function secaoDoDuto(familia: Pick<Familia, 'id' | 'categoria' | 'tipos' | 'tipoPadrao'>, opcoes: { dn?: number; dutoLargura?: number; dutoAltura?: number }): SecaoDuto | undefined {
  if (familia.categoria !== 'duto') return undefined;
  if (/retangular/i.test(familia.id)) {
    const tipoPadrao = familia.tipos.find((t) => t.id === familia.tipoPadrao);
    const lPadrao = numeroDoValor(tipoPadrao?.valores.L, 300);
    const aPadrao = numeroDoValor(tipoPadrao?.valores.A, 200);
    // Sem largura/altura explícitas, um DN que casa com a largura de um tipo padrão do duto escolhe aquele tipo (conveniência do painel único).
    const porDn = opcoes.dn !== undefined && opcoes.dn > 0 ? familia.tipos.find((t) => numeroDoValor(t.valores.L, NaN) === opcoes.dn) : undefined;
    const L = opcoes.dutoLargura ?? (porDn ? numeroDoValor(porDn.valores.L, lPadrao) : lPadrao);
    const A = opcoes.dutoAltura ?? (porDn ? numeroDoValor(porDn.valores.A, aPadrao) : aPadrao);
    return { L, A };
  }
  const d = opcoes.dn !== undefined && opcoes.dn > 0 ? opcoes.dn : 200;
  return { L: d, A: d };
}

/** Pontas da família para o DN pedido (resolve com `L`/`P` de 1 m só para achar as posições); null se não tem duas ligações. */
export function pontasDoTubo(familia: Familia, dn: number, secao?: SecaoDuto): PontasDoTubo | null {
  const valores = familia.categoria === 'duto'
    ? (() => {
        const s = secao ?? (() => {
          const tipoPadrao = familia.tipos.find((t) => t.id === familia.tipoPadrao);
          const retangular = /retangular/i.test(familia.id);
          const L = retangular ? numeroDoValor(tipoPadrao?.valores.L, 300) : (dn > 0 ? dn : 200);
          const A = retangular ? numeroDoValor(tipoPadrao?.valores.A, 200) : L;
          return { L, A };
        })();
        return { L: s.L, A: s.A, P: 1000 };
      })()
    : { DN: dn, L: 1000 };
  const comp = resolverFamiliaEmCache(familia, { valores });
  const ligs = [...comp.ligacoes ?? []].sort((a, b) => a.posicao[2] - b.posicao[2]);
  const inicio = ligs[0];
  const fim = ligs[ligs.length - 1];
  return ligs.length >= 2 && inicio && fim ? { inicio, fim } : null;
}

/**
 * Tira da lista a porta onde o trecho em curso começa (`origem`, xyz): ela ainda está sem ligação gravada, mas um trecho não termina
 * no próprio início. Sem isso, clicar no mesmo ponto em planta com outra cota (a prumada) pegava a ponta do trecho anterior e dava
 * "os dois pontos coincidem" (ficha F3).
 */
export function semOrigem(abertas: LigacaoAberta[], origem: readonly number[] | undefined): LigacaoAberta[] {
  if (!origem) return abertas;
  return abertas.filter((c) => Math.hypot(c.lig.posicaoMundo[0] - (origem[0] ?? 0), c.lig.posicaoMundo[1] - (origem[1] ?? 0), c.lig.posicaoMundo[2] - (origem[2] ?? 0)) > 1e-4);
}

/** Ligações abertas por projeto (N4): o mouse pedia a lista a cada movimento; o projeto novo a cada comando invalida sozinho. */
const ABERTAS = new WeakMap<Project, LigacaoAberta[]>();

/** Índice das ligações abertas por sistema/domínio: o snap filtra pelo sistema antes de olhar a geometria. */
const ABERTAS_POR_DOMINIO = new WeakMap<Project, Map<string, LigacaoAberta[]>>();

/** Ligações abertas (sem conexão) de todas as instâncias do projeto, no mundo. */
export function ligacoesAbertas(p: Project): LigacaoAberta[] {
  const guardada = ABERTAS.get(p);
  if (guardada) return guardada;
  const saida: LigacaoAberta[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || !p.componentFamilies?.[e.familyId]?.ligacoes?.length) continue;
    for (const lig of ligacoesDoComponenteNoMundo(resolverComponente(p, e), e)) {
      if (e.ligacoes?.[lig.id] === undefined) saida.push({ componentId: e.id, lig });
    }
  }
  ABERTAS.set(p, saida);
  return saida;
}

/** Ligações abertas do sistema/domínio `dominio` (lista guardada por projeto; nunca refiltra a cada movimento do mouse). */
export function ligacoesAbertasDoDominio(p: Project, dominio: string): LigacaoAberta[] {
  let mapa = ABERTAS_POR_DOMINIO.get(p);
  if (!mapa) {
    mapa = new Map();
    ABERTAS_POR_DOMINIO.set(p, mapa);
  }
  const guardada = mapa.get(dominio);
  if (guardada) return guardada;
  const lista = ligacoesAbertas(p).filter((l) => l.lig.dominio === dominio);
  mapa.set(dominio, lista);
  return lista;
}

/** Domínio/sistema da porta `ligacaoId` do componente `componentId`, ou `null` se a porta não existe. */
export function dominioDaPorta(p: Project, componentId: Id, ligacaoId: string): string | null {
  const c = p.elements[componentId];
  if (!isComponent(c)) return null;
  const fam = p.componentFamilies?.[c.familyId];
  const declarada = fam?.ligacoes?.find((l) => l.id === ligacaoId)?.dominio;
  if (declarada) return declarada;
  return resolverComponente(p, c).ligacoes?.find((l) => l.id === ligacaoId)?.dominio ?? null;
}

/**
 * Ligação aberta mais próxima de `(x, y)` que casa com a ponta do tubo (domínio, seção, DN e fluxo, por `encaixarLigacoes`).
 * Em planta o z do cursor é desconhecido: a distância usa o z da própria candidata. A direção do tubo ainda não existe (depende
 * do outro ponto), então a ponta é posta de frente para a candidata; `bitolaLivre` (há redução no projeto) ignora o DN.
 * Empate de posição: a bitola e o sistema da porta valem mais que a cota (numa caixa 4x2 com interruptor dentro, a porta DN 20 do
 * interruptor fica no mesmo ponto da porta DN 25 da caixa; a ferramenta ativa prefere a que casa com o DN/sistema dela).
 */
export function ligacaoProxima(
  x: number,
  y: number,
  ponta: LigacaoResolvida,
  abertas: LigacaoAberta[],
  tolerancia: number,
  bitolaLivre = false,
  zRef?: number,
  aceitaDnDiferente?: (componentId: Id) => boolean,
): LigacaoAberta | null {
  const mesmoDiametro = (c: LigacaoAberta): boolean => Math.abs(dnDaPortaNoMundo(c.lig) - dnDaPortaNoMundo(ponta)) <= 0.5;
  const mesmoSistema = (c: LigacaoAberta): boolean => c.lig.sistema === ponta.sistema;
  let melhor: LigacaoAberta | null = null;
  let melhorD = Infinity;
  // Empate em planta (topo e base de um dispositivo ficam no mesmo ponto): vale a de cota mais perto de `zRef` (a altura do ponto na ferramenta).
  const dz = (c: LigacaoAberta): number => (zRef === undefined ? 0 : Math.abs(c.lig.posicaoMundo[2] - zRef));
  for (const c of abertas) {
    if (c.lig.dominio !== ponta.dominio) continue;
    if (Math.abs(c.lig.posicaoMundo[0] - x) > tolerancia || Math.abs(c.lig.posicaoMundo[1] - y) > tolerancia) continue;
    const livre = bitolaLivre || aceitaDnDiferente?.(c.componentId) === true;
    // Bitola livre (há redução no projeto): o DN nominal da ponta em curso também cede ao da porta, senão a comparação por DN
    // recusaria justamente o encontro que a redução existe para resolver.
    const alvo: LigacaoNoMundo = { ...ponta, ...(livre ? { diametro: c.lig.diametro, dnNominal: c.lig.dnNominal } : {}), posicaoMundo: [x, y, c.lig.posicaoMundo[2]], direcaoMundo: [-c.lig.direcaoMundo[0], -c.lig.direcaoMundo[1], -c.lig.direcaoMundo[2]] };
    const r = encaixarLigacoes(alvo, [c.lig], tolerancia);
    if (r === null) continue;
    const d = Math.hypot(r.deslocamento[0], r.deslocamento[1], r.deslocamento[2]);
    const melhorDn = melhor !== null && mesmoDiametro(melhor);
    const melhorSis = melhor !== null && mesmoSistema(melhor);
    const dn = mesmoDiametro(c);
    const sis = mesmoSistema(c);
    const empate = Math.abs(d - melhorD) <= 1e-9;
    const escolhe = d < melhorD - 1e-9
      || (empate && dn !== melhorDn && dn)
      || (empate && dn === melhorDn && sis !== melhorSis && sis)
      || (empate && dn === melhorDn && sis === melhorSis && melhor !== null && dz(c) < dz(melhor));
    if (escolhe) {
      melhor = c;
      melhorD = d;
    }
  }
  return melhor;
}

/** Fantasma do trecho: faixa de largura DN, eixo tracejado e o comprimento. */
export function fantasmaDoTrecho(p: Project, dn: number, a: PontoSegmento, b: PontoSegmento): PreviewItem[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const h = Math.hypot(dx, dy);
  const A: Vec2 = { x: a[0], y: a[1] };
  const B: Vec2 = { x: b[0], y: b[1] };
  const itens: PreviewItem[] = [{ kind: 'line', a: A, b: B, dashed: true }];
  if (h > 1e-9) {
    const m = dn / 2000;
    const nx = (-dy / h) * m;
    const ny = (dx / h) * m;
    itens.push({ kind: 'polygon', ring: [{ x: A.x + nx, y: A.y + ny }, { x: B.x + nx, y: B.y + ny }, { x: B.x - nx, y: B.y - ny }, { x: A.x - nx, y: A.y - ny }], dashed: true });
  }
  itens.push({ kind: 'label', at: { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, text: formatQuantity(unitsOf(p), 'length', comprimentoDoSegmento(a, b)) });
  return itens;
}
