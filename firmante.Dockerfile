# FIRMANTE (X3b): servicio aparte con la llave de la billetera del bot. Imagen mínima: solo el firmante y @solana/kit.
# Construir: docker build -f firmante.Dockerfile -t minijavi-firmante .   Guía: docs/firmante.md
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc -p .
WORKDIR /out
RUN npm init -y >/dev/null && npm install --omit=dev --no-audit --no-fund @solana/kit@8.7.0 @solana-program/system@0.16.0 && cp -r /app/dist/firmante ./firmante

FROM node:22-alpine
ENV NODE_ENV=production PORT=4100 FIRMANTE_DATOS=/data
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/firmante ./firmante
RUN mkdir -p /data && chown node:node /data && chmod 700 /data
USER node
VOLUME /data
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:4100/salud || exit 1
CMD ["node", "firmante/main.js"]
