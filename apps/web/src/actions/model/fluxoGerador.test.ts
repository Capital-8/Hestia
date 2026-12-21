import { describe, expect, it } from 'vitest';
import { ActionError } from '@hestia/action-api';
import { validarFluxoPlanejado, type AmbientePlanejado, type ParedePlanejada, type PortaPlanejada } from './layoutCasa.ts';

const ambiente = (
  chave: string,
  nome: string,
  uso: AmbientePlanejado['uso'],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  suite = false,
): AmbientePlanejado => ({ chave, nome, uso, ...(suite ? { suite: true } : {}), x0, y0, x1, y1 });

const parede = (chave: string, entre: readonly [string, string]): ParedePlanejada => ({
  chave,
  a: { x: 0, y: 0 },
  b: { x: 1, y: 0 },
  externa: entre.includes('exterior'),
  entre,
});

const porta = (paredeChave: string, ambienteDestino: string): PortaPlanejada => ({
  paredeChave,
  ambienteDestino,
  tipoPreferido: 'interna',
  alinhamento: 'centro',
  afastamento: 0.15,
});

describe('gerador × matriz de fluxo', () => {
  it('erro de programa impossível explica o conflito e a alternativa nos sete idiomas', () => {
    // Quarto só alcançável atravessando o closet (ligação proibida closet↔circulação).
    const planta = {
      ambientes: [
        ambiente('h', 'Circulação', 'circulacao', 0, 0, 4, 1),
        ambiente('c', 'Closet', 'closet', 0, 1, 2, 3),
        ambiente('q', 'Quarto', 'quarto', 0, 3, 3, 6),
      ],
      paredes: [parede('pw1', ['h', 'c']), parede('pw2', ['c', 'q'])],
      portas: [porta('pw1', 'h'), porta('pw2', 'c')],
    };
    const frases = {
      pt: 'matriz de acesso',
      en: 'access matrix',
      es: 'matriz de acceso',
      de: 'Erschließungsmatrix',
      fr: 'matrice d’accès',
      it: 'matrice di accesso',
      pl: 'macierzy dostępu',
    } as const;
    for (const [lang, frase] of Object.entries(frases) as Array<[keyof typeof frases, string]>) {
      let erro: unknown;
      try {
        validarFluxoPlanejado(planta, lang);
      } catch (e) {
        erro = e;
      }
      expect(erro).toBeInstanceOf(ActionError);
      const err = erro as ActionError;
      expect(err.code).toBe('invalid_params');
      expect(err.message).toContain(frase);
      expect(err.message).toContain('↔');
      expect(Array.isArray(err.details?.conflito)).toBe(true);
      expect(Array.isArray(err.details?.alternativa)).toBe(true);
    }
  });

  it('aceita planta com quarto direto na circulação, closet/banho de suíte só na suíte e serviço com saída externa', () => {
    const planta = {
      ambientes: [
        ambiente('h', 'Circulação', 'circulacao', 0, 0, 6, 1),
        ambiente('q', 'Suíte', 'quarto', 0, 1, 3, 4, true),
        ambiente('c', 'Closet', 'closet', 3, 1, 5, 3),
        ambiente('b', 'Banheiro Suíte', 'banho', 5, 1, 7, 3, true),
        ambiente('coz', 'Cozinha', 'cozinha', 0, 4, 4, 7),
        ambiente('srv', 'Área de Serviço', 'servico', 4, 4, 6, 7),
      ],
      paredes: [
        parede('pw1', ['h', 'q']),
        parede('pw2', ['q', 'c']),
        parede('pw3', ['c', 'b']),
        parede('pw4', ['h', 'coz']),
        parede('pw5', ['coz', 'srv']),
        parede('pw6', ['srv', 'exterior']),
      ],
      portas: [
        porta('pw1', 'q'),
        porta('pw2', 'c'),
        porta('pw3', 'b'),
        porta('pw4', 'coz'),
        porta('pw5', 'srv'),
        porta('pw6', 'srv'),
      ],
    };
    expect(() => validarFluxoPlanejado(planta, 'pt')).not.toThrow();
  });
});
