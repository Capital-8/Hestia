import { matrizDoComponente, type Component, type Familia, type Id, type Project } from '@hestia/model';

function ehFamiliaDeTubo(familia: Pick<Familia, 'categoria'> | undefined): boolean {
  return familia?.categoria === 'tubulacao' || familia?.categoria === 'conexao_tubo' || familia?.categoria === 'eletroduto';
}

/**
 * Um percurso é um conjunto ligado de trechos e conexões do mesmo sistema (a ligação ao quadro, que é de outra
 * categoria, não emenda percursos): no máximo o trecho mais longo recebe o rótulo curto, para o DN não se repetir em
 * cada peça. Os demais trechos do mesmo percurso ficam sem a etiqueta; a legenda da vista traz o diâmetro padrão.
 */
export function trechosSemRotuloDoPercurso(p: Project, levelId: Id, hidden: ReadonlySet<string> | undefined): Set<Id> {
  const tubos: Component[] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component' || e.levelId !== levelId || hidden?.has(e.id)) continue;
    if (!ehFamiliaDeTubo(p.componentFamilies?.[e.familyId])) continue;
    tubos.push(e);
  }
  const semRotulo = new Set<Id>();
  if (tubos.length <= 1) return semRotulo;
  const pai = new Map<Id, Id>();
  const achar = (id: Id): Id => {
    let raiz = id;
    while (pai.get(raiz) !== raiz) raiz = pai.get(raiz)!;
    let atual = id;
    while (pai.get(atual) !== atual) {
      const prox = pai.get(atual)!;
      pai.set(atual, raiz);
      atual = prox;
    }
    return raiz;
  };
  const unir = (a: Id, b: Id): void => {
    const ra = achar(a), rb = achar(b);
    if (ra !== rb) pai.set(rb, ra);
  };
  for (const e of tubos) pai.set(e.id, e.id);
  for (const e of tubos) {
    for (const lig of Object.values(e.ligacoes ?? {}) as Array<{ componenteId?: Id } | undefined>) {
      const alvo = lig?.componenteId;
      if (alvo === undefined) continue;
      const outro = p.elements[alvo];
      if (outro?.kind !== 'component' || outro.levelId !== levelId || hidden?.has(outro.id)) continue;
      if (!ehFamiliaDeTubo(p.componentFamilies?.[outro.familyId])) continue;
      unir(e.id, outro.id);
    }
  }
  // Sem ligações gravadas (peças antigas ou testes): emenda por encontro de pontas do eixo.
  const semLigacao = tubos.filter((e) => Object.keys(e.ligacoes ?? {}).length === 0);
  if (semLigacao.length > 1) {
    const porPonto = new Map<string, Id>();
    const ponto = (x: number, y: number, z: number): string => `${Math.round(x * 1000)}|${Math.round(y * 1000)}|${Math.round(z * 1000)}`;
    const ligar = (k: string, id: Id): void => {
      const outro = porPonto.get(k);
      if (outro === undefined) porPonto.set(k, id);
      else unir(outro, id);
    };
    for (const e of semLigacao) {
      const m = matrizDoComponente(e);
      const L = typeof e.values?.L === 'number' && Number.isFinite(e.values.L) ? e.values.L / 1000 : 1;
      const a = ponto(m[12]!, m[13]!, m[14]!);
      const b = ponto(m[8]! * L + m[12]!, m[9]! * L + m[13]!, m[10]! * L + m[14]!);
      ligar(a, e.id);
      ligar(b, e.id);
    }
  }
  const melhor = new Map<Id, { id: Id; L: number }>();
  for (const e of tubos) {
    const raiz = achar(e.id);
    const L = typeof e.values?.L === 'number' && Number.isFinite(e.values.L) ? e.values.L : 0;
    const atual = melhor.get(raiz);
    if (!atual || L > atual.L || (L === atual.L && e.id < atual.id)) melhor.set(raiz, { id: e.id, L });
  }
  for (const e of tubos) {
    if (melhor.get(achar(e.id))!.id !== e.id) semRotulo.add(e.id);
  }
  return semRotulo;
}
