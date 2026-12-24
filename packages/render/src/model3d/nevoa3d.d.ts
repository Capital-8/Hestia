/**
 * Faixa da névoa linear da cena 3D, dimensionada pela câmera e pela caixa da cena. Com a névoa fixa de 60 a 170 m, o
 * "Enquadrar tudo" numa obra grande (câmera a ~230 m) esmaecia a cena inteira até sumir. Agora a faixa cresce até a
 * parte mais distante da cena ficar antes do esmaecimento total; cenas pequenas continuam exatamente em 60 a 170 m.
 */
/** Ponto (m) no formato de `THREE.Vector3`: a função não depende do three. */
export interface PontoNevoa {
    x: number;
    y: number;
    z: number;
}
/** Caixa (m) da cena no formato de `THREE.Box3`. Vazia quando `min` passa de `max` (o `Box3` vazio do three). */
export interface CaixaNevoa {
    min: PontoNevoa;
    max: PontoNevoa;
}
/** Faixa de partida da névoa (m): a que o app usava desde sempre. Cenas pequenas ficam exatamente nela. */
export declare const NEVOA: {
    readonly near: 60;
    readonly far: 170;
};
/**
 * Faixa (`near`, `far`) da névoa linear para a câmera em `camera` e a cena na `caixa` (ou null sem cena).
 * `far` = distância da câmera ao canto mais longe da caixa mais a diagonal dela (o mesmo "×2 do raio" do plano distante
 * da câmera), e nunca menos que 170 m. `near` mantém a proporção de partida (60/170) e nunca menos que 60 m.
 * Com câmera ou caixa inválidas, devolve a faixa de partida.
 */
export declare function faixaDaNevoa(camera: PontoNevoa, caixa: CaixaNevoa | null): {
    near: number;
    far: number;
};
