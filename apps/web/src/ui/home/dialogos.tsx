import { useId, useState, type ReactElement } from 'react';
import type { DadosNovoProjeto, LengthUnit } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import type { ProjetoDaBiblioteca } from '../../editor/biblioteca/tipos.ts';
import { Aviso, Botao, CampoNumero, LinhaCampo, Lista, Rodape } from '../kit/index.ts';
import { Dialog } from '../dialogs/Dialog.tsx';

const UNIDADES: readonly LengthUnit[] = ['m', 'cm', 'mm', 'ft', 'in', 'ft-in'];

export interface NovoProjetoDialogProps {
  onFechar: () => void;
  onCriar: (dados: DadosNovoProjeto) => void;
  onEmBranco: () => void;
  raiz: string | null;
  temBiblioteca: boolean;
  onEscolherPasta: () => void;
}

/** Janela "Novo projeto": nome, cliente, pavimentos, pé-direito, unidade e onde o projeto será guardado. */
export function NovoProjetoDialog({ onFechar, onCriar, onEmBranco, raiz, temBiblioteca, onEscolherPasta }: NovoProjetoDialogProps): ReactElement {
  const { t } = useT();
  const idPeDireito = useId();
  const [nome, setNome] = useState('');
  const [cliente, setCliente] = useState('');
  const [pavimentos, setPavimentos] = useState(2);
  const [peDireito, setPeDireito] = useState(2.8);
  const [unidade, setUnidade] = useState<LengthUnit>('m');
  const unidades = UNIDADES.map((u) => ({ valor: u, rotulo: t(`dlc_unit_name_${u.replace('-', '_')}` as keyof Dict) }));
  const criar = (): void => {
    onCriar({
      nome,
      ...(cliente.trim() ? { cliente: cliente.trim() } : {}),
      pavimentos,
      peDireito,
      unidade,
    });
  };
  return (
    <Dialog
      title={t('bib_new_project')}
      size="mid"
      onClose={onFechar}
      onSubmit={criar}
      footer={
        <Rodape
          esquerda={
            <Botao onClick={onEmBranco} title={t('home_new_blank')}>
              {t('home_new_blank')}
            </Botao>
          }
          onCancelar={onFechar}
          onOk={criar}
          rotuloOk={t('home_new_create')}
        />
      }
    >
      <div className="home-dialog-form">
        <LinhaCampo rotulo={t('home_new_name')}>
          {(id) => (
            <input
              id={id}
              className="input wide"
              value={nome}
              data-autofocus="true"
              autoFocus
              placeholder={t('bib_untitled')}
              onChange={(e) => setNome(e.target.value)}
            />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('home_new_client')}>
          {(id) => (
            <input
              id={id}
              className="input wide"
              value={cliente}
              placeholder={t('home_new_client_placeholder')}
              onChange={(e) => setCliente(e.target.value)}
            />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('home_new_floors')}>
          {(id) => (
            <div className="home-dialog-medidas">
              <CampoNumero
                id={id}
                value={pavimentos}
                decimals={0}
                min={1}
                max={100}
                onCommit={(v) => setPavimentos(Math.max(1, Math.min(100, Math.round(v))))}
              />
              <label className="home-dialog-medidas-rotulo" htmlFor={idPeDireito}>
                {t('home_new_ceiling')}
              </label>
              <CampoNumero id={idPeDireito} value={peDireito} quantity="length" fixedDecimals min={0.5} max={20} onCommit={setPeDireito} />
            </div>
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('home_new_unit')}>
          {(id) => <Lista id={id} value={unidade} opcoes={unidades} onChange={(v) => setUnidade(v as LengthUnit)} ariaLabel={t('home_new_unit')} />}
        </LinhaCampo>
        <LinhaCampo rotulo={t('home_new_save_in')}>
          {() =>
            !temBiblioteca ? (
              <span className="home-dialog-muted">{t('home_new_save_file')}</span>
            ) : raiz ? (
              <Lista value={raiz} opcoes={[{ valor: raiz, rotulo: raiz }]} onChange={() => undefined} ariaLabel={t('home_new_save_in')} />
            ) : (
              <div className="home-dialog-save">
                <span className="home-dialog-muted">{t('home_new_ask_on_save')}</span>
                <Botao variante="small" onClick={onEscolherPasta}>
                  {t('bib_choose_folder')}
                </Botao>
              </div>
            )
          }
        </LinhaCampo>
      </div>
    </Dialog>
  );
}

export interface RenomearDialogProps {
  projeto: ProjetoDaBiblioteca;
  onFechar: () => void;
  onRenomear: (nome: string) => void;
}

/** Renomear o projeto pelo menu dele (o serviço grava o novo nome e acompanha a pasta). */
export function RenomearDialog({ projeto, onFechar, onRenomear }: RenomearDialogProps): ReactElement {
  const { t } = useT();
  const [nome, setNome] = useState(projeto.nome);
  const confirmar = (): void => {
    if (!nome.trim()) return;
    onRenomear(nome.trim());
  };
  return (
    <Dialog
      title={t('home_rename_title')}
      size="narrow"
      onClose={onFechar}
      onSubmit={confirmar}
      footer={<Rodape onCancelar={onFechar} onOk={confirmar} rotuloOk={t('home_rename_ok')} okDesabilitado={!nome.trim()} />}
    >
      <LinhaCampo rotulo={t('home_rename_label')}>
        {(id) => (
          <input
            id={id}
            className="input wide"
            value={nome}
            data-autofocus="true"
            autoFocus
            onChange={(e) => setNome(e.target.value)}
          />
        )}
      </LinhaCampo>
    </Dialog>
  );
}

export interface ConfirmarLixeiraDialogProps {
  projeto: ProjetoDaBiblioteca;
  onFechar: () => void;
  onConfirmar: () => void;
}

/** Confirmação antes de mover o projeto para a lixeira da pasta; o desfazer aparece depois na tela. */
export function ConfirmarLixeiraDialog({ projeto, onFechar, onConfirmar }: ConfirmarLixeiraDialogProps): ReactElement {
  const { t } = useT();
  return (
    <Dialog
      title={t('home_trash_title')}
      size="narrow"
      onClose={onFechar}
      footer={<Rodape onCancelar={onFechar} onOk={onConfirmar} rotuloOk={t('home_trash_confirm')} perigo />}
    >
      <Aviso nivel="aviso">{t('home_trash_message', { name: projeto.nome })}</Aviso>
    </Dialog>
  );
}

export interface NaoSalvoDialogProps {
  onFechar: () => void;
  onRecuperar: () => void;
  onAbrirMesmoAssim: () => void;
}

/** Há projeto não salvo da última sessão: abrir outro substitui a cópia de recuperação, então a escolha é da pessoa. */
export function NaoSalvoDialog({ onFechar, onRecuperar, onAbrirMesmoAssim }: NaoSalvoDialogProps): ReactElement {
  const { t } = useT();
  return (
    <Dialog
      title={t('home_unsaved_title')}
      size="mid"
      onClose={onFechar}
      footer={
        <Rodape
          esquerda={<Botao onClick={onAbrirMesmoAssim}>{t('home_unsaved_open')}</Botao>}
          onCancelar={onFechar}
          onOk={onRecuperar}
          rotuloOk={t('bib_recover_autosave')}
        />
      }
    >
      <p>{t('home_unsaved_text')}</p>
    </Dialog>
  );
}
