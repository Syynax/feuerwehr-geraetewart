# --- Bauen: Oberfläche (Vite) und Server (tsc) ---
FROM node:22-alpine AS bau
WORKDIR /bau

# Erst nur die Manifeste, damit npm bei reinen Codeänderungen im Cache bleibt.
COPY app/package.json app/package-lock.json ./app/
COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix app ci --no-audit --no-fund \
    && npm --prefix server ci --no-audit --no-fund

# Die Oberfläche benutzt die Typen des Servers – beides muss da sein.
COPY server ./server
COPY app ./app
RUN npm --prefix app run build \
    && npm --prefix server run build \
    && npm --prefix server prune --omit=dev

# --- Laufen: Basis-Image von Home Assistant ---
FROM ghcr.io/home-assistant/base:3.23
RUN apk add --no-cache nodejs tzdata
WORKDIR /opt/geraetewart
COPY --from=bau /bau/server/package.json ./server/
COPY --from=bau /bau/server/node_modules ./server/node_modules
COPY --from=bau /bau/server/dist ./server/dist
COPY --from=bau /bau/app/dist ./public
COPY run.sh /run.sh
RUN chmod a+x /run.sh
CMD [ "/run.sh" ]
