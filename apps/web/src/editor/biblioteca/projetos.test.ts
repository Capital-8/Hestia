import { readFileSync, statSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, buildTemplate, criarProjetoComDados } from '@hestia/model';
import { Biblioteca } from './biblioteca.ts';
import { lerIndice, serializarIndice } from './indice.ts';
import { nomeNaLixeira, nomeOriginalDaLixeira } from './nomes.ts';
import { LIMITE_RECENTES, lerRecentes, registrarRecente, serializarRecentes, sincronizarRecentes, type ArmazenamentoRecentes, type RecenteProjeto } from './recentes.ts';
import type { DocumentoParaGravar, PastaId, ProjetoGravado } from './tipos.ts';
import type { PortaBiblioteca } from './porta.ts';

class MemoriaRecentes implements ArmazenamentoRecentes {
  texto: string | null = null;
  ler(): string | null { return this.texto; }
  gravar(texto: string): void { this.texto = texto; }
}

class PortaTeste implements PortaBiblioteca {
  readonly origem: 'navegador' | 'desktop';
  readonly pastas = new Map<string, { conteudo: string; modificadoEm: string }>();
  readonly lixeira = new Map<string, { conteudo: string; modificadoEm: string }>();
  readonly existentes = new Set<string>();
  indiceTexto: string | null = null;
  raiz: PastaId | null = null;
  precisaPermissao = false;
  lerChamadas = 0;
  mostrarChamadas = 0;
  falhaGravar: string | null = null;
  falhaRenomear: string | null = null;
  falhaIndice: string | null = null;
  private relogio = Date.UTC(2026, 11, 20, 12, 0, 0);

  constructor(origem: 'navegador' | 'desktop' = 'desktop') { this.origem = origem; }

  private agora(): string { this.relogio += 1000; return new Date(this.relogio).toISOString(); }
  async escolherRaiz(): Promise<PastaId | null> { this.raiz = '/Hestia'; return this.raiz; }
  async raizLembrada() { return this.raiz ? { raiz: this.raiz, precisaPermissao: this.precisaPermissao } : null; }
  async permitir() { this.precisaPermissao = false; return true; }
  async lerIndice() { return this.indiceTexto; }
  async listarPastas() { return [...this.pastas].map(([pasta, v]) => ({ pasta, modificadoEm: v.modificadoEm })); }
  async ler(_raiz: PastaId, pasta: string) {
    this.lerChamadas += 1;
    const v = this.pastas.get(pasta);
    if (!v) throw new Error('não existe');
    return v.conteudo;
  }
  async gravar(_raiz: PastaId, doc: DocumentoParaGravar): Promise<ProjetoGravado> {
    if (this.falhaGravar) throw new Error(this.falhaGravar);
    const pastaNova = !this.pastas.has(doc.pasta);
    const modificadoEm = this.agora();
    this.pastas.set(doc.pasta, { conteudo: doc.conteudo, modificadoEm });
    return { pastaNova, projeto: { pasta: doc.pasta, nome: doc.nome, modificadoEm, miniatura: doc.miniatura, bytes: doc.conteudo.length } };
  }
  async renomear(_raiz: PastaId, de: string, para: string) {
    if (this.falhaRenomear) throw new Error(this.falhaRenomear);
    if (this.pastas.has(para)) throw new Error('destino existe');
    const v = this.pastas.get(de);
    if (!v) throw new Error('origem não existe');
    this.pastas.delete(de);
    this.pastas.set(para, v);
  }
  async escolherDestino(): Promise<PastaId | null> { return '/Outro'; }
  async gravarIndice(_raiz: PastaId, texto: string) {
    if (this.falhaIndice) throw new Error(this.falhaIndice);
    this.indiceTexto = texto;
  }
  async esquecer() { this.raiz = null; }
  async moverParaLixeira(_raiz: PastaId, pasta: string, nomeLixeira: string) {
    const v = this.pastas.get(pasta);
    if (!v || !v.conteudo.includes('"schemaVersion"')) throw new Error('não é projeto');
    if (this.lixeira.has(nomeLixeira)) throw new Error('lixeira ocupada');
    this.pastas.delete(pasta);
    this.lixeira.set(nomeLixeira, v);
    return nomeLixeira;
  }
  async restaurarDaLixeira(_raiz: PastaId, nomeLixeira: string, para: string) {
    if (this.pastas.has(para)) throw new Error('destino existe');
    const v = this.lixeira.get(nomeLixeira);
    if (!v) throw new Error('não está na lixeira');
    this.lixeira.delete(nomeLixeira);
    this.pastas.set(para, v);
    return para;
  }
  async listarLixeira() { return [...this.lixeira.keys()]; }
  async mostrarNaPasta() { this.mostrarChamadas += 1; }
  async arquivoExiste(caminho: string) { return this.existentes.has(caminho); }
}

const doc = (nome: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ schemaVersion: SCHEMA_VERSION, name: nome, levels: [{ id: 'lv_0' }, { id: 'lv_1' }], ...extra });

async function aberta(origem: 'navegador' | 'desktop' = 'desktop') {
  const porta = new PortaTeste(origem);
  const arm = new MemoriaRecentes();
  const biblioteca = new Biblioteca(porta, arm);
  await biblioteca.escolher();
  return { porta, biblioteca, arm };
}

describe('1. índice com dados opcionais do projeto', () => {
  it('índice antigo abre sem campos e não inventa números', () => {
    const antigo = JSON.stringify({ versao: 1, raiz: '/Hestia', projetos: [{ pasta: 'Casa', nome: 'Casa', modificadoEm: '2026-01-01T00:00:00.000Z', miniatura: null }] });
    const lido = lerIndice(antigo, '/Hestia');
    expect(lido.projetos[0]!.cliente).toBeUndefined();
    expect(lido.projetos[0]!.pavimentos).toBeUndefined();
    expect(lido.projetos[0]!.pranchas).toBeUndefined();
    expect(lido.projetos[0]!.fixado).toBeUndefined();
    expect(lido.projetos[0]!.ultimaVista).toBeUndefined();
    const texto = serializarIndice(lido);
    expect(texto).not.toContain('pavimentos');
    expect(texto).not.toContain('pranchas');
    expect(texto).not.toContain('cliente');
  });

  it('grava e relê os campos opcionais literalmente, inclusive fixado e última vista', () => {
    const entrada = {
      pasta: 'Casa', nome: 'Casa', modificadoEm: '2026-12-20T10:00:00.000Z', miniatura: null,
      bytes: 10, cliente: 'Ana Souza', pavimentos: 2, pranchas: 7, fixado: true, ultimaVista: 'Planta do térreo',
    };
    const lido = lerIndice(serializarIndice({ versao: 1, raiz: '/Hestia', projetos: [entrada] }), '/Hestia');
    expect(lido.projetos[0]).toEqual(entrada);
  });

  it('campos estranhos no índice são descartados sem inventar valores', () => {
    const texto = JSON.stringify({ versao: 1, raiz: '/Hestia', projetos: [
      { pasta: 'A', nome: 'A', modificadoEm: '2026-01-01T00:00:00.000Z', pavimentos: -1, pranchas: '3', fixado: 'sim', cliente: 42, ultimaVista: {} },
    ] });
    const p = lerIndice(texto, '/Hestia').projetos[0]!;
    expect(p.pavimentos).toBeUndefined();
    expect(p.pranchas).toBeUndefined();
    expect(p.fixado).toBeUndefined();
    expect(p.cliente).toBeUndefined();
    expect(p.ultimaVista).toBeUndefined();
  });

  it('preenche os dados ao salvar a partir do documento e preserva fixado', async () => {
    const { porta, biblioteca } = await aberta();
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa', { client: 'Bruno Lima', sheets: [{ id: 's1' }, { id: 's2' }, { id: 's3' }] }), miniatura: null, ultimaVista: 'Planta do térreo' });
    await biblioteca.fixarProjeto('Casa', true);
    await biblioteca.salvar({ pasta: 'Casa', nome: 'Casa', conteudo: doc('Casa', { client: 'Bruno Lima', levels: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], sheets: [{ id: 's1' }] }), miniatura: null, ultimaVista: 'Vista 3D' });
    const p = lerIndice(porta.indiceTexto!, '/Hestia').projetos[0]!;
    expect(p.cliente).toBe('Bruno Lima');
    expect(p.pavimentos).toBe(3);
    expect(p.pranchas).toBe(1);
    expect(p.fixado).toBe(true);
    expect(p.ultimaVista).toBe('Vista 3D');
  });

  it('não abre todos os projetos ao carregar a pasta (200 projetos, zero leituras de documento)', async () => {
    const porta = new PortaTeste();
    for (let i = 0; i < 200; i += 1) {
      porta.pastas.set(`Projeto ${i}`, { conteudo: doc(`Projeto ${i}`), modificadoEm: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z` });
    }
    porta.raiz = '/Hestia';
    const biblioteca = new Biblioteca(porta, new MemoriaRecentes());
    const estado = await biblioteca.abrir();
    expect(estado.projetos).toHaveLength(200);
    expect(porta.lerChamadas).toBe(0);
    expect(estado.projetos.every((p) => p.pavimentos === undefined && p.pranchas === undefined)).toBe(true);
  });
});

describe('2. recentes locais', () => {
  const recente = (n: number): RecenteProjeto => ({ id: `externo:/p/${n}`, nome: `Arquivo ${n}`, origem: 'externo', caminho: `/p/${n}`, estado: 'ok' });

  it('limita a 20, sem repetir e com o mais recente no topo', () => {
    let lista: RecenteProjeto[] = [];
    for (let i = 1; i <= 25; i += 1) lista = registrarRecente(lista, recente(i));
    lista = registrarRecente(lista, recente(20));
    expect(lista).toHaveLength(LIMITE_RECENTES);
    expect(lista[0]!.id).toBe('externo:/p/20');
    expect(lista.filter((r) => r.id === 'externo:/p/20')).toHaveLength(1);
    expect(lista.map((r) => r.id)).not.toContain('externo:/p/1');
    expect(lerRecentes(serializarRecentes(lista))).toEqual(lista);
  });

  it('lista da pasta e arquivos externos juntos; no navegador só externo reabrível', () => {
    const salvos: RecenteProjeto[] = [
      { id: 'externo:/fora/A', nome: 'A', origem: 'externo', caminho: '/fora/A', estado: 'ok' },
      { id: 'externo:navegador:B', nome: 'B', origem: 'externo', caminho: 'navegador:B', estado: 'ok', reabrivel: true },
    ];
    const projetos = [{ pasta: 'Casa', nome: 'Casa', modificadoEm: '2026-12-01T00:00:00.000Z', miniatura: null }];
    const desktop = sincronizarRecentes(salvos, '/Hestia', projetos, 'desktop');
    expect(desktop.map((r) => r.nome)).toEqual(['A', 'B', 'Casa']);
    const navegador = sincronizarRecentes(salvos, '/Hestia', projetos, 'navegador');
    expect(navegador.map((r) => r.nome)).toEqual(['B', 'Casa']);
  });

  it('arquivo sumido vira não encontrado e pode ser retirado da lista', async () => {
    const { porta, biblioteca, arm } = await aberta();
    await biblioteca.registrarRecenteExterno({ nome: 'Sumido', caminho: '/fora/sumido.json' });
    await biblioteca.registrarRecenteExterno({ nome: 'Presente', caminho: '/fora/ok.json' });
    porta.existentes.add('/fora/ok.json');
    const estado = await biblioteca.atualizar();
    expect(estado.recentes.find((r) => r.nome === 'Sumido')!.estado).toBe('nao-encontrado');
    expect(estado.recentes.find((r) => r.nome === 'Presente')!.estado).toBe('ok');
    const idSumido = estado.recentes.find((r) => r.nome === 'Sumido')!.id;
    await biblioteca.retirarRecente(idSumido);
    expect(biblioteca.estado.recentes.map((r) => r.nome)).not.toContain('Sumido');
    expect(lerRecentes(arm.ler()).map((r) => r.nome)).toEqual(['Presente']);
  });

  it('no navegador ignora arquivo externo sem permissão reabrível', async () => {
    const { biblioteca } = await aberta('navegador');
    await biblioteca.registrarRecenteExterno({ nome: 'Sem handle', caminho: '/x' });
    expect(biblioteca.estado.recentes).toEqual([]);
    await biblioteca.registrarRecenteExterno({ nome: 'Com handle', caminho: 'navegador:1', reabrivel: true });
    expect(biblioteca.estado.recentes.map((r) => r.nome)).toEqual(['Com handle']);
  });
});

describe('3. operações da tela nas duas portas', () => {
  it.each(['desktop', 'navegador'] as const)('renomear atualiza documento e pasta (%s)', async (origem) => {
    const { porta, biblioteca } = await aberta(origem);
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa'), miniatura: null });
    const r = await biblioteca.renomearProjeto('Casa', 'Sobrado');
    expect(r.projeto.pasta).toBe('Sobrado');
    expect(porta.pastas.has('Casa')).toBe(false);
    expect(JSON.parse(porta.pastas.get('Sobrado')!.conteudo).name).toBe('Sobrado');
    expect(biblioteca.estado.projetos[0]!.nome).toBe('Sobrado');
  });

  it('renomear para nome repetido ganha sufixo e falha de renomear preserva o conteúdo salvo', async () => {
    const { porta, biblioteca } = await aberta();
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa'), miniatura: null });
    await biblioteca.salvar({ pasta: null, nome: 'Sobrado', conteudo: doc('Sobrado'), miniatura: null });
    const r = await biblioteca.renomearProjeto('Casa', 'Sobrado');
    expect(r.projeto.pasta).toBe('Sobrado (2)');
    expect(porta.pastas.has('Sobrado')).toBe(true);
    expect(porta.pastas.has('Sobrado (2)')).toBe(true);

    porta.falhaRenomear = 'pasta aberta';
    const r2 = await biblioteca.renomearProjeto('Sobrado', 'Outro');
    expect(r2.renomearFalhou).toBe(true);
    expect(r2.projeto.pasta).toBe('Sobrado');
    expect(JSON.parse(porta.pastas.get('Sobrado')!.conteudo).name).toBe('Outro');
  });

  it('duplicar cria cópia com nome único e nunca altera o original', async () => {
    const { porta, biblioteca } = await aberta();
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa', { levels: [{ id: 'a' }] }), miniatura: null });
    const c1 = await biblioteca.duplicarProjeto('Casa');
    const c2 = await biblioteca.duplicarProjeto('Casa');
    expect(c1.projeto.pasta).toBe('Casa (cópia)');
    expect(c2.projeto.pasta).toBe('Casa (cópia) (2)');
    expect(JSON.parse(porta.pastas.get(c1.projeto.pasta)!.conteudo).name).toBe('Casa (cópia)');
    expect(JSON.parse(porta.pastas.get('Casa')!.conteudo).name).toBe('Casa');
    expect(porta.pastas.size).toBe(3);
  });

  it('falha de gravação no meio não perde o original nem deixa cópia pela metade', async () => {
    const { porta, biblioteca } = await aberta();
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa'), miniatura: null });
    porta.falhaGravar = 'disco cheio';
    await expect(biblioteca.duplicarProjeto('Casa')).rejects.toThrow('disco cheio');
    await expect(biblioteca.renomearProjeto('Casa', 'Outro')).rejects.toThrow('disco cheio');
    expect(porta.pastas.size).toBe(1);
    expect(JSON.parse(porta.pastas.get('Casa')!.conteudo).name).toBe('Casa');
  });

  it('fixar e desafixar persiste no índice e coloca fixados primeiro', async () => {
    const { porta, biblioteca } = await aberta();
    await biblioteca.salvar({ pasta: null, nome: 'Antiga', conteudo: doc('Antiga'), miniatura: null });
    await biblioteca.salvar({ pasta: null, nome: 'Nova', conteudo: doc('Nova'), miniatura: null });
    expect(biblioteca.estado.projetos.map((p) => p.pasta)).toEqual(['Nova', 'Antiga']);
    await biblioteca.fixarProjeto('Antiga', true);
    expect(biblioteca.estado.projetos.map((p) => p.pasta)).toEqual(['Antiga', 'Nova']);
    expect(lerIndice(porta.indiceTexto!, '/Hestia').projetos[0]!.fixado).toBe(true);
    await biblioteca.fixarProjeto('Antiga', false);
    expect(biblioteca.estado.projetos.map((p) => p.pasta)).toEqual(['Nova', 'Antiga']);
    expect(lerIndice(porta.indiceTexto!, '/Hestia').projetos.find((p) => p.pasta === 'Antiga')!.fixado).toBeUndefined();
  });

  it('mostrar na pasta só existe no desktop e recusa caminho malicioso', async () => {
    const { porta, biblioteca } = await aberta('desktop');
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa'), miniatura: null });
    expect(await biblioteca.mostrarNaPasta('Casa')).toBe(true);
    expect(porta.mostrarChamadas).toBe(1);
    await expect(biblioteca.mostrarNaPasta('../fora')).rejects.toThrow();
    const nav = await aberta('navegador');
    await nav.biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa'), miniatura: null });
    expect(await nav.biblioteca.mostrarNaPasta('Casa')).toBe(false);
    expect(nav.porta.mostrarChamadas).toBe(0);
  });
});

describe('4. lixeira segura', () => {
  it('move para .lixeira com nome único, restaura e recusa o projeto aberto', async () => {
    const { porta, biblioteca } = await aberta();
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa'), miniatura: null });
    await biblioteca.salvar({ pasta: null, nome: 'Obra', conteudo: doc('Obra'), miniatura: null });
    biblioteca.marcarProjetoAberto('Casa');
    await expect(biblioteca.moverParaLixeira('Casa')).rejects.toThrow();
    expect(porta.pastas.has('Casa')).toBe(true);
    biblioteca.marcarProjetoAberto(null);
    const { nomeLixeira } = await biblioteca.moverParaLixeira('Casa');
    expect(porta.pastas.has('Casa')).toBe(false);
    expect(porta.lixeira.get(nomeLixeira)!.conteudo).toContain('"name":"Casa"');
    expect(await biblioteca.listarLixeira()).toEqual([nomeLixeira]);
    expect(biblioteca.estado.projetos.map((p) => p.pasta)).toEqual(['Obra']);
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa nova'), miniatura: null });
    const restaurado = await biblioteca.restaurarDaLixeira(nomeLixeira);
    expect(restaurado.pasta).toBe('Casa (2)');
    expect(porta.pastas.get('Casa')!.conteudo).toContain('Casa nova');
    expect(porta.pastas.get('Casa (2)')!.conteudo).toContain('"name":"Casa"');
  });

  it('gera nome de lixeira único e original, e recusa caminhos maliciosos', () => {
    const a = nomeNaLixeira('Casa', [], 1000);
    const b = nomeNaLixeira('Casa', [a], 1000);
    expect(a).toBe('Casa__rs');
    expect(b).toBe('Casa__rs_2');
    expect(nomeOriginalDaLixeira(a)).toBe('Casa');
  });

  it('recusa pasta sem documento de projeto e caminhos maliciosos', async () => {
    const { porta, biblioteca } = await aberta();
    porta.pastas.set('SemProjeto', { conteudo: 'oi', modificadoEm: '2026-01-01T00:00:00.000Z' });
    await expect(biblioteca.moverParaLixeira('SemProjeto')).rejects.toThrow();
    expect(porta.pastas.has('SemProjeto')).toBe(true);
    await expect(biblioteca.moverParaLixeira('../fora')).rejects.toThrow();
    await expect(biblioteca.moverParaLixeira('.')).rejects.toThrow();
    await expect(biblioteca.restaurarDaLixeira('../mal')).rejects.toThrow();
  });

  it('falha ao gravar o índice depois de mover ainda deixa o projeto recuperável na lixeira', async () => {
    const { porta, biblioteca } = await aberta();
    await biblioteca.salvar({ pasta: null, nome: 'Casa', conteudo: doc('Casa'), miniatura: null });
    porta.falhaIndice = 'sem espaço';
    const r = await biblioteca.moverParaLixeira('Casa');
    expect(porta.lixeira.has(r.nomeLixeira)).toBe(true);
    porta.falhaIndice = null;
    const volta = await biblioteca.restaurarDaLixeira(r.nomeLixeira);
    expect(volta.pasta).toBe('Casa');
    expect(porta.pastas.get('Casa')!.conteudo).toContain('Casa');
  });
});

describe('5. novo projeto com dados', () => {
  it('cria níveis, pé-direito, cliente e unidade usando os comandos existentes', () => {
    const p = criarProjetoComDados({ nome: 'Residência Vila', cliente: 'Carla Dias', pavimentos: 3, peDireito: 2.7, unidade: 'cm' }, 'pt');
    expect(p.name).toBe('Residência Vila');
    expect(p.client).toBe('Carla Dias');
    expect(p.levels.map((l) => l.elevation)).toEqual([0, 2.7, 5.4]);
    expect(p.levels).toHaveLength(3);
    expect(p.defaults.wallHeight).toBe(2.7);
    expect(p.settings.units?.length?.unit).toBe('cm');
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('em branco continua exatamente como hoje', () => {
    const p = buildTemplate('blank', 'pt');
    expect(p.name).toBe('Projeto sem título');
    expect(p.levels.map((l) => l.elevation)).toEqual([0, 3]);
    expect(p.defaults.wallHeight).toBe(2.8);
    expect(p.client).toBeUndefined();
    expect(p.settings.units).toBeUndefined();
  });
});

describe('6. casa-exemplo', () => {
  beforeEach(() => {
    // módulo importado sob demanda no teste; nenhum carregamento no topo do app
  });

  it('abre cópia independente, só quando pedida, sem escrever no original', async () => {
    const { abrirCopiaCasaExemplo } = await import('../casaExemplo.ts');
    const arquivo = new URL('../../../../../modelos/casa-vitrine.hestia.json', import.meta.url);
    const original = readFileSync(arquivo, 'utf8');
    const antes = statSync(arquivo).mtimeMs;
    let chamadas = 0;
    const fetchFn = async (url: string) => {
      chamadas += 1;
      expect(url).toBe('modelos/casa-vitrine.hestia.json');
      return { ok: true, text: async () => original };
    };
    expect(chamadas).toBe(0);
    const a = await abrirCopiaCasaExemplo({ fetchFn, url: 'modelos/casa-vitrine.hestia.json' });
    const b = await abrirCopiaCasaExemplo({ fetchFn, url: 'modelos/casa-vitrine.hestia.json' });
    expect(chamadas).toBe(2);
    expect(a).not.toBe(b);
    const nomeOriginal = b.name;
    a.name = 'Alterada na cópia';
    expect(b.name).toBe(nomeOriginal);
    expect(readFileSync(arquivo, 'utf8')).toBe(original);
    expect(statSync(arquivo).mtimeMs).toBe(antes);
  });
});
