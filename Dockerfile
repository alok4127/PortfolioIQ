FROM node:24-alpine AS ui
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci --ignore-scripts
COPY frontend/ ./
RUN npm run build
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY backend ./backend
COPY datasets ./datasets
COPY --from=ui /build/frontend/dist ./frontend/dist
RUN mvn -B -f backend/pom.xml verify
FROM eclipse-temurin:21-jre-alpine
RUN addgroup -S portfolio && adduser -S -G portfolio portfolio
WORKDIR /app
COPY --from=build /build/backend/target/portfolioiq-1.0.0-exec.jar app.jar
ENV PORT=8090 BIND_ADDRESS=0.0.0.0
USER portfolio
EXPOSE 8090
ENTRYPOINT ["java","-jar","app.jar"]
