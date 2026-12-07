# The traffic proxy (worker.js under server.mjs) for a cloud server of your own. See README.md, "Docker".
FROM node:22-alpine
WORKDIR /app
COPY worker.js server.mjs ./
ENV NODE_ENV=production PORT=8787
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8787/healthz || exit 1
CMD ["node", "server.mjs"]
