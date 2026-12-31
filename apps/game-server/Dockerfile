FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3100
CMD ["node", "dist/index.js"]

FROM build AS test
COPY tests ./tests
USER node
ENV NODE_ENV=development
CMD ["npm", "test"]

FROM runtime
