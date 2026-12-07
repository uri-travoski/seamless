# Build web + run the server (which also serves web/dist).
FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm install --workspaces --include-workspace-root
COPY . .
RUN npm run build --workspace web

FROM node:20-slim
LABEL org.opencontainers.image.source="https://github.com/uri-travoski/seamless"
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr-eng tesseract-ocr poppler-utils fontconfig fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app ./
EXPOSE 4900
CMD ["npm", "start", "--workspace", "server"]
