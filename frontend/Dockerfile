# Bookworm, not Alpine: Vite's Rolldown bindings are optional native packages,
# and npm ci on musl does not install them reliably.
FROM node:22.23.5-bookworm AS build

WORKDIR /app
COPY package.json package-lock.json ./
# npm ci rejects this lockfile over a nested ajv optional-dependency mismatch.
# npm install still installs from the lockfile.
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.30.8-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
