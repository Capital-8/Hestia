/**
 * Agrupamento das luminárias do projeto para a seção Iluminação (ficha W68).
 *
 * Puro e determinístico: lê `Project.elements` e `Project.componentFamilies`, junta as instâncias
 * de família com bloco `luz` por **família + tipo** (o “tipo de luminária” do catálogo) e devolve o
 * estado representativo do grupo — aceso quando todas as instâncias estão acesas e o dimmer da
 * primeira instância (os ids são ordenados antes, então a escolha não depende da ordem do arquivo).
 * Nada aqui grava: o painel entrega os ids ao chamador (W67 grava `lightOn`/`lightDimmer`).
 */

import {
  dimmerDaLuzDaInstancia,
  familiaDoComponente,
  luzDaInstanciaAcesa,
  type Component,
  type Id,
  type Project,
} from '@hestia/model';

export interface LuminariaGrupo {
  /** Chave estável `familyId\0typeId` (uso interno/React); não é id de projeto. */
  id: string;
  familyId: Id;
  typeId: Id | null;
  /** Nome da família (o “tipo de luminária” do catálogo). */
  nome: string;
  /** Nome do tipo da família, quando a instância aponta um tipo nomeado. */
  typeName?: string;
  /** Instâncias do grupo, em ordem de id. */
  ids: Id[];
  /** `true` quando todas as instâncias estão acesas (`lightOn` ausente = acesa). */
  acesa: boolean;
  /** Dimmer representativo do grupo (0..1), o da primeira instância na ordem de id. */
  dimmer: number;
}

const porId = (a: Component, b: Component): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const porNomeETipo = (a: LuminariaGrupo, b: LuminariaGrupo): number => {
  if (a.nome !== b.nome) return a.nome < b.nome ? -1 : 1;
  const ta = a.typeName ?? '';
  const tb = b.typeName ?? '';
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** Grupo de luminárias do projeto, na ordem família/tipo/nome. */
export function agruparLuminarias(p: Pick<Project, 'elements' | 'componentFamilies'>): LuminariaGrupo[] {
  const grupos = new Map<string, LuminariaGrupo>();
  const componentes = Object.values(p.elements)
    .filter((e): e is Component => e?.kind === 'component')
    .sort(porId);

  for (const componente of componentes) {
    const familia = familiaDoComponente(p, componente);
    if (!familia?.luz) continue;
    const typeId = componente.typeId ?? null;
    const chave = `${familia.id}\u0000${typeId ?? ''}`;
    const tipo = typeId === null ? undefined : familia.tipos.find((t) => t.id === typeId);
    const existente = grupos.get(chave);
    if (existente) {
      existente.ids.push(componente.id);
      existente.acesa = existente.acesa && luzDaInstanciaAcesa(componente);
      continue;
    }
    grupos.set(chave, {
      id: chave,
      familyId: familia.id,
      typeId,
      nome: familia.nome,
      ...(tipo ? { typeName: tipo.nome } : {}),
      ids: [componente.id],
      acesa: luzDaInstanciaAcesa(componente),
      dimmer: dimmerDaLuzDaInstancia(componente),
    });
  }

  return [...grupos.values()].sort(porNomeETipo);
}
