import { describe, expect, it } from 'vitest';
import { detalharBloco } from './bloco.ts';
import { larguraTextoMm } from './estilo.ts';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';
import { detalharPilar } from './pilar.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { detalharSapata } from './sapata.ts';
import type { DetalheElemento } from './tipos.ts';

const E = projetoEstrutural();
const planta = (d: DetalheElemento) => d.desenhos.find((x) => x.id === 'planta')!;

describe('revisão das folhas: textos livres do desenho', () => {
  it('na planta de sapatas e blocos, eixos e vigas só passam um toco do contorno (não cruzam as cotas)', () => {
    for (const d of [...E.sapatas.map((id) => detalharSapata(E.project, id)), ...E.blocos.map((id) => detalharBloco(E.project, id))]) {
      const des = planta(d);
      const contorno = des.lista.strokes.filter((s) => s.role === 'contorno-concreto').flatMap((s) => s.pts);
      const xs = contorno.map((q) => q.x);
      const ys = contorno.map((q) => q.y);
      // eixos e faces de viga: até 0,12 m (menos de 5 mm em 1:25) para fora; a cota começa a 6 mm
      const folga = 0.13;
      const linhas = des.lista.strokes.filter((s) => s.role === 'eixo' || (s.role === 'lider' && s.pts.length === 2));
      for (const q of linhas.flatMap((s) => s.pts)) {
        expect(q.x, d.marca).toBeGreaterThanOrEqual(Math.min(...xs) - folga);
        expect(q.y, d.marca).toBeGreaterThanOrEqual(Math.min(...ys) - folga);
      }
    }
  });

  it('a chamada do arranque fica acima do nível do piso', () => {
    let conferidas = 0;
    for (const id of E.pilares) {
      for (const des of detalharPilar(E.project, id).desenhos.filter((x) => x.id === 'lances')) {
        const niveis = des.lista.labels.filter((l) => /^[+-]\d+,\d\d$/.test(l.text));
        const piso = Math.min(...niveis.map((l) => l.at.y));
        for (const l of des.lista.labels.filter((x) => /\(S\d\)$/.test(x.text))) {
          const meia = (larguraTextoMm(l.text, l.papel!.fontMm!) * l.papel!.escala) / 2000;
          expect(l.at.y - meia, `${id} ${l.text}`).toBeGreaterThan(piso - 0.1);
          conferidas++;
        }
      }
    }
    expect(conferidas).toBeGreaterThan(0);
  });

  it('na planta de armação das lajes, nenhum rótulo de barra vai parar sobre a cota total', () => {
    let conferidas = 0;
    for (const nivel of E.project.levels) {
      // Só as plantas têm contorno e cota total; as formas dobradas do pavimento são outros desenhos.
      for (const des of detalharArmacaoDoNivel(E.project, nivel.id).desenhos.filter((x) => /^nivel-(positiva|negativa)/.test(x.id))) {
        const contorno = des.lista.strokes.filter((s) => s.role === 'contorno-concreto').flatMap((s) => s.pts);
        const oeste = Math.min(...contorno.map((q) => q.x));
        for (const l of des.lista.labels.filter((x) => /^\d+ N\d+ /.test(x.text))) {
          expect(l.at.x, l.text).toBeGreaterThan(oeste - 0.35);
          conferidas++;
        }
      }
    }
    expect(conferidas).toBeGreaterThan(0);
  });
});
