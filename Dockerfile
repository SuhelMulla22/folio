FROM node:22-bookworm-slim AS dependencies
WORKDIR /srv/folio
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit

FROM dependencies AS build
COPY . .
RUN npm run build

FROM dependencies AS runtime
ENV NODE_ENV=production
COPY --from=build /srv/folio/.next ./.next
COPY --from=build /srv/folio/public ./public
COPY --from=build /srv/folio/scripts ./scripts
COPY --from=build /srv/folio/migrations ./migrations
COPY --from=build /srv/folio/src ./src
COPY --from=build /srv/folio/data ./data
COPY --from=build /srv/folio/tsconfig.json /srv/folio/next.config.ts ./
USER node
EXPOSE 3000
CMD ["node","node_modules/next/dist/bin/next","start","--hostname","0.0.0.0"]
