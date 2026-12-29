import { useState, type ReactElement } from 'react';
import { CHAVES_ETIQUETAS_MEP, etiquetasMepDe, type EtiquetasMep } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { Alternar } from '../kit/index.ts';
import { ConjuntosSimbolosPainel } from './conjuntosSimbolos/ConjuntosSimbolosPainel.tsx';
import '../circuitos/circuitos.css';

/*
 * Etiquetas MEP (ficha F8): janela FLUTUANTE e não modal, como o Navegador de sistemas. Cada categoria liga e desliga sozinha,
 * e a escolha vai para `settings.etiquetasMep` do projeto (um passo de desfazer por mudança). Texto fixo em português.
 */

const GRUPOS: readonly { titulo: string; itens: readonly { chave: keyof EtiquetasMep; rotulo: string }[] }[] = [
  {
    titulo: 'Tubo',
    itens: [
      { chave: 'tuboDn', rotulo: 'DN' },
      { chave: 'tuboCota', rotulo: 'Cota (z do eixo; prumada: sobe/desce)' },
      { chave: 'tuboDeclividade', rotulo: 'Declividade (%)' },
      { chave: 'tuboSistema', rotulo: 'Nome do sistema' },
    ],
  },
  { titulo: 'Conexão e aparelho', itens: [{ chave: 'conexao', rotulo: 'Nome curto (tipo e DN)' }] },
  { titulo: 'Circuito', itens: [{ chave: 'circuito', rotulo: 'Nome do circuito em cada ponto' }] },
  { titulo: 'Quadro', itens: [{ chave: 'quadro', rotulo: 'Nome e quantidade de circuitos' }] },
];

const ADITIVAS: readonly (keyof EtiquetasMep)[] = ['conexaoFaltante', 'potencia', 'letraComando', 'altura'];

const GRUPOS_ELETRICOS: readonly { chave: keyof EtiquetasMep; titulo: string; rotulo: string }[] = [
  { chave: 'potencia', titulo: 'etq_potencia_titulo', rotulo: 'etq_potencia_rotulo' },
  { chave: 'letraComando', titulo: 'etq_comando_titulo', rotulo: 'etq_comando_rotulo' },
  { chave: 'altura', titulo: 'etq_altura_titulo', rotulo: 'etq_altura_rotulo' },
];

export function EtiquetasMepDialog(): ReactElement {
  const { t } = useT();
  const project = useProject();
  const atuais = etiquetasMepDe(project.settings);
  const [aberta, setAberta] = useState(true);
  const close = (): void => useUi.setState({ dialog: null });

  const alternar = (chave: keyof EtiquetasMep, ligada: boolean): void => {
    if (!CHAVES_ETIQUETAS_MEP.includes(chave) && !ADITIVAS.includes(chave)) return;
    try {
      editor.store.exec({ type: 'setSettings', patch: { etiquetasMep: { ...atuais, [chave]: ligada } } }, 'Etiquetas MEP');
    } catch {
      // Sem permissão de gravação na vista, a caixa volta ao valor do projeto no próximo render.
    }
  };

  return (
    <div
      className={`circ-janela etq-mep-janela${aberta ? '' : ' recolhida'}`}
      role="dialog"
      aria-label="Etiquetas MEP"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="circ-janela-titulo">
        <strong>Etiquetas MEP</strong>
        <button type="button" className="ibtn" aria-expanded={aberta} aria-label={aberta ? 'Recolher etiquetas MEP' : 'Expandir etiquetas MEP'} onClick={() => setAberta((v) => !v)}>
          {aberta ? '–' : '+'}
        </button>
        <button type="button" className="ibtn" aria-label="Fechar etiquetas MEP" onClick={close}>×</button>
      </div>
      {aberta && (
        <div className="circ-janela-corpo">
          <p className="etq-mep-dica">Etiquetas da planta. Cada categoria liga e desliga sozinha; tudo começa desligado.</p>
          {GRUPOS.map((g) => (
            <fieldset key={g.titulo} className="etq-mep-grupo">
              <legend className="etq-mep-titulo">{g.titulo}</legend>
              {g.itens.map((it) => (
                <div key={it.chave} className="etq-mep-item">
                  <Alternar id={`etq-${it.chave}`} checked={atuais[it.chave] === true} onChange={(ligada) => alternar(it.chave, ligada)}>
                    {it.rotulo}
                  </Alternar>
                </div>
              ))}
            </fieldset>
          ))}
          {GRUPOS_ELETRICOS.map((g) => (
            <fieldset key={g.chave} className="etq-mep-grupo">
              <legend className="etq-mep-titulo">{t(g.titulo as Parameters<typeof t>[0])}</legend>
              <div className="etq-mep-item">
                <Alternar id={`etq-${g.chave}`} checked={atuais[g.chave] === true} onChange={(ligada) => alternar(g.chave, ligada)}>
                  {t(g.rotulo as Parameters<typeof t>[0])}
                </Alternar>
              </div>
            </fieldset>
          ))}
          <fieldset className="etq-mep-grupo">
            <legend className="etq-mep-titulo">{t('etq_catalogo_titulo')}</legend>
            <div className="etq-mep-item">
              <Alternar id="etq-conexaoFaltante" checked={atuais.conexaoFaltante === true} onChange={(ligada) => alternar('conexaoFaltante', ligada)}>
                {t('etq_catalogo_rotulo')}
              </Alternar>
            </div>
          </fieldset>
          <ConjuntosSimbolosPainel />
        </div>
      )}
    </div>
  );
}
