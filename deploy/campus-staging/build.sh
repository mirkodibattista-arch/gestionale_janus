#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
VITE_AUTH_MODE=campus-staging VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npm run build
cp deploy/campus-staging/{_headers,_routes.json} dist/
