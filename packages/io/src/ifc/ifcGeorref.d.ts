/**
 * Georreferência do IFC: um único ângulo de norte (`Localizacao.norteVerdadeiro`, o "Angle to True North"),
 * a origem em coordenadas compartilhadas (leste, norte, altitude) e o sistema de coordenadas (EPSG).
 *
 * - `IfcGeometricRepresentationContext.TrueNorth`: o norte verdadeiro no plano XY do projeto, (sen θ, cos θ).
 * - `IfcProjectedCRS` + `IfcMapConversion`: só quando a Localização define o CRS (`crsDaLocalizacao`). O eixo X do projeto
 *   no mapa é (cos θg, sen θg), com θg = θ + γ (`anguloQuadricula`: γ = convergência meridiana, quando há zona e latitude/longitude):
 *   é exatamente `coordenadaReal` do modelo, então a coordenada de mapa de um ponto no IFC é a mesma que o Hestia mostra, e
 *   confere com a projeção cartográfica. `TrueNorth` continua sendo o norte verdadeiro θ, sem correção.
 * - Sem CRS não se escreve nada além do `TrueNorth`: nada é inventado (o aviso GRF003 permanece).
 */
import { type Project } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type StepWriter } from './ifcStep.ts';
/** Norte verdadeiro no plano do projeto: o ângulo θ vai do +y do projeto até o norte, sentido horário. */
export declare function trueNorthOf(p: Pick<Project, 'localizacao'>): [number, number];
/** `IfcProjectedCRS` e `IfcMapConversion` da Localização (SIRGAS 2000 / UTM). Devolve `false` quando não há CRS a declarar. */
export declare function addGeorreferencia(w: StepWriter, p: Project, context: number, lengthUnit: number): boolean;
/** Aviso de exportação quando o IFC sai sem sistema de coordenadas (sem zona UTM na Localização); `null` se há CRS a declarar. */
export declare function avisoSemGeorreferencia(p: Pick<Project, 'localizacao'>, lang: Lang): string | null;
