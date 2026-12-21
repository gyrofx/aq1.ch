FROM oven/bun:1-alpine

WORKDIR /app

COPY server.ts ./
COPY src ./src
COPY public ./public

ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=3000

RUN mkdir -p /data && chown bun:bun /data
VOLUME /data
USER bun
EXPOSE 3000

CMD ["bun", "server.ts"]
