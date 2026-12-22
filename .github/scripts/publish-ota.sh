#!/usr/bin/env bash
# usage: publish-ota.sh ios|android [target name in .github/ota-targets, default: the platform]
# Publish one platform's production OTA only when this tree, with expo.version set to the
# live store build, fingerprints to that build's runtime. app.json is restored on exit.
# The version edit stays in the CI workspace and must never be committed.
set -euo pipefail

PLATFORM="${1:?usage: publish-ota.sh ios|android [target]}"
TARGET_NAME="${2:-$PLATFORM}"
case "$PLATFORM" in
  ios) PLATFORM_LABEL="iOS" ;;
  android) PLATFORM_LABEL="Android" ;;
  *)
    echo "::error::Platform must be ios or android (got ${PLATFORM})"
    exit 1
    ;;
esac

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO_ROOT"

TARGET_FILE=".github/ota-targets/${TARGET_NAME}.json"
if [ ! -f "$TARGET_FILE" ]; then
  echo "::error::Missing ${TARGET_FILE}. Record the live store appVersion and runtimeVersion before publishing."
  exit 1
fi

if [ ! -d node_modules ] || [ -L node_modules ]; then
  echo "::error::node_modules must be a real npm ci install, not missing or a symlink. A symlinked install fingerprints differently from store builds."
  exit 1
fi

read_json_string() {
  node -e '
    const fs = require("fs");
    const file = process.argv[1];
    const key = process.argv[2];
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      console.error("Invalid JSON in " + file);
      process.exit(1);
    }
    const value = data[key];
    if (typeof value !== "string" || value.length === 0) {
      console.error(file + " is missing string field " + key);
      process.exit(1);
    }
    process.stdout.write(value);
  ' "$1" "$2"
}

APP_VERSION="$(read_json_string "$TARGET_FILE" appVersion)"
TARGET_RUNTIME="$(read_json_string "$TARGET_FILE" runtimeVersion)"

if ! [[ "$APP_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-][0-9A-Za-z]+)*$ ]]; then
  echo "::error::${TARGET_FILE} appVersion is not a version string: ${APP_VERSION}"
  exit 1
fi
if ! [[ "$TARGET_RUNTIME" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::${TARGET_FILE} runtimeVersion is not a fingerprint hash: ${TARGET_RUNTIME}"
  exit 1
fi

backup="$(mktemp)"
cp -p app.json "$backup"
restore_app_json() {
  if [ -f "$backup" ]; then
    cp -p "$backup" app.json
    rm -f "$backup"
  fi
}
trap restore_app_json EXIT

APP_VERSION_NEXT="$APP_VERSION" node <<'NODE'
const fs = require("fs");
const version = process.env.APP_VERSION_NEXT;
const file = "app.json";
const raw = fs.readFileSync(file, "utf8");
const config = JSON.parse(raw);
if (typeof config?.expo?.version !== "string") {
  console.error("app.json is missing expo.version");
  process.exit(1);
}
let seen = 0;
const next = raw.replace(/("version"\s*:\s*")([^"]*)(")/, (match, open, _value, close) => {
  seen += 1;
  if (seen > 1) return match;
  return open + version + close;
});
if (seen < 1) {
  console.error("Could not update expo.version in app.json");
  process.exit(1);
}
fs.writeFileSync(file, next);
const updated = JSON.parse(fs.readFileSync(file, "utf8")).expo.version;
if (updated !== version) {
  console.error("expo.version is " + updated + ", expected " + version);
  process.exit(1);
}
NODE

echo "Computing ${PLATFORM_LABEL} fingerprint at app version ${APP_VERSION}"
HASH="$(
  npx expo-updates fingerprint:generate --platform "$PLATFORM" | node -e '
    let raw = "";
    process.stdin.on("data", (chunk) => {
      raw += chunk;
    });
    process.stdin.on("end", () => {
      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      if (start < 0 || end < start) {
        console.error(raw.slice(0, 500));
        console.error("fingerprint:generate did not print JSON");
        process.exit(1);
      }
      let parsed;
      try {
        parsed = JSON.parse(raw.slice(start, end + 1));
      } catch (error) {
        console.error("fingerprint:generate JSON parse failed");
        process.exit(1);
      }
      if (typeof parsed.hash !== "string" || !/^[0-9a-f]{40}$/.test(parsed.hash)) {
        console.error("fingerprint JSON has no sha1 hash");
        process.exit(1);
      }
      process.stdout.write(parsed.hash);
    });
  '
)"

echo "${PLATFORM_LABEL} fingerprint ${HASH}"
echo "${PLATFORM_LABEL} target runtime ${TARGET_RUNTIME}"

if [ "$HASH" != "$TARGET_RUNTIME" ]; then
  echo "::warning::${PLATFORM_LABEL} fingerprint ${HASH} does not match the live store runtime ${TARGET_RUNTIME} (app version ${APP_VERSION}). A native change landed since that store build. A new store build is needed before production OTAs can reach installed ${PLATFORM_LABEL} apps. Skipping ${PLATFORM_LABEL}."
  # OTA_CHECK_ONLY=1 is for local verification and fails on a mismatch. CI leaves it unset
  # so a skip exits 0 and the other platform still publishes.
  if [ "${OTA_CHECK_ONLY:-}" = "1" ]; then
    exit 1
  fi
  exit 0
fi

if [ "${OTA_CHECK_ONLY:-}" = "1" ]; then
  echo "${PLATFORM_LABEL} fingerprint matches the live store runtime ${TARGET_RUNTIME}"
  exit 0
fi

if [ -z "${CHANNEL:-}" ]; then
  echo "::error::CHANNEL is required"
  exit 1
fi

if [ -n "${DISPATCH_MESSAGE:-}" ]; then
  SUBJECT="${DISPATCH_MESSAGE%%$'\n'*}"
else
  SUBJECT="$(git log -1 --format=%s)"
fi
if [ -z "$SUBJECT" ]; then
  echo "::error::Update message is empty"
  exit 1
fi
SHA="${GIT_SHA:-$(git rev-parse HEAD)}"
MESSAGE="${SUBJECT} (${SHA})"

echo "Publishing ${PLATFORM_LABEL} update on channel ${CHANNEL}"
eas update --channel "$CHANNEL" --platform "$PLATFORM" --environment production --non-interactive --message "$MESSAGE"
