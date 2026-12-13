import { arranjoLinear, type Eixo, type Peca } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { Lista, LinhaCampo } from '../kit/index.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { FamiliaPecaContorno } from './FamiliaPecaContorno.tsx';
import { FamiliaPecaCurvatura } from './FamiliaPecaCurvatura.tsx';
import { FamiliaPecaVazio } from './FamiliaPecaVazio.tsx';
import { PopoverPeca } from './FamiliaPecaPopover.tsx';

/**
 * Grupo "Ações" da peça: arranjo linear (n cópias com passo) sobre um eixo, via `arranjoLinear` do modelo. Como esta é a
 * única peça do painel de propriedades coberta pela ficha, também monta aqui os grupos novos "Sólido" (vazio) e
 * "Contorno poligonal" — `FamiliaPaineis.tsx` não estava na lista de arquivos permitidos.
 */

export function FamiliaPecaArranjo({ peca }: { peca: Peca }): ReactElement {
  const [ancora, setAncora] = useState<DOMRect | null>(null);
  return (
    <>
      <div className="fam-grp"><div className="fam-gh">Sólido</div><FamiliaPecaVazio peca={peca} /></div>
      <FamiliaPecaCurvatura peca={peca} />
      <div className="fam-grp"><div className="fam-gh">Contorno poligonal</div><FamiliaPecaContorno peca={peca} /></div>
      <div className="fam-row acao">
        <span className="fam-acao-rotulo">Repetição</span>
        <button type="button" className="fam-bt" onClick={(e) => setAncora(e.currentTarget.getBoundingClientRect())}>Arranjo linear…</button>
      </div>
      {ancora !== null && (
        <PopoverPeca ancora={ancora} titulo="Arranjo linear" onFechar={() => setAncora(null)}>
          <FormularioArranjo peca={peca} onFechar={() => setAncora(null)} />
        </PopoverPeca>
      )}
    </>
  );
}

function FormularioArranjo({ peca, onFechar }: { peca: Peca; onFechar: () => void }): ReactElement {
  const [eixo, setEixo] = useState<Eixo>(peca.eixo);
  const [n, setN] = useState('2');
  const [passo, setPasso] = useState('100');
  const [erro, setErro] = useState<string | null>(null);

  const aplicar = (): void => {
    const motivo = executarPeca('Arranjo linear', (f) => arranjoLinear(f, peca.id, eixo, n.trim(), passo.trim()));
    if (motivo !== null) {
      setErro(motivo);
      return;
    }
    onFechar();
  };

  return (
    <>
      <LinhaCampo rotulo="Eixo">
        {(id) => (
          <Lista id={id} value={eixo} opcoes={[{ valor: 'x', rotulo: 'X' }, { valor: 'y', rotulo: 'Y' }, { valor: 'z', rotulo: 'Z' }]} onChange={(v) => setEixo(v as Eixo)} />
        )}
      </LinhaCampo>
      <div className="fam-row"><label htmlFor="ar-n">N (fórmula)</label>
        <input id="ar-n" className="fam-f mono" value={n} onChange={(e) => setN(e.target.value)} />
      </div>
      <div className="fam-row"><label htmlFor="ar-passo">Passo</label>
        <input id="ar-passo" className="fam-f mono" value={passo} onChange={(e) => setPasso(e.target.value)} />
      </div>
      <div className="fam-hint">A origem no eixo vira (origem atual) + (i − 1) × (passo); a peça precisa ainda não repetir.</div>
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
      <div className="fam-pop-acoes">
        <button type="button" className="fam-bt" onClick={onFechar}>Cancelar</button>
        <button type="button" className="fam-bt pri" onClick={aplicar}>Aplicar</button>
      </div>
    </>
  );
}
