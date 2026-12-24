import { applyCommand as aplicar, BIBLIOTECA_MEP, createEmptyProject, etiquetasMepDe, ETIQUETAS_MEP_PADRAO, type Component, type EtiquetasMep, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { anguloLegivel, ancoraEtiquetaTubo, caixaDaEtiqueta, resolverColisoesEtiquetas, textoEtiquetaTubo, type EtiquetaMep } from './planEtiquetasMep.ts';
import { LIGHT, type LabelOp } from './types.ts';

const TUBO = 'fam_pvc_esgoto_tubo_corte';
const TE = 'fam_pvc_esgoto_te';
const QUADRO = 'fam_quadro_distribuicao_eletrico';
const H: Pick<Component, 'inclinacao'> = { inclinacao: [Math.PI / 2, 0] };
const ESC = 50;
const TODAS: EtiquetasMep = { tuboDn: true, tuboCota: true, tuboDeclividade: true, tuboSistema: true, conexao: true, circuito: true, quadro: true };
const SO = (k: keyof EtiquetasMep): EtiquetasMep => ({ ...ETIQUETAS_MEP_PADRAO, [k]: true });

function projetoCom(ids: string[]): Project {
  const p = createEmptyProject('t');
  for (const id of ids) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id);
    if (!f) throw new Error(`família ausente: ${id}`);
    aplicar(p, { type: 'upsertFamily', family: structuredClone(f) });
  }
  return p;
}
function peca(p: Project, id: string, familyId: string, extra: Partial<Component> = {}, values: Record<string, number> = {}): Component {
  const c = { id, kind: 'component', familyId, typeId: 'dn100', levelId: p.levels[0]!.id, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, values, ...extra } as Component;
  p.elements[id] = c;
  return c;
}
/** Planta do nível com as etiquetas dadas (escala 1:50); sem `etiquetas`, é a planta de antes. */
function planta(p: Project, etiquetas?: EtiquetasMep, hidden?: ReadonlySet<string>) {
  const opc = etiquetas ? { zoom: 100, etiquetas, escala: ESC } : {};
  return componentsPlanOps(p, p.levels[0]!.id, LIGHT, hidden, false, 'medium', false, opc);
}
const textos = (ls: LabelOp[]): string[] => ls.map((l) => l.text);
/** Tubo vertical leva só o rótulo de prumada, depois das etiquetas dos demais. */
const PRUMADA = 'Esgoto · DN 100 · sobe';

describe('texto da etiqueta de tubo', () => {
  const base = { zInicio: 0.3, zFim: 0.3, vertical: false, declividade: 0 };
  it('DN ligado: "DN 100"', () => expect(textoEtiquetaTubo({ ...base, dn: 100 }, SO('tuboDn'))).toBe('DN 100'));
  it('DN desligado: sem texto', () => expect(textoEtiquetaTubo({ ...base, dn: 100 }, ETIQUETAS_MEP_PADRAO)).toBe(''));
  it('cota ligada: z do eixo com 2 casas decimais em m', () => expect(textoEtiquetaTubo({ ...base, zInicio: 0.3, zFim: 0.36 }, SO('tuboCota'))).toBe('z 0,33 m'));
  it('declividade em % com uma casa, quando há', () => expect(textoEtiquetaTubo({ ...base, declividade: 0.02 }, SO('tuboDeclividade'))).toBe('2,0%'));
  it('declividade zero não aparece', () => expect(textoEtiquetaTubo({ ...base, declividade: 0 }, SO('tuboDeclividade'))).toBe(''));
  it('prumada sobe: "sobe a z" com a cota final', () => expect(textoEtiquetaTubo({ ...base, vertical: true, zInicio: 0, zFim: 2.8 }, SO('tuboCota'))).toBe('sobe a z 2,80 m'));
  it('prumada desce: "desce a z"', () => expect(textoEtiquetaTubo({ ...base, vertical: true, zInicio: 2.8, zFim: 0 }, SO('tuboCota'))).toBe('desce a z 0,00 m'));
  it('prumada não mostra declividade', () => expect(textoEtiquetaTubo({ ...base, vertical: true, zFim: 1, declividade: 0.5 }, SO('tuboDeclividade'))).toBe(''));
  it('sistema ligado com nome', () => expect(textoEtiquetaTubo({ ...base, sistema: 'Esgoto' }, SO('tuboSistema'))).toBe('Esgoto'));
  it('sistema sem nome: nada', () => expect(textoEtiquetaTubo({ ...base }, SO('tuboSistema'))).toBe(''));
  it('todas ligadas: DN, cota e declividade separados por dois espaços', () => {
    expect(textoEtiquetaTubo({ dn: 100, zInicio: 0, zFim: 0.2, vertical: false, declividade: 0.01 }, TODAS)).toBe('DN 100  z 0,10 m  1,0%');
  });
});

describe('posição e rotação da etiqueta de tubo', () => {
  it('no meio do trecho', () => {
    const r = ancoraEtiquetaTubo({ x: 0, y: 0 }, { x: 4, y: 0 }, 0.05, ESC);
    expect(r.at).toEqual({ x: 2, y: 0 });
  });
  it('deslocada perpendicular ao eixo (produto escalar zero) pelo raio mais a folga', () => {
    const r = ancoraEtiquetaTubo({ x: 0, y: 0 }, { x: 4, y: 0 }, 0.05, ESC);
    const d = r.papel!.desvio!;
    // Eixo (4, 0) no modelo; a normal na convenção de tela é (ux, -uy): o produto escalar com o eixo tem que ser zero.
    const nx = d.ux!;
    const ny = -d.uy!;
    expect(nx * 4 + ny * 0).toBeCloseTo(0, 9);
    expect(Math.hypot(nx, ny)).toBeCloseTo(1, 9);
    // Raio desenhado, folga e o respiro do texto de um trecho (a prumada, sem eixo em planta, não leva o respiro).
    expect(d.mm).toBeCloseTo(0.05 * (1000 / ESC) + 1.5 + 0.7, 9);
  });
  it('a folga cresce com o raio (tubo maior, etiqueta mais longe)', () => {
    const pequeno = ancoraEtiquetaTubo({ x: 0, y: 0 }, { x: 1, y: 0 }, 0.02, ESC).papel!.desvio!.mm;
    const grande = ancoraEtiquetaTubo({ x: 0, y: 0 }, { x: 1, y: 0 }, 0.1, ESC).papel!.desvio!.mm;
    expect(grande).toBeGreaterThan(pequeno);
  });
  it('rotação do texto acompanha o tubo, mas fica para cima (entre -90 e 90)', () => {
    expect(anguloLegivel(-1, 0)).toBeGreaterThan(-90);
    expect(anguloLegivel(-1, 0)).toBeLessThanOrEqual(90);
    expect(anguloLegivel(0, -1)).toBeCloseTo(90, 6); // -90 cai em 90 pela faixa (-90, 90]: texto para cima
    expect(anguloLegivel(1, 1)).toBeCloseTo(45, 6);
  });
  it('rotação legível em qualquer direção do eixo', () => {
    for (let a = 0; a < 360; a += 7) {
      const r = anguloLegivel(Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180));
      expect(r).toBeGreaterThan(-90 - 1e-9);
      expect(r).toBeLessThanOrEqual(90 + 1e-9);
    }
  });
  it('prumada: etiqueta ao lado do círculo, sem rotação', () => {
    const r = ancoraEtiquetaTubo({ x: 2, y: 3 }, undefined, 0.05, ESC);
    expect(r.at).toEqual({ x: 2, y: 3 });
    expect(r.rotation).toBe(0);
    expect(r.papel!.desvio!.ux).toBe(1);
  });
});

describe('caixa e colisão das etiquetas', () => {
  const lab = (text: string, at: { x: number; y: number }, prioridade: number, rotation = 0): EtiquetaMep => ({
    label: { at, text, rotation, center: true, papel: { escala: ESC, fontMm: 2.5 } },
    prioridade,
  });
  it('caixa girada de 90 graus troca largura e altura', () => {
    const reta = caixaDaEtiqueta({ at: { x: 0, y: 0 }, text: 'DN 100000', center: true, papel: { escala: ESC, fontMm: 2.5 } })!;
    const girada = caixaDaEtiqueta({ at: { x: 0, y: 0 }, text: 'DN 100000', rotation: 90, center: true, papel: { escala: ESC, fontMm: 2.5 } })!;
    expect(reta.maxX - reta.minX).toBeCloseTo(girada.maxY - girada.minY, 9);
  });
  it('etiqueta sem medidas em papel não tem caixa (não colide)', () => {
    expect(caixaDaEtiqueta({ at: { x: 0, y: 0 }, text: 'x' })).toBeNull();
  });
  it('duas etiquetas no mesmo lugar: a de maior prioridade fica', () => {
    const baixa = { ...lab('DN 100', { x: 0, y: 0 }, 2) };
    const alta = { ...lab('C1', { x: 0, y: 0 }, 3) };
    const out = resolverColisoesEtiquetas([baixa, alta]);
    expect(out).toEqual([alta.label]);
  });
  it('a de menor prioridade some mesmo vindo antes na ordem', () => {
    const a = lab('X', { x: 0, y: 0 }, 1);
    const b = lab('Y', { x: 0, y: 0 }, 4);
    expect(resolverColisoesEtiquetas([a, b]).map((l) => l.text)).toEqual(['Y']);
  });
  it('etiquetas longe uma da outra ficam todas', () => {
    const out = resolverColisoesEtiquetas([lab('A', { x: 0, y: 0 }, 2), lab('B', { x: 50, y: 0 }, 2)]);
    expect(out).toHaveLength(2);
  });
  it('colisão é determinística: mesma entrada, mesma saída e ordem original mantida', () => {
    const entrada = [lab('A', { x: 0, y: 0 }, 2), lab('B', { x: 0.001, y: 0 }, 2), lab('C', { x: 9, y: 9 }, 1)];
    const um = resolverColisoesEtiquetas(entrada).map((l) => l.text);
    const dois = resolverColisoesEtiquetas(entrada).map((l) => l.text);
    expect(um).toEqual(dois);
    expect(um).toEqual(['A', 'C']);
  });
  it('etiqueta sem papel passa sem colidir', () => {
    const sem: EtiquetaMep = { label: { at: { x: 0, y: 0 }, text: 'sem papel' }, prioridade: 1 };
    const out = resolverColisoesEtiquetas([sem, lab('A', { x: 0, y: 0 }, 4)]);
    expect(out.map((l) => l.text)).toEqual(['sem papel', 'A']);
  });
});

describe('planta com etiquetas', () => {
  it('padrão idêntico: sem configuração e com tudo desligado dão o mesmo plano, bit a bit', () => {
    const p = projetoCom([TUBO, TE]);
    peca(p, 't', TUBO, { ...H, x: 1, y: 2 }, { L: 2000, DN: 100 });
    peca(p, 'e', TE, { x: 4, y: 2 }, { DN: 100 });
    const sem = JSON.stringify(componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, {}));
    const tudoOff = JSON.stringify(componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { etiquetas: ETIQUETAS_MEP_PADRAO, escala: ESC }));
    expect(tudoOff).toBe(sem);
  });
  it('tubo com DN ligado: uma etiqueta com DN, no meio do trecho', () => {
    const p = projetoCom([TUBO]);
    peca(p, 't', TUBO, { ...H, x: 1, y: 2 }, { L: 2000, DN: 100 });
    const ls = planta(p, SO('tuboDn')).labels;
    expect(textos(ls)).toEqual(['DN 100']);
    expect(ls[0]!.at.x).toBeCloseTo(2, 3);
    expect(ls[0]!.at.y).toBeCloseTo(2, 3);
  });
  it('cada categoria liga e desliga sozinha: só cota ligada mostra só a cota', () => {
    const p = projetoCom([TUBO]);
    peca(p, 't', TUBO, { ...H, x: 0, y: 0, z: 0.4 }, { L: 2000, DN: 100 });
    const ls = planta(p, SO('tuboCota')).labels;
    expect(textos(ls)).toEqual(['z 0,40 m']);
  });
  it('tudo desligado: nenhuma etiqueta de tubo', () => {
    const p = projetoCom([TUBO]);
    peca(p, 't', TUBO, { ...H, x: 0, y: 0 }, { L: 2000, DN: 100 });
    expect(planta(p, ETIQUETAS_MEP_PADRAO).labels).toEqual([]);
  });
  it('desligar DN mantém a cota ligada (categorias independentes)', () => {
    const p = projetoCom([TUBO]);
    peca(p, 't', TUBO, { ...H, z: 0.4 }, { L: 2000, DN: 100 });
    const ambos = planta(p, { ...ETIQUETAS_MEP_PADRAO, tuboDn: true, tuboCota: true }).labels;
    expect(textos(ambos)).toEqual(['DN 100  z 0,40 m']);
    const soCota = planta(p, { ...ETIQUETAS_MEP_PADRAO, tuboCota: true }).labels;
    expect(textos(soCota)).toEqual(['z 0,40 m']);
  });
  it('tubo inclinado: declividade em % e texto legível', () => {
    const p = projetoCom([TUBO]);
    peca(p, 't', TUBO, { inclinacao: [Math.PI / 2 - 0.1, 0], x: 0, y: 0 }, { L: 2000, DN: 100 });
    const ls = planta(p, SO('tuboDeclividade')).labels;
    expect(textos(ls)).toHaveLength(1);
    expect(ls[0]!.text).toMatch(/^\d+,\d%$/);
    expect(ls[0]!.rotation!).toBeGreaterThan(-90);
    expect(ls[0]!.rotation!).toBeLessThanOrEqual(90);
  });
  it('prumada (tubo vertical): um rótulo só, com DN e "sobe a z"', () => {
    const p = projetoCom([TUBO]);
    peca(p, 'v', TUBO, { x: 1, y: 1, z: 0 }, { L: 2000, DN: 100 });
    const ls = planta(p, { ...ETIQUETAS_MEP_PADRAO, tuboDn: true, tuboCota: true }).labels;
    expect(textos(ls)).toEqual([`${PRUMADA} a z 2,00 m`]);
    expect(ls[0]!.rotation).toBe(0);
  });
  it('prumada: um rótulo só, sem cota quando a etiqueta de cota está desligada; iguais no mesmo ponto saem uma vez', () => {
    const p = projetoCom([TUBO]);
    peca(p, 'v', TUBO, { x: 1, y: 1, z: 0 }, { L: 2000, DN: 100 });
    peca(p, 'w', TUBO, { x: 1, y: 1, z: 0 }, { L: 2000, DN: 100 });
    expect(textos(planta(p, SO('tuboDn')).labels)).toEqual([PRUMADA]);
    expect(textos(planta(p).labels)).toEqual([PRUMADA]);
  });
  it('conexão ligada: nome da família e DN', () => {
    const p = projetoCom([TE]);
    peca(p, 'e', TE, { x: 4, y: 2 }, { DN: 100 });
    const ls = planta(p, SO('conexao')).labels;
    expect(ls).toHaveLength(1);
    expect(ls[0]!.text).toContain('DN 100');
    expect(ls[0]!.text.length).toBeGreaterThan('DN 100'.length);
  });
  it('conexão com categoria desligada: sem etiqueta', () => {
    const p = projetoCom([TE]);
    peca(p, 'e', TE, { x: 4, y: 2 }, { DN: 100 });
    expect(planta(p, SO('tuboDn')).labels).toEqual([]);
  });
  it('circuito: etiqueta com o nome, em cada ponto, na cor do circuito', () => {
    const p = projetoCom([TUBO]);
    peca(p, 'l1', TUBO, { x: 1, y: 1 });
    peca(p, 'l2', TUBO, { x: 5, y: 1 });
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, pontos: [{ componenteId: 'l1', potenciaVA: 100 }, { componenteId: 'l2', potenciaVA: 100 }], cor: '#d9480f' } };
    const ls = planta(p, SO('circuito')).labels;
    expect(textos(ls)).toEqual(['C1', 'C1', PRUMADA, PRUMADA]);
    expect(ls[0]!.color).toBe('#d9480f');
    expect(ls[1]!.at.x).toBe(5);
  });
  it('quadro: nome e quantidade de circuitos (singular e plural)', () => {
    const p = projetoCom([TUBO, QUADRO]);
    peca(p, 'q', QUADRO, { x: 0, y: 0 });
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, pontos: [], cor: '#d9480f', quadroId: 'q' } };
    expect(textos(planta(p, SO('quadro')).labels)).toEqual(['QD 1 · 1 circuito']);
    p.circuitosEletricos!.c2 = { id: 'c2', nome: 'C2', tipo: 'iluminacao', tensao: 127, pontos: [], cor: '#1c7ed6', quadroId: 'q' };
    expect(textos(planta(p, SO('quadro')).labels)).toEqual(['QD 1 · 2 circuitos']);
  });
  it('elemento oculto pela disciplina não tem etiqueta', () => {
    const p = projetoCom([TUBO]);
    peca(p, 'l1', TUBO, { x: 1, y: 1 });
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, pontos: [{ componenteId: 'l1', potenciaVA: 100 }], cor: '#d9480f' } };
    expect(planta(p, SO('circuito'), new Set(['l1'])).labels).toEqual([]);
  });
  it('a escala do papel vai para a etiqueta (tamanho acompanha a escala)', () => {
    const p = projetoCom([TUBO]);
    peca(p, 'l1', TUBO, { x: 1, y: 1 });
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, pontos: [{ componenteId: 'l1', potenciaVA: 100 }], cor: '#d9480f' } };
    const ls = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { etiquetas: SO('circuito'), escala: 100 }).labels;
    expect(ls[0]!.papel!.escala).toBe(100);
  });
  it('colisão no plano: circuito (prioridade maior) tira a etiqueta de tubo no mesmo lugar', () => {
    const p = projetoCom([TUBO]);
    peca(p, 't', TUBO, { ...H, x: 0, y: 0 }, { L: 2000, DN: 100 });
    peca(p, 'l1', TUBO, { x: 1, y: 0 });
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, pontos: [{ componenteId: 'l1', potenciaVA: 100 }], cor: '#d9480f' } };
    const ls = planta(p, { ...SO('tuboDn'), circuito: true }).labels;
    // premissa atualizada: liberado pelo dono 11/12 — a de menor prioridade é deslocada (com linha de chamada), não removida.
    expect(textos(ls)).toEqual(['DN 100', 'C1', PRUMADA]);
  });
  it('rótulo antigo (D1) continua valendo quando nenhuma etiqueta nova está ligada', () => {
    const p = projetoCom([TUBO]);
    peca(p, 't', TUBO, { ...H, x: 0, y: 0 }, { L: 2000, DN: 100 });
    const antigo = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { rotulo: true }).labels;
    expect(textos(antigo)).toEqual(['DN 100']);
  });
  it('a configuração lida do projeto (etiquetasMepDe) liga as etiquetas do plano', () => {
    const p = projetoCom([TUBO]);
    peca(p, 't', TUBO, { ...H }, { L: 2000, DN: 100 });
    p.settings.etiquetasMep = { tuboDn: true };
    expect(textos(planta(p, etiquetasMepDe(p.settings)).labels)).toEqual(['DN 100']);
  });
});
