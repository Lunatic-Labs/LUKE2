#!/usr/bin/env bash
# Set up L.U.K.E. 2 as a boot-to-kiosk appliance on Ubuntu.
#
#   sudo ./deploy/ubuntu/setup.sh           # full setup (first time)
#   sudo ./deploy/ubuntu/setup.sh refresh   # rebuild + redeploy app only
#
# The app is expected to live at APP_DIR below (hardcoded, based at the
# device user's home) — the script never depends on the directory it is
# called from, and the boot services don't depend on any cwd.
#
# What it does:
#   1. Ensures Node.js 22, cage (+ wlr-randr), and Google Chrome are present
#   2. Builds and assembles a separate release in APP_DIR, keeping the 3
#      newest releases and deleting older ones
#   3. Installs/enables luke2-web.service (system unit, runs as DEVICE_USER)
#   4. Installs/enables luke2-kiosk.service: boots cage on tty5 (the
#      Ctrl+Alt+F5 console) with ~/kiosk.sh as its client
#   5. Creates or verifies DEVICE_USER's kiosk.sh (screen rotation + Chrome
#      kiosk mode); overwrites it if its contents drift
#   6. Disables GDM and the getty TTY logins except tty2, which stays as the
#      admin console (Ctrl+Alt+F2) since there is no SSH
set -euo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Please run with sudo: sudo ./deploy/ubuntu/setup.sh" >&2
  exit 1
fi

if ! grep -qi ubuntu /etc/os-release; then
  echo "Warning: this does not look like Ubuntu; continuing anyway." >&2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" # for the unit files

# ---------------------------------------------------------------------------
# Device configuration (defaults hardcoded for the kiosk device; override
# with env vars for testing, e.g. in a container)
# ---------------------------------------------------------------------------
DEVICE_USER="${LUKE2_DEVICE_USER:-lukeuser}"
DEVICE_HOME="$(getent passwd "${DEVICE_USER}" | cut -d: -f6)"
APP_DIR="${LUKE2_APP_DIR:-${DEVICE_HOME}/luke2}"
DATA_DIR="${DEVICE_HOME}/luke2-data"       # camera photos, trivia scores, videos
KIOSK_SH="${DEVICE_HOME}/kiosk.sh"         # cage's client script

if [[ -z ${DEVICE_HOME} ]]; then
  echo "Error: user ${DEVICE_USER} does not exist. Create it first." >&2
  exit 1
fi
if [[ ! -d ${APP_DIR} ]]; then
  echo "Error: app directory ${APP_DIR} not found." >&2
  exit 1
fi

REFRESH=false
[[ ${1:-} == refresh ]] && REFRESH=true

log() { echo "==> $*"; }

# ---------------------------------------------------------------------------
# 1. Packages
# ---------------------------------------------------------------------------
need_node=true
if command -v node >/dev/null && [[ $(node -v) =~ ^v22\. ]]; then
  need_node=false
fi

if [[ ${need_node} == true ]]; then
  log "Installing Node.js 22 (NodeSource)"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi

# Also required by luke2-kiosk.service's readiness check.
if ! command -v curl >/dev/null; then
  log "Installing curl"
  apt-get update -qq
  apt-get install -y -qq curl
fi

# cage: the Wayland kiosk compositor. wlr-randr: kiosk.sh uses it to rotate
# the display.
if ! command -v cage >/dev/null || ! command -v wlr-randr >/dev/null; then
  log "Installing cage + wlr-randr"
  apt-get update -qq
  apt-get install -y -qq cage wlr-randr
fi

if ! command -v google-chrome >/dev/null; then
  log "Installing Google Chrome"
  apt-get update -qq
  apt-get install -y -qq wget gpg
  wget -qO- https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg
  echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" \
    > /etc/apt/sources.list.d/google-chrome.list
  apt-get update -qq
  apt-get install -y -qq google-chrome-stable
fi

# ---------------------------------------------------------------------------
# 2. Build + assemble a separate standalone release
# ---------------------------------------------------------------------------
RELEASES_DIR="${APP_DIR}/.releases"
KEEP_RELEASES=3
mkdir -p "${RELEASES_DIR}"

# One run at a time: the lock is held until this script exits. That is also
# what makes it safe to clear out the leftovers below.
exec 9>"${RELEASES_DIR}/.lock"
if ! flock -n 9; then
  echo "Error: another setup.sh run is already building in ${RELEASES_DIR}." >&2
  exit 1
fi

# A run that was killed outright (SIGKILL, power loss) can't run its cleanup
# trap, so its build dir (a full copy of the app with node_modules) and
# temporary link would stay forever. No other run holds the lock, so any
# that exist now are leftovers.
for leftover in "${RELEASES_DIR}"/.build.* "${RELEASES_DIR}"/.current.*; do
  [[ -e ${leftover} || -L ${leftover} ]] || continue
  log "Removing leftover ${leftover##*/} from an earlier run"
  rm -rf "${leftover}"
done

BUILD_DIR="$(mktemp -d "${RELEASES_DIR}/.build.XXXXXX")"
CURRENT_LINK=""
cleanup() {
  [[ -z ${BUILD_DIR} ]] || rm -rf "${BUILD_DIR}"
  [[ -z ${CURRENT_LINK} ]] || rm -f "${CURRENT_LINK}"
}
trap cleanup EXIT

log "Preparing a separate build in ${BUILD_DIR}"
# Videos are served from DATA_DIR (VIDEOS_DIR in luke2-web.service), so they
# are not copied into every release.
tar -C "${APP_DIR}" \
  --exclude='./.git' \
  --exclude='./node_modules' \
  --exclude='./.next' \
  --exclude='./.releases' \
  --exclude='./public/videos' \
  -cf - . | tar -C "${BUILD_DIR}" -xf -
npm --prefix "${BUILD_DIR}" ci
npm --prefix "${BUILD_DIR}" run build

# Make the standalone build self-contained: static assets + public files
# must be copied into .next/standalone (Next.js standalone layout).
STANDALONE_DIR="${BUILD_DIR}/.next/standalone"
log "Assembling standalone bundle in ${STANDALONE_DIR}"
cp -r "${BUILD_DIR}/public" "${STANDALONE_DIR}/public"
mkdir -p "${STANDALONE_DIR}/.next"
cp -r "${BUILD_DIR}/.next/static" "${STANDALONE_DIR}/.next/static"

# Publish the completed release by atomically replacing the service's link.
RELEASE_DIR="${RELEASES_DIR}/$(date -u +%Y%m%dT%H%M%SZ)-$$"
mv "${STANDALONE_DIR}" "${RELEASE_DIR}"
rm -rf "${BUILD_DIR}"
BUILD_DIR=""
CURRENT_LINK="${RELEASES_DIR}/.current.$$"
ln -s "${RELEASE_DIR}" "${CURRENT_LINK}"
mv -Tf "${CURRENT_LINK}" "${RELEASES_DIR}/current"
CURRENT_LINK=""

# Prune old releases so the disk doesn't fill: release names start with their
# UTC build time, so a reverse name sort is newest first. Keep the newest
# KEEP_RELEASES, and never delete the one current points to.
CURRENT_TARGET="$(readlink -f "${RELEASES_DIR}/current")"
mapfile -t releases < <(
  find "${RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*Z-*' -printf '%f\n' | sort -r
)
for old in "${releases[@]:KEEP_RELEASES}"; do
  [[ $(readlink -f "${RELEASES_DIR}/${old}") == "${CURRENT_TARGET}" ]] && continue
  log "Removing old release ${old}"
  rm -rf "${RELEASES_DIR:?}/${old}"
done

# Persistent data dirs (photos, trivia scores, and videos survive rebuilds)
install -d -o "${DEVICE_USER}" -g "$(id -gn "${DEVICE_USER}")" \
  "${DATA_DIR}/camera-pics" "${DATA_DIR}/trivia-scores" "${DATA_DIR}/videos"

# Videos used to ship inside each release from public/videos; copy any there
# that the videos dir doesn't have yet. Existing files are never overwritten.
# Each copy is owned by DEVICE_USER like the rest of DATA_DIR, and world-
# readable so the web service can always read it. It's written under a hidden
# name and renamed when complete, so an interrupted copy is never mistaken for
# a finished video (the playlist skips hidden files).
if [[ -d ${APP_DIR}/public/videos ]]; then
  for video in "${APP_DIR}/public/videos"/*; do
    name="${video##*/}"
    [[ -f ${video} && ! -e ${DATA_DIR}/videos/${name} ]] || continue
    log "Copying ${name} to ${DATA_DIR}/videos"
    install -m 644 -o "${DEVICE_USER}" -g "$(id -gn "${DEVICE_USER}")" \
      "${video}" "${DATA_DIR}/videos/.${name}.partial"
    mv "${DATA_DIR}/videos/.${name}.partial" "${DATA_DIR}/videos/${name}"
  done
fi

# ---------------------------------------------------------------------------
# 3. Web service (system unit)
# ---------------------------------------------------------------------------
log "Installing luke2-web.service"
cp "${SCRIPT_DIR}/luke2-web.service" /etc/systemd/system/luke2-web.service
chmod 644 /etc/systemd/system/luke2-web.service
systemctl daemon-reload
systemctl enable luke2-web.service
systemctl restart luke2-web.service

if [[ ${REFRESH} == true ]]; then
  log "Refresh done. Server restarted with the new build."
  exit 0
fi

# ---------------------------------------------------------------------------
# 4. Kiosk session service (cage on tty5)
# ---------------------------------------------------------------------------
log "Installing luke2-kiosk.service"
cp "${SCRIPT_DIR}/luke2-kiosk.service" /etc/systemd/system/luke2-kiosk.service
chmod 644 /etc/systemd/system/luke2-kiosk.service
systemctl daemon-reload
systemctl enable luke2-kiosk.service

# ---------------------------------------------------------------------------
# 5. kiosk.sh — create it, or fix it if its contents drifted
# ---------------------------------------------------------------------------
# Canonical contents: screen rotation for the kiosk display, then Chrome in
# kiosk mode. Must match the file on the device exactly. The display output is
# the first one wlr-randr lists rather than a fixed name like HDMI-A-1, which
# changes with the TV and the port it's plugged into.
EXPECTED_KIOSK_SH='#!/bin/bash
#Remember to also update the kiosk section of setup.sh
sleep 2
OUTPUT=$(wlr-randr | head -n 1 | cut -d " " -f 1)
wlr-randr --output "$OUTPUT" --scale 2 --transform 90 > /tmp/rotate.log 2>&1
exec google-chrome --kiosk --ozone-platform=wayland --no-first-run --password-store=basic http://127.0.0.1:3000
'

if [[ ! -f ${KIOSK_SH} ]]; then
  log "Creating ${KIOSK_SH}"
  printf '%s' "${EXPECTED_KIOSK_SH}" > "${KIOSK_SH}"
elif [[ $(cat "${KIOSK_SH}") != "${EXPECTED_KIOSK_SH%$'\n'}" ]]; then
  log "Existing ${KIOSK_SH} differs from expected; current contents:"
  cat "${KIOSK_SH}"
  log "Overwriting ${KIOSK_SH} with the canonical version"
  printf '%s' "${EXPECTED_KIOSK_SH}" > "${KIOSK_SH}"
else
  log "${KIOSK_SH} already matches the expected contents"
fi

# Owned by the device user and executable, in every case — cage execs it
# directly, so a lost +x or wrong owner would break the session.
chown "${DEVICE_USER}:$(id -gn "${DEVICE_USER}")" "${KIOSK_SH}"
chmod 755 "${KIOSK_SH}"

# ---------------------------------------------------------------------------
# 6. Close the other ways in: disable GDM and getty TTY logins (but tty2)
# ---------------------------------------------------------------------------
# cage owns tty5; GDM must not grab a VT and fight it for the seat.
if systemctl list-unit-files gdm3.service gdm.service 2>/dev/null | grep -q '^gdm'; then
  log "Disabling GDM (the kiosk session replaces the desktop entirely)"
  systemctl disable gdm3.service gdm.service 2>/dev/null || true
fi

# One text login console only: tty2 is the admin console (Ctrl+Alt+F2,
# reachable because cage runs with -s), with a normal password login, since
# there is no SSH. Masking every tty would lock admins out. The rest are
# masked so nothing else offers a login, and tty5 is freed for cage.
log "Disabling getty TTY logins (tty1, tty3-tty6; tty2 is the admin console)"
systemctl mask getty-static.service 2>/dev/null || true
for tty in 1 3 4 5 6; do
  systemctl mask "getty@tty${tty}.service" "autovt@tty${tty}.service"
done
# Earlier versions of this script masked tty2 too; undo that.
systemctl unmask "getty@tty2.service" "autovt@tty2.service"

log "All done. Reboot to test: the machine should boot straight into cage"
log "on tty5, showing L.U.K.E. fullscreen at localhost:3000."
log "Troubleshooting: journalctl -u luke2-web -e  /  journalctl -u luke2-kiosk -e"
log "Admin console: Ctrl+Alt+F2 (tty2); Ctrl+Alt+F5 returns to the kiosk."
