import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarAgendaPreparo3d, podePreaquecer3d } from './preparo3dOcioso.ts';

describe('preparo 3D em segundo plano (ficha h-busca)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('só prepara antes do primeiro 3D, fora da aba 3D e com elementos', () => {
    expect(podePreaquecer3d(false, 'plan', 10)).toBe(true);
    expect(podePreaquecer3d(false, 'plan', 500)).toBe(true);
    expect(podePreaquecer3d(false, 'plan', 2500)).toBe(false);
    expect(podePreaquecer3d(true, 'plan', 10)).toBe(false);
    expect(podePreaquecer3d(false, '3d', 10)).toBe(false);
    expect(podePreaquecer3d(false, 'plan', 0)).toBe(false);
  });

  it('espera a pausa nas edições e o tempo ocioso, e chama o preparo uma vez', () => {
    const filaOciosa: Array<() => void> = [];
    const iniciar = vi.fn();
    const agenda = criarAgendaPreparo3d({
      pode: () => true,
      iniciar,
      atrasoMs: 1000,
      agendarOcioso: (tarefa) => {
        filaOciosa.push(tarefa);
        return () => {
          const i = filaOciosa.indexOf(tarefa);
          if (i >= 0) filaOciosa.splice(i, 1);
        };
      },
    });

    agenda.pedir();
    vi.advanceTimersByTime(900);
    agenda.pedir(); // edição nova: reinicia a pausa
    vi.advanceTimersByTime(900);
    expect(iniciar).not.toHaveBeenCalled();
    expect(filaOciosa).toHaveLength(0);

    vi.advanceTimersByTime(100);
    expect(filaOciosa).toHaveLength(1);
    expect(iniciar).not.toHaveBeenCalled(); // ainda não é o momento ocioso

    filaOciosa.shift()!();
    expect(iniciar).toHaveBeenCalledTimes(1);
  });

  it('cancelar antes do ocioso não prepara nada', () => {
    const iniciar = vi.fn();
    const agenda = criarAgendaPreparo3d({ pode: () => true, iniciar, atrasoMs: 500, agendarOcioso: () => () => undefined });
    agenda.pedir();
    agenda.cancelar();
    vi.advanceTimersByTime(5000);
    expect(iniciar).not.toHaveBeenCalled();
  });

  it('quando a pessoa abre o 3D antes do ocioso, o preparo é descartado', () => {
    const filaOciosa: Array<() => void> = [];
    const iniciar = vi.fn();
    let pode = true;
    const agenda = criarAgendaPreparo3d({
      pode: () => pode,
      iniciar,
      atrasoMs: 100,
      agendarOcioso: (tarefa) => {
        filaOciosa.push(tarefa);
        return () => undefined;
      },
    });
    agenda.pedir();
    vi.advanceTimersByTime(100);
    pode = false; // abriu a aba 3D
    filaOciosa.shift()!();
    expect(iniciar).not.toHaveBeenCalled();
  });
});
