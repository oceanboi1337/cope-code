#!/usr/bin/env bash
# Build the Linux desktop client from this working tree, including uncommitted edits.
set -eo pipefail
checkout=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
cd "$checkout"
install_root="${XDG_DATA_HOME:-$HOME/.local/share}/t3-cope-local"
mkdir -p "$install_root"
exec 9>"$install_root/update.lock"
flock -n 9 || { echo "A local update is already running." >&2; exit 1; }
log="$install_root/update.log"
echo "Building from $checkout. Build log: $log"
trap 'tail -n 12 "$log" >&2' ERR
(
  unset ELECTRON_RUN_AS_NODE NODE_OPTIONS
  if [[ -r "$HOME/.config/vite-plus/env" ]]; then source "$HOME/.config/vite-plus/env"; fi
  if [[ -r "${XDG_CONFIG_HOME:-$HOME/.config}/t3-cope-local/build.env" ]]; then
    source "${XDG_CONFIG_HOME:-$HOME/.config}/t3-cope-local/build.env"
  fi
  build=$(mktemp -d "$install_root/build-XXXXXXXX")
  trap 'rm -rf -- "$build"' EXIT
  export T3CODE_LOCAL_DESKTOP_BUILD=1
  vp install --frozen-lockfile
  vp run dist:desktop:artifact --platform linux --arch "$(node -p 'process.arch')" --target dir --output-dir "$build"
  app=$(find "$build" -mindepth 2 -maxdepth 2 -type f -name t3-cope -print -quit)
  test -x "$app"
  app_dir=$(dirname "$app")
  if [[ -n "${T3CODE_LOCAL_SANDBOX_HELPER:-}" ]]; then
    test -u "$T3CODE_LOCAL_SANDBOX_HELPER" && test "$(stat -Lc %u "$T3CODE_LOCAL_SANDBOX_HELPER")" = 0 || exit 1
    ln -sfT "$T3CODE_LOCAL_SANDBOX_HELPER" "$app_dir/chrome-sandbox"
  fi
  revision=$(git rev-parse --short HEAD)
  release=$(mktemp -d "$install_root/$revision-XXXXXXXX")
  mv -T "$app_dir" "$release"
  ln -s "$release" "$build/next"
  mv -Tf "$build/next" "$install_root/current"
) >"$log" 2>&1
echo "Installed. Quit T3 Cope and reopen it from the application menu."
