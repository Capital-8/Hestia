/*
 * UV automática por projeção de CAIXA (em metros) para malhas de corpo sem UV, como a malha editável: cada vértice projeta no plano
 * do eixo dominante da sua normal (X → y,z; Y → x,z; Z → x,y). A textura sai com a escala real do material, igual à das peças.
 * Em superfície lisa, onde o eixo dominante troca, a textura muda de direção (costura da projeção): é o limite deste método.
 */
export function uvProjecaoCaixa(positions: readonly number[], normals: readonly number[]): number[] {
  const uvs: number[] = [];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const nx = Math.abs(normals[i] ?? 0);
    const ny = Math.abs(normals[i + 1] ?? 0);
    const nz = Math.abs(normals[i + 2] ?? 0);
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (nx >= ny && nx >= nz) uvs.push(y, z);
    else if (ny >= nz) uvs.push(x, z);
    else uvs.push(x, y);
  }
  return uvs;
}
