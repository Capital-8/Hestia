import { type SlotVegetacao, type UvRect, type Vec3 } from './geradorBase.ts';
import { ConstrutorMalhaBase } from './construtorBase.ts';
export declare class ConstrutorMalha extends ConstrutorMalhaBase {
    /** Fronde arqueada 3D de palmeira em perfil em V invertido com caimento progressivo. */
    addArchedPalmFrond(slot: SlotVegetacao, origin: Vec3, yaw: number, pitchStart: number, length: number, width: number, archDrop: number, segs: number, twist: number): void;
    /**
     * Cartela dobrada em V ao meio (4 triângulos): `centro` no meio da cartela, `dir` ao longo (v) e `right` na largura.
     */
    addCartela(slot: SlotVegetacao, centro: Vec3, dir: Vec3, right: Vec3, len: number, width: number, dobra: number, centroCopa: Vec3, domo: number, uvRect?: UvRect, plana?: boolean): void;
    /**
     * Lâmina curva ao longo de uma linha central: `linhas` dá o ponto, o lado, a meia largura e a dobra de cada seção.
     * Com `colunas` = 3 a nervura do meio fica separada (dobra em V); com 2 é uma fita simples.
     */
    addLamina(slot: SlotVegetacao, linhas: readonly {
        readonly p: Vec3;
        readonly lado: Vec3;
        readonly meia: number;
        readonly dobra: number;
    }[], colunas: 2 | 3, uvRect?: UvRect): void;
    addLathePot(slotVaso: SlotVegetacao, slotSolo: SlotVegetacao, rBase: number, rTop: number, hPot: number, segs: number): void;
    addIcoSphereDot(slot: SlotVegetacao, center: Vec3, radius: number): void;
}
