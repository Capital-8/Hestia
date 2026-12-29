"""Gera os dados de conferência do IFC4: enumerações por atributo (usadas pelo exportador e pelo teste rápido) e, para os
`Pset_*` pedidos, as propriedades e tipos de dado do padrão. Rode com o Python do validador, quando o esquema mudar:
`~/.cache/hestia/bsi-venv-oficial/bin/python scripts/ifc-quality/gerar-esquema.py`."""
import ast
import csv
import json
import os
import re

import ifcopenshell
import ifcopenshell.ifcopenshell_wrapper as W

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CSV = os.path.join(os.environ.get("BSI_GHERKIN_DIR", os.path.expanduser("~/.cache/hestia/ifc-gherkin-rules")),
                   "features/resources/IFC4/pset_definitions.csv")


def enum_de(tipo):
    """A enumeração por trás do tipo do atributo, ou None."""
    while isinstance(tipo, (W.named_type, W.type_declaration)):
        tipo = tipo.declared_type()
    return tipo if isinstance(tipo, W.enumeration_type) else None


def gerar_enums():
    enums, entidades, predefinido = {}, {}, {}
    for d in W.schema_by_name("IFC4").declarations():
        if not isinstance(d, W.entity) or d.is_abstract():
            continue
        for i, (attr, derivado) in enumerate(zip(d.all_attributes(), d.derived())):
            e = None if derivado else enum_de(attr.type_of_attribute())
            if e is not None:
                enums[e.name()] = list(e.enumeration_items())
                entidades.setdefault(d.name().upper(), {})[str(i)] = e.name()
                if attr.name() == "PredefinedType":
                    predefinido[d.name().upper()] = i
    return {"enums": dict(sorted(enums.items())), "entidades": dict(sorted(entidades.items())),
            "predefinido": dict(sorted(predefinido.items()))}


def gerar_psets():
    """Todos os `Pset_*` do padrão: nome -> {propriedade: tipo de dado}."""
    saida = {}
    for linha in csv.DictReader(open(CSV, encoding="utf-8")):
        props = ast.literal_eval(linha["property_definitions"])
        saida[linha["Name"]] = {p["property_name"]: p["data_type"].get("instance") if isinstance(p.get("data_type"), dict) else None for p in props}
    return saida


def gravar(caminho, dados):
    with open(os.path.join(RAIZ, caminho), "w", encoding="utf-8") as f:
        # Uma linha por entrada: diferenças legíveis no histórico.
        corpo = []
        for chave, valor in dados.items():
            corpo.append(f"{json.dumps(chave)}:{json.dumps(valor, separators=(',', ':'))}")
        f.write("{\n" + ",\n".join(corpo) + "\n}\n")


if __name__ == "__main__":
    e = gerar_enums()
    gravar("packages/io/src/ifc/ifcEnumsIfc4.json", e)
    gravar("scripts/ifc-quality/psets-ifc4.json", gerar_psets())
    print(len(e["enums"]), "enumerações;", len(e["entidades"]), "entidades")
