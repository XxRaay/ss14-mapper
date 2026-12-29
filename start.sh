#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "Starting SS14 Mapper..."
echo "Open http://localhost:5174 in your browser."
npm run dev
