#!/usr/bin/env bash
# Prepara o validador local do IFC: as regras normativas (ifc-gherkin-rules), o mesmo conjunto que o serviço oficial de
# validação usa nas camadas "Normative IFC Rules" e "Industry Practices", e um venv com as versões que reproduzem o
# resultado oficial. Não precisa de login nem de rede depois do setup.
# Uso: scripts/ifc-quality/bsi-setup.sh [pasta das regras]   (venv: BSI_VENV, padrão ~/.cache/hestia/bsi-venv-oficial)
set -euo pipefail
DIR="${1:-${BSI_GHERKIN_DIR:-$HOME/.cache/hestia/ifc-gherkin-rules}}"
VENV="${BSI_VENV:-$HOME/.cache/hestia/bsi-venv-oficial}"
REGRAS=669bc4accf8aea5c286e60cdf72a2028cf179a6d
mkdir -p "$(dirname "$DIR")" "$(dirname "$VENV")"
if [ ! -d "$DIR/.git" ]; then
  git init -q "$DIR"
  git -C "$DIR" remote add origin https://github.com/buildingSMART/ifc-gherkin-rules
fi
if [ "$(git -C "$DIR" rev-parse -q --verify HEAD || true)" != "$REGRAS" ]; then
  GIT_LFS_SKIP_SMUDGE=1 git -C "$DIR" fetch -q --depth 1 origin "$REGRAS"
  GIT_LFS_SKIP_SMUDGE=1 git -C "$DIR" checkout -q "$REGRAS"
fi
# O submódulo do modelo de dados fica vazio no clone raso: clonamos à parte.
if [ ! -f "$DIR/ifc_validation_models/models.py" ]; then
  rm -rf "$DIR/ifc_validation_models"
  GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 https://github.com/buildingSMART/ifc-validation-data-model "$DIR/ifc_validation_models"
fi
[ -x "$VENV/bin/python" ] || python3 -m venv "$VENV"
"$VENV/bin/python" -m pip install -q ifcopenshell==0.8.5 behave==1.2.6 pytest==9.2.0 lark-parser==0.12.0 \
  mpmath==1.4.1 numpy==2.5.5 pandas==3.1.2 tabulate==0.10.0 pyparsing==3.3.4 pydantic==2.14.4 rtree==1.4.1 \
  pyspellchecker==0.9.1 shapely==2.2.0 pydot==4.0.1 networkx==3.7 python-dotenv==1.2.4 pyproj==3.8.0 django==6.1.4 \
  sqlalchemy==2.1.10 sqlalchemy_utils==0.43.0
echo "ok: $DIR (use BSI_GHERKIN_DIR=$DIR) e $VENV"
