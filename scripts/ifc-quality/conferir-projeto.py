"""
Confere que cada elemento do projeto está no IFC e tem corpo visível (chamado por `conferir-projeto.mts`).
Uso: python conferir-projeto.py arquivo.ifc manifesto.json
"""
import json
import sys
from collections import Counter, defaultdict

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element
import ifcopenshell.util.shape

# Diferença aceita no volume das paredes: cantos divididos entre paredes e folga dos vãos.
VOLUME_MIN, VOLUME_MAX = 0.75, 1.15


def medir(produto, ajustes):
    """(volume, maior dimensão, transparência máxima) do corpo do produto; None sem corpo."""
    if not getattr(produto, "Representation", None):
        return None
    forma = ifcopenshell.geom.create_shape(ajustes, produto)
    vertices = ifcopenshell.util.shape.get_vertices(forma.geometry)
    if len(vertices) == 0:
        return (0.0, 0.0, 0.0)
    lados = vertices.max(axis=0) - vertices.min(axis=0)
    # Só linhas (divisa do lote): visível, sem volume.
    if len(forma.geometry.faces) == 0:
        return (0.0, float(max(lados)), 0.0)
    transp = [m.transparency for m in forma.geometry.materials if m.transparency == m.transparency]
    return (float(ifcopenshell.util.shape.get_volume(forma.geometry)), float(max(lados)), min(transp) if transp else 0.0)


def so_linhas(produto):
    """Produto que é só contorno em planta (divisa do lote): medido como curva."""
    return produto.is_a("IfcGeographicElement") and produto.ObjectType == "Lote"


def main():
    modelo = ifcopenshell.open(sys.argv[1])
    manifesto = json.load(open(sys.argv[2], encoding="utf8"))
    ajustes = ifcopenshell.geom.settings()
    linhas = ifcopenshell.geom.settings()
    linhas.set("dimensionality", ifcopenshell.ifcopenshell_wrapper.CURVES_SURFACES_AND_SOLIDS)
    falhas, total, presentes = [], Counter(), Counter()
    medidas = {}
    na_malha = 0

    for produto in modelo.by_type("IfcProduct"):
        if produto.is_a("IfcOpeningElement"):
            continue
        try:
            medidas[produto.GlobalId] = medir(produto, linhas if so_linhas(produto) else ajustes)
        except Exception as erro:
            medidas[produto.GlobalId] = None
            falhas.append(f"{produto.is_a()} {produto.Name}: geometria não abre ({erro})")

    terreno = any(medidas.get(t.GlobalId) for t in modelo.by_type("IfcGeographicElement") if not so_linhas(t))
    for item in manifesto["elementos"]:
        # Região do terreno não tem produto próprio: o relevo dela já está na malha do terreno.
        if item["tipo"] == "terrainRegion" and terreno:
            na_malha += 1
            continue
        total[item["tipo"]] += 1
        produto = None
        for guid in item["guids"]:
            try:
                produto = modelo.by_guid(guid)
                if produto.is_a("IfcProduct"):
                    break
                produto = None
            except RuntimeError:
                continue
        if produto is None:
            falhas.append(f"{item['tipo']} {item['id']}: não está no IFC")
            continue
        corpos = [m for q in [produto, *ifcopenshell.util.element.get_decomposition(produto)] if (m := medidas.get(q.GlobalId))]
        if not corpos or max(m[1] for m in corpos) < 0.005:
            falhas.append(f"{item['tipo']} {item['id']} ({produto.is_a()}): sem corpo visível")
            continue
        if min(m[2] for m in corpos) > 0.97:
            falhas.append(f"{item['tipo']} {item['id']} ({produto.is_a()}): transparente demais para ver")
            continue
        if item["volume"]:
            # Só o corpo da própria parede: a decomposição traz as esquadrias dela.
            razao = (medidas.get(produto.GlobalId) or (0.0,))[0] / item["volume"]
            if not VOLUME_MIN <= razao <= VOLUME_MAX:
                falhas.append(f"{item['tipo']} {item['id']}: volume é {razao:.0%} do esperado pelo modelo")
                continue
        presentes[item["tipo"]] += 1

    for tipo in sorted(total):
        print(f"{tipo:<16}{presentes[tipo]:>5} de {total[tipo]}")
    print(f"peças medidas no IFC: {sum(1 for m in medidas.values() if m)}; avisos do exportador: {len(manifesto['avisos'])}")
    if na_malha:
        print(f"{na_malha} região(ões) de terreno sem produto próprio: só o relevo vai na malha, sem material separado")
    for f in falhas:
        print("FALHA", f)
    print("OK" if not falhas else f"{len(falhas)} falha(s)")
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
