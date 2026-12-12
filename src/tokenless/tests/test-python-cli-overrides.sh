#!/usr/bin/env bash
# Exercise the real lifecycle scripts without installing host plugins.
set -euo pipefail
root="$(cd "$(dirname "$0")/../adapters/tokenless" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
export HOME="$tmp" ANOLISA_ADAPTER_DIR="$tmp" ANOLISA_DRY_RUN=1
export HERMES_HOME="$tmp/.hermes" QWENPAW_WORKING_DIR="$tmp/.qwenpaw"
unset QWENPAW_PYTHON QWENPAW_HOME
mkdir hermes qwenpaw "bin dir"
touch hermes/{plugin.yaml,__init__.py} qwenpaw/{plugin.json,plugin.py,requirements.txt}
export PATH="$tmp/bin dir:$PATH"
cli="$tmp/bin dir/test-agent-cli"
printf '#!/usr/bin/env bash\nexit 1\n' > "$cli"
chmod +x "$cli"
cp "$cli" test-shadow
printf 'plain text\n' > "bin dir/test-disabled"
chmod -x "bin dir/test-disabled"

for agent in hermes qwenpaw; do
    scripts="$root/$agent/scripts"
    var=HERMES_BIN
    if [[ $agent == qwenpaw ]]; then var=QWENPAW_BIN; fi
    for name in test-agent-cli "$cli" test-shadow test-absent test-disabled; do
        expected=missing
        if [[ $name == test-agent-cli || $name == "$cli" ]]; then
            expected="present ($cli)"
        fi
        output="$(env "$var=$name" bash "$scripts/detect.sh" || true)"
        grep -F "$agent CLI" <<< "$output" | grep -Fq "$expected" || {
            echo "Expected $agent $name: $expected" >&2
            echo "$output" >&2
            exit 1
        }
        if [[ $expected != missing ]]; then
            env "$var=$name" bash "$scripts/install.sh" | grep -F "$cli plugin"
            if [[ $agent == qwenpaw ]]; then
                grep -F "no Python shebang in $cli" <<< "$output"
            fi
        fi
    done
done
