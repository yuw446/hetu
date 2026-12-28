# syntax=docker/dockerfile:1
# A whole Hetu in one image, for someone's own server (README.md here). Build it with compose.yaml.
FROM node:24-alpine AS node

FROM nginx:stable-alpine
# Node itself and the two libraries it needs, without npm.
COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/lib/libstdc++.so.6 /usr/lib/libgcc_s.so.1 /usr/lib/
RUN adduser -D -u 1000 node
WORKDIR /app
COPY package.json graph/
COPY src/ graph/src/
COPY auth/package.json auth/
COPY auth/src/ auth/src/
COPY auth/desk/ auth/desk/
COPY auth/client-files/ auth/client-files/
COPY pieces/package.json pieces/
COPY pieces/src/ pieces/src/
COPY pieces/kit/ pieces/node_modules/hetu-kit/
COPY deploy/nginx-hetu.conf deploy/nginx-hetu-proxy.snippet.conf nginx/
COPY THIRD-PARTY.md ./
COPY selfhost/package.json selfhost/start.js selfhost/apps.js selfhost/settings.js selfhost/texts.js selfhost/backup.js selfhost/door.js selfhost/link.js ./
RUN mkdir -p /data /run/apps && chown node:node /data /run/apps && chmod 700 /run/apps
USER node
ENV NODE_ENV=production
VOLUME /data
EXPOSE 8080
STOPSIGNAL SIGTERM
ENTRYPOINT []
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:8080/healthz && wget -qO- http://127.0.0.1:8794/healthz && wget -qO- http://127.0.0.1:8797/healthz || exit 1
CMD ["node", "start.js"]
