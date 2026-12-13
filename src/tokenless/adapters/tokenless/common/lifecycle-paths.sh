#!/usr/bin/env bash
# Shared path handling for adapter lifecycle scripts.

tokenless_absolute_path() {
    local directory
    directory="$(CDPATH= cd -- "$(dirname -- "$1")" 2>/dev/null && pwd -P)" || return 1
    printf '%s/%s\n' "${directory%/}" "$(basename -- "$1")"
}

tokenless_link_points_to() {
    [ -L "$1" ] && [ "$1" -ef "$2" ]
}
