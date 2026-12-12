FROM node:20-alpine

WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json /app/frontend/
RUN npm ci

COPY frontend /app/frontend/
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]