import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

function projeto(values: Component['values'] = {}): Project {
  const p = createEmptyProject('Placas');
  const f = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
  p.componentFamilies = { [f.id]: f };
  p.elements.p1 = {
    id: 'p1', kind: 'component', familyId: f.id, typeId: 'p300', levelId: 'lv_0', order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'P1', values,
  };
  return p;
}

describe('IFC mantém os dados da placa de sinalização', () => {
  it('grava conteúdo, textos, tecnologia, tamanho e altura no property set Hestia_Placa', () => {
    const text = exportIfc(projeto({
      conteudo: 'saida_direita', texto: 'EXT', texto2: 'EXTINTOR', tecnologia: 'iluminada',
      face: 'dupla', montagem: 'sobre_porta', L: 400, A: 200, hInst: 1800,
      fluxo: 45, potencia: 6, alturaAnot: 1.9,
    }), EMPTY, { timestamp: TS });
    expect(text).toContain("'Hestia_Placa'");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Conteudo',$,IFCLABEL('saida_direita'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Texto',$,IFCLABEL('EXT'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Texto2',$,IFCLABEL('EXTINTOR'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Tecnologia',$,IFCLABEL('iluminada'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Face',$,IFCLABEL('dupla'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Montagem',$,IFCLABEL('sobre_porta'),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Largura',$,IFCINTEGER(400),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Altura',$,IFCINTEGER(200),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('AlturaBase',$,IFCINTEGER(1800),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('AlturaAnotacao',$,IFCREAL(1.900000),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Fluxo',$,IFCINTEGER(45),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Potencia',$,IFCINTEGER(6),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Seta',$,IFCLABEL('direita'),$)");
  });

  it('o valor editado (texto/tamanho) acompanha o IFC exportado', () => {
    const a = exportIfc(projeto({ texto: 'SAIDA', L: 300, A: 150 }), EMPTY, { timestamp: TS });
    const b = exportIfc(projeto({ texto: 'SAIDA', L: 500, A: 320 }), EMPTY, { timestamp: TS });
    expect(a).toContain("IFCPROPERTYSINGLEVALUE('Largura',$,IFCINTEGER(300),$)");
    expect(b).toContain("IFCPROPERTYSINGLEVALUE('Largura',$,IFCINTEGER(500),$)");
    expect(b).toContain("IFCPROPERTYSINGLEVALUE('Altura',$,IFCINTEGER(320),$)");
  });
});
