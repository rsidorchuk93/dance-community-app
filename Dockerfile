# One container that serves the site and the API. The database lives in /data: attach a persistent disk there.
FROM node:22-alpine
WORKDIR /app
COPY . .
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/app.db TRUST_PROXY=1
EXPOSE 8080
CMD ["node", "server/server.js"]
