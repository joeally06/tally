FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY backend backend
COPY server server
COPY web web
RUN mkdir /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 DATA_DIR=/data
EXPOSE 8787
CMD ["node", "server/server.mjs"]
