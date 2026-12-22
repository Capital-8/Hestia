import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LevelResolveCache, type ResolvedLevel } from '@hestia/engine';
import { projetoComPavimentos } from '@hestia/engine/src/worker/fixturePavimentos.ts';
import type { Id, Project } from '@hestia/model';
import type { Scene3DOptions } from '@hestia/render';
import { FOLGA_GESTO_MS, definirPreviaFerramenta, interacaoAtiva, marcarInteracao, marcarPonteiro, ocupadoComFerramenta, previaFerramentaAtiva, quandoLivre, quandoParado, reiniciarInteracaoParaTeste } from '../editor/interacaoAtiva.ts';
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

describe('ferramenta ativa adia só o preparo opcional; o que o usuário grava aparece sem encerrar (regressão do Esc)', () => {
  let t = 0;
  beforeEach(() => {
    t = 1000;
    reiniciarInteracaoParaTeste(() => t);
  });
  afterEach(() => {
    reiniciarInteracaoParaTeste();
    vi.useRealTimers();
  });

  it('com a ferramenta ativa e o usuário parado não há gesto: só `ocupadoComFerramenta` continua verdadeiro', () => {
    definirPreviaFerramenta(true);
    t += 5000;
    expect(previaFerramentaAtiva()).toBe(true);
    expect(interacaoAtiva()).toBe(false);
    expect(ocupadoComFerramenta()).toBe(true);
    definirPreviaFerramenta(false);
    t += FOLGA_GESTO_MS + 1;
    expect(ocupadoComFerramenta()).toBe(false);
  });

  it('o cursor em movimento adia o trabalho secundário (`quandoParado`), não a remontagem (`quandoLivre`)', () => {
    marcarPonteiro();
    const livre = vi.fn();
    const parado = vi.fn();
    const esperas: Array<() => void> = [];
    quandoLivre(livre, (_ms, f) => esperas.push(f));
    quandoParado(parado, (_ms, f) => esperas.push(f));
    expect(livre).toHaveBeenCalledTimes(1);
    expect(parado).not.toHaveBeenCalled();
    t += FOLGA_GESTO_MS + 1;
    esperas.shift()!();
    expect(parado).toHaveBeenCalledTimes(1);
  });

  for (const ferramenta of ['wall', 'beam', 'column', 'footing', 'floor', 'slab', 'roof', 'stair', 'ramp', 'guardaCorpo', 'roomSeparator', 'door', 'window', 'component', 'tubo', 'duto', 'eletroduto', 'bandeja', 'pecaLinha', 'ligar']) {
    it(`${ferramenta}: elemento confirmado entra na cena com a ferramenta ainda ativa`, async () => {
      const ids = ['a'];
      const cena = new CenaContada();
      const f = fila();
      const m = new Montagem3dProgressiva({ cena, fonte: fonteContada(), aoAtualizar: () => undefined, aoConcluir: () => undefined, agendar: f.agendar, adiarRevalidacao: true });
      const antes = projetoDeIds(ids);
      m.iniciar(antes, OPT, 'a');
      f.rodar();
      definirPreviaFerramenta(true);
      marcarPonteiro(); // o clique que confirma
      const depois = { ...antes, elements: { [ferramenta]: { id: ferramenta, kind: ferramenta, levelId: 'a' } } } as unknown as Project;
      const feitas = cena.atualizacoes.length;
      m.atualizar(depois, OPT, 'a');
      f.rodar();
      await assentar();
      expect(cena.atualizacoes.length).toBeGreaterThan(feitas);
    });
  }

  it('gesto de câmera continua adiando a remontagem até soltar', () => {
    const cena = new CenaContada();
    const f = fila();
    const esperas: Array<() => void> = [];
    const m = new Montagem3dProgressiva({ cena, fonte: fonteContada(), aoAtualizar: () => undefined, aoConcluir: () => undefined, agendar: f.agendar, adiarRevalidacao: true, quandoLivre: (acao) => quandoLivre(acao, (_ms, cb) => esperas.push(cb)) });
    const antes = projetoDeIds(['a']);
    m.iniciar(antes, OPT, 'a');
    const feitas = cena.atualizacoes.length;
    marcarInteracao();
    m.atualizar({ ...antes, elements: { x: { id: 'x', kind: 'wall', levelId: 'a' } } } as unknown as Project, OPT, 'a');
    f.rodar();
    expect(cena.atualizacoes).toHaveLength(feitas);
    t += FOLGA_GESTO_MS + 1;
    for (const cb of esperas.splice(0)) cb();
    f.rodar();
    expect(cena.atualizacoes.length).toBeGreaterThan(feitas);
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

  it('a preparação da seleção 3D (BVH) espera o cursor parar, sem exigir o fim da ferramenta', () => {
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
    marcarPonteiro();
    m.iniciar(p, OPT, id);
    // A primeira fatia (visível) é síncrona e conclui; o preparo da seleção fica agendado.
    vi.advanceTimersByTime(0);
    expect(preparos).not.toHaveBeenCalled();
    t += FOLGA_GESTO_MS + 1;
    vi.advanceTimersByTime(200);
    expect(preparos).toHaveBeenCalledTimes(1);
  });
});
