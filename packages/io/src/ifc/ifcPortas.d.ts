import { type Component } from '@hestia/model';
import type { LigacaoResolvida, ResolucaoFamilia } from '@hestia/engine';
import { type IfcCtx, type IfcStorey } from './ifcCtx.ts';
/**
 * Domínio → `SystemType` (`IfcDistributionSystemEnum`). CONFERIR: nomes do enum de memória (eletroduto e eletrocalha caem em
 * ELECTRICAL; estrutural não tem sistema e sai NOTDEFINED).
 */
export declare const SISTEMA_IFC: Record<LigacaoResolvida['dominio'], string>;
/**
 * Domínio → `PredefinedType` da porta (`IfcDistributionPortTypeEnum`, IFC4). CONFERIR: nomes do enum; o sistema continua em
 * `SystemType` (`SISTEMA_IFC`), então os dois atributos dizem a mesma coisa em camadas diferentes, como no IFC4.
 */
export declare const PREDEFINIDO_DA_PORTA: Record<LigacaoResolvida['dominio'], string>;
/** Chave da porta de uma ligação de uma instância: `componenteId|ligacaoId`. */
export declare const chaveDaPorta: (componenteId: string, ligacaoId: string) => string;
/**
 * A porta de rede existe fisicamente no produto? Ligação elétrica e de eletroduto é sempre física; ligação hidráulica só
 * quando a classe do produto a conduz. Assim um detector ou um acionador com uma ligação hidráulica herdada de dados
 * antigos não ganha porta de água, mas as portas de reserva das caixas e dos dispositivos continuam saindo.
 */
export declare function portaFisica(classe: string, dominio: LigacaoResolvida['dominio']): boolean;
/**
 * Portas de uma instância: um `IFCDISTRIBUTIONPORT` por ligação resolvida e física, na colocação do pavimento (cota local).
 * As portas do produto vão juntas em um único `IFCRELNESTS` (IFC4), que é o vínculo recomendado porta↔elemento; as portas
 * também vão para `portas` (por `chaveDaPorta`), para o `IFCRELCONNECTSPORTS`.
 * Atributos da porta (IFC4): GlobalId, OwnerHistory, Name, Description, ObjectType, ObjectPlacement, Representation,
 * FlowDirection, PredefinedType (domínio) e SystemType.
 */
export declare function addPortas(c: IfcCtx, comp: Component, res: ResolucaoFamilia, st: IfcStorey, produto: number, portas: Map<string, number>, classe: string): void;
/**
 * `IFCRELCONNECTSPORTS` de cada par de portas conectadas (`Component.ligacoes`, simétrico): uma relação por par, mesmo que a
 * conexão esteja escrita nos dois lados. Par com alguma porta ausente (instância sem pavimento) não sai.
 */
export declare function addConexoesDePortas(c: IfcCtx, portas: ReadonlyMap<string, number>): void;
