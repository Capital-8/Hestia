import { describe, expect, it } from 'vitest';
import { defaultPenTable } from '@hestia/model';
import { ajustesDePenas, aplicarPenas } from './penas.ts';
import { detalharPilar } from './index.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';

describe('penas do detalhamento', () => {
  const E = projetoEstrutural();
  it('tabela padrão ou ausente não muda nada', () => {
    expect(ajustesDePenas(undefined, 'cor')).toEqual({});
    expect(ajustesDePenas(defaultPenTable(), 'cor')).toEqual({});
  });

  it('espessura mudada na tabela vale para todos os papéis da pena e só no que mudou; cor só no perfil colorido', () => {
    const t = defaultPenTable();
    t.rows['det.barra'] = { mm: 1.0, color: '#ff0000' };
    expect(ajustesDePenas(t, 'mono')).toEqual({ barra: { mm: 1 }, 'barra-interna': { mm: 1 }, 'barra-pele': { mm: 1 }, 'barra-negativa': { mm: 1 }, 'barra-tirante': { mm: 1 }, 'barra-desdobrada': { mm: 1 } });
    expect(ajustesDePenas(t, 'cor').barra).toEqual({ mm: 1, cor: '#ff0000' });
  });

  it('aplicar nos traços do detalhe: espessura e cor trocadas, o original do cache fica intacto', () => {
    const d = detalharPilar(E.project, E.pilares[0]!, { lang: 'pt', perfil: 'cor' });
    const t = defaultPenTable();
    t.rows['det.estribo'] = { mm: 0.5, color: '#00aa00' };
    const novo = aplicarPenas(d, ajustesDePenas(t, 'cor'));
    const estribos = (x: typeof d): { mm: number | undefined; color: string }[] => x.desenhos.flatMap((q) => q.lista.strokes.filter((s) => s.role === 'estribo-corte' || s.role === 'estribo').map((s) => ({ mm: s.papel?.mm, color: s.color })));
    expect(estribos(novo).length).toBeGreaterThan(0);
    expect(estribos(novo).every((s) => s.mm === 0.5 && s.color === '#00aa00')).toBe(true);
    expect(estribos(d).some((s) => s.mm === 0.5)).toBe(false);
  });
});
