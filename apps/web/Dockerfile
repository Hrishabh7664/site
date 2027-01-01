FROM node:22-alpine AS web-build
WORKDIR /app/web
COPY apps/web/package*.json ./
RUN npm ci
COPY apps/web/tsconfig.json apps/web/vite.config.ts apps/web/index.html ./
COPY apps/web/src ./src
ARG VITE_PUBLIC_URL=
ENV VITE_PUBLIC_URL=$VITE_PUBLIC_URL
RUN npm run build

FROM node:22-alpine AS slither-build
WORKDIR /app/slither
COPY apps/games/slither/package*.json ./
RUN npm ci
COPY apps/games/slither/tsconfig.json apps/games/slither/vite.config.ts apps/games/slither/index.html ./
COPY apps/games/slither/src ./src
RUN npm run build

FROM nginx:alpine AS static
COPY --from=web-build /app/web/dist /usr/share/nginx/html
COPY --from=slither-build /app/slither/dist /usr/share/nginx/html/games/slither
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf

FROM static AS production
COPY infra/nginx/unprivileged.conf /etc/nginx/nginx.conf
RUN apk upgrade --no-cache && sed -i 's/listen 80;/listen 8080;/' /etc/nginx/conf.d/default.conf
USER nginx
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]

FROM static
