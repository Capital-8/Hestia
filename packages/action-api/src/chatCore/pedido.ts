/** O que um lote de comandos vai fazer, em categorias que a tela traduz para o cartão de confirmação. */

import type { ChatAlvo, ChatMudanca, ChatOpPedido, ChatPedidoDetalhe, ChatTipoPedido } from '../chat.ts';
import type { JsonValue } from '../types.ts';

const TIPOS: Readonly<Record<string, ChatTipoPedido>> = {
  Wall: 'parede', Opening: 'abertura', Floor: 'piso', Slab: 'laje', Roof: 'telhado', Ceiling: 'forro',
  Room: 'ambiente', Door: 'porta', Window: 'janela', Stair: 'escada', Ramp: 'rampa', Pool: 'piscina', GuardaCorpo: 'guardacorpo', Column: 'pilar',
  Beam: 'viga', Footing: 'fundacao', Pile: 'fundacao', Furniture: 'movel', Component: 'peca', Generic: 'peca',
  Level: 'nivel', CircuitoEletrico: 'circuito', Sheet: 'prancha',
};

const registro = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Tipos e famílias de catálogo que acompanham o lote não contam: o usuário não pediu por eles. */
function classificar(comando: string): { op: ChatOpPedido; tipo: ChatTipoPedido } | null {
  const partes = /^(add|upsert|update|delete|remove|set|move|rename)([A-Z]\w*)$/.exec(comando);
  if (!partes) return { op: 'alterar', tipo: 'outro' };
  const [, verbo = '', nomeBruto = ''] = partes;
  const nome = nomeBruto.endsWith('s') && TIPOS[nomeBruto.slice(0, -1)] ? nomeBruto.slice(0, -1) : nomeBruto;
  if (verbo === 'upsert') return nome === 'Level' ? { op: 'alterar', tipo: 'nivel' } : null;
  const op = verbo === 'add' ? 'criar' : verbo === 'delete' || verbo === 'remove' ? 'excluir' : 'alterar';
  return { op, tipo: TIPOS[nome] ?? 'outro' };
}

export function detalharComandos(commands: readonly unknown[]): ChatPedidoDetalhe {
  const contagem = new Map<string, { op: ChatOpPedido; tipo: ChatTipoPedido; n: number }>();
  let nome: string | undefined;
  for (const bruto of commands) {
    if (!registro(bruto) || typeof bruto.type !== 'string') continue;
    const classe = classificar(bruto.type);
    if (!classe) continue;
    for (const chave of ['room', 'level', 'sheet']) {
      const alvo = bruto[chave];
      if (!nome && registro(alvo) && typeof alvo.name === 'string' && alvo.name.trim()) nome = alvo.name.trim().slice(0, 80);
    }
    const abertura = classe.tipo === 'abertura' && registro(bruto.opening) ? bruto.opening.kind : undefined;
    if (abertura === 'door' || abertura === 'window') classe.tipo = abertura === 'door' ? 'porta' : 'janela';
    const lista = Array.isArray(bruto.ids) ? bruto.ids : Array.isArray(bruto.ceilings) ? bruto.ceilings : null;
    const id = `${classe.op}:${classe.tipo}`;
    const atual = contagem.get(id) ?? { ...classe, n: 0 };
    atual.n += lista ? lista.length : 1;
    contagem.set(id, atual);
  }
  return { ...(nome ? { nome } : {}), itens: [...contagem.values()] };
}

/** Ações que criam uma coisa conhecida usando peças genéricas do catálogo. */
const PECA_DA_ACAO: Readonly<Record<string, ChatTipoPedido>> = {
  'ponto.criar': 'peca', 'aparelho.criar': 'aparelho', 'caixa.criar': 'caixa', 'tubo.criar': 'tubo',
  'eletroduto.criar': 'eletroduto', 'duto.criar': 'duto', 'eletrocalha.criar': 'eletrocalha',
};

interface Elemento {
  readonly id: string;
  readonly kind: string;
  readonly levelId?: string;
  readonly label?: string;
  readonly x: number;
  readonly y: number;
}

export type Face = 'norte' | 'sul' | 'leste' | 'oeste';

/** Lado do ambiente mais próximo em que a parede fica, pelo centro dos dois. */
export function faceDaParede(parede: { x: number; y: number }, ambiente: { x: number; y: number }): Face {
  const dx = parede.x - ambiente.x;
  const dy = parede.y - ambiente.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'leste' : 'oeste';
  return dy > 0 ? 'norte' : 'sul';
}

/** Leitura do projeto pelo mesmo registro de ações que o assistente usa. */
export type ConsultaPedido = (kind: string, params: Readonly<Record<string, JsonValue>>) => Promise<unknown>;

async function paredeEAmbiente(consultar: ConsultaPedido, paredeId: string): Promise<ChatPedidoDetalhe['lugar']> {
  const bruto = await consultar('elementos.listar', { limit: 500 });
  const itens = registro(bruto) && Array.isArray(bruto.items) ? (bruto.items as unknown as Elemento[]) : [];
  const parede = itens.find((e) => e.id === paredeId);
  if (!parede) return undefined;
  const distancia = (e: Elemento): number => Math.hypot(e.x - parede.x, e.y - parede.y);
  const ambiente = itens
    .filter((e) => e.kind === 'room' && e.levelId === parede.levelId && distancia(e) < 15)
    .sort((a, b) => distancia(a) - distancia(b))[0];
  if (!ambiente?.label) return undefined;
  return { ambiente: ambiente.label, parede: faceDaParede(parede, ambiente) };
}

async function ambienteProximo(consultar: ConsultaPedido, id: string): Promise<ChatPedidoDetalhe['lugar']> {
  const bruto = await consultar('elementos.listar', { limit: 500 });
  const itens = registro(bruto) && Array.isArray(bruto.items) ? (bruto.items as unknown as Elemento[]) : [];
  const alvo = itens.find((e) => e.id === id);
  if (!alvo) return undefined;
  const distancia = (e: Elemento): number => Math.hypot(e.x - alvo.x, e.y - alvo.y);
  const ambiente = itens
    .filter((e) => e.kind === 'room' && e.levelId === alvo.levelId && distancia(e) < 6)
    .sort((a, b) => distancia(a) - distancia(b))[0];
  return ambiente?.label ? { ambiente: ambiente.label } : undefined;
}

async function pavimentoDaParede(consultar: ConsultaPedido, paredeId: string): Promise<string | undefined> {
  const bruto = await consultar('elemento.ler', { id: paredeId }).catch(() => undefined);
  return registro(bruto) && registro(bruto.level) && typeof bruto.level.name === 'string' ? bruto.level.name : undefined;
}

async function nomeDoPavimento(consultar: ConsultaPedido, levelId: string): Promise<string | undefined> {
  const bruto = await consultar('niveis.listar', {});
  const niveis = registro(bruto) && Array.isArray(bruto.levels) ? bruto.levels : [];
  const nivel: unknown = niveis.find((n: unknown) => registro(n) && n.id === levelId);
  return registro(nivel) && typeof nivel.name === 'string' ? nivel.name : undefined;
}

const TIPO_DO_ELEMENTO: Readonly<Record<string, ChatTipoPedido>> = {
  wall: 'parede', door: 'porta', window: 'janela', floor: 'piso', slab: 'laje', roof: 'telhado', ceiling: 'forro',
  room: 'ambiente', stair: 'escada', ramp: 'rampa', pool: 'piscina', guardaCorpo: 'guardacorpo', column: 'pilar',
  beam: 'viga', footing: 'fundacao', pile: 'fundacao', furniture: 'movel', component: 'peca', generic: 'peca',
};

/** Acima disto o cartão mostra só a contagem. */
const MAX_ALVOS = 4;

interface Mexida {
  readonly id: string;
  readonly op: 'alterar' | 'excluir' | 'mover';
  readonly patch?: Record<string, unknown>;
  /** Translação de um comando `transform`. */
  readonly d?: unknown;
}

const planos = (commands: readonly unknown[]): Record<string, unknown>[] =>
  commands.filter(registro).flatMap((c) => (c.type === 'batch' && Array.isArray(c.commands) ? planos(c.commands) : [c]));

/** Os comandos que mexem em elementos que já existem; `null` para os demais. */
function mexidas(c: Record<string, unknown>): Mexida[] | null {
  const tipo = typeof c.type === 'string' ? c.type : '';
  const ids = (Array.isArray(c.ids) ? c.ids : [c.id]).filter((id): id is string => typeof id === 'string');
  if (tipo === 'deleteElements' || /^(remove|delete)(Room|Ceiling|GuardaCorpo|Brise|Planta)$/.test(tipo)) {
    return ids.map((id) => ({ id, op: 'excluir' }));
  }
  if (tipo === 'transform' && !c.copy) {
    const t = registro(c.transform) ? c.transform : {};
    return ids.map((id) => ({ id, op: t.kind === 'translate' ? 'mover' : 'alterar', ...(t.kind === 'translate' ? { d: t.d } : {}) }));
  }
  if (tipo === 'setWallTilt') return ids.map((id) => ({ id, op: 'alterar', patch: { tilt: c.tilt } }));
  if (tipo === 'setWallEnds') {
    return ids.map((id) => ({ id, op: 'alterar', patch: { ...(c.a ? { a: c.a } : {}), ...(c.b ? { b: c.b } : {}) } }));
  }
  if (/^update[A-Z]/.test(tipo) && registro(c.patch)) {
    const patch = c.patch;
    return ids.map((id) => ({ id, op: 'alterar', patch }));
  }
  return null;
}

const CAMPOS: Readonly<Record<string, ChatMudanca['campo']>> = {
  typeId: 'tipo', height: 'altura', width: 'largura', widthOverride: 'largura', heightOverride: 'altura',
  sillOverride: 'peitoril', name: 'nome', mark: 'marca', rotation: 'rotacao', tilt: 'inclinacao',
};
const DE_POSICAO = new Set(['a', 'b', 'x', 'y', 'offset', 'point', 'hostId']);

const numero = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function distancia(a: unknown, b: unknown): number {
  if (!registro(a) || !registro(b)) return 0;
  return Math.hypot((numero(b.x) ?? 0) - (numero(a.x) ?? 0), (numero(b.y) ?? 0) - (numero(a.y) ?? 0));
}

type Canto = NonNullable<ChatMudanca['canto']>;

/** Distância do centro do vão ao canto oeste da parede (ou sul, nas paredes em pé): não depende de como foi desenhada. */
function doCanto(parede: Record<string, unknown> | undefined, offset: unknown): { canto: Canto; valor: number } | undefined {
  const o = numero(offset);
  const a = parede && registro(parede.a) ? parede.a : undefined;
  const b = parede && registro(parede.b) ? parede.b : undefined;
  if (o === undefined || !a || !b) return undefined;
  const dx = (numero(b.x) ?? 0) - (numero(a.x) ?? 0);
  const dy = (numero(b.y) ?? 0) - (numero(a.y) ?? 0);
  const deitada = Math.abs(dx) >= Math.abs(dy);
  const doInicio = deitada ? dx >= 0 : dy >= 0;
  return { canto: deitada ? 'oeste' : 'sul', valor: doInicio ? o : distancia(a, b) - o };
}

async function lerElemento(consultar: ConsultaPedido, id: unknown): Promise<Record<string, unknown> | undefined> {
  if (typeof id !== 'string') return undefined;
  const lido = await consultar('elemento.ler', { id }).catch(() => undefined);
  return registro(lido) && registro(lido.element) ? lido.element : undefined;
}

const vetor = (de: unknown, para: unknown): { x: number; y: number } | undefined =>
  registro(de) && registro(para)
    ? { x: (numero(para.x) ?? numero(de.x) ?? 0) - (numero(de.x) ?? 0), y: (numero(para.y) ?? numero(de.y) ?? 0) - (numero(de.y) ?? 0) }
    : undefined;

const andar = (v: { x: number; y: number }): ChatMudanca[] =>
  Math.hypot(v.x, v.y) > 1e-6 ? [{ campo: 'deslocamento', leste: v.x, norte: v.y }] : [];

/** Distância ao longo da parede em que a peça está encostada, antes e depois; só se as duas posições forem na mesma. */
async function aoLongoDaParede(
  consultar: ConsultaPedido,
  antes: Record<string, unknown>,
  novo: { x: unknown; y: unknown },
): Promise<ChatMudanca | undefined> {
  const bruto = await consultar('elementos.listar', { kind: 'wall', limit: 80 });
  const linhas = registro(bruto) && Array.isArray(bruto.items) ? (bruto.items as unknown as Elemento[]) : [];
  const depois = { x: novo.x ?? antes.x, y: novo.y ?? antes.y };
  for (const linha of linhas) {
    if (linha.levelId !== antes.levelId) continue;
    const parede = await lerElemento(consultar, linha.id);
    if (!parede || !registro(parede.a) || !registro(parede.b)) continue;
    const comprimento = distancia(parede.a, parede.b);
    const ax = numero(parede.a.x) ?? 0;
    const ay = numero(parede.a.y) ?? 0;
    const ux = ((numero(parede.b.x) ?? 0) - ax) / comprimento;
    const uy = ((numero(parede.b.y) ?? 0) - ay) / comprimento;
    const sobre = (p: { x?: unknown; y?: unknown }): number | undefined => {
      const dx = (numero(p.x) ?? 0) - ax;
      const dy = (numero(p.y) ?? 0) - ay;
      const t = dx * ux + dy * uy;
      return Math.abs(dy * ux - dx * uy) < 0.3 && t >= 0 && t <= comprimento ? t : undefined;
    };
    const t0 = sobre(antes);
    const t1 = sobre(depois);
    if (t0 === undefined || t1 === undefined) continue;
    const de = doCanto(parede, t0);
    const para = doCanto(parede, t1);
    if (de && para && Math.abs(de.valor - para.valor) > 1e-6) {
      return { campo: 'posicao', de: de.valor, para: para.valor, canto: para.canto };
    }
  }
  return undefined;
}

/** Nome da família: a que o lote carrega no projeto ou, se já é da biblioteca, a de lá. */
async function nomeDaFamilia(consultar: ConsultaPedido, commands: readonly Record<string, unknown>[], id: unknown): Promise<string | undefined> {
  if (typeof id !== 'string') return undefined;
  const carregada = commands.find((c) => c.type === 'upsertFamily' && registro(c.family) && c.family.id === id);
  if (carregada && registro(carregada.family) && typeof carregada.family.nome === 'string') return carregada.family.nome;
  const bruto = await consultar('familia.listar', { termo: id }).catch(() => undefined);
  const familias = registro(bruto) && Array.isArray(bruto.familias) ? bruto.familias : [];
  const achada: unknown = familias.find((f: unknown) => registro(f) && f.id === id);
  return registro(achada) && typeof achada.nome === 'string' ? achada.nome : undefined;
}

async function posicaoDe(consultar: ConsultaPedido, antes: Record<string, unknown>, patch: Record<string, unknown>): Promise<ChatMudanca[]> {
  if (numero(patch.offset) !== undefined) {
    const parede = await lerElemento(consultar, patch.hostId ?? antes.hostId);
    const de = doCanto(parede, antes.offset);
    const para = doCanto(parede, patch.offset);
    if (de && para && Math.abs(de.valor - para.valor) > 1e-6) {
      return [{ campo: 'posicao', de: de.valor, para: para.valor, canto: para.canto }];
    }
    return [];
  }
  if (patch.point) return andar(vetor(antes.point, patch.point) ?? { x: 0, y: 0 });
  if (patch.x !== undefined || patch.y !== undefined) {
    const naParede = await aoLongoDaParede(consultar, antes, { x: patch.x, y: patch.y });
    return naParede ? [naParede] : andar(vetor(antes, { x: patch.x, y: patch.y }) ?? { x: 0, y: 0 });
  }
  if (!patch.a && !patch.b) return [];
  const a = vetor(antes.a, patch.a ?? antes.a) ?? { x: 0, y: 0 };
  const b = vetor(antes.b, patch.b ?? antes.b) ?? { x: 0, y: 0 };
  if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) return andar(a);
  const de = distancia(antes.a, antes.b);
  const para = distancia(patch.a ?? antes.a, patch.b ?? antes.b);
  return Math.abs(de - para) > 1e-6 ? [{ campo: 'comprimento', de, para }] : [{ campo: 'outras' }];
}

interface TipoLido {
  readonly name?: string;
  readonly espessura?: number;
  readonly largura?: number;
  readonly altura?: number;
}

async function tipoPorId(consultar: ConsultaPedido, typeId: unknown): Promise<TipoLido | undefined> {
  const bruto = await consultar('tipos.listar', {});
  const categorias = registro(bruto) && Array.isArray(bruto.categories) ? bruto.categories : [];
  const todos = categorias.flatMap((c: unknown) => (registro(c) && Array.isArray(c.items) ? (c.items as unknown[]) : []));
  return todos.find((t) => registro(t) && t.id === typeId) as TipoLido | undefined;
}

async function mudancasDe(
  consultar: ConsultaPedido,
  antes: Record<string, unknown>,
  tipoAtual: unknown,
  patch: Record<string, unknown>,
): Promise<ChatMudanca[]> {
  const saida: ChatMudanca[] = [];
  saida.push(...(await posicaoDe(consultar, antes, patch)));
  let outras = false;
  for (const [chave, novo] of Object.entries(patch)) {
    const velho = antes[chave];
    if (DE_POSICAO.has(chave) || JSON.stringify(velho) === JSON.stringify(novo)) continue;
    const campo = CAMPOS[chave];
    if (campo === 'tipo') {
      const de = registro(tipoAtual) ? (tipoAtual as TipoLido) : undefined;
      const para = await tipoPorId(consultar, novo);
      if (de?.espessura !== undefined && para?.espessura !== undefined && de.espessura !== para.espessura) {
        saida.push({ campo: 'espessura', de: de.espessura, para: para.espessura });
      }
      saida.push({ campo, ...(de?.name ? { de: de.name } : {}), ...(para?.name ? { para: para.name } : {}) });
    } else if (campo) {
      // Marca e nome vazios entram como '': a tela diz "sem marca" em vez de omitir o antes.
      const de = campo === 'rotacao' ? graus(velho) : campo === 'marca' || campo === 'nome' ? (valor(velho) ?? '') : valor(velho);
      const para = campo === 'rotacao' ? graus(novo) : valor(novo);
      saida.push({ campo, ...(de !== undefined ? { de } : {}), ...(para !== undefined ? { para } : {}) });
    } else outras = true;
  }
  if (outras) saida.push({ campo: 'outras' });
  return saida;
}

const valor = (v: unknown): string | number | undefined =>
  typeof v === 'string' ? v.slice(0, 80) || undefined : numero(v);
const graus = (v: unknown): number | undefined => {
  const n = numero(v);
  return n === undefined ? undefined : Math.round((n * 1800) / Math.PI) / 10;
};

/** Os comandos de alteração só trazem ids: tipo, lugar e valor anterior vêm do projeto, antes de gravar. */
async function alvosDoProjeto(consultar: ConsultaPedido, lista: readonly Mexida[]): Promise<ChatAlvo[]> {
  const alvos: ChatAlvo[] = [];
  for (const { id, op, patch, d } of lista) {
    const lido = await consultar('elemento.ler', { id }).catch(() => undefined);
    const antes = registro(lido) && registro(lido.element) ? lido.element : undefined;
    const tipo = TIPO_DO_ELEMENTO[String(antes?.kind)] ?? 'outro';
    if (!antes || !registro(lido)) {
      alvos.push({ op, tipo });
      continue;
    }
    const passo = registro(d) ? andar({ x: numero(d.x) ?? 0, y: numero(d.y) ?? 0 }) : [];
    const mudancas = patch ? await mudancasDe(consultar, antes, lido.type, patch) : passo;
    const sohPosicao = mudancas.length > 0 && mudancas.every((m) => m.campo === 'posicao' || m.campo === 'deslocamento');
    const paredeId = antes.kind === 'wall' ? id : typeof antes.hostId === 'string' ? antes.hostId : undefined;
    const ondeParede = paredeId ? await paredeEAmbiente(consultar, paredeId) : undefined;
    const onde = ondeParede ?? (antes.kind === 'room' ? undefined : await ambienteProximo(consultar, id));
    const nivel = registro(lido.level) && typeof lido.level.name === 'string' ? lido.level.name : undefined;
    const pavimento = nivel ?? (paredeId ? await pavimentoDaParede(consultar, paredeId) : undefined);
    const lugar = { ...onde, ...(pavimento ? { pavimento } : {}) };
    const nome = [antes.name, antes.mark].find((n): n is string => typeof n === 'string' && n.trim() !== '');
    alvos.push({
      op: sohPosicao ? 'mover' : op,
      tipo,
      ...(registro(lido.family) && typeof lido.family.name === 'string' ? { item: lido.family.name.slice(0, 80) } : {}),
      ...(nome && !(mudancas.some((m) => m.campo === 'marca' || m.campo === 'nome')) ? { nome: nome.trim().slice(0, 80) } : {}),
      ...(Object.keys(lugar).length > 0 ? { lugar } : {}),
      ...(mudancas.length > 0 ? { mudancas } : {}),
    });
  }
  return alvos;
}

/** Tamanho e posição de um vão a criar, quando o pedido é de um só. */
async function medidasDoVao(consultar: ConsultaPedido, commands: readonly Record<string, unknown>[]): Promise<ChatMudanca[]> {
  const vaos = commands.filter((c) => c.type === 'addOpening' && registro(c.opening)).map((c) => c.opening as Record<string, unknown>);
  const [vao] = vaos;
  if (!vao || vaos.length > 1) return [];
  const tipo = await tipoPorId(consultar, vao.typeId);
  const largura = numero(vao.widthOverride) ?? tipo?.largura;
  const altura = numero(vao.heightOverride) ?? tipo?.altura;
  const onde = doCanto(await lerElemento(consultar, vao.hostId), vao.offset);
  return [
    ...(largura !== undefined ? [{ campo: 'largura' as const, para: largura }] : []),
    ...(altura !== undefined ? [{ campo: 'altura' as const, para: altura }] : []),
    ...(onde ? [{ campo: 'posicao' as const, para: onde.valor, canto: onde.canto }] : []),
  ];
}

/** O passo de desfazer em uma frase: operação, tipo e quantos; `null` quando o lote mistura coisas demais. */
export function passoDosComandos(
  commands: readonly unknown[],
  kindDe: (id: string) => string | undefined,
  /** Nome da família do elemento existente (por id) ou da que o lote cria. */
  familiaDe: (alvo: { id?: string; familyId?: string }) => string | undefined = () => undefined,
): { op: ChatOpPedido; tipo: ChatTipoPedido; n: number; nome?: string } | null {
  const todos = planos(commands);
  const itens = new Map<string, { op: ChatOpPedido; tipo: ChatTipoPedido; n: number }>();
  const somar = (op: ChatOpPedido, tipo: ChatTipoPedido, n: number): void => {
    const atual = itens.get(`${op}:${tipo}`);
    itens.set(`${op}:${tipo}`, { op, tipo, n: (atual?.n ?? 0) + n });
  };
  for (const { id, op, patch } of todos.flatMap((c) => mexidas(c) ?? [])) {
    const chaves = Object.keys(patch ?? {});
    const soPosicao = chaves.length > 0 && chaves.every((k) => DE_POSICAO.has(k));
    somar(soPosicao ? 'mover' : op, TIPO_DO_ELEMENTO[kindDe(id) ?? ''] ?? 'outro', 1);
  }
  for (const i of detalharComandos(todos.filter((c) => !mexidas(c))).itens) somar(i.op, i.tipo, i.n);
  const lista = [...itens.values()];
  const principal = lista.find((i) => i.op === 'criar' && i.tipo === 'ambiente') ?? (lista.length === 1 ? lista[0] : undefined);
  if (!principal || principal.tipo === 'outro') return null;
  if (principal.n !== 1 || principal.tipo === 'ambiente') return principal;
  const [mexida] = todos.flatMap((c) => mexidas(c) ?? []);
  const nova = todos.find((c) => c.type === 'addComponent' && registro(c.component));
  const nome = mexida
    ? familiaDe({ id: mexida.id })
    : nova && familiaDe({ familyId: String((nova.component as Record<string, unknown>).familyId) });
  return nome ? { ...principal, nome } : principal;
}

export async function detalharPedido(
  consultar: ConsultaPedido,
  acao: string,
  params: unknown,
  commands: readonly unknown[],
): Promise<ChatPedidoDetalhe> {
  const todos = planos(commands);
  const lista = todos.flatMap((c) => mexidas(c) ?? []);
  let detalhe = detalharComandos(todos.filter((c) => !mexidas(c)));
  const dados = registro(params) ? params : {};
  const conhecida = PECA_DA_ACAO[acao];
  if (conhecida) {
    const ponto = dados.tipo === 'tomada' || dados.tipo === 'interruptor' || dados.tipo === 'luz' ? dados.tipo : null;
    const tipo = acao === 'ponto.criar' && ponto ? ponto : conhecida;
    detalhe = { ...detalhe, itens: detalhe.itens.map((i) => (i.op === 'criar' && i.tipo === 'peca' ? { ...i, tipo } : i)) };
  }
  // Tipo e lugar são um complemento: se não der para descobrir, o cartão sai sem eles.
  try {
    const alvos = await alvosDoProjeto(consultar, lista.slice(0, 200));
    const contagem = new Map(detalhe.itens.map((i) => [`${i.op}:${i.tipo}`, { ...i }]));
    for (const { op, tipo } of alvos) {
      const atual = contagem.get(`${op}:${tipo}`) ?? { op, tipo, n: 0 };
      contagem.set(`${op}:${tipo}`, { ...atual, n: atual.n + 1 });
    }
    detalhe = { ...detalhe, itens: [...contagem.values()], ...(alvos.length > 0 && alvos.length <= MAX_ALVOS ? { alvos } : {}) };
    const medidas = await medidasDoVao(consultar, todos);
    if (medidas.length > 0) detalhe = { ...detalhe, medidas };
    const pecas = todos.filter((c) => c.type === 'addComponent' && registro(c.component));
    if (!detalhe.nome && pecas.length === 1) {
      const familia = await nomeDaFamilia(consultar, todos, (pecas[0]!.component as Record<string, unknown>).familyId);
      if (familia) detalhe = { ...detalhe, nome: familia.slice(0, 80) };
    }
    // O lugar do que é criado: dos parâmetros ou do próprio elemento novo.
    const novo = todos.filter((c) => !mexidas(c)).flatMap((c) => Object.values(c).filter(registro));
    const doNovo = (chave: string): string | undefined =>
      [dados[chave], ...novo.map((o) => o[chave])].find((v): v is string => typeof v === 'string');
    const paredeId = doNovo('paredeId') ?? doNovo('hostId');
    const onde = paredeId ? await paredeEAmbiente(consultar, paredeId) : undefined;
    const levelId = doNovo('levelId');
    const pavimento = levelId
      ? await nomeDoPavimento(consultar, levelId)
      : paredeId
        ? await pavimentoDaParede(consultar, paredeId)
        : undefined;
    const lugar = { ...onde, ...(pavimento ? { pavimento } : {}) };
    return Object.keys(lugar).length > 0 ? { ...detalhe, lugar } : detalhe;
  } catch {
    const semTipo = (['excluir', 'alterar', 'mover'] as const).flatMap((op) => {
      const n = lista.filter((m) => m.op === op).length;
      return n ? [{ op, tipo: 'outro' as const, n }] : [];
    });
    return { ...detalhe, itens: [...detalhe.itens, ...semTipo] };
  }
}
