/**
 * Troca cada trecho rígido (tubos, curvas e luvas de uma porta a outra) por um flexível entre as MESMAS peças, com a gravação de
 * ligações do próprio programa. Assim a rede, os circuitos e os condutores ficam como estavam; só muda o eletroduto e o traçado.
 */
import { isComponent, type Component, type Id, type ProjectStore } from '../../../packages/model/src/index.ts';
import * as E from '../../../packages/engine/src/index.ts';
import { ligacoesAbertas } from '../../../packages/tools/src/tuboApoio.ts';

const RIGIDO = /^fam_eletrica_(tubo|curva|luva)/;

export interface Trecho { circuitoId: Id; pontas: { componentId: Id; ligacaoId: string }[]; pecas: number }

/** Os trechos rígidos do projeto, cada um com as peças que ele une e o circuito que passa por ele. */
export function trechosRigidos(store: ProjectStore): Trecho[] {
  const p = store.project;
  const rigido = (id: Id): boolean => { const e = p.elements[id]; return isComponent(e) && RIGIDO.test(e.familyId); };
  const fiacao = E.fiacaoDoProjeto(p).trechos;
  const vistos = new Set<Id>();
  const out: Trecho[] = [];
  for (const id of Object.keys(p.elements)) {
    if (vistos.has(id) || !rigido(id)) continue;
    const cadeia = [id];
    vistos.add(id);
    const pontas: Trecho['pontas'] = [];
    let circuitoId = '';
    for (let i = 0; i < cadeia.length; i++) {
      const c = p.elements[cadeia[i]!] as Component;
      circuitoId ||= fiacao[c.id]?.condutores[0]?.circuitoId ?? '';
      for (const l of Object.values(c.ligacoes ?? {})) {
        if (!rigido(l.componenteId)) pontas.push({ componentId: l.componenteId, ligacaoId: l.ligacaoId });
        else if (!vistos.has(l.componenteId)) { vistos.add(l.componenteId); cadeia.push(l.componenteId); }
      }
    }
    out.push({ circuitoId, pontas, pecas: cadeia.length });
  }
  return out;
}

/** Entradas laterais da caixa de teto, deitada agora: cada trecho fica com a que olha para a outra ponta. */
function portasDasCaixas(store: ProjectStore, trechos: readonly Trecho[]): void {
  const p = store.project;
  const porCaixa = new Map<Id, { ponta: Trecho['pontas'][number]; outra: Id }[]>();
  for (const t of trechos) {
    t.pontas.forEach((ponta, i) => {
      const c = p.elements[ponta.componentId];
      if (isComponent(c) && c.familyId === 'fam_caixa_octogonal') (porCaixa.get(c.id) ?? porCaixa.set(c.id, []).get(c.id)!).push({ ponta, outra: t.pontas[1 - i]!.componentId });
    });
  }
  const abertas = ligacoesAbertas(p);
  for (const [id, usos] of porCaixa) {
    const caixa = p.elements[id] as Component;
    const livres = new Set(abertas.filter((l) => l.componentId === id).map((l) => l.lig.id));
    const direcoes = E.resolverComponente(p, caixa).ligacoes?.filter((l) => l.dominio === 'eletroduto' && livres.has(l.id)).map((l) => ({ id: l.id, d: E.ligacaoNoMundo(l, caixa).direcaoMundo })) ?? [];
    const custo = (porta: (typeof direcoes)[number], outra: Id): number => {
      const o = p.elements[outra] as Component;
      // A saída de cima (dentro da laje) só quando as laterais acabam.
      if (Math.abs(porta.d[2]!) > 0.5) return 10;
      const [dx, dy] = [o.x - caixa.x, o.y - caixa.y];
      return 1 - (porta.d[0]! * dx + porta.d[1]! * dy) / (Math.hypot(dx, dy) || 1);
    };
    let melhor: { total: number; ids: string[] } = { total: Infinity, ids: [] };
    const tentar = (i: number, total: number, ids: string[]): void => {
      if (total >= melhor.total) return;
      if (i === usos.length) { melhor = { total, ids }; return; }
      for (const porta of direcoes) if (!ids.includes(porta.id)) tentar(i + 1, total + custo(porta, usos[i]!.outra), [...ids, porta.id]);
    };
    tentar(0, 0, []);
    usos.forEach((u, i) => { u.ponta.ligacaoId = melhor.ids[i] ?? u.ponta.ligacaoId; });
  }
}

/** Planos de ligação (um por circuito) com as portas dos trechos já removidos. */
export function planosDosTrechos(store: ProjectStore, trechos: readonly Trecho[], nivelPadrao: Id): E.PlanoLigacao[] {
  portasDasCaixas(store, trechos);
  const p = store.project;
  const porta = (q: Trecho['pontas'][number]): E.PortaDeEletroduto => {
    const c = p.elements[q.componentId] as Component;
    const l = E.resolverComponente(p, c).ligacoes!.find((x) => x.id === q.ligacaoId)!;
    const m = E.ligacaoNoMundo(l, c);
    return { componentId: c.id, ligacaoId: q.ligacaoId, xyz: [...m.posicaoMundo] as [number, number, number], direcao: [...m.direcaoMundo] as [number, number, number] };
  };
  const planos = new Map<Id, E.PlanoLigacao>();
  for (const t of trechos) {
    const [de, para] = [porta(t.pontas[0]!), porta(t.pontas[1]!)];
    let plano = planos.get(t.circuitoId);
    const nivel = (p.elements[de.componentId] as Component).levelId ?? nivelPadrao;
    if (!plano) planos.set(t.circuitoId, (plano = { circuitoId: t.circuitoId, rotas: [], jaLigados: [], semLigacao: [], dn: 20, cotaM: E.cotaHorizontal(p, nivel) }));
    plano.rotas.push({ circuitoId: t.circuitoId, de, para, distanciaM: Math.hypot(...de.xyz.map((v, i) => v - para.xyz[i]!)) });
  }
  return [...planos.values()];
}
