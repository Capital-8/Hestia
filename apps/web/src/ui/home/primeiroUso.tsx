import { useState, type ReactNode, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { Aviso, Botao } from '../kit/index.ts';
import { CabecalhoHome } from './partes.tsx';

/** Imagem que o programa já traz da casa-exemplo (cópia otimizada do render do próprio modelo). */
export const CASA_EXEMPLO_IMAGEM = '/casa-exemplo.jpg';

/**
 * Área da imagem da casa-exemplo: enquanto carrega ou se falhar fica o estado neutro com ícone, nunca um quadro vazio.
 * Quando a imagem carrega, ela cobre o estado neutro.
 */
function ArteCasaExemplo({ src }: { src: string | null }): ReactElement {
  const { t } = useT();
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'erro'>(src ? 'carregando' : 'erro');
  const neutro = estado !== 'ok';
  return (
    <div className={`home-example-art${neutro ? ' home-example-art-neutro' : ''}`} data-estado={estado}>
      {neutro ? (
        <span className="home-example-art-icone" role="img" aria-label={t('home_example_title')}>
          <Icon name="home" size={72} />
        </span>
      ) : null}
      {src && estado !== 'erro' ? (
        <img className="home-example-img" src={src} alt="" onLoad={() => setEstado('ok')} onError={() => setEstado('erro')} />
      ) : null}
    </div>
  );
}

export interface CartaoCasaExemploProps {
  carregando: boolean;
  erro: string | null;
  onAbrir: () => void;
  imagem?: string | null;
  /** Faixa baixa, para o Início de quem já tem projetos. */
  compacto?: boolean;
}

/** Cartão da casa-exemplo: grande no primeiro uso, faixa baixa no Início de quem já tem pasta ou projetos. */
export function CartaoCasaExemplo({ carregando, erro, onAbrir, imagem = CASA_EXEMPLO_IMAGEM, compacto = false }: CartaoCasaExemploProps): ReactElement {
  const { t } = useT();
  return (
    <section className={`home-example${compacto ? ' home-example-compacto' : ''}`} aria-label={t('home_example_title')}>
      <ArteCasaExemplo src={imagem} />
      <div className="home-example-tx">
        <b>{t('home_example_title')}</b>
        <p>{t('home_example_desc')}</p>
        {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
        <Botao variante={compacto ? 'secondary' : 'primary'} onClick={onAbrir} disabled={carregando}>
          {carregando ? t('home_example_loading') : t('home_example_open')}
        </Botao>
      </div>
    </section>
  );
}

export interface TelaPrimeiroUsoProps {
  temBiblioteca: boolean;
  raiz: string | null;
  onEscolherPasta: () => void;
  onNovoProjeto: () => void;
  onAbrirArquivo: () => void;
  onAprender: () => void;
  onAbrirCasaExemplo: () => void;
  casaCarregando: boolean;
  erroCasaExemplo: string | null;
  /** Imagem opcional da casa-exemplo; sem ela (ou se falhar) a área fica no estado neutro com ícone. */
  casaExemploImagem?: string | null;
  avisos?: ReactNode;
}

/** Primeiro uso: passos para começar e a casa-exemplo que abre sempre como cópia independente. */
export function TelaPrimeiroUso({
  temBiblioteca,
  raiz,
  onEscolherPasta,
  onNovoProjeto,
  onAbrirArquivo,
  onAprender,
  onAbrirCasaExemplo,
  casaCarregando,
  erroCasaExemplo,
  casaExemploImagem = CASA_EXEMPLO_IMAGEM,
  avisos,
}: TelaPrimeiroUsoProps): ReactElement {
  const { t } = useT();
  const passos: ReadonlyArray<{ icone: string; titulo: string; desc: string; acao: string; onClick: () => void; disabled?: boolean }> = [
    {
      icone: 'folder',
      titulo: t('home_welcome_step_folder_title'),
      desc: t('home_welcome_step_folder_desc'),
      acao: raiz ? t('home_change_folder_short') : t('home_welcome_choose'),
      onClick: onEscolherPasta,
      disabled: !temBiblioteca,
    },
    {
      icone: 'plus',
      titulo: t('home_welcome_step_create_title'),
      desc: t('home_welcome_step_create_desc'),
      acao: t('home_welcome_create'),
      onClick: onNovoProjeto,
    },
    {
      icone: 'home',
      titulo: t('home_welcome_step_open_title'),
      desc: t('home_welcome_step_open_desc'),
      acao: t('home_welcome_open'),
      onClick: onAbrirArquivo,
    },
    {
      icone: 'book',
      titulo: t('home_welcome_step_learn_title'),
      desc: t('home_welcome_step_learn_desc'),
      acao: t('home_welcome_guide'),
      onClick: onAprender,
    },
  ];
  return (
    <>
      <CabecalhoHome
        titulo={t('home_title_welcome')}
        mostrarBusca={false}
        busca=""
        onBusca={() => undefined}
        onAbrirArquivo={onAbrirArquivo}
        onNovoProjeto={onNovoProjeto}
      />
      {avisos}
      <p className="home-lead">{t('home_welcome_lead')}</p>
      <div className="home-welcome">
        <ol className="home-steps">
          {passos.map((p) => (
            <li key={p.titulo} className="home-step">
              <span className="home-step-icone" aria-hidden="true">
                <Icon name={p.icone} size={22} />
              </span>
              <div className="home-step-tx">
                <b>{p.titulo}</b>
                <p>{p.desc}</p>
              </div>
              <Botao onClick={p.onClick} disabled={p.disabled}>
                {p.acao}
              </Botao>
            </li>
          ))}
        </ol>
        <CartaoCasaExemplo imagem={casaExemploImagem} carregando={casaCarregando} erro={erroCasaExemplo} onAbrir={onAbrirCasaExemplo} />
      </div>
    </>
  );
}
