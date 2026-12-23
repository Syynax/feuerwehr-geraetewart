#!/usr/bin/with-contenv bashio
# shellcheck shell=bash
set -e

export PORT=8099
export PUBLIC_DIR=/opt/geraetewart/public
# /data überlebt Neustart und Update des Add-ons.
export DATA_FILE=/data/geraetewart.json
export OPTIONS_FILE=/data/options.json

# Fristen rechnen mit dem Ortsdatum.
if bashio::supervisor.ping > /dev/null 2>&1; then
    TZ="$(bashio::info.timezone)"
    export TZ
fi

bashio::log.info "Starte Gerätewart …"
cd /opt/geraetewart/server
exec node dist/index.js
