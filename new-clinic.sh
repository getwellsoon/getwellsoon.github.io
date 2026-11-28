#!/usr/bin/env bash
# Usage: ./new-clinic.sh <clinic-id> "<Clinic Name>"
# <clinic-id> must match the Clinic ID column on the Clinics tab of the Sheet.
set -euo pipefail
id="$1"; name="${2:-$1}"
[[ "$id" =~ ^[a-z0-9-]+$ ]] || { echo "clinic-id: lowercase letters, digits, dashes only" >&2; exit 1; }
cd "$(dirname "$0")"
[ -e "$id" ] && { echo "$id already exists" >&2; exit 1; }
mkdir "$id"
sed -e "s#window.GWS_CLINIC = '[^']*'#window.GWS_CLINIC = '$id'#" \
    -e "s#<title>[^<]*</title>#<title>$name · GetWellSoon</title>#" find/index.html > "$id/index.html"
echo "Created $id/ → https://getwellsoon.github.io/$id/  (staff: /$id/?admin=1)"
