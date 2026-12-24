/**
 * GlobalId de 22 caracteres derivado de forma determinística de `key` (o id do elemento no projeto, com o tipo, p.ex.
 * `wall:<id>`). Os 128 bits vêm de quatro hashes de 32 bits; o primeiro caractere leva os 2 bits de cima e cada um dos
 * outros 21 leva 6 bits, como manda o IfcGloballyUniqueId. O mesmo `key` sempre dá o mesmo GlobalId.
 */
export declare function ifcGuid(key: string): string;
