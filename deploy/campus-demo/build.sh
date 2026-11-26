#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
VITE_AUTH_MODE=demo-online VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npm run build -- --outDir dist-demo-online
cp deploy/campus-demo/_headers dist-demo-online/_headers
rm -f dist-demo-online/_redirects
