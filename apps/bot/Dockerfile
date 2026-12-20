FROM oven/bun:1.5.0

WORKDIR /usr/src/app

RUN apt-get -y update && \
    apt-get -y install curl libatomic1 \
    ca-certificates && \
    rm -rf /var/lib/apt/lists/*

ARG NODE_VERSION=26.13.1
RUN curl -L https://raw.githubusercontent.com/tj/n/master/bin/n -o n && \
    bash n $NODE_VERSION && \
    rm n && \
    npm install -g n pnpm@12.26.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.mjs turbo.json ./

COPY packages ./packages
COPY tools ./tools
COPY scripts ./scripts
COPY apps/bot ./apps/bot

RUN pnpm install --frozen-lockfile

WORKDIR /usr/src/app/apps/bot

ARG COMMIT_SHA
ENV COMMIT_SHA=$COMMIT_SHA

ENTRYPOINT [ "pnpm",  "start" ]
