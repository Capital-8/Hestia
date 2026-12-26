import type { Component, Familia } from '@hestia/model';
import type { ResolucaoFamilia } from '@hestia/engine';
import { gid, optStr, type IfcCtx } from './ifcCtx.ts';
import { predefinidoValido } from './ifcEnums.ts';
import { predefinidoDoComponente, propriedadesComuns, propriedadesProprias, psetComumDaClasse, tipoIfcDaClasse } from './ifcMep.ts';
import { propertySet } from './ifcProperties.ts';
import { en, list, OMIT, ref, stepString } from './ifcStep.ts';

/** Conjunto nosso do tipo (o que o padrão não define). */
const PSET_TIPO = 'Hestia_Tipo';

/** `PredefinedType` vem como enum IFC (ex.: `BEND`); texto livre ou fora desse formato não é usado. */
export const TIPO_PREDEFINIDO = /^[A-Z][A-Z_]*$/;

/** `IfcTypeObject` escrito: id, ocorrências e se ele define o `PredefinedType` (aí a ocorrência o deixa vazio). */
export interface TipoDeComponente {
  id: number;
  membros: number[];
  definePredefinido: boolean;
}

export type TiposDeComponente = Map<string, TipoDeComponente>;

/** Nome do tipo: nome da família com o nome do tipo, quando o tipo tem um nome próprio (senão só a família). */
function nomeDoTipo(familia: Familia, comp: Component): string {
  const tipo = familia.tipos.find((t) => t.id === (comp.typeId ?? familia.tipoPadrao));
  return tipo && tipo.nome !== familia.nome ? `${familia.nome} - ${tipo.nome}` : familia.nome;
}

/**
 * `IfcTypeObject` da família + tipo, criado uma vez; o chamador junta a ocorrência em `membros` (o
 * `IFCRELDEFINESBYTYPE` sai no fim de `addComponents`). Os conjuntos de propriedades vão no `HasPropertySets` do próprio
 * tipo. Classe sem tipo IFC (mobiliário) não escreve nada. A ocorrência continua com `ObjectType` = família, para os
 * leitores que não seguem o tipo.
 */
export function tipoDoComponente(
  c: IfcCtx,
  comp: Component,
  familia: Familia,
  classe: string,
  res: ResolucaoFamilia,
  tipos: TiposDeComponente,
  predefinidoExplicito?: string,
): TipoDeComponente | undefined {
  const classeDoTipo = tipoIfcDaClasse(classe);
  if (classeDoTipo === undefined) return undefined;
  const chave = `${familia.id}:${comp.typeId ?? 'padrao'}`;
  const known = tipos.get(chave);
  if (known) return known;
  const declarado = predefinidoExplicito ?? predefinidoDoComponente(familia, classe);
  // Sem valor adequado, USERDEFINED (com o ElementType da família); o esquema não aceita NOTDEFINED como padrão.
  const predefinido = predefinidoValido(classeDoTipo, declarado !== undefined && TIPO_PREDEFINIDO.test(declarado) ? declarado : 'USERDEFINED')!;
  const psets: number[] = [];
  const padrao = psetComumDaClasse(classe);
  if (padrao !== undefined) psets.push(propertySet(c, `pset:tipo:${chave}`, padrao, propriedadesComuns(classe, familia, res)));
  const proprias = propriedadesProprias(classe, res);
  if (proprias.length > 0) psets.push(propertySet(c, `pset:tipo-hestia:${chave}`, PSET_TIPO, proprias));
  const id = c.w.add(classeDoTipo, [
    gid(`tipo:${chave}`),
    OMIT,
    stepString(nomeDoTipo(familia, comp)),
    OMIT,
    OMIT,
    psets.length > 0 ? list(psets.map(ref)) : OMIT,
    OMIT,
    optStr(comp.typeId ?? familia.tipoPadrao),
    // `USERDEFINED` exige o nome no `ElementType`.
    predefinido === 'USERDEFINED' ? stepString(familia.id) : OMIT,
    en(predefinido),
  ]);
  const registro: TipoDeComponente = { id, membros: [], definePredefinido: predefinido !== 'NOTDEFINED' };
  tipos.set(chave, registro);
  return registro;
}
