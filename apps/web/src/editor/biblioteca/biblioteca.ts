import { comProjeto, dadosDoDocumento, indiceVazio, lerIndice, mesclarDescobertos, semProjeto, serializarIndice } from './indice.ts';
import { nomeDeCopia, nomeDePasta, nomeDePastaUnico, nomeDoProjeto, nomeNaLixeira, nomeOriginalDaLixeira, novoNomeDePasta, pastaValida } from './nomes.ts';
import { criarPorta, type PortaBiblioteca } from './porta.ts';
import {
  CHAVE_RECENTES,
  idRecenteExterno,
  lerRecentes,
  registrarRecente,
  retirarRecente,
  serializarRecentes,
  sincronizarRecentes,
  type ArmazenamentoRecentes,
  type RecenteProjeto,
} from './recentes.ts';
import { safeGet, safeSet } from '../storage.ts';
import type { IndiceBiblioteca, OrigemBiblioteca, PastaId, ProjetoDaBiblioteca, ProjetoGravado } from './tipos.ts';
import { ErroBiblioteca, VERSAO_INDICE } from './tipos.ts';
import { t, useI18n } from '../i18n.ts';

/**
 * Serviço da biblioteca: o que a tela inicial e o "Salvar" precisam saber, sem tocar em disco.
 *
 * A porta faz o I/O; aqui ficam as decisões — quando reler, quando reescrever o índice, o que acontece quando o índice
 * some, qual projeto fica ligado ao documento aberto. A classe recebe a porta por construtor, então os testes rodam com
 * uma porta de memória.
 */

export interface EstadoBiblioteca {
  origem: OrigemBiblioteca;
  /** Pasta raiz escolhida (ou `null` quando ainda não há biblioteca). */
  raiz: PastaId | null;
  /** O navegador pede um clique para liberar a escrita de novo. */
  precisaPermissao: boolean;
  projetos: ProjetoDaBiblioteca[];
  /** Lista local de recentes (projetos da pasta + arquivos externos), no máximo 20. */
  recentes: RecenteProjeto[];
}

/** Documento que o editor manda gravar (o JSON do projeto + a miniatura para o índice). */
export interface DocumentoDoEditor {
  /** Pasta do projeto; `null` cria uma nova a partir de `nome`. */
  pasta: string | null;
  nome: string;
  conteudo: string;
  miniatura: string | null;
  /** Última vista do editor no momento de salvar (guardada no índice, opcional). */
  ultimaVista?: string;
}

/** Entrada de arquivo aberto fora da pasta da biblioteca (desktop: caminho; navegador: handle reabrível). */
export interface EntradaRecenteExterno {
  nome: string;
  caminho: string;
  modificadoEm?: string;
  /** No navegador, só entra se for possível reabrir com permissão (handle guardado). */
  reabrivel?: boolean;
}

function mensagem(key: Parameters<typeof t>[1]): string {
  return t(useI18n.getState().lang, key);
}

function armazenamentoLocal(): ArmazenamentoRecentes {
  return {
    ler: () => safeGet(CHAVE_RECENTES),
    gravar: (texto) => safeSet(CHAVE_RECENTES, texto),
  };
}

export class Biblioteca {
  private raiz: PastaId | null = null;
  private precisaPermissao = false;
  private projetos: ProjetoDaBiblioteca[] = [];
  private recentes: RecenteProjeto[] = [];
  private projetoAberto: string | null = null;
  private readonly armazenamentoRecentes: ArmazenamentoRecentes;

  constructor(readonly porta: PortaBiblioteca, armazenamentoRecentes: ArmazenamentoRecentes = armazenamentoLocal()) {
    this.armazenamentoRecentes = armazenamentoRecentes;
  }

  get estado(): EstadoBiblioteca {
    return {
      origem: this.porta.origem,
      raiz: this.raiz,
      precisaPermissao: this.precisaPermissao,
      projetos: this.projetos,
      recentes: this.recentes,
    };
  }

  get pronta(): boolean {
    return this.raiz !== null && !this.precisaPermissao;
  }

  /** Marca qual pasta está aberta no editor (a lixeira recusa esse projeto). `null` limpa. */
  marcarProjetoAberto(pasta: string | null): void {
    this.projetoAberto = pasta;
  }

  /** Pasta marcada como aberta (usada pela salvaguarda da lixeira). */
  get pastaAberta(): string | null {
    return this.projetoAberto;
  }

  async abrir(): Promise<EstadoBiblioteca> {
    const lembrada = await this.porta.raizLembrada();
    if (!lembrada) return this.estado;
    this.raiz = lembrada.raiz;
    this.precisaPermissao = lembrada.precisaPermissao;
    if (!this.precisaPermissao) await this.carregar();
    return this.estado;
  }

  async escolher(): Promise<EstadoBiblioteca> {
    const raiz = await this.porta.escolherRaiz();
    if (!raiz) return this.estado;
    this.raiz = raiz;
    this.precisaPermissao = false;
    await this.carregar();
    return this.estado;
  }

  async liberar(): Promise<EstadoBiblioteca> {
    if (!this.raiz) return this.estado;
    const ok = await this.porta.permitir(this.raiz);
    this.precisaPermissao = !ok;
    if (ok) await this.carregar();
    return this.estado;
  }

  async atualizar(): Promise<EstadoBiblioteca> {
    if (this.pronta) await this.carregar();
    return this.estado;
  }

  async abrirProjeto(pasta: string): Promise<{ texto: string; projeto: ProjetoDaBiblioteca | null }> {
    const raiz = this.raizNecessaria();
    if (!pastaValida(pasta)) throw new ErroBiblioteca(mensagem('bib_err_invalid_path'), 'invalido');
    const texto = await this.porta.ler(raiz, pasta);
    return { texto, projeto: this.projetos.find((p) => p.pasta === pasta) ?? null };
  }

  async salvar(doc: DocumentoDoEditor): Promise<ProjetoGravado> {
    const raiz = this.raizNecessaria();
    const ocupados = this.projetos.map((p) => p.pasta);
    const anterior = doc.pasta ? this.projetos.find((p) => p.pasta === doc.pasta) : undefined;
    const gravado = await this.gravarAcompanhandoNome(raiz, doc, ocupados);
    const base = gravado.renomeadoDe ? semProjeto(this.indice(), gravado.renomeadoDe) : this.indice();
    const projeto = this.comDadosDoDocumento(gravado.projeto, doc.conteudo, doc.ultimaVista, anterior);
    const atualizado: ProjetoGravado = { ...gravado, projeto };
    this.projetos = comProjeto(base, projeto).projetos;
    await this.gravarIndice();
    await this.sincronizarERecentes();
    this.portaRegistrarRecente(projeto);
    await this.gravarRecentes();
    return atualizado;
  }

  async salvarEm(destino: PastaId, doc: DocumentoDoEditor): Promise<ProjetoGravado> {
    if (destino === this.raiz) return this.salvar(doc);
    const ocupados = (await this.porta.listarPastas(destino)).map((p) => p.pasta);
    return this.gravarAcompanhandoNome(destino, doc, ocupados);
  }

  private comDadosDoDocumento(
    projeto: ProjetoDaBiblioteca,
    conteudo: string,
    ultimaVista: string | undefined,
    anterior: ProjetoDaBiblioteca | undefined,
  ): ProjetoDaBiblioteca {
    const dados = dadosDoDocumento(conteudo);
    const cliente = dados.cliente ?? anterior?.cliente;
    const pavimentos = dados.pavimentos ?? anterior?.pavimentos;
    const pranchas = dados.pranchas ?? anterior?.pranchas;
    const vista = ultimaVista ?? anterior?.ultimaVista;
    return {
      ...projeto,
      ...(cliente === undefined ? {} : { cliente }),
      ...(pavimentos === undefined ? {} : { pavimentos }),
      ...(pranchas === undefined ? {} : { pranchas }),
      ...(anterior?.fixado === undefined ? {} : { fixado: anterior.fixado }),
      ...(vista === undefined ? {} : { ultimaVista: vista }),
    };
  }

  private async gravarAcompanhandoNome(raiz: PastaId, doc: DocumentoDoEditor, ocupados: readonly string[]): Promise<ProjetoGravado> {
    if (doc.pasta !== null && !pastaValida(doc.pasta)) throw new ErroBiblioteca(mensagem('bib_err_invalid_path'), 'invalido');
    const pasta = doc.pasta ?? nomeDePastaUnico(doc.nome, ocupados);
    const gravado = await this.porta.gravar(raiz, { ...doc, pasta });
    if (doc.pasta === null) return gravado;
    const alvo = novoNomeDePasta(gravado.projeto.pasta, doc.nome, ocupados);
    if (!alvo) return gravado;
    try {
      await this.porta.renomear(raiz, gravado.projeto.pasta, alvo);
    } catch {
      return { ...gravado, renomearFalhou: true };
    }
    return { ...gravado, projeto: { ...gravado.projeto, pasta: alvo }, renomeadoDe: gravado.projeto.pasta };
  }

  async esquecer(): Promise<EstadoBiblioteca> {
    await this.porta.esquecer();
    this.raiz = null;
    this.precisaPermissao = false;
    this.projetos = [];
    await this.sincronizarERecentes();
    await this.gravarRecentes();
    return this.estado;
  }

  async removerDaLista(pasta: string): Promise<EstadoBiblioteca> {
    this.projetos = semProjeto(this.indice(), pasta).projetos;
    await this.gravarIndice();
    await this.sincronizarERecentes();
    await this.gravarRecentes();
    return this.estado;
  }

  // ---------- operações da tela de projetos (valem nas duas portas) ----------

  /** Renomeia o projeto: grava o novo nome no documento e acompanha a pasta (nunca sobrescreve outra). */
  async renomearProjeto(pasta: string, novoNome: string): Promise<ProjetoGravado> {
    const raiz = this.raizNecessaria();
    if (!pastaValida(pasta)) throw new ErroBiblioteca(mensagem('bib_err_invalid_path'), 'invalido');
    const nome = novoNome.trim() || mensagem('bib_untitled');
    const texto = await this.porta.ler(raiz, pasta);
    let doc: Record<string, unknown>;
    try {
      const bruto = JSON.parse(texto) as unknown;
      if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) throw new Error('documento inválido');
      doc = bruto as Record<string, unknown>;
    } catch {
      throw new ErroBiblioteca(mensagem('bib_err_read_project'), 'io');
    }
    const anterior = this.projetos.find((p) => p.pasta === pasta);
    const miniatura = anterior?.miniatura ?? (typeof doc.thumbnail === 'string' ? doc.thumbnail : null);
    const conteudo = JSON.stringify({ ...doc, name: nome }, null, 1);
    const ocupados = this.projetos.map((p) => p.pasta);
    const gravado = await this.gravarAcompanhandoNome(raiz, { pasta, nome, conteudo, miniatura, ultimaVista: anterior?.ultimaVista }, ocupados);
    const base = gravado.renomeadoDe ? semProjeto(this.indice(), gravado.renomeadoDe) : this.indice();
    const projeto = this.comDadosDoDocumento({ ...gravado.projeto, nome }, conteudo, anterior?.ultimaVista, anterior);
    this.projetos = comProjeto(base, projeto).projetos;
    await this.gravarIndice();
    await this.sincronizarERecentes();
    await this.gravarRecentes();
    return { ...gravado, projeto };
  }

  /** Duplica o projeto numa pasta nova com nome único (`Nome (cópia)`, `(2)`…), sem tocar no original. */
  async duplicarProjeto(pasta: string): Promise<ProjetoGravado> {
    const raiz = this.raizNecessaria();
    if (!pastaValida(pasta)) throw new ErroBiblioteca(mensagem('bib_err_invalid_path'), 'invalido');
    const original = this.projetos.find((p) => p.pasta === pasta);
    const texto = await this.porta.ler(raiz, pasta);
    let doc: Record<string, unknown>;
    try {
      const bruto = JSON.parse(texto) as unknown;
      if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) throw new Error('documento inválido');
      doc = bruto as Record<string, unknown>;
    } catch {
      throw new ErroBiblioteca(mensagem('bib_err_read_project'), 'io');
    }
    const existentes = await this.porta.listarPastas(raiz);
    const ocupados = [...new Set([...this.projetos.map((p) => p.pasta), ...existentes.map((p) => p.pasta)])];
    const nomeBase = typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : original?.nome ?? nomeDoProjeto(pasta);
    const nomeCopia = nomeDeCopia(nomeBase, ocupados);
    const pastaCopia = nomeDePastaUnico(nomeCopia, ocupados);
    const conteudo = JSON.stringify({ ...doc, name: nomeCopia }, null, 1);
    const miniatura = original?.miniatura ?? (typeof doc.thumbnail === 'string' ? doc.thumbnail : null);
    const gravado = await this.porta.gravar(raiz, { pasta: pastaCopia, nome: nomeCopia, conteudo, miniatura });
    const projeto: ProjetoDaBiblioteca = {
      ...this.comDadosDoDocumento(gravado.projeto, conteudo, undefined, undefined),
      pasta: pastaCopia,
      nome: nomeCopia,
    };
    delete projeto.fixado;
    this.projetos = comProjeto(this.indice(), projeto).projetos;
    await this.gravarIndice();
    await this.sincronizarERecentes();
    await this.gravarRecentes();
    return { ...gravado, projeto };
  }

  /** Fixa ou desafixa um projeto na lista (metadado do índice; não relê o documento). */
  async fixarProjeto(pasta: string, fixado: boolean): Promise<EstadoBiblioteca> {
    this.raizNecessaria();
    if (!pastaValida(pasta)) throw new ErroBiblioteca(mensagem('bib_err_invalid_path'), 'invalido');
    const atual = this.projetos.find((p) => p.pasta === pasta);
    if (!atual) throw new ErroBiblioteca(mensagem('bib_err_file_gone'), 'nao-existe');
    const projeto: ProjetoDaBiblioteca = { ...atual };
    if (fixado) projeto.fixado = true;
    else delete projeto.fixado;
    this.projetos = comProjeto(this.indice(), projeto).projetos;
    await this.gravarIndice();
    await this.sincronizarERecentes();
    await this.gravarRecentes();
    return this.estado;
  }

  /** Mostra o projeto no gerenciador de arquivos: só o desktop (no navegador devolve false, sem erro). */
  async mostrarNaPasta(pasta: string): Promise<boolean> {
    const raiz = this.raizNecessaria();
    if (!pastaValida(pasta)) throw new ErroBiblioteca(mensagem('bib_err_invalid_path'), 'invalido');
    const mostrar = this.porta.mostrarNaPasta;
    if (this.porta.origem !== 'desktop' || !mostrar) return false;
    await mostrar.call(this.porta, raiz, pasta);
    return true;
  }

  /** Move a pasta do projeto para `.lixeira` dentro da raiz (nunca apaga de vez). */
  async moverParaLixeira(pasta: string): Promise<{ nomeLixeira: string }> {
    const raiz = this.raizNecessaria();
    if (!pastaValida(pasta) || pasta === '.lixeira') throw new ErroBiblioteca(mensagem('bib_err_invalid_path'), 'invalido');
    if (this.projetoAberto === pasta) throw new ErroBiblioteca(mensagem('bib_err_trash_open'), 'aberto');
    const mover = this.porta.moverParaLixeira;
    if (!mover) throw new ErroBiblioteca(mensagem('bib_err_trash'), 'sem-suporte');
    const naLixeira = (await this.porta.listarLixeira?.(raiz)) ?? [];
    const nomeLixeira = nomeNaLixeira(pasta, naLixeira);
    const devolvido = await mover.call(this.porta, raiz, pasta, nomeLixeira);
    const final = typeof devolvido === 'string' && devolvido ? devolvido : nomeLixeira;
    this.projetos = semProjeto(this.indice(), pasta).projetos;
    await this.gravarIndice();
    await this.sincronizarERecentes();
    await this.gravarRecentes();
    return { nomeLixeira: final };
  }

  /** Restaura um item da `.lixeira` para a raiz (nome original; se ocupado, ganha sufixo único). */
  async restaurarDaLixeira(nomeLixeira: string, nomeOriginal?: string): Promise<{ pasta: string }> {
    const raiz = this.raizNecessaria();
    if (!pastaValida(nomeLixeira) || nomeLixeira === '.lixeira') throw new ErroBiblioteca(mensagem('bib_err_invalid_path'), 'invalido');
    const restaurar = this.porta.restaurarDaLixeira;
    if (!restaurar) throw new ErroBiblioteca(mensagem('bib_err_restore'), 'sem-suporte');
    const existentes = await this.porta.listarPastas(raiz);
    const ocupados = [...new Set([...this.projetos.map((p) => p.pasta), ...existentes.map((p) => p.pasta)])];
    const base = nomeOriginal ? nomeDePasta(nomeOriginal) : nomeOriginalDaLixeira(nomeLixeira);
    const pasta = nomeDePastaUnico(base, ocupados);
    const devolvido = await restaurar.call(this.porta, raiz, nomeLixeira, pasta);
    await this.carregar();
    return { pasta: typeof devolvido === 'string' && devolvido ? devolvido : pasta };
  }

  /** Itens guardados na `.lixeira` (pastas com documento de projeto). */
  async listarLixeira(): Promise<string[]> {
    const raiz = this.raizNecessaria();
    return (await this.porta.listarLixeira?.(raiz)) ?? [];
  }

  // ---------- recentes ----------

  /** Registra um arquivo aberto fora da pasta (inclui na lista local; no navegador só se for reabrível). */
  async registrarRecenteExterno(entrada: EntradaRecenteExterno): Promise<EstadoBiblioteca> {
    if (this.porta.origem === 'navegador' && entrada.reabrivel !== true) return this.estado;
    const caminho = entrada.caminho.trim();
    if (!caminho) return this.estado;
    const novo: RecenteProjeto = {
      id: idRecenteExterno(caminho),
      nome: entrada.nome.trim() || caminho.split(/[\\/]/).filter(Boolean).pop() || caminho,
      origem: 'externo',
      caminho,
      estado: 'ok',
      ...(entrada.modificadoEm ? { modificadoEm: entrada.modificadoEm } : {}),
      ...(this.porta.origem === 'navegador' ? { reabrivel: true } : {}),
    };
    this.recentes = registrarRecente(this.recentes.filter((r) => !(this.raiz && r.origem === 'biblioteca' && r.raiz !== this.raiz)), novo);
    await this.sincronizarERecentes();
    await this.gravarRecentes();
    return this.estado;
  }

  /** Tira um recente da lista (inclusive um arquivo que sumiu). */
  async retirarRecente(id: string): Promise<EstadoBiblioteca> {
    this.recentes = retirarRecente(this.recentes, id);
    await this.gravarRecentes();
    return this.estado;
  }

  private portaRegistrarRecente(projeto: ProjetoDaBiblioteca): void {
    if (!this.raiz) return;
    const id = `biblioteca:${this.raiz}:${projeto.pasta}`;
    this.recentes = registrarRecente(
      this.recentes,
      {
        id,
        nome: projeto.nome,
        origem: 'biblioteca',
        pasta: projeto.pasta,
        raiz: this.raiz,
        modificadoEm: projeto.modificadoEm,
        miniatura: projeto.miniatura,
        estado: 'ok',
      },
    );
  }

  private async sincronizarERecentes(): Promise<void> {
    if (!this.raiz && this.projetos.length === 0 && this.recentes.length === 0) return;
    const base = sincronizarRecentes(this.recentes, this.raiz, this.projetos, this.porta.origem);
    // Confere se arquivos externos de desktop ainda existem (sem abrir projeto algum).
    const out: RecenteProjeto[] = [];
    for (const r of base) {
      if (r.origem === 'externo' && this.porta.origem === 'desktop' && r.caminho && this.porta.arquivoExiste) {
        try {
          const existe = await this.porta.arquivoExiste(r.caminho);
          out.push({ ...r, estado: existe ? 'ok' : 'nao-encontrado' });
        } catch {
          out.push({ ...r, estado: 'nao-encontrado' });
        }
      } else out.push(r);
    }
    this.recentes = out.slice(0, 20);
  }

  private async gravarRecentes(): Promise<void> {
    try {
      this.armazenamentoRecentes.gravar(serializarRecentes(this.recentes));
    } catch {
      // Lista local é conveniência: falhar nela não derruba a biblioteca.
    }
  }

  private async carregar(): Promise<void> {
    const raiz = this.raizNecessaria();
    let textoIndice: string | null = null;
    try {
      textoIndice = await this.porta.lerIndice(raiz);
    } catch {
      // Índice ilegível não impede abrir a biblioteca: vale a varredura das pastas.
    }
    const guardado = textoIndice ? lerIndice(textoIndice, raiz) : indiceVazio(raiz);
    const pastas = await this.porta.listarPastas(raiz);
    const descobertos: ProjetoDaBiblioteca[] = pastas.map((p) => ({
      pasta: p.pasta,
      nome: nomeDoProjeto(p.pasta),
      modificadoEm: p.modificadoEm,
      miniatura: null,
    }));
    this.projetos = mesclarDescobertos(guardado, descobertos).projetos;
    this.recentes = lerRecentes(this.armazenamentoRecentes.ler());
    await this.sincronizarERecentes();
    await this.gravarRecentes();
    const novo = serializarIndice(this.indice());
    if (novo !== textoIndice) {
      try {
        await this.porta.gravarIndice(raiz, novo);
      } catch {
        // Sem o índice a tela inicial ainda funciona (só fica mais lenta na próxima abertura).
      }
    }
  }

  private async gravarIndice(): Promise<void> {
    if (!this.raiz) return;
    try {
      await this.porta.gravarIndice(this.raiz, serializarIndice(this.indice()));
    } catch {
      // Idem: o índice é cache.
    }
  }

  private indice(): IndiceBiblioteca {
    return { versao: VERSAO_INDICE, raiz: this.raiz ?? '', projetos: this.projetos };
  }

  private raizNecessaria(): PastaId {
    if (!this.raiz) throw new Error(t(useI18n.getState().lang, 'bib_err_no_folder'));
    return this.raiz;
  }
}

let instancia: Biblioteca | null | undefined;

/** Biblioteca do ambiente (criada na primeira chamada). `null` = este ambiente não tem pastas: salvar por download. */
export function bibliotecaDoAmbiente(): Biblioteca | null {
  if (instancia === undefined) {
    const porta = criarPorta();
    instancia = porta ? new Biblioteca(porta) : null;
  }
  return instancia;
}
