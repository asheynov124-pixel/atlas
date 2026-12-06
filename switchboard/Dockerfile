# Runs Switchboard on any host that can run a container.
#
#   docker build -t switchboard .
#   docker run -d --name switchboard -p 4747:4747 -v switchboard-data:/data \
#     -e SWITCHBOARD_PASSWORD='a long password of your own' switchboard
#
# Chats, saved keys and logs live in the /data volume. Note that the Terminal
# tab and any approved commands run inside this container, not on the machine
# hosting it.
FROM node:22-slim

# Tools worth having in the built-in terminal.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git less procps \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY public ./public

RUN mkdir -p /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 PORT=4747 SWITCHBOARD_DATA=/data NODE_ENV=production
VOLUME /data
EXPOSE 4747

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4747)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
