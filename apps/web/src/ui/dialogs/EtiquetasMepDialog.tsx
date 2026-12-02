import { useState, type ReactElement } from 'react';
import { CHAVES_ETIQUETAS_MEP, etiquetasMepDe, type EtiquetasMep } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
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

export function EtiquetasMepDialog(): ReactElement {
  const project = useProject();
  const atuais = etiquetasMepDe(project.settings);
  const [aberta, setAberta] = useState(true);
  const close = (): void => useUi.setState({ dialog: null });

  const alternar = (chave: keyof EtiquetasMep, ligada: boolean): void => {
    if (!CHAVES_ETIQUETAS_MEP.includes(chave)) return;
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
      style={{ position: 'fixed', top: 150, right: 16, width: 'min(300px, calc(100vw - 32px))', zIndex: 60 }}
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
          <p style={{ margin: '4px 0 8px', fontSize: 12 }}>Etiquetas da planta. Cada categoria liga e desliga sozinha; tudo começa desligado.</p>
          {GRUPOS.map((g) => (
            <fieldset key={g.titulo} style={{ border: 0, padding: 0, margin: '0 0 8px' }}>
              <legend style={{ fontWeight: 600, fontSize: 12 }}>{g.titulo}</legend>
              {g.itens.map((it) => (
                <label key={it.chave} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, margin: '2px 0' }}>
                  <input
                    type="checkbox"
                    id={`etq-${it.chave}`}
                    checked={atuais[it.chave]}
                    onChange={(e) => alternar(it.chave, e.currentTarget.checked)}
                  />
                  {it.rotulo}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      )}
    </div>
  );
}
