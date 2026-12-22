import { describe, expect, it } from 'vitest';
import { applyCommand, createEmptyProject, makeSlab, type Project, type Slab } from '@hestia/model';
import { detalharLaje } from './laje.ts';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const };

function projeto(giro: number): Project {
  const p = createEmptyProject();
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    armadura: [
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
      { papel: 'malha', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 15, direcao: 'y' },
    ],
  };
  const base = { ...makeSlab({ id: 'l', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 3 }, { x: 0, y: 3 }] }), order: 1, marca: 'L1', direcaoArmadura: { modo: 'borda', borda: 0 } } as Slab;
  p.elements.l = base;
  if (giro !== 0) applyCommand(p, { type: 'transform', ids: ['l'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: (giro * Math.PI) / 180 } });
  return p;
}

const textosDe = (d: { desenhos: readonly { id: string; lista: { labels: readonly { text: string }[] } }[] }): string[][] =>
  d.desenhos.filter((x) => /^(planta-|nivel-|corte-)/.test(x.id)).map((x) => [x.id, ...x.lista.labels.map((l) => l.text).sort()]);

/** Os rótulos de direção mudam com o ângulo (30° mostra 30°/120°); o resto das chamadas tem de ser igual. */
const semRotuloDirecao = (t: string): string =>
  t.replace(/DIREÇÃO (?:X|Y|\d+(?:[.,]\d+)?°)/g, 'DIREÇÃO').replace(/\((inf|sup)\. (?:X|Y|\d+(?:[.,]\d+)?°)\)/g, '($1.)');

describe('detalhamento da laje com direção definida', () => {
  it('laje girada 30 graus e alinhada à borda sai com as mesmas chamadas da laje reta', () => {
    const [reta, girada] = [projeto(0), projeto(30)];
    const esperado = textosDe(detalharLaje(reta, 'l', OPC)).filter(([id]) => /positiva|negativa|corte/.test(id!));
    expect(esperado.length).toBeGreaterThan(1);
    expect(textosDe(detalharLaje(girada, 'l', OPC)).filter(([id]) => /positiva|negativa|corte/.test(id!)).map((l) => l.map(semRotuloDirecao))).toEqual(esperado.map((l) => l.map(semRotuloDirecao)));
    const nivel = textosDe(detalharArmacaoDoNivel(reta, 'lv_0', OPC));
    expect(nivel.length).toBeGreaterThan(0);
    expect(textosDe(detalharArmacaoDoNivel(girada, 'lv_0', OPC)).map((l) => l.filter((t) => / N\d/.test(t) || /^N\d/.test(t)))).toEqual(nivel.map((l) => l.filter((t) => / N\d/.test(t) || /^N\d/.test(t))));
  });
});
