#!/bin/bash
set -e

export API_PORT=${API_PORT:-3000}
export PORT=${PORT:-5000}
export BASE_PATH=${BASE_PATH:-/}
export NODE_ENV=${NODE_ENV:-production}

export CRAWLER_PORT=${CRAWLER_PORT:-8000}
echo "Starting crawler service on port $CRAWLER_PORT..."
python3 -m uvicorn main:app --host 127.0.0.1 --port "$CRAWLER_PORT" --app-dir artifacts/crawler-service &
CRAWLER_PID=$!

echo "Starting API server on port $API_PORT..."
PORT=$API_PORT node --enable-source-maps ./artifacts/api-server/dist/index.mjs &
API_PID=$!

echo "Starting frontend on port $PORT..."
cd artifacts/mycpe-one
PORT=$PORT BASE_PATH=$BASE_PATH pnpm run serve &
FRONTEND_PID=$!

wait $API_PID $FRONTEND_PID $CRAWLER_PID
