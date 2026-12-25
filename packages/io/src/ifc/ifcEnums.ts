import esquema from './ifcEnumsIfc4.json';

/*
 * Enumerações do IFC4 por entidade e posição do atributo (gerado por `scripts/ifc-quality/gerar-esquema.py`). O exportador
 * consulta a tabela para nunca escrever um `PredefinedType` que o esquema não tem (o valor pode vir da família, inclusive
 * de família criada pelo usuário), e o teste rápido confere com ela todas as enumerações do arquivo.
 */

const ENUMS: Readonly<Record<string, readonly string[]>> = esquema.enums;
const ENTIDADES: Readonly<Record<string, Readonly<Record<string, string>>>> = esquema.entidades;
const PREDEFINIDO: Readonly<Record<string, number>> = esquema.predefinido;

/** Valores aceitos no atributo `indice` (a partir de 0) da entidade, ou `undefined` quando ele não é enumeração. */
export function valoresDoEnum(entidade: string, indice: number): readonly string[] | undefined {
  const nome = ENTIDADES[entidade]?.[String(indice)];
  return nome === undefined ? undefined : ENUMS[nome];
}

/** Posição do atributo `PredefinedType` na entidade, ou `undefined` quando ela não o tem no IFC4. */
export const indiceDoPredefinido = (entidade: string): number | undefined => PREDEFINIDO[entidade];

/**
 * `PredefinedType` que a entidade aceita para o `valor` pedido: ele mesmo quando existe no esquema; senão `USERDEFINED`
 * (o nome fica no `ObjectType`/`ElementType`) ou, sem valor pedido, `NOTDEFINED`. Entidade sem `PredefinedType` devolve
 * `undefined`.
 */
export function predefinidoValido(entidade: string, valor: string | undefined): string | undefined {
  const indice = indiceDoPredefinido(entidade);
  if (indice === undefined) return undefined;
  const valores = valoresDoEnum(entidade, indice)!;
  if (valor === undefined) return 'NOTDEFINED';
  if (valores.includes(valor)) return valor;
  return valores.includes('USERDEFINED') ? 'USERDEFINED' : 'NOTDEFINED';
}
