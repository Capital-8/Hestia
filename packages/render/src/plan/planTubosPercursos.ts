import { matrizDoComponente, type Component, type Familia, type Id, type Project } from '@hestia/model';

/*
 * Trechos contínuos de mesmo diâmetro/sistema/material num pavimento. O percurso para onde qualquer um dos três muda:
 * cada trecho contínuo recebe uma anotação (no seu trecho mais longo), e a peça de conexão nunca é escolhida para levar
 * o texto. Prumada e trecho inclinado têm preferência na escolha, para a anotação de queda não se perder. A decisão fica
 * em cache pelo CONTEÚDO do pavimento: um quadro seguinte com o mesmo conteúdo não recalcula; mover/inserir/excluir um
 * tubo recalcula uma vez só.
 */

function ehFamiliaDeTubo(familia: Pick<Familia, 'categoria'> | undefined): boolean {
  return familia?.categoria === 'tubulacao' || familia?.categoria === 'conexao_tubo' || familia?.categoria === 'eletroduto';
}

/** Portador do trecho (tubo/eletroduto reto), não a peça de conexão (luva, curva, tê, redução…). */
function ehPortador(familia: Familia | undefined): boolean {
  if (!familia) return false;
  if (familia.categoria === 'tubulacao') return true;
  if (familia.categoria !== 'eletroduto') return false;
  const corpos = familia.corpos;
  if (Array.isArray(corpos) && corpos.length > 0) return corpos.some((q) => q.papel === 'tubo');
  return !/(luva|curva|joelho|te_|_te|reducao|uniao|tampao|adaptador|registro)/i.test(familia.id);
}

export function dnDoComponente(c: Component, familia: Familia | undefined): string {
  const direto = c.values?.DN;
  if (typeof direto === 'number' && Number.isFinite(direto) && direto > 0) return String(Math.round(direto));
  const tipoId = c.typeId ?? familia?.tipoPadrao;
  const doTipo = tipoId === undefined ? undefined : familia?.tipos.find((t) => t.id === tipoId)?.valores?.DN;
  if (typeof doTipo === 'number' && Number.isFinite(doTipo) && doTipo > 0) return String(Math.round(doTipo));
  const m = /^dn(\d+)$/i.exec(tipoId ?? '');
  return m ? m[1]! : '?';
}

function sistemaDaFamilia(familia: Familia | undefined): string {
  return familia?.ligacoes?.find((l) => typeof l.dominio === 'string')?.dominio ?? '';
}

function materialDaFamilia(familia: Familia | undefined): string {
  const m = familia?.corpos?.[0]?.material;
  return typeof m === 'string' ? m : '';
}

function especificacao(c: Component, familia: Familia | undefined): string {
  return `${sistemaDaFamilia(familia)}|${materialDaFamilia(familia)}|${dnDoComponente(c, familia)}`;
}

function temQueda(c: Component): boolean {
  const m = matrizDoComponente(c);
  return Math.abs(m[10] ?? 0) > 1e-3;
}

const CACHE_TRECHOS = new WeakMap<object, Map<string, { assinatura: string; ids: Set<Id> }>>();
const ID_REF = new WeakMap<object, number>();
let proximaRef = 1;
function refDe(o: object): number {
  let id = ID_REF.get(o);
  if (id === undefined) {
    id = proximaRef++;
    ID_REF.set(o, id);
  }
  return id;
}

const estatisticas = { calculos: 0, acertos: 0 };

/** Contadores para os testes de fluidez: cálculos do percurso e acertos do cache por conteúdo do pavimento. */
export function estatisticasTrechosSemRotulo(): { calculos: number; acertos: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasTrechosSemRotulo(): void {
  estatisticas.calculos = 0;
  estatisticas.acertos = 0;
}

function assinaturaDoPavimento(
  hidden: ReadonlySet<string> | undefined,
  relevantes: readonly { e: Component; familia: Familia | undefined }[],
): string {
  const partes: string[] = [];
  for (const { e, familia } of relevantes) {
    const lig = e.ligacoes ?? {};
    const alvos = Object.keys(lig)
      .sort()
      .map((k) => `${k}:${(lig as Record<string, { componenteId?: string } | undefined>)[k]?.componenteId ?? ''}`)
      .join(',');
    const inc = Array.isArray(e.inclinacao) ? `${e.inclinacao[0]},${e.inclinacao[1]}` : '';
    partes.push([
      e.id, refDe(e), familia ? refDe(familia) : 0, hidden?.has(e.id) ? 1 : 0,
      e.familyId, e.typeId ?? '', e.levelId,
      e.x, e.y, e.z, e.rotation ?? 0, inc,
      e.values?.DN ?? '', e.values?.L ?? '', alvos,
      sistemaDaFamilia(familia), materialDaFamilia(familia),
    ].join(':'));
  }
  return partes.join('|');
}

function calcularSemRotulo(
  relevantes: readonly { e: Component; familia: Familia | undefined }[],
): Set<Id> {
  const porId = new Map<Id, { e: Component; familia: Familia | undefined; portador: boolean; spec: string }>();
  for (const item of relevantes) {
    porId.set(item.e.id, {
      e: item.e,
      familia: item.familia,
      portador: ehPortador(item.familia),
      spec: especificacao(item.e, item.familia),
    });
  }
  const adj = new Map<Id, Set<Id>>();
  const ligar = (a: Id, b: Id): void => {
    if (a === b || !porId.has(a) || !porId.has(b)) return;
    let sa = adj.get(a);
    if (!sa) { sa = new Set(); adj.set(a, sa); }
    sa.add(b);
    let sb = adj.get(b);
    if (!sb) { sb = new Set(); adj.set(b, sb); }
    sb.add(a);
  };
  for (const [id, item] of porId) {
    for (const lig of Object.values(item.e.ligacoes ?? {}) as Array<{ componenteId?: Id } | undefined>) {
      const alvo = lig?.componenteId;
      if (alvo !== undefined && porId.has(alvo)) ligar(id, alvo);
    }
  }
  // Sem ligações gravadas (peças antigas ou testes): emenda por encontro de pontas do eixo.
  const porPonto = new Map<string, Id[]>();
  const ponto = (x: number, y: number, z: number): string => `${Math.round(x * 1000)}|${Math.round(y * 1000)}|${Math.round(z * 1000)}`;
  const registrar = (k: string, id: Id): void => {
    const lista = porPonto.get(k);
    if (lista) lista.push(id);
    else porPonto.set(k, [id]);
  };
  for (const [id, item] of porId) {
    if (Object.keys(item.e.ligacoes ?? {}).length > 0) continue;
    const m = matrizDoComponente(item.e);
    const L = typeof item.e.values?.L === 'number' && Number.isFinite(item.e.values.L) ? item.e.values.L / 1000 : 1;
    registrar(ponto(m[12]!, m[13]!, m[14]!), id);
    registrar(ponto(m[8]! * L + m[12]!, m[9]! * L + m[13]!, m[10]! * L + m[14]!), id);
  }
  for (const ids of porPonto.values()) {
    for (let i = 1; i < ids.length; i++) ligar(ids[0]!, ids[i]!);
  }

  // Agrupa os portadores do mesmo diâmetro/sistema/material ligados por conexões (e por portadores do mesmo grupo).
  const pai = new Map<Id, Id>();
  const achar = (id: Id): Id => {
    let raiz = id;
    while (pai.get(raiz) !== raiz) raiz = pai.get(raiz)!;
    let atual = id;
    while (pai.get(atual) !== atual) {
      const prox = pai.get(atual)!;
      pai.set(atual, raiz);
      atual = prox;
    }
    return raiz;
  };
  const unir = (a: Id, b: Id): void => {
    const ra = achar(a), rb = achar(b);
    if (ra !== rb) pai.set(rb, ra);
  };
  for (const [id, item] of porId) if (item.portador) pai.set(id, id);
  for (const [inicio, itemInicio] of porId) {
    if (!itemInicio.portador || !pai.has(inicio)) continue;
    // Caminha por conexões e por portadores de MESMA especificação; um portador de outro DN/sistema/material encerra o trecho.
    const vistos = new Set<Id>();
    const fila = [inicio];
    while (fila.length > 0) {
      const atual = fila.pop()!;
      if (vistos.has(atual)) continue;
      vistos.add(atual);
      for (const viz of adj.get(atual) ?? []) {
        const alvo = porId.get(viz);
        if (!alvo) continue;
        if (!alvo.portador) {
          fila.push(viz);
          continue;
        }
        if (alvo.spec !== itemInicio.spec) continue;
        unir(inicio, viz);
        fila.push(viz);
      }
    }
  }

  const melhor = new Map<Id, { id: Id; queda: boolean; L: number }>();
  for (const [id, item] of porId) {
    if (!item.portador || !pai.has(id)) continue;
    const raiz = achar(id);
    const L = typeof item.e.values?.L === 'number' && Number.isFinite(item.e.values.L) ? item.e.values.L : 0;
    const queda = temQueda(item.e);
    const atual = melhor.get(raiz);
    if (
      !atual ||
      (queda && !atual.queda) ||
      (queda === atual.queda && (L > atual.L || (L === atual.L && id < atual.id)))
    ) {
      melhor.set(raiz, { id, queda, L });
    }
  }
  const semRotulo = new Set<Id>();
  for (const id of porId.keys()) {
    if (!pai.has(id)) {
      semRotulo.add(id);
      continue;
    }
    if (melhor.get(achar(id))!.id !== id) semRotulo.add(id);
  }
  return semRotulo;
}

/**
 * Ids dos tubos/conexões que NÃO recebem a anotação do percurso no pavimento. Cache pelo conteúdo do pavimento
 * (elementos relevantes, estado de ocultação e famílias): 60 quadros seguidos calculam uma vez; só quando um tubo muda
 * o conjunto é refeito.
 */
export function trechosSemRotuloDoPercurso(p: Project, levelId: Id, hidden: ReadonlySet<string> | undefined): Set<Id> {
  const relevantes: Array<{ e: Component; familia: Familia | undefined }> = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || e.levelId !== levelId || hidden?.has(e.id)) continue;
    const familia = p.componentFamilies?.[e.familyId];
    if (!ehFamiliaDeTubo(familia)) continue;
    relevantes.push({ e, familia });
  }
  const assinatura = assinaturaDoPavimento(hidden, relevantes);
  const token = p.levels;
  let porNivel = CACHE_TRECHOS.get(token);
  if (!porNivel) {
    porNivel = new Map();
    CACHE_TRECHOS.set(token, porNivel);
  }
  const guardado = porNivel.get(levelId);
  if (guardado && guardado.assinatura === assinatura) {
    estatisticas.acertos += 1;
    return guardado.ids;
  }
  estatisticas.calculos += 1;
  const ids = calcularSemRotulo(relevantes);
  porNivel.set(levelId, { assinatura, ids });
  return ids;
}
