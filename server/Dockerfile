FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache openssl

COPY package*.json ./
RUN npm ci --omit=dev

COPY prisma ./prisma
RUN npx prisma generate

COPY index.js ./
COPY auth ./auth
COPY config ./config
COPY jobs ./jobs
COPY modules ./modules
COPY services ./services
COPY storage/*.js ./storage/
RUN mkdir -p /app/storage/uploads

EXPOSE 3000

CMD ["node", "index.js"]
