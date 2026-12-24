import { afterEach, describe, expect, it } from 'vitest';
import { PortaNavegador } from './portaNavegador.ts';
import { PortaTauri } from './portaTauri.ts';
import { nomeDePasta, pastaValida } from './nomes.ts';

type Entrada = FakePasta | FakeArquivo;

class FakeArquivo {
  readonly kind = 'file' as const;
  bytes: Uint8Array;
  lastModified: number;

  constructor(
    readonly name: string,
    bytes: Uint8Array = new Uint8Array(),
    lastModified = 1000,
  ) {
    this.bytes = Uint8Array.from(bytes);
    this.lastModified = lastModified;
  }

  async getFile() {
    const dados = this.bytes;
    return {
      lastModified: this.lastModified,
      size: dados.byteLength,
      text: async () => new TextDecoder().decode(dados),
      arrayBuffer: async () => Uint8Array.from(dados).buffer,
    };
  }

  async createWritable() {
    const partes: Uint8Array[] = [];
    let abortado = false;
    return {
      write: async (dados: string | Uint8Array | ArrayBuffer | Blob) => {
        if (abortado) throw new Error('escrita abortada');
        if (typeof dados === 'string') partes.push(new TextEncoder().encode(dados));
        else if (dados instanceof Uint8Array) partes.push(Uint8Array.from(dados));
        else if (dados instanceof ArrayBuffer) partes.push(new Uint8Array(dados));
        else if (typeof Blob !== 'undefined' && dados instanceof Blob) partes.push(new Uint8Array(await dados.arrayBuffer()));
        else throw new TypeError('dados não suportados');
      },
      close: async () => {
        if (abortado) return;
        const total = partes.reduce((n, p) => n + p.byteLength, 0);
        const out = new Uint8Array(total);
        let offset = 0;
        for (const p of partes) {
          out.set(p, offset);
          offset += p.byteLength;
        }
        this.bytes = out;
        this.lastModified += 1;
      },
      abort: async () => {
        abortado = true;
      },
    };
  }
}

class FakePasta {
  readonly kind = 'directory' as const;
  readonly entradas = new Map<string, Entrada>();
  remover: ((nome: string) => boolean | void | Promise<boolean | void>) | null = null;

  constructor(readonly name: string) {}

  adicionarPasta(nome: string): FakePasta {
    const existente = this.entradas.get(nome);
    if (existente instanceof FakePasta) return existente;
    if (existente) throw new Error('já existe arquivo');
    const nova = new FakePasta(nome);
    this.entradas.set(nome, nova);
    return nova;
  }

  adicionarArquivo(nome: string, bytes: Uint8Array): FakeArquivo {
    const arquivo = new FakeArquivo(nome, bytes);
    this.entradas.set(nome, arquivo);
    return arquivo;
  }

  filhoPasta(nome: string): FakePasta {
    const e = this.entradas.get(nome);
    if (!(e instanceof FakePasta)) throw new Error(`pasta ausente: ${nome}`);
    return e;
  }

  filhoArquivo(nome: string): FakeArquivo {
    const e = this.entradas.get(nome);
    if (!(e instanceof FakeArquivo)) throw new Error(`arquivo ausente: ${nome}`);
    return e;
  }

  async getDirectoryHandle(nome: string, o?: { create?: boolean }): Promise<FakePasta> {
    const e = this.entradas.get(nome);
    if (e instanceof FakePasta) return e;
    if (e) throw new Error('não é pasta');
    if (o?.create) return this.adicionarPasta(nome);
    throw ausente(nome);
  }

  async getFileHandle(nome: string, o?: { create?: boolean }): Promise<FakeArquivo> {
    const e = this.entradas.get(nome);
    if (e instanceof FakeArquivo) return e;
    if (e) throw new Error('não é arquivo');
    if (o?.create) return this.adicionarArquivo(nome, new Uint8Array());
    throw ausente(nome);
  }

  async *entries(): AsyncIterableIterator<[string, Entrada]> {
    for (const [nome, entrada] of this.entradas) yield [nome, entrada];
  }

  async removeEntry(nome: string): Promise<void> {
    if (this.remover) {
      const tratado = await this.remover(nome);
      if (tratado === true) return;
    }
    if (!this.entradas.has(nome)) throw ausente(nome);
    this.entradas.delete(nome);
  }
}

function ausente(nome: string): Error {
  const erro = new Error(`ausente: ${nome}`);
  erro.name = 'NotFoundError';
  return erro;
}

const globais = globalThis as unknown as Record<string, unknown>;

afterEach(() => {
  delete globais.showDirectoryPicker;
  delete globais.__TAURI_INTERNALS__;
  delete globais.__TAURI__;
});

async function portaCom(raiz: FakePasta): Promise<{ porta: PortaNavegador; id: string }> {
  globais.showDirectoryPicker = async () => raiz;
  const porta = new PortaNavegador();
  const id = await porta.escolherRaiz();
  if (!id) throw new Error('raiz não escolhida');
  return { porta, id };
}

const DOC_CASA = JSON.stringify({ schemaVersion: 1, name: 'Casa' });

describe('porta do navegador: cópia de arquivos do projeto', () => {
  it('move e restaura preservando bytes binários, arquivo vazio e subpasta', async () => {
    const raiz = new FakePasta('Hestia');
    const casa = raiz.adicionarPasta('Casa');
    casa.adicionarArquivo('projeto.hestia.json', new TextEncoder().encode(DOC_CASA));
    casa.adicionarArquivo('foto.jpg', new Uint8Array([0xff, 0xd8, 0x00, 0x80]));
    casa.adicionarArquivo('vazio.bin', new Uint8Array());
    const sub = casa.adicionarPasta('sub');
    sub.adicionarArquivo('outro.bin', new Uint8Array([0x80, 0xff, 0x00, 0xfe, 0xc3]));

    const { porta, id } = await portaCom(raiz);
    await porta.moverParaLixeira(id, 'Casa', 'Casa__1');
    expect(raiz.entradas.has('Casa')).toBe(false);

    const item = raiz.filhoPasta('.lixeira').filhoPasta('Casa__1');
    expect(Array.from(item.filhoArquivo('foto.jpg').bytes)).toEqual([0xff, 0xd8, 0x00, 0x80]);
    expect(Array.from(item.filhoArquivo('projeto.hestia.json').bytes)).toEqual(Array.from(new TextEncoder().encode(DOC_CASA)));
    expect(item.filhoArquivo('vazio.bin').bytes.byteLength).toBe(0);
    expect(Array.from(item.filhoPasta('sub').filhoArquivo('outro.bin').bytes)).toEqual([0x80, 0xff, 0x00, 0xfe, 0xc3]);

    await porta.restaurarDaLixeira(id, 'Casa__1', 'Casa');
    const volta = raiz.filhoPasta('Casa');
    expect(Array.from(volta.filhoArquivo('foto.jpg').bytes)).toEqual([0xff, 0xd8, 0x00, 0x80]);
    expect(Array.from(volta.filhoArquivo('projeto.hestia.json').bytes)).toEqual(Array.from(new TextEncoder().encode(DOC_CASA)));
    expect(volta.filhoArquivo('vazio.bin').bytes.byteLength).toBe(0);
    expect(Array.from(volta.filhoPasta('sub').filhoArquivo('outro.bin').bytes)).toEqual([0x80, 0xff, 0x00, 0xfe, 0xc3]);
    expect(raiz.filhoPasta('.lixeira').entradas.has('Casa__1')).toBe(false);
  });

  it('falha ao apagar a origem depois de parte apagada mantém a cópia completa na lixeira', async () => {
    const raiz = new FakePasta('Hestia');
    const casa = raiz.adicionarPasta('Casa');
    const bytesDoc = new TextEncoder().encode(DOC_CASA);
    casa.adicionarArquivo('projeto.hestia.json', bytesDoc);
    casa.adicionarArquivo('foto.jpg', new Uint8Array([0xff, 0xd8, 0x00, 0x80]));
    raiz.remover = (nome) => {
      if (nome !== 'Casa') return false;
      raiz.filhoPasta('Casa').entradas.delete('projeto.hestia.json');
      throw new Error('falhou no meio da remoção');
    };

    const { porta, id } = await portaCom(raiz);
    await expect(porta.moverParaLixeira(id, 'Casa', 'Casa__1')).rejects.toThrow();

    const item = raiz.filhoPasta('.lixeira').filhoPasta('Casa__1');
    expect(Array.from(item.filhoArquivo('projeto.hestia.json').bytes)).toEqual(Array.from(bytesDoc));
    expect(Array.from(item.filhoArquivo('foto.jpg').bytes)).toEqual([0xff, 0xd8, 0x00, 0x80]);
  });

  it('falha ao apagar a origem da lixeira mantém o projeto restaurado completo na raiz', async () => {
    const raiz = new FakePasta('Hestia');
    const lixeira = raiz.adicionarPasta('.lixeira');
    const item = lixeira.adicionarPasta('Casa__1');
    const bytesDoc = new TextEncoder().encode(DOC_CASA);
    item.adicionarArquivo('projeto.hestia.json', bytesDoc);
    item.adicionarArquivo('foto.jpg', new Uint8Array([0xff, 0xd8, 0x00, 0x80]));
    lixeira.remover = (nome) => {
      if (nome !== 'Casa__1') return false;
      lixeira.filhoPasta('Casa__1').entradas.delete('projeto.hestia.json');
      throw new Error('falhou no meio da remoção');
    };

    const { porta, id } = await portaCom(raiz);
    await expect(porta.restaurarDaLixeira(id, 'Casa__1', 'Casa')).rejects.toThrow();

    const restaurado = raiz.filhoPasta('Casa');
    expect(Array.from(restaurado.filhoArquivo('projeto.hestia.json').bytes)).toEqual(Array.from(bytesDoc));
    expect(Array.from(restaurado.filhoArquivo('foto.jpg').bytes)).toEqual([0xff, 0xd8, 0x00, 0x80]);
  });

  it('falha ao apagar a origem no renomear mantém a nova pasta completa', async () => {
    const raiz = new FakePasta('Hestia');
    const casa = raiz.adicionarPasta('Casa');
    const bytesDoc = new TextEncoder().encode(DOC_CASA);
    const bytesBak = new TextEncoder().encode('{"schemaVersion":1,"name":"Casa anterior"}');
    casa.adicionarArquivo('projeto.hestia.json', bytesDoc);
    casa.adicionarArquivo('projeto.hestia.json.bak', bytesBak);
    raiz.remover = (nome) => {
      if (nome !== 'Casa') return false;
      raiz.filhoPasta('Casa').entradas.delete('projeto.hestia.json');
      throw new Error('falhou no meio da remoção');
    };

    const { porta, id } = await portaCom(raiz);
    await expect(porta.renomear(id, 'Casa', 'Sobrado')).rejects.toThrow();

    const novo = raiz.filhoPasta('Sobrado');
    expect(Array.from(novo.filhoArquivo('projeto.hestia.json').bytes)).toEqual(Array.from(bytesDoc));
    expect(Array.from(novo.filhoArquivo('projeto.hestia.json.bak').bytes)).toEqual(Array.from(bytesBak));
  });
});

describe('porta do navegador/desktop: lixeira fora da lista de projetos', () => {
  it('nome de projeto começando por ponto não vira a lixeira nem pasta oculta', () => {
    expect(nomeDePasta('.lixeira')).toBe('lixeira');
    expect(nomeDePasta('.Casa')).toBe('Casa');
    expect(nomeDePasta('..oculta')).toBe('oculta');
    expect(nomeDePasta('...')).toBe('Projeto');
    expect(pastaValida('.lixeira')).toBe(false);
  });

  it('a porta do navegador não lista a pasta da lixeira como projeto', async () => {
    const raiz = new FakePasta('Hestia');
    const lixeira = raiz.adicionarPasta('.lixeira');
    lixeira.adicionarArquivo('projeto.hestia.json', new TextEncoder().encode('{"schemaVersion":1,"name":"lixo"}'));
    const casa = raiz.adicionarPasta('Casa');
    casa.adicionarArquivo('projeto.hestia.json', new TextEncoder().encode(DOC_CASA));

    const { porta, id } = await portaCom(raiz);
    const lista = await porta.listarPastas(id);
    expect(lista.map((p) => p.pasta)).toEqual(['Casa']);
  });

  it('a porta do desktop também filtra a lixeira da lista de projetos', async () => {
    globais.__TAURI_INTERNALS__ = {
      invoke: async (comando: string) => {
        expect(comando).toBe('biblioteca_listar');
        return [
          { pasta: '.lixeira', modificadoEm: 1000 },
          { pasta: 'Casa', modificadoEm: 2000 },
        ];
      },
    };
    const porta = new PortaTauri();
    const lista = await porta.listarPastas('C:/Hestia');
    expect(lista).toEqual([{ pasta: 'Casa', modificadoEm: '1970-01-01T00:00:02.000Z' }]);
  });
});
