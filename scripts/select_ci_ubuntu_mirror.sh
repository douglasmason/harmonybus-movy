#!/usr/bin/env bash
# Configure the GitHub runner's existing signed Ubuntu sources before installing build dependencies.
set -euo pipefail
source /etc/os-release

for archive in https://archive.ubuntu.com/ubuntu https://mirrors.edge.kernel.org/ubuntu https://azure.archive.ubuntu.com/ubuntu; do
    if curl --fail --silent --show-error --location --connect-timeout 3 --max-time 8 \
            --output /dev/null "$archive/dists/${VERSION_CODENAME}-updates/InRelease"; then
        printf '%s\n' "$archive" | sudo tee /etc/apt/apt-mirrors.txt
        if [[ -f /etc/apt/sources.list.d/ubuntu.sources ]]; then
            sudo sed -Ei "s@https?://(azure\\.archive|archive)\\.ubuntu\\.com/ubuntu/?@$archive@g" /etc/apt/sources.list.d/ubuntu.sources
        fi
        exit 0
    fi
done
echo "Unable to reach a signed Ubuntu archive for $VERSION_CODENAME" >&2
exit 1
