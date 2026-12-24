/**
 * Arestas de uma malha de triângulos pelo ângulo entre faces: o mesmo critério e a mesma saída do `THREE.EdgesGeometry`, sem as cadeias
 * de texto e os objetos por triângulo dele. O `EdgesGeometry` gasta ~10 µs por triângulo (hash em texto por vértice e por aresta); um guarda-corpo
 * de balaústres tem ~9 mil triângulos, então ligar as arestas num projeto com dezenas de escadas com guarda-corpo levava segundos. Aqui o vértice
 * é identificado por um inteiro (posição arredondada a 1e-4, como lá) e a aresta por um número, e a ordem das arestas é a mesma (ordem de inserção).
 *
 * Igual ao do three (conferido em `arestasRapidas3d.test.ts`): triângulo degenerado (dois vértices no mesmo ponto arredondado) é ignorado; a aresta
 * compartilhada em sentido oposto sai se o cosseno entre as normais das faces é <= cos(limiar); aresta sem par sai ao final.
 */
/**
 * Arestas (pares de pontos, `x y z x y z ...`) da malha. `posicoes` são `x y z` por vértice; `indices` (opcional) lista os triângulos, e sem eles
 * cada três vértices seguidos são um triângulo. `limiarGraus`: a aresta só sai se o ângulo entre as faces passa disso.
 */
export declare function arestasPorAngulo(posicoes: ArrayLike<number>, indices: ArrayLike<number> | null, limiarGraus: number, normaisVertice?: ArrayLike<number>): number[];
/**
 * Arestas de uma malha de PAREDE: só as vincadas de verdade. Difere de `arestasPorAngulo` em dois pontos: (1) a aresta
 * compartilhada por três ou mais triângulos (a malha do furo e as camadas de mesmo material encostadas deixam faces sobrepostas
 * e leques de triangulação, que viravam linhas soltas sobre a parede) sai só se algum par de faces vizinhas se separa por mais
 * do limiar; (2) o ângulo entre faces ignora o sentido da normal (duas folhas sobrepostas ao contrário são a mesma superfície,
 * não um vinco de 180°). Aresta de um triângulo só (borda aberta) sai, como no `EdgesGeometry`.
 */
export declare function arestasDeParede(posicoes: ArrayLike<number>, indices: ArrayLike<number> | null, limiarGraus: number): number[];
