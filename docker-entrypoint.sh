#!/bin/sh
set -eu

# If tzdata is installed, keep /etc/localtime and /etc/timezone in sync with $TZ.
# This makes Taskwarrior's date parsing (e.g. due:eoy) deterministic.
if [ -n "${TZ:-}" ]; then
	if [ -e "/usr/share/zoneinfo/$TZ" ]; then
		ln -snf "/usr/share/zoneinfo/$TZ" /etc/localtime
		printf '%s' "$TZ" >/etc/timezone
	fi
fi

# Link the bundled Taskwarrior hooks (e.g. the postponed counter) into the hooks
# folder. An existing file of the same name is left alone; set
# TASKWARRIOR_WEB_HOOKS=0 to skip this.
if [ "${TASKWARRIOR_WEB_HOOKS:-1}" != "0" ]; then
	hooks_dir="${TASKDATA:-$HOME/.task}/hooks"
	for hook in /opt/taskwarrior-web/hooks/*; do
		[ -f "$hook" ] || continue
		mkdir -p "$hooks_dir"
		target="$hooks_dir/$(basename "$hook")"
		if [ ! -e "$target" ] && [ ! -L "$target" ]; then
			ln -s "$hook" "$target"
		fi
	done
fi

exec "$@"
