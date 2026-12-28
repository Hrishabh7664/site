FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
COPY tests/roomConcurrency.test.mjs ./tests/roomConcurrency.test.mjs
COPY tests/gameResults.integration.test.mjs ./tests/gameResults.integration.test.mjs
COPY tests/gameAllocation.integration.test.mjs ./tests/gameAllocation.integration.test.mjs
COPY tests/profileSgpa.integration.test.mjs ./tests/profileSgpa.integration.test.mjs
COPY tests/academicCommunities.integration.test.mjs ./tests/academicCommunities.integration.test.mjs
COPY tests/academicCommunityAccess.integration.test.mjs ./tests/academicCommunityAccess.integration.test.mjs
COPY tests/presence.test.mjs ./tests/presence.test.mjs
COPY tests/presenceSockets.integration.test.mjs ./tests/presenceSockets.integration.test.mjs
COPY tests/adminAuth.integration.test.mjs ./tests/adminAuth.integration.test.mjs
COPY tests/campusHead.integration.test.mjs ./tests/campusHead.integration.test.mjs
EXPOSE 3000
CMD ["npm", "start"]
