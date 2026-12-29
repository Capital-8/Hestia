/**
 * Registro dos objetos de placa criados num contexto WebGL2. Ao fechar a vista, `loseContext()` sozinho não devolve a
 * memória em todos os navegadores (no WebKitGTK, texturas e buffers ficavam presos até o contexto ser coletado: ~280 MB por
 * projeto aberto). Por isso o que sobrou é apagado, e a tela encolhida, **antes** de perder o contexto.
 */
const TIPOS = ['Texture', 'Buffer', 'Framebuffer', 'Renderbuffer', 'VertexArray', 'Program', 'Shader'] as const;

type Funcoes = Record<string, ((...args: unknown[]) => unknown) | undefined>;

export interface RegistroRecursosGl {
  /** Quantos objetos ainda estão vivos no contexto. */
  vivos(): number;
  /** Contexto perdido: os objetos antigos já não existem; os recriados depois da volta entram de novo. */
  esquecer(): void;
  /** Apaga o que sobrou, encolhe a tela e devolve ao contexto as funções originais. */
  liberar(): void;
}

export function registrarRecursosGl(gl: WebGL2RenderingContext, tela: HTMLCanvasElement): RegistroRecursosGl {
  const f = gl as unknown as Funcoes;
  const grupos: { objetos: Set<unknown>; apagar: (o: unknown) => void }[] = [];
  const desfazer: (() => void)[] = [];
  const trocar = (nome: string, nova: (...args: unknown[]) => unknown): void => {
    const propria = Object.prototype.hasOwnProperty.call(f, nome);
    const antiga = f[nome];
    f[nome] = nova;
    desfazer.push(() => {
      // Alguém embrulhou por cima depois: a cadeia dessa função continua como está.
      if (f[nome] !== nova) return;
      if (propria) f[nome] = antiga;
      else delete f[nome];
    });
  };
  for (const tipo of TIPOS) {
    const criar = f[`create${tipo}`];
    const apagar = f[`delete${tipo}`];
    if (typeof criar !== 'function' || typeof apagar !== 'function') continue;
    const objetos = new Set<unknown>();
    grupos.push({ objetos, apagar: (o) => apagar.call(gl, o) });
    trocar(`create${tipo}`, (...args) => {
      const o = criar.apply(gl, args);
      if (o) objetos.add(o);
      return o;
    });
    trocar(`delete${tipo}`, (o) => {
      objetos.delete(o);
      return apagar.call(gl, o);
    });
  }
  const esquecer = (): void => {
    for (const g of grupos) g.objetos.clear();
  };
  return {
    esquecer,
    vivos: () => grupos.reduce((n, g) => n + g.objetos.size, 0),
    liberar() {
      for (const d of desfazer.splice(0)) d();
      if (!gl.isContextLost()) {
        for (const g of grupos) for (const o of g.objetos) g.apagar(o);
        tela.width = 1;
        tela.height = 1;
        // Sem esperar a placa aqui, o descarte fica na fila e se perde junto com o contexto.
        gl.finish?.();
      }
      esquecer();
    },
  };
}
