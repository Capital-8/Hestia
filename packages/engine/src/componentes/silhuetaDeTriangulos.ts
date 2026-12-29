import { corposCorteWasmCarregado, pointInRing, ringArea, silhuetaDeAneisWasm, union, type MultiPolygon, type Ring } from '@hestia/geom';

/*
 * Silhueta de uma nuvem de triângulos projetados (todos anti-horários), pelo CONTORNO em vez da união dos triângulos. Cada triângulo
 * contribui com +1 ao número de voltas (winding) da região que cobre; a união é a região de número de voltas diferente de zero. Duas
 * arestas idênticas e de sentido oposto (a da face vizinha) somam zero, então REMOVÊ-LAS não muda o número de voltas em ponto nenhum:
 * sobram só as arestas de contorno (dezenas, em vez de milhares de triângulos). Elas se encadeiam em laços e uma união curta desses laços
 * resolve o que se cruza. O resultado é o mesmo da união de todos os triângulos, sem a explosão de interseções que a união direta tem quando
 * as faces de um tê ou de uma bolsa se sobrepõem com triangulações diferentes (3 s numa orientação do tê de esgoto; fase 5, P2).
 * Como o resto do código, devolve só os contornos EXTERNOS (laços horários, os furos, ficam de fora).
 */

/**
 * Grade (m) em que os vértices projetados são arredondados antes de achar o contorno. Malha pequena (tubo, curva, móvel) fica na grade fina de
 * 0,1 µm, que preserva a geometria exata. Malha grande (tê e outras conexões furadas: 8 mil triângulos) vai para 0,05 mm, invisível em
 * qualquer escala de desenho: a 0,1 µm a união do contorno de um tê de esgoto levava 3,4 s (milhares de quase coincidências entre as
 * triangulações das faces), a 10 µm 0,44 s e a 50 µm 0,1 s (fase 5, P2).
 */
export const GRADE_FINA = 1e-7;
export const GRADE_GROSSA = 5e-5;
export const TRIANGULOS_DA_MALHA_GRANDE = 2000;
export const gradeDaSilhueta = (triangulos: number): number => (triangulos > TRIANGULOS_DA_MALHA_GRANDE ? GRADE_GROSSA : GRADE_FINA);

/** Laços fechados (externos anti-horários e furos horários) das arestas que sobram depois de cancelar as opostas. */
function lacosDosAneis(aneis: readonly Ring[], grade: number): Ring[] {
  const ids = new Map<string, number>();
  const pontos: Array<{ x: number; y: number }> = [];
  const idDe = (p: { x: number; y: number }): number => {
    const k = `${Math.round(p.x / grade)},${Math.round(p.y / grade)}`;
    let id = ids.get(k);
    if (id === undefined) { id = pontos.length; ids.set(k, id); pontos.push(p); }
    return id;
  };
  // Arestas dirigidas pendentes: chave "de>para" -> quantidade. Entrando a oposta, uma delas sai.
  const pendentes = new Map<string, number>();
  for (const anel of aneis) {
    const v = anel.map(idDe);
    for (let i = 0; i < v.length; i++) {
      const a = v[i]!, b = v[(i + 1) % v.length]!;
      if (a === b) continue;
      const oposta = `${b}>${a}`;
      const n = pendentes.get(oposta);
      if (n !== undefined) {
        if (n === 1) pendentes.delete(oposta); else pendentes.set(oposta, n - 1);
        continue;
      }
      const k = `${a}>${b}`;
      pendentes.set(k, (pendentes.get(k) ?? 0) + 1);
    }
  }
  // Encadeia as arestas que sobraram em laços (qualquer decomposição serve: o número de voltas é o mesmo).
  const saidas = new Map<number, number[]>();
  for (const [k, n] of pendentes) {
    const [a, b] = k.split('>').map(Number) as [number, number];
    const lista = saidas.get(a) ?? [];
    for (let i = 0; i < n; i++) lista.push(b);
    saidas.set(a, lista);
  }
  const lacos: Ring[] = [];
  for (const [inicio] of saidas) {
    while ((saidas.get(inicio)?.length ?? 0) > 0) {
      const laco: number[] = [inicio];
      let atual = inicio;
      for (;;) {
        const prox = saidas.get(atual)?.pop();
        if (prox === undefined) break;
        if (prox === inicio) break;
        laco.push(prox);
        atual = prox;
      }
      if (laco.length < 3) continue;
      lacos.push(laco.map((id) => pontos[id]!));
    }
  }
  return lacos;
}

/** Laços anti-horários (contornos externos), únicos operandos da silhueta cheia de sempre. */
function operandosDosAneis(aneis: readonly Ring[], grade: number): MultiPolygon[] {
  const operandos: MultiPolygon[] = [];
  for (const anel of lacosDosAneis(aneis, grade)) {
    // Só laços anti-horários (externos); os horários são furos, que a silhueta externa ignora.
    if (ringArea(anel) > 0) operandos.push([[anel]]);
  }
  return operandos;
}

/** Contornos externos da união dos anéis (anti-horários, vértices já na grade), como pares x, y planos. */
export function silhuetaDeAneis(aneis: readonly Ring[], grade: number = GRADE_FINA, forcarTs = false): number[][] {
  if (!forcarTs && corposCorteWasmCarregado() && aneis.length > 0) {
    let totalPts = 0;
    for (const a of aneis) totalPts += a.length;
    const pts = new Float64Array(totalPts * 2);
    const starts = new Uint32Array(aneis.length + 1);
    let cursor = 0;
    for (let i = 0; i < aneis.length; i++) {
      starts[i] = cursor;
      const a = aneis[i]!;
      for (let k = 0; k < a.length; k++) {
        pts[cursor * 2] = a[k]!.x;
        pts[cursor * 2 + 1] = a[k]!.y;
        cursor++;
      }
    }
    starts[aneis.length] = cursor;
    const res = silhuetaDeAneisWasm(pts, starts, grade);
    if (res !== null) return res;
  }
  const operandos = operandosDosAneis(aneis, grade);
  if (operandos.length === 0) return [];
  const saida: number[][] = [];
  for (const poligono of union(...operandos)) {
    const externo = poligono[0];
    if (externo !== undefined && externo.length >= 3) saida.push(externo.flatMap((v) => [v.x, v.y]));
  }
  return saida;
}

/**
 * Silhueta completa da união dos anéis: um polígono por contorno externo, cada um com o anel externo e os furos
 * (anéis internos) que a união deixou. Pares x, y planos; o primeiro anel de cada polígono é o externo (anti-horário).
 */
export function silhuetaDeAneisComFuros(aneis: readonly Ring[], grade: number = GRADE_FINA): number[][][] {
  const lacos = lacosDosAneis(aneis, grade);
  if (lacos.length === 0) return [];
  const operandos: MultiPolygon[] = [];
  const externos: Ring[] = [];
  const furos: Ring[] = [];
  for (const anel of lacos) {
    const area = ringArea(anel);
    if (area > 0) {
      externos.push(anel);
      operandos.push([[anel]]);
    } else if (area < 0) {
      furos.push(anel);
    }
  }
  if (externos.length === 0) return [];
  // Cada furo entra no menor contorno externo que o contém (anéis alternados em ilhas dentro de furos).
  const areas = externos.map((a) => ringArea(a));
  for (const furo of furos) {
    const ponto = furo[0];
    if (!ponto) continue;
    let pai = -1;
    let menor = Infinity;
    for (let i = 0; i < externos.length; i++) {
      if (areas[i]! < menor && pointInRing(ponto, externos[i]!)) {
        pai = i;
        menor = areas[i]!;
      }
    }
    if (pai >= 0) operandos[pai]![0]!.push(furo);
  }
  const saida: number[][][] = [];
  for (const poligono of union(...operandos)) {
    const aneisDoPoligono: number[][] = [];
    for (const anel of poligono) {
      if (anel.length < 3) continue;
      aneisDoPoligono.push(anel.flatMap((v) => [v.x, v.y]));
    }
    if (aneisDoPoligono.length > 0) saida.push(aneisDoPoligono);
  }
  return saida;
}
