import { fiacaoDoProjeto, tipoDoNoEletrico } from '@hestia/engine';
import { circuitoDoComponente, disciplineOfElement, isComponent, type Id, type Project } from '@hestia/model';

/*
 * Rede elétrica na folha do preventivo: a rede comum sai; o que alimenta alarme ou iluminação de emergência fica. Eletroduto
 * sem nenhum condutor (rede ainda sem circuito) também fica: não há como dizer que é rede comum, e sumir calado seria pior.
 */

const doPreventivo = (tipo: string | undefined): boolean => tipo === 'alarme' || tipo === 'emergencia';

/** Componentes elétricos que a planta do preventivo não mostra. */
export function eletricosForaDoPreventivo(p: Project): Set<Id> {
  const circuitos = p.circuitosEletricos ?? {};
  const fiacao = fiacaoDoProjeto(p);
  const caixas = new Set<Id>();
  for (const c of fiacao.condutores) if (doPreventivo(circuitos[c.circuitoId]?.tipo)) for (const id of c.caixaIds) caixas.add(id);
  const fora = new Set<Id>();
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || disciplineOfElement(e, p) !== 'eletrico') continue;
    const tipo = tipoDoNoEletrico(p, e);
    if (tipo === 'eletroduto' || tipo === 'eletrocalha') {
      const condutores = fiacao.trechos[e.id]?.condutores ?? [];
      if (condutores.length === 0 || condutores.some((c) => doPreventivo(circuitos[c.circuitoId]?.tipo))) continue;
    } else if (caixas.has(e.id) || doPreventivo(circuitoDoComponente(circuitos, e.id)?.tipo)) {
      continue;
    }
    fora.add(e.id);
  }
  return fora;
}
