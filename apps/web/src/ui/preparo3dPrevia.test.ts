import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LevelResolveCache, type ResolvedLevel } from '@hestia/engine';
import { projetoComPavimentos } from '@hestia/engine/src/worker/fixturePavimentos.ts';
import type { Id, Project } from '@hestia/model';
import type { Scene3DOptions } from '@hestia/render';
import { FOLGA_GESTO_MS, definirPreviaFerramenta, interacaoAtiva, previaFerramentaAtiva, quandoLivre, reiniciarInteracaoParaTeste } from '../editor/interacaoAtiva.ts';
import { criarMontagemVista3d } from './montagemVista3d.ts';
import { Montagem3dProgressiva, type CenaMontagem, type FonteNiveis, type FonteWorker } from './montagem3dProgressiva.ts';
import { criarAgendaPreparo3d } from './preparo3dOcioso.ts';

const OPT: Scene3DOptions = { edges: false, shadows: false, dark: false };
const nivelFalso = (id: Id): ResolvedLevel => ({ levelId: id }) as unknown as ResolvedLevel;
const projetoDeIds = (ids: Id[]): Project => ({ levels: ids.map((id, i) => ({ id, name: id, elevation: i * 3 })), elements: {} }) as unknown as Project;

/** Cena que só conta atualizações (nenhum cálculo de malha no teste de CPU). */
class CenaContada implements CenaMontagem {
  readonly atualizacoes: Id[][] = [];
  update(_p: Project, niveis: ResolvedLevel[]): void {
    this.atualizacoes.push(niveis.map((n) => n.levelId));
  }
}

/** Fila manual de tarefas agendadas. */
function fila() {
  const tarefas: Array<() => void> = [];
  return {
    agendar: (t: () => void) => void tarefas.push(t),
    rodar: () => {
      while (tarefas.length > 0) tarefas.shift()!();
    },
    tamanho: () => tarefas.length,
  };
}

/** Fonte que resolve na hora (sem worker) e conta níveis resolvidos. */
function fonteContada(): FonteNiveis & { calculados: Id[] } {
  const calculados: Id[] = [];
  return {
    calculados,
    resolver: (id) => {
      calculados.push(id);
      return nivelFalso(id);
    },
  };
}

/** Worker simulado que guarda pedidos até o teste entregar. */
class WorkerFalso implements FonteWorker {
  private emCurso = new Map<Id, { resolver: (n: ResolvedLevel) => void; rejeitar: (e: unknown) => void }>();
  iniciar(): void {}
  pedir(id: Id): Promise<ResolvedLevel> {
    return new Promise((resolver, rejeitar) => this.emCurso.set(id, { resolver, rejeitar }));
  }
  entregar(id: Id): void {
    const p = this.emCurso.get(id);
    if (!p) return;
    this.emCurso.delete(id);
    p.resolver(nivelFalso(id));
  }
  cancelar(): void {
    for (const p of this.emCurso.values()) p.rejeitar(new Error('cancelado'));
    this.emCurso.clear();
  }
  encerrar(): void {
    this.cancelar();
  }
}

const assentar = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('prévia de ferramenta adia o preparo em segundo plano', () => {
  let t = 0;
  beforeEach(() => {
    t = 1000;
    reiniciarInteracaoParaTeste(() => t);
  });
  afterEach(() => {
    reiniciarInteracaoParaTeste();
    vi.useRealTimers();
  });

  it('enquanto a prévia está ativa, interacaoAtiva/quandoLivre esperam, mesmo sem eventos; ao encerrar, respeita a folga', () => {
    expect(previaFerramentaAtiva()).toBe(false);
    expect(interacaoAtiva()).toBe(false);
    definirPreviaFerramenta(true);
    expect(previaFerramentaAtiva()).toBe(true);
    expect(interacaoAtiva()).toBe(true);
    t += 5000; // parado na prévia: continua ativa, não é só a folga do último evento
    expect(interacaoAtiva()).toBe(true);

    const acao = vi.fn();
    const esperas: Array<() => void> = [];
    quandoLivre(acao, (_ms, f) => esperas.push(f));
    expect(acao).not.toHaveBeenCalled();
    esperas.shift()!(); // ainda em prévia: tenta de novo, não executa
    expect(acao).not.toHaveBeenCalled();
    expect(esperas).toHaveLength(1);

    definirPreviaFerramenta(false);
    expect(previaFerramentaAtiva()).toBe(false);
    t += FOLGA_GESTO_MS - 1;
    esperas.shift()!();
    expect(acao).not.toHaveBeenCalled(); // ainda dentro da folga
    t += 2;
    esperas.shift()!();
    expect(acao).toHaveBeenCalledTimes(1);
  });

  it('duas respostas do worker durante a prévia não atualizam a cena até a prévia terminar; depois a montagem conclui', async () => {
    const ids = ['a', 'b', 'c'];
    const cena = new CenaContada();
    const worker = new WorkerFalso();
    const f = fila();
    const esperas: Array<() => void> = [];
    let atualizacoes = 0;
    const m = new Montagem3dProgressiva({
      cena,
      fonte: fonteContada(),
      worker,
      aoAtualizar: () => atualizacoes++,
      aoConcluir: () => undefined,
      agendar: f.agendar,
      quandoLivre: (acao) => quandoLivre(acao, (_ms, cb) => esperas.push(cb)),
    });
    m.iniciar(projetoDeIds(ids), OPT, 'a');
    expect(cena.atualizacoes).toEqual([['a']]); // primeira fatia síncrona (visível)
    const antes = cena.atualizacoes.length;

    definirPreviaFerramenta(true);
    worker.entregar('b');
    worker.entregar('c');
    await assentar();
    // Mesmo com as duas respostas prontas, nada de `ModelScene.update` durante a prévia.
    for (let i = 0; i < 20; i++) {
      f.rodar();
      // Cada tentativa de `quandoLivre` durante a prévia re-agenda uma espera; roda só as que já existiam.
      for (const cb of esperas.splice(0)) cb();
      expect(cena.atualizacoes).toHaveLength(antes);
      expect(atualizacoes).toBe(cena.atualizacoes.length);
    }
    expect(m.montados).toBe(1);

    definirPreviaFerramenta(false);
    t += FOLGA_GESTO_MS + 1;
    for (let i = 0; i < 20 && (esperas.length > 0 || f.tamanho() > 0); i++) {
      for (const cb of esperas.splice(0)) cb();
      f.rodar();
    }
    // As respostas que chegaram durante a prévia entram depois e a montagem chega a todos os níveis, sem travar.
    expect(cena.atualizacoes.at(-1)).toEqual(ids);
    expect(m.montados).toBe(ids.length);
  });

  it('a agenda de preparo 3D espera a prévia terminar e tenta de novo (não inicia durante a prévia)', () => {
    vi.useFakeTimers();
    let ocupado = true;
    const iniciar = vi.fn();
    const agenda = criarAgendaPreparo3d({
      pode: () => true,
      ocupado: () => ocupado,
      esperaOcupadoMs: 200,
      atrasoMs: 1000,
      iniciar,
      agendarOcioso: (tarefa) => {
        const id = setTimeout(tarefa, 0);
        return () => clearTimeout(id);
      },
    });
    agenda.pedir();
    vi.advanceTimersByTime(1000);
    expect(iniciar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600); // três tentativas enquanto ocupado
    expect(iniciar).not.toHaveBeenCalled();
    ocupado = false;
    vi.advanceTimersByTime(250);
    expect(iniciar).toHaveBeenCalledTimes(1);
    agenda.cancelar();
  });

  it('a preparação da seleção 3D (BVH) não roda fatias durante a prévia e volta ao terminar', () => {
    vi.useFakeTimers();
    const p = projetoComPavimentos(1);
    const id = p.levels[0]!.id;
    const cache = new LevelResolveCache();
    const nivel = cache.get(p, id);
    const preparos = vi.fn(() => ({ feitas: 1, total: 1 }));
    const m = criarMontagemVista3d(
      {
        update: () => undefined,
        fit: () => undefined,
        prepararSelecao: preparos,
      },
      () => nivel,
      () => nivel,
    );
    definirPreviaFerramenta(true);
    m.iniciar(p, OPT, id);
    // A primeira fatia (visível) é síncrona e conclui; o preparo da seleção fica agendado.
    vi.advanceTimersByTime(0);
    expect(preparos).not.toHaveBeenCalled();
    t += 1000;
    vi.advanceTimersByTime(500); // continua ocupado pela prévia: nada de BVH
    expect(preparos).not.toHaveBeenCalled();
    definirPreviaFerramenta(false);
    t += FOLGA_GESTO_MS + 1;
    vi.advanceTimersByTime(200);
    expect(preparos).toHaveBeenCalledTimes(1);
  });
});
