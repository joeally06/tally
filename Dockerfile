FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY backend backend
COPY server server
COPY web web
USER node
ENV HOST=0.0.0.0
EXPOSE 8787
CMD ["node", "server/server.mjs"]
