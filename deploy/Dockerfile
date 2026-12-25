# Built from a finished release folder, see "Run it on a server" in README.md. Nothing is
# compiled or downloaded here, so that the image holds exactly the files of the signed list.
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
ENV NODE_ENV=production \
  BESALOCK_HOST=0.0.0.0 \
  BESALOCK_TRUST_PROXY=1 \
  BESALOCK_DATABASE=/data/besalock.db \
  BESALOCK_BACKUPS=/backups
WORKDIR /app
COPY server.mjs ./
COPY node_modules ./node_modules
COPY web ./web
RUN mkdir /data /backups && chown node:node /data /backups
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/v1/meta').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.mjs"]
