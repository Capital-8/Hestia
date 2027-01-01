#!/bin/bash
# arvore.sh <destino> <ramo|--detach commit> : worktree com node_modules próprio (os @hestia/* apontam para a própria árvore)
set -e; R=/tmp/oficina/hestia; D=$1; shift
git -C $R worktree add -q "$D" "$@" 
mkdir -p $D/node_modules; for f in $R/node_modules/* $R/node_modules/.bin; do b=$(basename $f); [ $b = @hestia ] || ln -s $f $D/node_modules/$b; done
mkdir $D/node_modules/@hestia; for f in $R/node_modules/@hestia/*; do t=$(readlink $f); ln -s $D/${t#../../} $D/node_modules/@hestia/$(basename $f); done
for m in $R/packages/*/node_modules $R/apps/*/node_modules; do [ -d $m ] && ln -s $m $D/${m#$R/} || true; done
