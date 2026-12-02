import { consultarCircuitos, type CircuitoConsultado, type Component, type DominioLigacao, type Id, type Project } from '@hestia/model';
import { comprimentoDaPeca } from '../eletrica/comprimentoCircuito.ts';
import { diagnosticarRede, type CodigoDiagnostico } from './diagnosticoRede.ts';
import { classeDe, type Classe } from './movimentoLigadoRede.ts';

/*
 * NAVEGADOR DE SISTEMAS (ficha F7): árvore pura do projeto, para o painel. Não lê a interface e não muda nada.
 * Raízes: "Hidráulica" (sistemas gravados em `sistemasMep` e, depois, os elementos sem sistema por domínio), "Elétrica"
 * (quadros > circuitos > pontos, e os eletrodutos e caixas ligados ao quadro pela rede de ligações; sistemas elétricos gravados;
 * circuitos sem quadro) e "Outros". Cada elemento entra num único nó. Os contadores somam os filhos; `problemas` conta os
 * diagnósticos de `diagnosticarRede` dos elementos do nó. Textos de rótulo em português (o painel é em português, como Circuitos).
 */

export type TipoNo = 'grupo' | 'sistema' | 'quadro' | 'circuito' | 'elemento';

export interface NoArvore {
  /** Chave estável do nó (a mesma para o mesmo projeto). */
  chave: string;
  tipo: TipoNo;
  rotulo: string;
  /** Elemento do próprio nó (folha ou quadro): é o alvo de "Selecionar" e "Ir para". */
  elementoId?: Id;
  /** Domínio do sistema ou do elemento, quando houver. */
  dominio?: DominioLigacao;
  /** Todos os elementos do nó e dos filhos, sem repetição, na ordem da árvore. Contador = `ids.length`. */
  ids: Id[];
  /** Comprimento total (m) dos tubos do nó e dos filhos (distância entre as ligações; curva vale a corda). */
  comprimentoM: number;
  /** Diagnósticos de `diagnosticarRede` dos elementos do nó e dos filhos. */
  problemas: number;
  /** Códigos dos diagnósticos do próprio elemento (só nas folhas e nos quadros). */
  codigos: CodigoDiagnostico[];
  filhos: NoArvore[];
}

export interface ArvoreSistemas {
  raizes: NoArvore[];
  /** Elementos distintos que entraram na árvore. */
  elementos: number;
  /** Total de diagnósticos da rede que caem em elementos da árvore. */
  problemas: number;
}

export const DOMINIOS_HIDRAULICOS: readonly DominioLigacao[] = ['agua_fria', 'agua_quente', 'esgoto', 'ventilacao', 'pluvial', 'gas', 'incendio'];
const DOMINIOS_ELETRICOS: readonly DominioLigacao[] = ['eletrica_forca', 'eletrica_dados', 'eletroduto', 'eletrocalha'];

export const ROTULO_DOMINIO: Readonly<Record<DominioLigacao, string>> = {
  agua_fria: 'Água fria',
  agua_quente: 'Água quente',
  esgoto: 'Esgoto',
  ventilacao: 'Ventilação',
  pluvial: 'Pluvial',
  gas: 'Gás',
  incendio: 'Incêndio',
  eletrica_forca: 'Elétrica força',
  eletrica_dados: 'Elétrica dados',
  eletroduto: 'Eletroduto',
  eletrocalha: 'Eletrocalha',
  ar_insuflamento: 'Ar insuflamento',
  ar_retorno: 'Ar retorno',
  refrigerante: 'Refrigerante',
  estrutural: 'Estrutural',
};

type Grupo = 'hid' | 'ele' | 'outro';
const ROTULO_GRUPO: Readonly<Record<Grupo, string>> = { hid: 'Hidráulica', ele: 'Elétrica', outro: 'Outros' };
const ROTULO_CLASSE: Readonly<Record<Classe, string>> = { tubo: 'Tubos', peca: 'Conexões', terminal: 'Aparelhos' };
const ORDEM_CLASSE: readonly Classe[] = ['tubo', 'peca', 'terminal'];
const COLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

/** Dados de um componente que a árvore usa. */
interface Info {
  c: Component;
  nome: string;
  dominio?: DominioLigacao;
  grupo: Grupo;
  classe: Classe;
  comprimento: number;
  sistemaId?: Id;
}

const dominiosDe = (p: Project, c: Component): DominioLigacao[] => [...new Set((p.componentFamilies?.[c.familyId]?.ligacoes ?? []).map((l) => l.dominio))];

function grupoDeDominios(doms: readonly DominioLigacao[]): Grupo {
  if (doms.some((d) => DOMINIOS_HIDRAULICOS.includes(d))) return 'hid';
  return doms.some((d) => DOMINIOS_ELETRICOS.includes(d)) ? 'ele' : 'outro';
}

function infoDe(p: Project, c: Component): Info {
  const doms = dominiosDe(p, c);
  const classe = classeDe(p, c);
  const sistemaId = Object.values(c.ligacoes ?? {}).find((cx) => cx.sistemaId !== undefined && p.sistemasMep?.[cx.sistemaId])?.sistemaId;
  const info: Info = { c, nome: p.componentFamilies?.[c.familyId]?.nome ?? c.familyId, grupo: grupoDeDominios(doms), classe, comprimento: classe === 'tubo' ? comprimentoDaPeca(p, c) : 0 };
  if (doms[0] !== undefined) info.dominio = doms[0];
  if (sistemaId !== undefined) info.sistemaId = sistemaId;
  return info;
}

/** Monta um nó de grupo com os filhos: soma ids (sem repetir), comprimento e problemas; `proprio` é o elemento do próprio nó. */
function agrupa(
  chave: string,
  tipo: TipoNo,
  rotulo: string,
  filhos: NoArvore[],
  extra: { dominio?: DominioLigacao; elementoId?: Id; problemasProprios?: CodigoDiagnostico[] } = {},
): NoArvore {
  const ids = new Set<Id>(extra.elementoId !== undefined ? [extra.elementoId] : []);
  let comprimentoM = 0;
  let problemas = extra.problemasProprios?.length ?? 0;
  for (const f of filhos) {
    for (const id of f.ids) ids.add(id);
    comprimentoM += f.comprimentoM;
    problemas += f.problemas;
  }
  const no: NoArvore = { chave, tipo, rotulo, ids: [...ids], comprimentoM, problemas, codigos: extra.problemasProprios ?? [], filhos };
  if (extra.elementoId !== undefined) no.elementoId = extra.elementoId;
  if (extra.dominio !== undefined) no.dominio = extra.dominio;
  return no;
}

/** Subgrupos por classe (Tubos, Conexões, Aparelhos), só os que têm elementos; cada elemento é uma folha. */
function porClasse(chave: string, infos: Info[], folha: (i: Info) => NoArvore): NoArvore[] {
  return ORDEM_CLASSE.flatMap((classe) => {
    const do_ = infos.filter((i) => i.classe === classe);
    return do_.length === 0 ? [] : [agrupa(`${chave}:${classe}`, 'grupo', ROTULO_CLASSE[classe], do_.map(folha))];
  });
}

/** "Sem sistema": elementos de um grupo, em subgrupos por domínio (na ordem da primeira aparição). */
function semSistema(chave: string, infos: Info[], folha: (i: Info) => NoArvore): NoArvore | null {
  if (infos.length === 0) return null;
  const porDominio = new Map<string, Info[]>();
  for (const i of infos) {
    const k = i.dominio ?? '';
    porDominio.set(k, [...(porDominio.get(k) ?? []), i]);
  }
  const subs = [...porDominio].map(([k, lista]) => agrupa(`${chave}:${k}`, 'grupo', k === '' ? 'Sem domínio' : ROTULO_DOMINIO[k as DominioLigacao], lista.map(folha), k === '' ? {} : { dominio: k as DominioLigacao }));
  return agrupa(`${chave}:semsistema`, 'grupo', 'Sem sistema', subs);
}

/** Eletrodutos e caixas ligados ao quadro pela rede de ligações (só elétricos, não usados), em largura. */
function redeDoQuadro(p: Project, quadroId: Id, infos: Map<Id, Info>, usados: Set<Id>): Info[] {
  const visitados = new Set<Id>([quadroId]);
  const fila: Id[] = [quadroId];
  const out: Info[] = [];
  for (let i = 0; i < fila.length; i++) {
    const atual = p.elements[fila[i] ?? ''];
    if (atual?.kind !== 'component') continue;
    for (const cx of Object.values(atual.ligacoes ?? {})) {
      const info = infos.get(cx.componenteId);
      if (!info || visitados.has(cx.componenteId) || info.grupo !== 'ele') continue;
      visitados.add(cx.componenteId);
      fila.push(cx.componenteId);
      if (!usados.has(cx.componenteId)) out.push(info);
    }
  }
  return out;
}

export function montarArvoreSistemas(p: Project): ArvoreSistemas {
  const diag = new Map<Id, CodigoDiagnostico[]>();
  for (const d of diagnosticarRede(p)) diag.set(d.elementId, [...(diag.get(d.elementId) ?? []), d.codigo]);
  const infos = new Map<Id, Info>();
  for (const e of Object.values(p.elements)) if (e.kind === 'component') infos.set(e.id, infoDe(p, e));
  const usados = new Set<Id>();
  const folha = (i: Info): NoArvore => {
    const codigos = diag.get(i.c.id) ?? [];
    const no = agrupa(`el:${i.c.id}`, 'elemento', i.nome, [], { elementoId: i.c.id, problemasProprios: codigos, ...(i.dominio ? { dominio: i.dominio } : {}) });
    no.comprimentoM = i.comprimento;
    return no;
  };
  const porId = (id: Id): Info | undefined => infos.get(id);
  const marcar = (i: Info): Info => (usados.add(i.c.id), i);

  // 1) Elétrica: quadros > circuitos > pontos, e a rede de eletrodutos e caixas de cada quadro.
  const consulta = consultarCircuitos(p);
  const ordem = (a: CircuitoConsultado, b: CircuitoConsultado): number => COLATOR.compare(a.nome, b.nome);
  const eletricos: NoArvore[] = [];
  const quadrosIds = new Set(consulta.quadros.map((q) => q.id));
  for (const q of consulta.quadros) {
    const quadroInfo = porId(q.id);
    if (quadroInfo) marcar(quadroInfo);
    const circuitos = consulta.circuitos.filter((c) => c.quadroId === q.id).sort(ordem);
    const filhos: NoArvore[] = circuitos.map((c) => {
      const pontos = c.pontos.map((pt) => porId(pt.componenteId)).filter((i): i is Info => i !== undefined && !usados.has(i.c.id)).map(marcar);
      return agrupa(`circ:${c.id}`, 'circuito', c.nome, pontos.map(folha));
    });
    const rede = redeDoQuadro(p, q.id, infos, usados).map(marcar);
    if (rede.length > 0) filhos.push(agrupa(`rede:${q.id}`, 'grupo', 'Eletrodutos e caixas', rede.map(folha)));
    eletricos.push(agrupa(`quadro:${q.id}`, 'quadro', q.nome, filhos, { elementoId: q.id, problemasProprios: diag.get(q.id) ?? [] }));
  }
  const semQuadro = consulta.circuitos.filter((c) => c.quadroId === undefined || !quadrosIds.has(c.quadroId)).sort(ordem);
  if (semQuadro.length > 0) {
    const filhos = semQuadro.map((c) => {
      const pontos = c.pontos.map((pt) => porId(pt.componenteId)).filter((i): i is Info => i !== undefined && !usados.has(i.c.id)).map(marcar);
      return agrupa(`circ:${c.id}`, 'circuito', c.nome, pontos.map(folha));
    });
    eletricos.push(agrupa('semquadro', 'grupo', 'Sem quadro', filhos));
  }

  // 2) Sistemas gravados (`sistemasMep`), por grupo do domínio; cada um com os elementos ligados a ele.
  const porSistema = new Map<Id, Info[]>();
  for (const i of infos.values()) {
    if (usados.has(i.c.id) || i.sistemaId === undefined) continue;
    porSistema.set(i.sistemaId, [...(porSistema.get(i.sistemaId) ?? []), i]);
  }
  const sistemas = [...porSistema].sort(([a], [b]) => COLATOR.compare(p.sistemasMep?.[a]?.nome ?? a, p.sistemasMep?.[b]?.nome ?? b)).map(([sid, lista]) => {
    const sis = p.sistemasMep?.[sid];
    const marcados = lista.map(marcar);
    const dominio = sis?.dominio;
    return agrupa(`sis:${sid}`, 'sistema', sis?.nome ?? sid, porClasse(`sis:${sid}`, marcados, folha), dominio !== undefined ? { dominio } : {});
  });
  const sistemasDo = (g: Grupo): NoArvore[] => sistemas.filter((s) => grupoDoSistema(s.dominio) === g);

  // 3) O que sobrou: "Sem sistema", por grupo e domínio.
  const sobras = (g: Grupo): Info[] => [...infos.values()].filter((i) => !usados.has(i.c.id) && i.grupo === g).map(marcar);
  const sobraHid = semSistema('hid', sobras('hid'), folha);
  const sobraEle = semSistema('ele', sobras('ele'), folha);
  const sobraOutro = semSistema('outro', sobras('outro'), folha);

  const grupos: Record<Grupo, NoArvore[]> = {
    hid: [...sistemasDo('hid'), ...(sobraHid ? [sobraHid] : [])],
    ele: [...eletricos, ...sistemasDo('ele'), ...(sobraEle ? [sobraEle] : [])],
    outro: [...sistemasDo('outro'), ...(sobraOutro ? [sobraOutro] : [])],
  };
  const raizes = (['hid', 'ele', 'outro'] as const)
    .filter((g) => grupos[g].length > 0)
    .map((g) => agrupa(`raiz:${g}`, 'grupo', ROTULO_GRUPO[g], grupos[g]));
  const total = raizes.reduce((s, r) => s + r.ids.length, 0);
  return { raizes, elementos: total, problemas: raizes.reduce((s, r) => s + r.problemas, 0) };
}

/** Grupo de um sistema gravado, pelo domínio dele (sem domínio conhecido: "Outros"). */
function grupoDoSistema(dominio: DominioLigacao | undefined): Grupo {
  return dominio === undefined ? 'outro' : grupoDeDominios([dominio]);
}
