# Builds the web app and admin panel, then serves them with Caddy (automatic HTTPS),
# which also forwards the API paths to the server container.
FROM node:22-slim AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Same origin as the API: Caddy forwards /v1, /admin/v1, /webhooks and /ws.
ARG VITE_API_URL
ARG VITE_BRAND_NAME=Onvo
ARG VITE_LEGAL_NOTICE=
ARG VITE_TERMS_URL=
ARG VITE_PRIVACY_URL=
ENV VITE_API_URL=$VITE_API_URL VITE_BRAND_NAME=$VITE_BRAND_NAME VITE_LEGAL_NOTICE=$VITE_LEGAL_NOTICE VITE_TERMS_URL=$VITE_TERMS_URL VITE_PRIVACY_URL=$VITE_PRIVACY_URL
RUN npm run build

FROM caddy:2-alpine
COPY --from=build /web/dist /srv
COPY --from=build /web/Caddyfile /etc/caddy/Caddyfile
