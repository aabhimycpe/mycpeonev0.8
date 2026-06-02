#!/bin/bash
set -e

export API_PORT=${API_PORT:-3001}
export PORT=${PORT:-5000}
export BASE_PATH=${BASE_PATH:-/}
export NODE_ENV=${NODE_ENV:-development}

export CRAWLER_PORT=${CRAWLER_PORT:-8000}
# Headless Chromium for the crawler service (Crawl4AI/Playwright). Browsers are
# installed under the workspace cache; pin the path so uvicorn resolves them.
export PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-/home/runner/workspace/.cache/ms-playwright}
echo "Starting crawler service on port $CRAWLER_PORT..."
python3 -m uvicorn main:app --host 127.0.0.1 --port "$CRAWLER_PORT" --app-dir artifacts/crawler-service &
CRAWLER_PID=$!

if [ "$NODE_ENV" = "production" ]; then
  echo "Starting API server on port $API_PORT..."
  PORT=$API_PORT node --enable-source-maps ./artifacts/api-server/dist/index.mjs &
  API_PID=$!

  echo "Starting frontend preview on port $PORT..."
  cd artifacts/mycpe-one
  PORT=$PORT BASE_PATH=$BASE_PATH pnpm run serve &
  FRONTEND_PID=$!
  cd ../..
else
  echo "Starting frontend on port $PORT..."
  cd artifacts/mycpe-one
  PORT=$PORT BASE_PATH=$BASE_PATH pnpm run dev &
  FRONTEND_PID=$!
  cd ../..

  echo "Building API server..."
  cd artifacts/api-server
  pnpm run build
  echo "Starting API server on port $API_PORT..."
  cd ../..
  PORT=$API_PORT node --enable-source-maps ./artifacts/api-server/dist/index.mjs &
  API_PID=$!
fi

wait $API_PID $FRONTEND_PID $CRAWLER_PID
