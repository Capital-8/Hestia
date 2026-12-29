import { describe, expect, it } from 'vitest';
import { chaveDePecaDaFamilia, familiaDaBiblioteca, validarFamilia } from '../../index.ts';
import { FAMILIA_INC_PONTO_ENCONTRO, FAMILIA_INC_VOCE_AQUI, INCENDIO_PLANO_EMERGENCIA } from './incendioPlanoEmergencia.ts';

/* Marcadores do plano de emergência: componentes comuns da biblioteca (todas as ferramentas do Modificar valem). */

describe('marcadores do plano de emergência', () => {
  it('estão na biblioteca, validam sem erro e não têm ligações de rede', () => {
    expect(INCENDIO_PLANO_EMERGENCIA.map((f) => f.id)).toEqual([FAMILIA_INC_VOCE_AQUI, FAMILIA_INC_PONTO_ENCONTRO]);
    for (const f of INCENDIO_PLANO_EMERGENCIA) {
      expect(familiaDaBiblioteca(f.id)).toBeDefined();
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.ligacoes).toEqual([]);
    }
  });

  it('"você está aqui" é de parede e o ponto de encontro é de nível; ambos têm símbolo de planta', () => {
    expect(familiaDaBiblioteca(FAMILIA_INC_VOCE_AQUI)!.hospedagem).toBe('parede');
    expect(familiaDaBiblioteca(FAMILIA_INC_PONTO_ENCONTRO)!.hospedagem).toBe('nivel');
    for (const f of INCENDIO_PLANO_EMERGENCIA) expect((f.simbolos ?? []).length).toBeGreaterThan(0);
  });

  it('entram na categoria Placas (penas, visibilidade e IFC seguem a categoria)', () => {
    for (const f of INCENDIO_PLANO_EMERGENCIA) expect(chaveDePecaDaFamilia(f.id)).toBe('peca:placas');
  });
});
