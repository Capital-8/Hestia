import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  colisaoDaPortaDoQuadro,
  createEmptyProject,
  ehComponenteQuadroPorta,
  familiaDaBiblioteca,
  makeWall,
  validarFamilia,
  valoresDaPortaDoQuadro,
  type Component,
  type Project,
  type Wall,
} from './index.ts';

/*
 * Porta articulada e espelho interno do quadro de distribuição (ficha elet-quadro-porta): parâmetros, valores padrão,
 * corpo da porta com origem na dobradiça e rotação por expressão, colisão simples do giro com parede/piso.
 */

const QUADRO = ID_QUADRO_ELETRICO;

function projetoCom(values?: Component['values'], extra: Partial<Component> = {}, parede?: { a: { x: number; y: number }; b: { x: number; y: number } }): { p: Project; c: Component } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(QUADRO)!);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    ...(values ? { values } : {}), ...extra,
  };
  p.elements.qd = c;
  if (parede) {
    p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: parede.a, b: parede.b }), order: 2 } as Wall;
  }
  return { p, c };
}

describe('quadro: porta articulada — parâmetros e corpo', () => {
  it('expõe ângulo da porta (0–120), lado da dobradiça (esquerda|direita) e porta transparente', () => {
    const f = FAMILIA_QUADRO_ELETRICO;
    const ang = f.parametros.find((p) => p.id === 'anguloPorta')!;
    expect(ang.tipo).toBe('numero');
    expect(ang.padrao).toBe(0);
    expect(ang.min).toBe(0);
    expect(ang.max).toBe(120);
    const lado = f.parametros.find((p) => p.id === 'ladoDobradica')!;
    expect(lado.tipo).toBe('enum');
    expect(lado.padrao).toBe('esquerda');
    expect(lado.opcoes!.map((o) => o.valor)).toEqual(['esquerda', 'direita']);
    const trans = f.parametros.find((p) => p.id === 'portaTransparente')!;
    expect(trans.tipo).toBe('booleano');
    expect(trans.padrao).toBe(false);
    expect(f.parametros.find((p) => p.id === 'L')!.padrao).toBe(400);
    expect(f.parametros.find((p) => p.id === 'A')!.padrao).toBe(500);
    expect(f.parametros.find((p) => p.id === 'P')!.padrao).toBe(120);
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
  });

  it('expõe ângulo do espelho (0–100) e lado do espelho (lateral|superior)', () => {
    const f = FAMILIA_QUADRO_ELETRICO;
    const ang = f.parametros.find((p) => p.id === 'anguloEspelho')!;
    expect(ang.tipo).toBe('numero');
    expect(ang.padrao).toBe(0);
    expect(ang.min).toBe(0);
    expect(ang.max).toBe(100);
    const lado = f.parametros.find((p) => p.id === 'ladoEspelho')!;
    expect(lado.tipo).toBe('enum');
    expect(lado.padrao).toBe('lateral');
    expect(lado.opcoes!.map((o) => o.valor)).toEqual(['lateral', 'superior']);
  });

  it('o corpo da porta tem origem na dobradiça e rotação em Z por expressão do ângulo', () => {
    const corpos = FAMILIA_QUADRO_ELETRICO.corpos ?? [];
    const porta = corpos.find((c) => c.id === 'portaAberta')!;
    expect(porta).toBeTruthy();
    expect(porta.quadro.origem[0]).toContain('ladoDobradica');
    expect(porta.quadro.rotacao![2]).toContain('anguloPorta');
    expect(porta.quadro.rotacao![2]).toContain('ladoDobradica');
    const espelho = corpos.find((c) => c.id === 'espelhoRecortes')!;
    expect(espelho).toBeTruthy();
    expect(espelho.quadro.origem[0]).toContain('ladoEspelho');
    expect(espelho.quadro.origem[2]).toContain('ladoEspelho');
    expect(espelho.quadro.rotacao!.join(' ')).toContain('anguloEspelho');
    const dobradicas = corpos.filter((c) => c.id.startsWith('dobradica'));
    expect(dobradicas.length).toBeGreaterThanOrEqual(2);
    expect(dobradicas.length).toBeLessThanOrEqual(3);
  });

  it('lê os valores efetivos da instância e abre 90° no modo legado mostrarInterior', () => {
    const { p, c } = projetoCom({ anguloPorta: 60, ladoDobradica: 'direita', portaTransparente: true, anguloEspelho: 40, ladoEspelho: 'superior' });
    expect(valoresDaPortaDoQuadro(p, c)).toMatchObject({
      anguloPorta: 60, anguloEfetivo: 60, ladoDobradica: 'direita', portaTransparente: true,
      anguloEspelho: 40, ladoEspelho: 'superior', mostrarInterior: false, L: 400, A: 500, P: 120,
    });
    const legado = projetoCom({ mostrarInterior: true });
    expect(valoresDaPortaDoQuadro(legado.p, legado.c)).toMatchObject({ anguloPorta: 0, anguloEfetivo: 90, mostrarInterior: true });
    expect(ehComponenteQuadroPorta(p, c)).toBe(true);
  });
});

describe('quadro: colisão simples da porta aberta', () => {
  it('porta fechada não acusa colisão; aberta contra uma parede no giro acusa parede e não bloqueia', () => {
    const fechada = projetoCom({ anguloPorta: 0 }, {}, { a: { x: -1, y: -0.2 }, b: { x: 1, y: -0.2 } });
    expect(colisaoDaPortaDoQuadro(fechada.p, fechada.c)).toEqual({ colide: false, motivo: null });
    const aberta = projetoCom({ anguloPorta: 90 }, {}, { a: { x: -1, y: -0.2 }, b: { x: 1, y: -0.2 } });
    expect(colisaoDaPortaDoQuadro(aberta.p, aberta.c)).toEqual({ colide: true, motivo: 'parede', paredeId: 'w1' });
    expect(aberta.p.elements.qd).toBe(aberta.c);
  });

  it('parede atrás do plano da porta não colide; parede livre não colide; piso abaixo acusa piso', () => {
    const atras = projetoCom({ anguloPorta: 90 }, {}, { a: { x: -1, y: 0.5 }, b: { x: 1, y: 0.5 } });
    expect(colisaoDaPortaDoQuadro(atras.p, atras.c)).toEqual({ colide: false, motivo: null });
    const longe = projetoCom({ anguloPorta: 90 }, {}, { a: { x: -1, y: -2 }, b: { x: 1, y: -2 } });
    expect(colisaoDaPortaDoQuadro(longe.p, longe.c)).toEqual({ colide: false, motivo: null });
    const piso = projetoCom({ anguloPorta: 90 }, { z: -0.05 });
    expect(colisaoDaPortaDoQuadro(piso.p, piso.c)).toEqual({ colide: true, motivo: 'piso' });
  });
});
