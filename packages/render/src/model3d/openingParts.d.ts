import { type OpeningGeometry, type OpeningModel, type PartMaterial, type PartProfile, type PartRole, type WallFrame } from '@hestia/engine';
import { type Id, type Opening, type OpeningType, type Project } from '@hestia/model';
/**
 * Peça da esquadria no 3D, em coordenadas locais do vão: x ao longo da parede, y na profundidade (0 = eixo da
 * parede), z acima do peitoril. A cena transforma cada peça em caixa e a põe no grupo do vão. `material` é o papel
 * lógico do modelo único; `materialId` já é o material do projeto (`frameMaterialId`, vidro, concreto ou metal).
 */
export interface OpeningPiece {
    w: number;
    d: number;
    h: number;
    x: number;
    y: number;
    z: number;
    materialId: Id;
    material: PartMaterial;
    /** Papel da peça no modelo (batente, folha, vidro, alizar, verga, ...). */
    role: PartRole;
    /**
     * Dobradiça da folha aberta: eixo `z` em (x = at, y = atS) ou eixo `x` em (y = atS, z = at). Ausente = peça fixa.
     * `angle` já vem do `angle3d` do tipo (radianos) com o sinal do movimento do modelo.
     */
    hinge?: {
        axis: 'x' | 'z';
        at: number;
        atS?: number;
        angle: number;
    };
    /** Deslocamento do estado aberto (correr), em metros, no sistema local do vão. */
    slide?: {
        dx: number;
        dy: number;
        dz: number;
    };
    /** Seção do modelo (batente em peça única): a peça vira um prisma extrudado, não uma caixa. */
    profile?: PartProfile;
    /** Peças do mesmo `group` formam UMA peça física (alizar): o desenho une os contornos. */
    group?: string;
}
/**
 * Adaptador fino do modelo único para o 3D: cada `OpeningPart` vira uma peça centrada no sistema local do vão (caixa ou,
 * com `profile`, um prisma extrudado), com a dobradiça (`hinge`) ou o deslocamento (`slide`) do movimento do modelo.
 * `open` liga o estado aberto com o `angle3d`
 * do tipo (graus → rad) e `partTransformed`; o detalhe 3D (`detail3d`) só filtra os papéis que a vista mostra.
 */
export declare function openingPieces(p: Project, o: Opening, g: OpeningGeometry, f: WallFrame, H: number, open: boolean): OpeningPiece[];
/**
 * Adaptador do modelo já montado (o mesmo de `buildOpeningModel`): cada `OpeningPart` vira uma `OpeningPiece`, com a
 * seção (`profile`) e o grupo físico (`group`) copiados. Exposto para os testes validarem o caminho do batente em L
 * antes de o motor de FR1 ser integrado; a vista usa sempre o modelo real.
 */
export declare function pecasDoModelo(p: Project, t: OpeningType, model: OpeningModel, open: boolean): OpeningPiece[];
