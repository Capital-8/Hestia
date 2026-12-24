import { ehQuadro, isComponent, type CircuitoEletrico, type Component, type Id, type Project } from '@hestia/model';
import { dnNominalDaPorta, ligacaoNoMundo } from '../componentes/ligacoesEncaixe.ts';
import { resolverComponente } from '../componentes/instancia.ts';
import { interruptoresDoComando } from './comandos.ts';
import { caminhosDoQuadro } from './comprimentoCircuito.ts';
import { cotaHorizontal, dnDoEletroduto } from './eletrodutoFacil.ts';
import { tipoDoNoEletrico } from './redeEletrica.ts';
import { paredeDoPontoEletrico } from './eletrodutoEmbutido.ts';
import { calcularCaminhoPelaLaje, caminhoEmbutidoViavel } from './rotaLaje.ts';

/*
 * Ligar circuito ao quadro (ficha M54): planeja, SEM alterar o projeto, os trechos de eletroduto que faltam para cada ponto do
 * circuito chegar ao quadro. A rede física é compartilhada: um ponto (ou a caixa em que ele está) que já alcança o quadro por
 * eletroduto não ganha trecho novo, e cada trecho novo parte para a porta livre mais próxima de quem JÁ está ligado (o quadro
 * ou uma caixa ligada), então circuitos que passam pelo mesmo lugar reaproveitam o que existe. A gravação é da ferramenta
 * (`gravarLigacoes`, em `@hestia/tools`). Nada é criado sem a ação do usuário e nenhum ponto é sugerido.
 */

export interface PortaDeEletroduto {
  componentId: Id;
  ligacaoId: string;
  /** Posição no mundo (m). */
  xyz: [number, number, number];
  /** Direção unitária para fora da porta. */
  direcao: [number, number, number];
  /** DN nominal (mm) da porta: o da família/instância quando ela o declara; ausente = o diâmetro medido do conector. */
  dn?: number;
}

export interface RotaPlanejada {
  circuitoId: Id;
  /** Porta do ponto (ou da caixa dele) a ligar. */
  de: PortaDeEletroduto;
  /** Porta do quadro ou da caixa já ligada, a mais perto. */
  para: PortaDeEletroduto;
  /** DN (mm) do trecho desta rota: o DN nominal da porta de origem (igual ao da porta de destino quando casam). */
  dn?: number;
  /** Comprimento estimado (m) do traçado entre as duas portas; o gravado vem da rota M12. */
  distanciaM: number;
  /** Polilinha 3D: embutida na espessura quando a parede comporta; senão pela laje (sobe a `cotaM`, contorna portas/janelas, desce). */
  pontos?: [number, number, number][];
  /** Por que a rota saiu da parede: `parede_nao_comporta` quando a mesma parede não deu rota embutida (a interface traduz). */
  motivoLaje?: 'parede_nao_comporta';
}

export type MotivoSemCaminho = 'sem_quadro' | 'quadro_sem_porta' | 'sem_porta_livre' | 'nivel_diferente';

export interface PontoSemLigacao {
  circuitoId: Id;
  /** Ponto do circuito (dispositivo ou luminária). */
  componenteId: Id;
  motivo: MotivoSemCaminho;
}

export interface PlanoLigacao {
  circuitoId: Id;
  quadroId?: Id;
  rotas: RotaPlanejada[];
  /** Pontos que já alcançavam o quadro: nada a fazer. */
  jaLigados: Id[];
  semLigacao: PontoSemLigacao[];
  /** DN (mm) do eletroduto, pela nota (alimentador quando a ponta é o quadro). */
  dn: number;
  /** Cota (m) do trecho horizontal: topo da laje menos o desconto da nota. */
  cotaM: number;
}

export interface OpcoesLigacao {
  /** Quadro de destino; sem ele vale o do circuito, ou o único quadro do projeto. */
  quadroId?: Id;
  /**
   * Quantos circuitos um mesmo eletroduto novo pode levar antes de o traçado abrir outro a partir do quadro. Sem ele, todos
   * compartilham o caminho mais curto. Quando o quadro não tem mais porta livre, o limite cede (o aviso de ocupação mostra).
   */
  maxCircuitosPorTrecho?: number;
}

const UNIDADE: readonly [number, number, number] = [0, 0, 0];

function portasLivres(p: Project, c: Component): PortaDeEletroduto[] {
  const res = resolverComponente(p, c);
  return (res.ligacoes ?? [])
    .filter((l) => l.dominio === 'eletroduto' && c.ligacoes?.[l.id] === undefined)
    .map((l) => {
      const m = ligacaoNoMundo(l, c);
      const d = m.direcaoMundo;
      // O eletroduto nasce no DN nominal da porta: família que declara DN (quadro, caixa de parede) manda pelo DN da instância,
      // mesmo quando o diâmetro medido do conector é o `De` do tipo; sem DN nenhum, vale o diâmetro medido.
      const daPorta = dnNominalDaPorta(res, l);
      const dn = daPorta ?? (typeof res.env.DN === 'number' && res.env.DN > 0 ? res.env.DN : Math.round(l.diametro * 1000));
      return {
        componentId: c.id,
        ligacaoId: l.id,
        xyz: [m.posicaoMundo[0], m.posicaoMundo[1], m.posicaoMundo[2]] as [number, number, number],
        direcao: [d[0] ?? UNIDADE[0], d[1] ?? UNIDADE[1], d[2] ?? UNIDADE[2]] as [number, number, number],
        dn,
      };
    });
}

function comprimentoPolilinha(pts: readonly [number, number, number][]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    s += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return s;
}

/** Quantas curvas a polilinha tem (mudanças de direção entre trechos). */
function curvasDaPolilinha(pts: readonly [number, number, number][]): number {
  let curvas = 0;
  for (let i = 2; i < pts.length; i++) {
    const a = pts[i - 2]!;
    const b = pts[i - 1]!;
    const c = pts[i]!;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const nu = Math.hypot(u[0]!, u[1]!, u[2]!);
    const nv = Math.hypot(v[0]!, v[1]!, v[2]!);
    if (nu < 1e-9 || nv < 1e-9) continue;
    const dot = (u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / (nu * nv);
    if (Math.abs(dot) < 0.999) curvas += 1;
  }
  return curvas;
}

interface CandidatoDeRota {
  de: PortaDeEletroduto;
  para: PortaDeEletroduto;
  pontos: [number, number, number][];
  comprimento: number;
  curvas: number;
  embutida: boolean;
  motivoLaje?: 'parede_nao_comporta';
}

/**
 * Melhor par de portas (saída livre da caixa e entrada do quadro): primeiro as rotas EMBUTIDAS na espessura da parede; só se
 * nenhuma existir a escolha passa para a laje. Entre as viáveis, menor comprimento e menos curvas.
 */
function escolherMelhorRota(
  p: Project,
  levelId: Id,
  proprias: readonly PortaDeEletroduto[],
  pool: readonly PortaDeEletroduto[],
  cotaM: number,
): CandidatoDeRota | null {
  const pares: Array<{ de: PortaDeEletroduto; para: PortaDeEletroduto }> = [];
  for (const de of proprias) {
    for (const para of pool) {
      // A saída de fundo (`e`) é para o destino do OUTRO lado da mesma parede (tomadas de costas): só casa com outra porta de
      // fundo que aponte para o lado oposto. Para o quadro na mesma face valem as portas de topo/base/laterais.
      if (de.ligacaoId === 'e' || para.ligacaoId === 'e') {
        if (de.ligacaoId !== 'e' || para.ligacaoId !== 'e') continue;
        const dot = de.direcao[0] * para.direcao[0] + de.direcao[1] * para.direcao[1] + de.direcao[2] * para.direcao[2];
        if (dot > -0.9) continue;
      }
      pares.push({ de, para });
    }
  }

  const embutidas: CandidatoDeRota[] = [];
  for (const { de, para } of pares) {
    const pontos = caminhoEmbutidoViavel(p, levelId, de, para);
    if (!pontos) continue;
    embutidas.push({ de, para, pontos, comprimento: comprimentoPolilinha(pontos), curvas: curvasDaPolilinha(pontos), embutida: true });
  }
  const candidatas = embutidas.length > 0
    ? embutidas
    : (() => {
      const mesmaParede = pares.some(({ de, para }) => {
        const a = paredeDoPontoEletrico(p, levelId, de.xyz);
        const b = paredeDoPontoEletrico(p, levelId, para.xyz);
        return a !== null && b !== null && a.paredeId === b.paredeId;
      });
      return pares.map(({ de, para }): CandidatoDeRota => {
        const pontos = calcularCaminhoPelaLaje(p, levelId, de, para, cotaM);
        return {
          de, para, pontos, comprimento: comprimentoPolilinha(pontos), curvas: curvasDaPolilinha(pontos), embutida: false,
          ...(mesmaParede ? { motivoLaje: 'parede_nao_comporta' as const } : {}),
        };
      });
    })();
  const nota = (c: CandidatoDeRota): number => c.comprimento + 0.2 * c.curvas;
  candidatas.sort((x, y) => {
    const nx = nota(x);
    const ny = nota(y);
    if (Math.abs(nx - ny) > 1e-9) return nx - ny;
    if (Math.abs(x.comprimento - y.comprimento) > 1e-9) return x.comprimento - y.comprimento;
    return x.curvas - y.curvas;
  });
  return candidatas[0] ?? null;
}

function quadroDoProjeto(p: Project, preferido?: Id): Component | null {
  if (preferido !== undefined) {
    const q = p.elements[preferido];
    return isComponent(q) && ehQuadro(q) ? q : null;
  }
  const quadros = Object.values(p.elements).filter(isComponent).filter(ehQuadro);
  return quadros.length === 1 ? quadros[0]! : null;
}

/** Nó físico de um ponto: a caixa em que ele está (`caixaId`) ou ele mesmo. */
function noDoPonto(p: Project, c: Component): Component {
  const caixa = c.caixaId === undefined ? undefined : p.elements[c.caixaId];
  return isComponent(caixa) ? caixa : c;
}

interface Estado {
  /** Nós já ligados ao quadro (existentes ou planejados neste lote). */
  ligados: Set<Id>;
  /** Portas livres de caixas e do quadro já ligados: onde um trecho novo pode terminar. */
  pool: PortaDeEletroduto[];
  /** Nó → nó seguinte rumo ao quadro (só o que este lote planejou) e os circuitos que passam por cada um. */
  pai: Map<Id, Id>;
  carga: Map<Id, Set<Id>>;
}

/** O nó e os que estão entre ele e o quadro. */
function ateOQuadro(estado: Estado, id: Id): Id[] {
  const nos: Id[] = [];
  for (let no: Id | undefined = id; no !== undefined && estado.pai.has(no); no = estado.pai.get(no)) nos.push(no);
  return nos;
}

function passarCircuito(estado: Estado, no: Id, circuitoId: Id): void {
  for (const n of ateOQuadro(estado, no)) estado.carga.set(n, (estado.carga.get(n) ?? new Set()).add(circuitoId));
}

function estadoInicial(p: Project, quadro: Component): Estado {
  const { dist } = caminhosDoQuadro(p, quadro.id);
  const ligados = new Set<Id>([quadro.id, ...dist.keys()]);
  const pool: PortaDeEletroduto[] = [];
  for (const id of ligados) {
    const c = p.elements[id];
    if (!isComponent(c)) continue;
    const t = tipoDoNoEletrico(p, c);
    if (t === 'quadro' || t === 'caixa') pool.push(...portasLivres(p, c));
  }
  return { ligados, pool, pai: new Map(), carga: new Map() };
}

/** Interruptores dos comandos que acendem luminárias do circuito (não são pontos do circuito, mas precisam de caminho). */
export function chavesDoCircuito(p: Project, circuito: Pick<CircuitoEletrico, 'pontos'>): Id[] {
  const pontos = new Set(circuito.pontos.map((pt) => pt.componenteId));
  const chaves = Object.values(p.comandosEletricos ?? {})
    .filter((c) => c.luminariaIds.some((l) => pontos.has(l)))
    .flatMap((c) => interruptoresDoComando(c));
  return [...new Set(chaves)].filter((id) => !pontos.has(id));
}

function planejarComEstado(p: Project, circuitoId: Id, opcoes: OpcoesLigacao, st: Map<Id, Estado>): PlanoLigacao {
  const circuito = p.circuitosEletricos?.[circuitoId];
  if (!circuito) throw new Error('Circuito inexistente: ' + circuitoId);
  const quadro = quadroDoProjeto(p, opcoes.quadroId ?? circuito.quadroId);
  const plano: PlanoLigacao = { circuitoId, rotas: [], jaLigados: [], semLigacao: [], dn: 20, cotaM: 0 };
  if (!quadro) {
    for (const pt of circuito.pontos) plano.semLigacao.push({ circuitoId, componenteId: pt.componenteId, motivo: 'sem_quadro' });
    return plano;
  }
  plano.quadroId = quadro.id;
  let estado = st.get(quadro.id);
  if (!estado) {
    estado = estadoInicial(p, quadro);
    st.set(quadro.id, estado);
  }
  const primeiro = circuito.pontos.map((pt) => p.elements[pt.componenteId]).find(isComponent);
  plano.dn = dnDoEletroduto(p, primeiro ? noDoPonto(p, primeiro) : undefined, undefined);
  plano.cotaM = cotaHorizontal(p, quadro.levelId);

  // Os interruptores das luminárias do circuito também recebem eletroduto: sem ele a fase e o retorno não têm caminho.
  const chaves = chavesDoCircuito(p, circuito);
  // Pontos mais perto do quadro primeiro: os mais longes aproveitam os trechos já planejados.
  const alvos = [...circuito.pontos.map((pt) => pt.componenteId), ...chaves]
    .map((id) => p.elements[id])
    .filter(isComponent)
    .sort((a, b) => Math.hypot(a.x - quadro.x, a.y - quadro.y) - Math.hypot(b.x - quadro.x, b.y - quadro.y));

  for (const ponto of alvos) {
    const no = noDoPonto(p, ponto);
    if (estado.ligados.has(no.id) || estado.ligados.has(ponto.id)) {
      plano.jaLigados.push(ponto.id);
      passarCircuito(estado, estado.pai.has(no.id) ? no.id : ponto.id, circuitoId);
      continue;
    }
    if (no.levelId !== quadro.levelId) {
      plano.semLigacao.push({ circuitoId, componenteId: ponto.id, motivo: 'nivel_diferente' });
      continue;
    }
    const proprias = portasLivres(p, no);
    if (proprias.length === 0) {
      plano.semLigacao.push({ circuitoId, componenteId: ponto.id, motivo: 'sem_porta_livre' });
      continue;
    }
    if (estado.pool.length === 0) {
      plano.semLigacao.push({ circuitoId, componenteId: ponto.id, motivo: 'quadro_sem_porta' });
      continue;
    }
    const max = opcoes.maxCircuitosPorTrecho;
    const atual = estado;
    const comLugar = max === undefined ? atual.pool : atual.pool.filter((q) => ateOQuadro(atual, q.componentId).every((n) => {
      const c = atual.carga.get(n);
      return !c || c.has(circuitoId) || c.size < max;
    }));
    const melhor = (comLugar.length > 0 ? escolherMelhorRota(p, quadro.levelId, proprias, comLugar, plano.cotaM) : null)
      ?? escolherMelhorRota(p, quadro.levelId, proprias, estado.pool, plano.cotaM);
    if (!melhor) {
      plano.semLigacao.push({ circuitoId, componenteId: ponto.id, motivo: 'sem_porta_livre' });
      continue;
    }
    const { de, para } = melhor;
    plano.rotas.push({
      circuitoId,
      de,
      para,
      ...(de.dn !== undefined ? { dn: de.dn } : {}),
      distanciaM: melhor.comprimento,
      pontos: melhor.pontos,
      ...(melhor.motivoLaje ? { motivoLaje: melhor.motivoLaje } : {}),
    });
    // A porta usada sai do pool; o nó novo entra ligado, e as portas livres dele (se for caixa) passam a servir aos próximos.
    estado.pool = estado.pool.filter((q) => !(q.componentId === para.componentId && q.ligacaoId === para.ligacaoId));
    estado.ligados.add(no.id);
    estado.pai.set(no.id, para.componentId);
    passarCircuito(estado, no.id, circuitoId);
    if (tipoDoNoEletrico(p, no) === 'caixa') {
      estado.pool.push(...proprias.filter((q) => q.ligacaoId !== de.ligacaoId));
    }
  }
  return plano;
}

/** Planeja a ligação de UM circuito ao quadro. Só lê o projeto. */
export function planejarLigacaoDoCircuito(p: Project, circuitoId: Id, opcoes: OpcoesLigacao = {}): PlanoLigacao {
  return planejarComEstado(p, circuitoId, opcoes, new Map());
}

/** Planeja todos os circuitos, em ordem de id, compartilhando os trechos entre eles ("Ligar todos os circuitos ao quadro"). */
export function planejarLigacaoDeTodos(p: Project, opcoes: Pick<OpcoesLigacao, 'maxCircuitosPorTrecho'> = {}): PlanoLigacao[] {
  const estado = new Map<Id, Estado>();
  return Object.values(p.circuitosEletricos ?? {})
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((c) => planejarComEstado(p, c.id, opcoes, estado));
}

/** Texto do resumo de um circuito: "C1: 8,4 m ligado" ou o motivo de não ter caminho. */
export function resumoDaLigacao(p: Project, plano: PlanoLigacao): string {
  const nome = p.circuitosEletricos?.[plano.circuitoId]?.nome ?? plano.circuitoId;
  const falhas = plano.semLigacao;
  if (falhas.length > 0) {
    const motivo = {
      sem_quadro: 'sem quadro',
      quadro_sem_porta: 'quadro sem porta livre',
      sem_porta_livre: 'sem porta livre no ponto',
      nivel_diferente: 'outro pavimento',
    }[falhas[0]!.motivo];
    return `${nome}: sem caminho (${motivo})`;
  }
  const m = plano.rotas.reduce((s, r) => s + r.distanciaM, 0);
  // units-ok: metros de eletroduto só para o texto do resumo
  const texto = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(m);
  return plano.rotas.length === 0 ? `${nome}: já ligado` : `${nome}: ${texto} m a ligar`;
}
