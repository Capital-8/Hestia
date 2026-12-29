import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { DadosNovoProjeto } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { bibliotecaDoAmbiente } from '../../editor/biblioteca/biblioteca.ts';
import type { ProjetoDaBiblioteca } from '../../editor/biblioteca/tipos.ts';
import { carregarBiblioteca, publicarBiblioteca, useBiblioteca } from '../../editor/biblioteca/aoVivo.ts';
import { useCollabExperimental } from '../../editor/preferenciasCollab.ts';
import { importIfcFile } from '../../editor/ifcImport.ts';
import { importCadFile } from '../../editor/cadImport.ts';
import { HomeCollabJoin } from './HomeCollabJoin.tsx';
import { AjudaHome } from './Ajuda.tsx';
import { ConfirmarLixeiraDialog, NovoProjetoDialog, RenomearDialog } from './dialogos.tsx';
import { MenuProjeto, NavHome, type AcaoMenuProjeto } from './partes.tsx';
import { useGuardaNaoSalvo } from './guardaNaoSalvo.tsx';
import { CartaoCasaExemplo, TelaPrimeiroUso } from './primeiroUso.tsx';
import { AvisosHome, TelaAprender, TelaInicio, TelaProjetos } from './telas.tsx';
import {
  filtrarProjetos,
  gravarOrdemHome,
  gravarVistaHome,
  lerOrdemHome,
  lerVistaHome,
  ordenarProjetosHome,
  tipoArquivoHome,
  type OrdemHome,
  type SecaoHome,
  type VistaHome,
} from './modelo.ts';
import './home.css';

type DialogoHome =
  | { tipo: 'novo' }
  | { tipo: 'renomear'; projeto: ProjetoDaBiblioteca }
  | { tipo: 'lixeira'; projeto: ProjetoDaBiblioteca }
  | null;

interface MenuEstado {
  projeto: ProjetoDaBiblioteca;
  x: number;
  y: number;
  gatilho: HTMLElement | null;
}

interface AvisoLixeira {
  nomeLixeira: string;
  nomeOriginal: string;
}

function mensagemDe(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/**
 * Tela inicial de projetos (a "Home" do programa): menu lateral com Início, Projetos, Compartilhados (quando ligado) e
 * Aprender; pasta dos projetos no rodapé; Início com continue/recentes; Projetos com busca, ordenação e cartões/lista
 * lembrados; menu do projeto (botão, botão direito e teclado), lixeira com confirmação e desfazer; primeiro uso com a
 * casa-exemplo em cópia; guia curto dentro do programa.
 */
export function HomeScreen(): ReactElement {
  const { t, lang } = useT();
  const estado = useBiblioteca();
  const biblioteca = bibliotecaDoAmbiente();
  const [carregando, setCarregando] = useState(() => biblioteca !== null && estado === null);
  const [secao, setSecao] = useState<SecaoHome>('inicio');
  const [busca, setBusca] = useState('');
  const [vista, setVista] = useState<VistaHome>(() => lerVistaHome());
  const [ordem, setOrdem] = useState<OrdemHome>(() => lerOrdemHome());
  const [erro, setErro] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<DialogoHome>(null);
  const [menu, setMenu] = useState<MenuEstado | null>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [avisoLixeira, setAvisoLixeira] = useState<AvisoLixeira | null>(null);
  const [casaCarregando, setCasaCarregando] = useState(false);
  const [erroCasa, setErroCasa] = useState<string | null>(null);
  const [arquivoCarregando, setArquivoCarregando] = useState(false);
  const arquivoRef = useRef<HTMLInputElement | null>(null);
  const collabAtivo = useCollabExperimental((s) => s.ativo);
  const { temNaoSalvo, comGuarda, janela: janelaNaoSalvo } = useGuardaNaoSalvo();

  useEffect(() => {
    let vivo = true;
    void carregarBiblioteca().finally(() => {
      if (vivo) setCarregando(false);
    });
    return () => {
      vivo = false;
    };
  }, []);

  const projetos = estado?.projetos;
  const ordenados = useMemo(() => ordenarProjetosHome(projetos ?? [], ordem, lang), [projetos, ordem, lang]);
  const visiveis = useMemo(() => filtrarProjetos(ordenados, busca), [ordenados, busca]);

  const escolherPasta = async (): Promise<void> => {
    if (!biblioteca) return;
    try {
      setErro(null);
      publicarBiblioteca(await biblioteca.escolher());
    } catch (e) {
      setErro(mensagemDe(e, t('bib_save_error')));
    }
  };

  const liberar = async (): Promise<void> => {
    if (!biblioteca) return;
    try {
      setErro(null);
      publicarBiblioteca(await biblioteca.liberar());
    } catch (e) {
      setErro(mensagemDe(e, t('bib_open_error')));
    }
  };

  const esquecer = async (): Promise<void> => {
    if (!biblioteca) return;
    try {
      setErro(null);
      publicarBiblioteca(await biblioteca.esquecer());
      setAvisoLixeira(null);
    } catch (e) {
      setErro(mensagemDe(e, t('bib_open_error')));
    }
  };

  const abrirProjeto = async (pasta: string, view3d = false): Promise<void> => {
    setMenu(null);
    setErro(null);
    try {
      const r = await editor.abrirDaBiblioteca(pasta);
      if (r.ok) {
        if (view3d) editor.setView('3d');
        useUi.setState({ tela: 'editor' });
      } else {
        setErro(r.error);
      }
    } catch (e) {
      setErro(mensagemDe(e, t('bib_open_error')));
    }
  };

  const continuar = (): void => {
    if (editor.restoreAutosave()) useUi.setState({ tela: 'editor' });
  };

  const novoProjeto = (): void => {
    setMenu(null);
    setDialogo({ tipo: 'novo' });
  };

  const criarProjeto = (dados: DadosNovoProjeto): void => {
    editor.newProject('blank', dados);
    setDialogo(null);
    useUi.setState({ tela: 'editor' });
  };

  const comecarEmBranco = (): void => {
    editor.newProject('blank');
    setDialogo(null);
    useUi.setState({ tela: 'editor' });
  };

  const abrirArquivo = async (f: File | undefined): Promise<void> => {
    if (!f) return;
    setErro(null);
    setStatus(null);
    const tipo = tipoArquivoHome(f.name);
    if (!tipo) {
      setErro(t('home_open_unsupported'));
      return;
    }
    setArquivoCarregando(true);
    try {
      if (tipo === 'projeto') {
        const texto = await f.text();
        const r = editor.openFromText(texto, f.name);
        if (r.ok) useUi.setState({ tela: 'editor' });
        else setErro(r.error);
      } else if (tipo === 'ifc') {
        await importIfcFile(f, { lang });
        useUi.setState({ tela: 'editor' });
      } else {
        const nome = f.name.replace(/\.dxf$/i, '').trim() || 'CAD';
        const cad = await importCadFile(f, { levelId: 'lv_0' }, lang);
        editor.newProject('blank', { nome });
        const levelId = editor.project.levels[0]?.id ?? 'lv_0';
        editor.store.exec({ type: 'addCadDrawing', cad: { ...cad, levelId } }, t('dlc_undo_insert_cad'));
        useUi.setState({ tela: 'editor' });
      }
    } catch (e) {
      setErro(mensagemDe(e, t('bib_open_error')));
    } finally {
      setArquivoCarregando(false);
    }
  };

  const abrirCasaExemplo = async (): Promise<void> => {
    if (casaCarregando) return;
    setCasaCarregando(true);
    setErroCasa(null);
    try {
      await editor.abrirCasaExemplo();
      useUi.setState({ tela: 'editor' });
    } catch {
      setErroCasa(t('home_example_error'));
    } finally {
      setCasaCarregando(false);
    }
  };

  const mudarVista = (v: VistaHome): void => {
    setVista(v);
    gravarVistaHome(v);
  };

  const mudarOrdem = (o: OrdemHome): void => {
    setOrdem(o);
    gravarOrdemHome(o);
  };

  const abrirMenu = (p: ProjetoDaBiblioteca, x: number, y: number, gatilho: HTMLElement | null): void => {
    setMenu({ projeto: p, x, y, gatilho });
  };

  const fixar = async (p: ProjetoDaBiblioteca, fixado: boolean): Promise<void> => {
    if (!biblioteca) return;
    try {
      setErro(null);
      publicarBiblioteca(await biblioteca.fixarProjeto(p.pasta, fixado));
    } catch (e) {
      setErro(mensagemDe(e, t('bib_err_write_project')));
    }
  };

  const renomear = async (p: ProjetoDaBiblioteca, nome: string): Promise<void> => {
    if (!biblioteca) return;
    try {
      setErro(null);
      await biblioteca.renomearProjeto(p.pasta, nome);
      publicarBiblioteca(biblioteca.estado);
      setDialogo(null);
    } catch (e) {
      setErro(mensagemDe(e, t('bib_err_rename')));
    }
  };

  const duplicar = async (p: ProjetoDaBiblioteca): Promise<void> => {
    if (!biblioteca) return;
    try {
      setErro(null);
      const r = await biblioteca.duplicarProjeto(p.pasta);
      publicarBiblioteca(biblioteca.estado);
      setStatus(t('home_duplicate_done', { name: r.projeto.nome }));
    } catch (e) {
      setErro(mensagemDe(e, t('bib_err_write_project')));
    }
  };

  const mostrarNaPasta = async (p: ProjetoDaBiblioteca): Promise<void> => {
    if (!biblioteca) return;
    try {
      setErro(null);
      await biblioteca.mostrarNaPasta(p.pasta);
    } catch (e) {
      setErro(mensagemDe(e, t('bib_open_error')));
    }
  };

  const confirmarLixeira = async (p: ProjetoDaBiblioteca): Promise<void> => {
    if (!biblioteca) return;
    try {
      setErro(null);
      const r = await biblioteca.moverParaLixeira(p.pasta);
      publicarBiblioteca(biblioteca.estado);
      setAvisoLixeira({ nomeLixeira: r.nomeLixeira, nomeOriginal: p.pasta });
      setDialogo(null);
    } catch (e) {
      setDialogo(null);
      setErro(mensagemDe(e, t('bib_err_trash')));
    }
  };

  const desfazerLixeira = async (): Promise<void> => {
    if (!biblioteca || !avisoLixeira) return;
    try {
      setErro(null);
      await biblioteca.restaurarDaLixeira(avisoLixeira.nomeLixeira, avisoLixeira.nomeOriginal);
      publicarBiblioteca(biblioteca.estado);
      setAvisoLixeira(null);
      setStatus(t('home_trash_restored'));
    } catch (e) {
      setErro(mensagemDe(e, t('bib_err_restore')));
    }
  };

  const executarAcaoMenu = (acao: AcaoMenuProjeto): void => {
    const p = menu?.projeto;
    if (!p) return;
    setMenu(null);
    if (acao === 'abrir') comGuarda(() => void abrirProjeto(p.pasta));
    else if (acao === 'fixar') void fixar(p, p.fixado !== true);
    else if (acao === 'renomear') setDialogo({ tipo: 'renomear', projeto: p });
    else if (acao === 'duplicar') void duplicar(p);
    else if (acao === 'mostrar') void mostrarNaPasta(p);
    else setDialogo({ tipo: 'lixeira', projeto: p });
  };

  const primeiroUso = secao === 'inicio' && !carregando && !estado?.raiz;

  const avisos = (
    <AvisosHome
      temBiblioteca={biblioteca !== null}
      precisaPermissao={estado?.precisaPermissao === true}
      erro={erro}
      status={status}
      carregando={carregando}
      arquivoCarregando={arquivoCarregando}
      temAvisoLixeira={avisoLixeira !== null}
      temNaoSalvo={temNaoSalvo}
      mostrarRecuperar={secao === 'inicio'}
      onLiberar={() => void liberar()}
      onDesfazerLixeira={() => void desfazerLixeira()}
      onContinuar={continuar}
    />
  );

  return (
    <div className="home home-com-ajuda">
      <NavHome
        secao={secao}
        collabAtivo={collabAtivo}
        raiz={estado?.raiz ?? null}
        temBiblioteca={biblioteca !== null}
        onNavegar={(s) => {
          setMenu(null);
          setSecao(s);
        }}
        onCompartilhar={() => setJoinOpen(true)}
        onTrocarPasta={() => void escolherPasta()}
        onEsquecerPasta={() => void esquecer()}
      />
      <main className="home-main">
        {secao === 'inicio' ? (
          primeiroUso ? (
            <TelaPrimeiroUso
              temBiblioteca={biblioteca !== null}
              raiz={estado?.raiz ?? null}
              onEscolherPasta={() => void escolherPasta()}
              onNovoProjeto={() => comGuarda(novoProjeto)}
              onAbrirArquivo={() => comGuarda(() => arquivoRef.current?.click())}
              onAprender={() => setSecao('aprender')}
              onAbrirCasaExemplo={() => comGuarda(() => void abrirCasaExemplo())}
              casaCarregando={casaCarregando}
              erroCasaExemplo={erroCasa}
              avisos={avisos}
            />
          ) : (
            <TelaInicio
              lang={lang}
              projetos={ordenados}
              busca={busca}
              vista={vista}
              ordem={ordem}
              menuAbertoPasta={menu?.projeto.pasta ?? null}
              onBusca={setBusca}
              onVista={mudarVista}
              onOrdem={mudarOrdem}
              onAbrir={(p, view3d) => comGuarda(() => void abrirProjeto(p.pasta, view3d))}
              onMenu={abrirMenu}
              onAbrirArquivo={() => comGuarda(() => arquivoRef.current?.click())}
              onNovoProjeto={() => comGuarda(novoProjeto)}
              avisos={avisos}
              casaExemplo={
                <CartaoCasaExemplo compacto carregando={casaCarregando} erro={erroCasa} onAbrir={() => comGuarda(() => void abrirCasaExemplo())} />
              }
            />
          )
        ) : secao === 'projetos' ? (
          <TelaProjetos
            lang={lang}
            projetos={visiveis}
            total={projetos?.length ?? 0}
            busca={busca}
            vista={vista}
            ordem={ordem}
            menuAbertoPasta={menu?.projeto.pasta ?? null}
            onBusca={setBusca}
            onVista={mudarVista}
            onOrdem={mudarOrdem}
            onAbrir={(p) => comGuarda(() => void abrirProjeto(p.pasta))}
            onMenu={abrirMenu}
            onAbrirArquivo={() => comGuarda(() => arquivoRef.current?.click())}
            onNovoProjeto={() => comGuarda(novoProjeto)}
            avisos={avisos}
          />
        ) : (
          <TelaAprender
            onAbrirArquivo={() => comGuarda(() => arquivoRef.current?.click())}
            onNovoProjeto={() => comGuarda(novoProjeto)}
            avisos={avisos}
          />
        )}
      </main>
      <AjudaHome />

      <input
        ref={arquivoRef}
        type="file"
        accept=".json,.hestia,.ifc,.dxf"
        hidden
        onChange={(e) => {
          void abrirArquivo(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {menu ? (
        <MenuProjeto
          projeto={menu.projeto}
          x={menu.x}
          y={menu.y}
          gatilho={menu.gatilho}
          podeMostrarNaPasta={estado?.origem === 'desktop'}
          onFechar={() => setMenu(null)}
          onAcao={executarAcaoMenu}
        />
      ) : null}

      {janelaNaoSalvo(continuar)}

      {dialogo?.tipo === 'novo' ? (
        <NovoProjetoDialog
          onFechar={() => setDialogo(null)}
          onCriar={criarProjeto}
          onEmBranco={comecarEmBranco}
          raiz={estado?.raiz ?? null}
          temBiblioteca={biblioteca !== null}
          onEscolherPasta={() => void escolherPasta()}
        />
      ) : null}

      {dialogo?.tipo === 'renomear' ? (
        <RenomearDialog
          projeto={dialogo.projeto}
          onFechar={() => setDialogo(null)}
          onRenomear={(nome) => void renomear(dialogo.projeto, nome)}
        />
      ) : null}

      {dialogo?.tipo === 'lixeira' ? (
        <ConfirmarLixeiraDialog
          projeto={dialogo.projeto}
          onFechar={() => setDialogo(null)}
          onConfirmar={() => void confirmarLixeira(dialogo.projeto)}
        />
      ) : null}

      {collabAtivo && joinOpen ? <HomeCollabJoin onClose={() => setJoinOpen(false)} /> : null}
    </div>
  );
}
