#!/bin/bash
# Installs and starts Tally on Ubuntu:  bash setup.sh
# Safe to run again. It can keep your settings, and it never changes database
# passwords or deletes data.
set -euo pipefail
cd "$(dirname "$0")"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
MAGENTA='\033[0;35m'
BOLD='\033[1m'
NC='\033[0m'

TOTAL_STEPS=8
RULE='━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'

print_header() { echo; echo -e "${CYAN}${RULE}${NC}"; echo -e "${CYAN}$1${NC}"; echo -e "${CYAN}${RULE}${NC}"; echo; }
print_step() { echo -e "${BLUE}▶ $1${NC}"; }
print_success() { echo -e "${GREEN}✓ $1${NC}"; }
print_error() { echo -e "${RED}✗ $1${NC}" >&2; }
print_warning() { echo -e "${YELLOW}⚠ $1${NC}"; }
print_info() { echo -e "${CYAN}ℹ $1${NC}"; }
die() { print_error "$1"; exit 1; }

show_progress() {
    local percent=$(($1 * 100 / TOTAL_STEPS)) bar='' i
    for ((i = 0; i < 20; i++)); do
        if ((i < percent / 5)); then bar+="█"; else bar+="░"; fi
    done
    echo
    echo -e "${MAGENTA}${RULE}${NC}"
    echo -e "${BOLD}Step $1/${TOTAL_STEPS}${NC} [${GREEN}${bar}${NC}] ${percent}% - ${CYAN}$2${NC}"
    echo -e "${MAGENTA}${RULE}${NC}"
    echo
}

no_input() { echo; die "No more input. Setup stopped."; }

# ask VARIABLE "Question" [default]
ask() {
    local answer
    read -r -p "$2${3:+ [$3]}: " answer || no_input
    printf -v "$1" '%s' "${answer:-${3:-}}"
}

# ask_secret VARIABLE "Question" [current]. Typing is hidden; Enter keeps the current value.
ask_secret() {
    local answer hint=''
    [ -n "${3:-}" ] && hint=" [Enter keeps $(mask_secret "$3")]"
    read -r -s -p "$2$hint: " answer || no_input
    echo
    printf -v "$1" '%s' "${answer:-${3:-}}"
}

confirm() {
    local answer
    while true; do
        read -r -p "$1 (y/n) " answer || no_input
        case "$answer" in
            [Yy]*) return 0 ;;
            [Nn]*) return 1 ;;
            *) print_warning "Please answer 'y' or 'n'" ;;
        esac
    done
}

mask_secret() {
    local secret="$1"
    if [ ${#secret} -le 12 ]; then echo "********"; else echo "${secret:0:4}****${secret: -4}"; fi
}

# One value from .env, without quotes or a trailing comment.
env_get() {
    [ -f .env ] || return 0
    local value
    value=$(sed -n "s/^$1=//p" .env | tail -n 1 | tr -d '\r')
    case "$value" in
        \"*\"*) value=${value#\"}; value=${value%%\"*} ;;
        \'*\'*) value=${value#\'}; value=${value%%\'*} ;;
        *) value=${value%% #*}; value=${value%"${value##*[![:space:]]}"} ;;
    esac
    printf '%s' "$value"
}

# env_set FILE KEY VALUE: replaces the setting, or its commented example, or adds it.
env_set() {
    local file="$1" key="$2" next
    next=$(mktemp .env.tmp-XXXXXX)
    # The value goes through the environment, so it never shows in the process list.
    TALLY_VALUE="$3" awk -v key="$key" '
        NR == FNR { if (index($0, key "=") == 1) set = 1; next }
        index($0, key "=") == 1 { print key "=" ENVIRON["TALLY_VALUE"]; done = 1; next }
        !set && !done && index($0, "# " key "=") == 1 { print key "=" ENVIRON["TALLY_VALUE"]; done = 1; next }
        { print }
        END { if (!done) print key "=" ENVIRON["TALLY_VALUE"] }
    ' "$file" "$file" >"$next"
    mv "$next" "$file"
}

TEST_NAME="tally-setup-test-$$"
TESTING=false
cleanup() {
    rm -f .env.tmp-*
    if [ "$TESTING" = true ]; then
        "${DOCKER[@]}" rm -f "$TEST_NAME" >/dev/null 2>&1 || true
        "${DOCKER[@]}" network rm "$TEST_NAME" >/dev/null 2>&1 || true
    fi
}
trap cleanup EXIT

if [ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ]; then
    die "Run this without sudo: bash setup.sh. It asks for your password when it needs it."
fi
as_root() { if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi; }

print_header "Tally (self-hosted): setup for Ubuntu"
echo "This installs Docker if needed, creates your settings, starts Tally and checks it."
echo "Have ready: your Google OAuth client ID and secret."

# ── 1. System ────────────────────────────────────────────────
show_progress 1 "System check"

[ -r /etc/os-release ] || die "This script is for Ubuntu."
# shellcheck disable=SC1091
. /etc/os-release
[ "${ID:-}" = ubuntu ] || die "This script is for Ubuntu (found: ${PRETTY_NAME:-unknown})."
case "${VERSION_ID:-}" in
    22.04 | 24.04 | 26.04 | 26.10) print_success "$PRETTY_NAME" ;;
    *) die "Docker supports Ubuntu 22.04, 24.04, 26.04 and 26.10 (found: ${VERSION_ID:-unknown})." ;;
esac
[ -f compose.yml ] && [ -f .env.example ] || die "Run setup.sh from the Tally folder."

missing=()
command -v curl >/dev/null || missing+=(curl ca-certificates)
command -v openssl >/dev/null || missing+=(openssl)
if [ ${#missing[@]} -gt 0 ]; then
    confirm "Install ${missing[*]}?" || die "Those are needed to continue."
    as_root apt-get update </dev/null
    as_root apt-get install -y "${missing[@]}" </dev/null
fi

# ── 2. Docker ────────────────────────────────────────────────
show_progress 2 "Docker"

install_docker() {
    local package conflicts=()
    for package in docker.io docker-compose docker-compose-v2 docker-doc docker-buildx podman-docker containerd runc; do
        if dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep 'install ok installed' >/dev/null; then
            conflicts+=("$package")
        fi
    done
    if [ ${#conflicts[@]} -gt 0 ]; then
        print_error "These packages conflict with Docker's own: ${conflicts[*]}"
        echo "Remove them if nothing else needs them, then run setup.sh again:"
        echo "  sudo apt remove ${conflicts[*]}"
        exit 1
    fi
    echo "Docker Engine and Compose will be installed from Docker's apt repository."
    confirm "Install Docker now?" || die "Tally needs Docker."
    as_root apt-get update </dev/null
    as_root apt-get install -y ca-certificates curl </dev/null
    as_root install -m 0755 -d /etc/apt/keyrings
    as_root curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    as_root chmod a+r /etc/apt/keyrings/docker.asc
    as_root tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
    as_root apt-get update </dev/null
    as_root apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin </dev/null
}

if command -v docker >/dev/null && docker compose version >/dev/null 2>&1; then
    print_success "Docker with Compose is already installed"
else
    install_docker
    print_success "Docker installed"
fi

# Membership of the docker group equals root access, so this does not add you to it.
PREFIX=()
if [ "$(id -u)" -ne 0 ] && ! docker info >/dev/null 2>&1; then PREFIX=(sudo); fi
DOCKER=("${PREFIX[@]}" docker)
if ! "${DOCKER[@]}" info >/dev/null 2>&1; then
    if [ -d /run/systemd/system ]; then as_root systemctl start docker || true; fi
    "${DOCKER[@]}" info >/dev/null 2>&1 || die "Docker is installed but not running. Start it and run setup.sh again."
fi
print_success "Docker is running"

compose() { "${DOCKER[@]}" compose "$@"; }

# Compose names the database volume after the project. The placeholder
# passwords only let it read compose.yml before .env exists.
project=$("${PREFIX[@]}" env POSTGRES_PASSWORD=x TALLY_DB_PASSWORD=x docker compose config | sed -n 's/^name: //p')
[ -n "$project" ] || die "Docker Compose could not read compose.yml."

# ── Existing settings ────────────────────────────────────────
POSTGRES_PASSWORD=$(env_get POSTGRES_PASSWORD)
TALLY_DB_PASSWORD=$(env_get TALLY_DB_PASSWORD)
GOOGLE_CLIENT_ID=$(env_get GOOGLE_CLIENT_ID)
GOOGLE_CLIENT_SECRET=$(env_get GOOGLE_CLIENT_SECRET)
ADMIN_EMAILS=$(env_get ADMIN_EMAILS)
PUBLIC_ORIGIN=$(env_get PUBLIC_ORIGIN)
TUNNEL_TOKEN=$(env_get TUNNEL_TOKEN)
OLLAMA_URL=$(env_get OLLAMA_URL)
OLLAMA_MODEL=$(env_get OLLAMA_MODEL)
PORT=$(env_get TALLY_PORT)
PORT=${PORT:-8787}
[[ $PORT =~ ^[0-9]+$ ]] || die "TALLY_PORT in .env must be a number."

# A new password would not open a database that already exists.
if { [ -z "$POSTGRES_PASSWORD" ] || [ -z "$TALLY_DB_PASSWORD" ]; } &&
    "${DOCKER[@]}" volume inspect "${project}_tally-pg" >/dev/null 2>&1; then
    print_error "A Tally database already exists (volume ${project}_tally-pg), but .env lacks its passwords."
    die "Put the .env that was used with it back in this folder, then run setup.sh again. Nothing was changed."
fi

# A local address has to use the port Tally is published on.
port_matches=true
if [[ ${PUBLIC_ORIGIN:-http://localhost:8787} =~ ^http://(localhost|127\.0\.0\.1|\[::1\])(:([0-9]+))?$ ]] &&
    [ "${BASH_REMATCH[3]:-80}" != "$PORT" ]; then
    port_matches=false
    print_warning "The saved address uses port ${BASH_REMATCH[3]:-80}, but TALLY_PORT is $PORT. Enter the settings again."
fi

REUSE=false
if [ "$port_matches" = true ] && [ -n "$POSTGRES_PASSWORD" ] && [ -n "$TALLY_DB_PASSWORD" ] && [ -n "$GOOGLE_CLIENT_ID" ] &&
    [ -n "$GOOGLE_CLIENT_SECRET" ] && [ -n "$ADMIN_EMAILS" ]; then
    print_info "Existing settings found:"
    echo "  • Address:  ${PUBLIC_ORIGIN:-http://localhost:8787}"
    echo "  • Admins:   $ADMIN_EMAILS"
    echo "  • Ollama:   ${OLLAMA_URL:-off}"
    if confirm "Keep these settings?"; then REUSE=true; fi
fi

if [ "$REUSE" = true ]; then
    PUBLIC_ORIGIN=${PUBLIC_ORIGIN:-http://localhost:8787}
else
    # ── 3. Access ────────────────────────────────────────────
    show_progress 3 "How you will open Tally"
    echo "  1) Local test"
    echo "     - Opened from your PC through an SSH connection to this server"
    echo "     - No domain needed"
    echo
    echo "  2) Your domain, through Cloudflare Tunnel"
    echo "     - Works on phones and for family"
    echo "     - Needs a domain on Cloudflare and a tunnel token"
    echo
    echo "Google sign-in refuses addresses such as http://192.168.1.20:8787, so this"
    echo "server's IP address cannot be used."
    echo
    default_access=1
    [[ $PUBLIC_ORIGIN == https://* ]] && default_access=2
    while true; do
        ask ACCESS "Choose 1 or 2" "$default_access"
        case "$ACCESS" in
            1 | 2) break ;;
            *) print_warning "Please choose 1 or 2" ;;
        esac
    done

    # shellcheck disable=SC2034 # settings are read by name when saved
    if [ "$ACCESS" = 1 ]; then
        PUBLIC_ORIGIN="http://localhost:$PORT"
        TRUST_PROXY=false
    else
        TRUST_PROXY=true
        current_domain=''
        [[ $PUBLIC_ORIGIN == https://* ]] && current_domain=${PUBLIC_ORIGIN#https://}
        while true; do
            ask DOMAIN "Domain for Tally (such as tally.example.com)" "$current_domain"
            DOMAIN=${DOMAIN#https://}
            DOMAIN=${DOMAIN%/}
            DOMAIN=${DOMAIN,,}
            [[ $DOMAIN =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] && break
            print_warning "Enter a domain name only, with no path or port."
        done
        PUBLIC_ORIGIN="https://$DOMAIN"
        echo
        echo "In the Cloudflare dashboard: Networking > Tunnels, create a tunnel and copy its token."
        while true; do
            ask_secret token "Tunnel token" "$TUNNEL_TOKEN"
            token=${token##* } # accepts the whole command the dashboard shows
            [[ $token =~ ^[A-Za-z0-9+/=_-]{20,}$ ]] && break
            print_warning "That does not look like a tunnel token."
        done
        TUNNEL_TOKEN=$token
    fi
    print_success "Tally's address: $PUBLIC_ORIGIN"

    # ── 4. Settings ──────────────────────────────────────────
    show_progress 4 "Settings"

    echo "Google addresses that manage people, separated by commas."
    while true; do
        ask ADMIN_EMAILS "Admin email(s)" "$ADMIN_EMAILS"
        ADMIN_EMAILS=${ADMIN_EMAILS// /}
        valid=true
        IFS=',' read -r -a emails <<<"$ADMIN_EMAILS" || true
        [ ${#emails[@]} -gt 0 ] || valid=false
        for email in "${emails[@]}"; do
            [[ $email =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || valid=false
        done
        [ "$valid" = true ] && break
        print_warning "Enter one or more email addresses."
    done

    echo
    echo "Google Cloud Console (https://console.cloud.google.com/): set the sign-in screen"
    echo "to audience External, create an OAuth client of type Web application, and add"
    echo "this authorized redirect URI:"
    echo
    echo -e "  ${GREEN}${PUBLIC_ORIGIN}/auth/google/callback${NC}"
    echo
    while true; do
        ask GOOGLE_CLIENT_ID "Google Client ID" "$GOOGLE_CLIENT_ID"
        [[ $GOOGLE_CLIENT_ID =~ ^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$ ]] && break
        print_warning "A client ID ends in .apps.googleusercontent.com"
        GOOGLE_CLIENT_ID=''
    done
    while true; do
        ask_secret GOOGLE_CLIENT_SECRET "Google Client Secret" "$GOOGLE_CLIENT_SECRET"
        [[ $GOOGLE_CLIENT_SECRET =~ ^[A-Za-z0-9_-]{10,}$ ]] && break
        print_warning "A client secret is at least 10 letters, digits, - or _"
        GOOGLE_CLIENT_SECRET=''
    done

    echo
    want_ollama=false
    if [ -n "$OLLAMA_URL" ]; then
        confirm "Keep Ask Tally's AI on, using Ollama?" && want_ollama=true
    else
        confirm "Use an Ollama server for Ask Tally's AI?" && want_ollama=true
    fi
    if [ "$want_ollama" = true ]; then
        while true; do
            ask OLLAMA_URL "Ollama server address (such as 192.168.1.50)" "$OLLAMA_URL"
            OLLAMA_URL=${OLLAMA_URL%/}
            [[ $OLLAMA_URL == *://* ]] || { [[ $OLLAMA_URL == *:* ]] || OLLAMA_URL+=":11434"; OLLAMA_URL="http://$OLLAMA_URL"; }
            if ! [[ $OLLAMA_URL =~ ^https?://[A-Za-z0-9.-]+(:[0-9]+)?$ ]]; then
                print_warning "Enter a host name or IP address, optionally with a port."
            elif [[ $OLLAMA_URL =~ ^https?://(localhost|127\.|0\.0\.0\.0) ]]; then
                print_warning "Tally runs in a container, where localhost is the container itself."
                echo "  Use the server's network address. Ollama must listen on it (OLLAMA_HOST=0.0.0.0)."
            else
                break
            fi
            OLLAMA_URL=''
        done
        while true; do
            ask OLLAMA_MODEL "Model" "${OLLAMA_MODEL:-llama3.1:8b}"
            [[ $OLLAMA_MODEL =~ ^[A-Za-z0-9._:/-]+$ ]] && break
            print_warning "That is not a model name."
            OLLAMA_MODEL=''
        done
        print_step "Checking $OLLAMA_URL..."
        if tags=$(curl -fsS --max-time 5 "$OLLAMA_URL/api/tags" 2>/dev/null); then
            wanted=$OLLAMA_MODEL
            [[ $wanted == *:* ]] || wanted+=":latest"
            if [[ $tags == *"\"$wanted\""* ]]; then
                print_success "Ollama answers and has $OLLAMA_MODEL"
            else
                print_warning "Ollama answers but does not list $OLLAMA_MODEL. On that server: ollama pull $OLLAMA_MODEL"
            fi
        else
            print_warning "No answer from $OLLAMA_URL. Ask Tally's AI stays unavailable until it answers."
        fi
    else
        OLLAMA_URL=''
        OLLAMA_MODEL=''
    fi

    # ── 5. Save ──────────────────────────────────────────────
    show_progress 5 "Save settings"

    echo -e "  ${BOLD}Address:${NC}        $PUBLIC_ORIGIN"
    echo -e "  ${BOLD}Admins:${NC}         $ADMIN_EMAILS"
    echo -e "  ${BOLD}Client ID:${NC}      $(mask_secret "$GOOGLE_CLIENT_ID")"
    echo -e "  ${BOLD}Client Secret:${NC}  $(mask_secret "$GOOGLE_CLIENT_SECRET")"
    [ "$ACCESS" = 2 ] && echo -e "  ${BOLD}Tunnel token:${NC}   $(mask_secret "$TUNNEL_TOKEN")"
    echo -e "  ${BOLD}Ollama:${NC}         ${OLLAMA_URL:-off} ${OLLAMA_MODEL}"
    echo
    confirm "Save these settings?" || { print_warning "Nothing was saved."; exit 0; }

    POSTGRES_PASSWORD=${POSTGRES_PASSWORD:-$(openssl rand -hex 32)}
    TALLY_DB_PASSWORD=${TALLY_DB_PASSWORD:-$(openssl rand -hex 32)}

    draft=$(mktemp .env.tmp-XXXXXX) # readable only by you
    if [ -f .env ]; then
        cat .env >"$draft"
        cp .env .env.backup
        chmod 600 .env.backup
    else
        cat .env.example >"$draft"
    fi
    keys=(POSTGRES_PASSWORD TALLY_DB_PASSWORD GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET ADMIN_EMAILS
        PUBLIC_ORIGIN TRUST_PROXY OLLAMA_URL OLLAMA_MODEL)
    [ "$ACCESS" = 2 ] && keys+=(TUNNEL_TOKEN)
    for key in "${keys[@]}"; do env_set "$draft" "$key" "${!key}"; done
    mv "$draft" .env
    print_success "Settings saved in .env"
fi

# The tunnel runs only for a domain that has a token. Otherwise an https
# address is served by something of your own.
TUNNEL=false
profile=()
if [[ $PUBLIC_ORIGIN == https://* ]] && [ -n "$TUNNEL_TOKEN" ]; then
    TUNNEL=true
    profile=(--profile tunnel)
fi

# ── 6. Start ─────────────────────────────────────────────────
show_progress 6 "Start Tally"

if [ -z "$(compose ps --status running -q tally)" ] && (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
    print_error "Port $PORT is already in use by something else."
    die "Stop it, or set TALLY_PORT in .env to a free port, then run setup.sh again."
fi
if [ "$TUNNEL" = false ]; then
    compose --profile tunnel rm --stop --force cloudflared >/dev/null 2>&1 || true
fi
print_step "Building and starting (the first time takes a few minutes)..."
if ! compose "${profile[@]}" up -d --build; then
    compose logs --tail 30 db tally || true
    die "Tally did not start. The messages above say why."
fi

# ── 7. Check ─────────────────────────────────────────────────
show_progress 7 "Check"

# request PATH FORMAT: what curl reports about one unsigned request.
request() { curl -s --noproxy '*' --max-time 5 -o /dev/null -w "$2" "http://127.0.0.1:$PORT$1" || true; }
failed() {
    compose logs --tail 40 tally || true
    die "$1"
}

print_step "Waiting for Tally to answer..."
answer=''
for ((i = 0; i < 45; i++)); do
    answer=$(request /signin '%{http_code}')
    [ "$answer" = 200 ] && break
    sleep 2
done
[ "$answer" = 200 ] || failed "Tally did not answer on port $PORT."
print_success "The sign-in page answers"
[[ $(request / '%{http_code} %{redirect_url}') == "302 "*/signin ]] || failed "The app did not send a visitor to sign-in."
[ "$(request /v1/spaces '%{http_code}')" = 401 ] || failed "The API did not refuse a visitor who is not signed in."
print_success "The app and the API refuse anyone not signed in"

if [ "$TUNNEL" = true ]; then
    print_step "Waiting for the Cloudflare tunnel..."
    # A new container, so that an earlier run's log cannot count as connected.
    compose --profile tunnel up -d --force-recreate --no-deps cloudflared
    connected=false
    for ((i = 0; i < 30; i++)); do
        log=$(compose --profile tunnel logs cloudflared 2>&1 || true)
        if [[ $log == *"Registered tunnel connection"* ]] &&
            [ -n "$(compose --profile tunnel ps --status running -q cloudflared)" ]; then
            connected=true
            break
        fi
        sleep 2
    done
    if [ "$connected" != true ]; then
        compose --profile tunnel logs --tail 15 cloudflared || true
        die "The tunnel did not connect. Run setup.sh again, answer n to 'Keep these settings?' and paste the token."
    fi
    print_success "Tunnel connected"
fi

# ── 8. Tests ─────────────────────────────────────────────────
show_progress 8 "Automated tests (optional)"

tests_failed=false
echo "Runs the server tests in throwaway containers, away from your data."
if confirm "Run them now?"; then
    TESTING=true
    "${DOCKER[@]}" network create "$TEST_NAME" >/dev/null
    "${DOCKER[@]}" run -d --rm --name "$TEST_NAME" --network "$TEST_NAME" \
        --tmpfs /var/lib/postgresql -e POSTGRES_PASSWORD=test postgres:18.7-alpine >/dev/null
    print_step "Waiting for the test database..."
    ready=false
    for ((i = 0; i < 60; i++)); do
        if "${DOCKER[@]}" exec "$TEST_NAME" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then
            ready=true
            break
        fi
        sleep 1
    done
    mounts=()
    for part in package.json package-lock.json backend server web test; do
        mounts+=(-v "$PWD/$part:/src/$part:ro")
    done
    if [ "$ready" = true ] && "${DOCKER[@]}" run --rm --network "$TEST_NAME" "${mounts[@]}" \
        -e "TEST_DATABASE_URL=postgres://postgres:test@$TEST_NAME:5432/postgres" node:24-alpine \
        sh -c 'cp -r /src /app && cd /app && npm ci --no-audit --no-fund && npm test' </dev/null; then
        print_success "Tests passed"
    else
        print_error "Tests failed (see above)"
        tests_failed=true
    fi
else
    print_info "Skipped. Run setup.sh again to run them."
fi

# ── Done ─────────────────────────────────────────────────────
print_header "Tally is running"

compose_command="${DOCKER[*]} compose"
[ "$TUNNEL" = true ] && compose_command+=" --profile tunnel"

if [ "$TUNNEL" = true ]; then
    echo "1. On the Cloudflare tunnel, add a published application route from"
    echo "   ${PUBLIC_ORIGIN#https://} to http://tally:8787"
    echo "2. Google redirect URI: $PUBLIC_ORIGIN/auth/google/callback"
    echo "3. Open $PUBLIC_ORIGIN"
elif [[ $PUBLIC_ORIGIN == http://* ]]; then
    address=$(hostname -I 2>/dev/null | awk '{print $1}') || true
    echo "1. Google redirect URI: $PUBLIC_ORIGIN/auth/google/callback"
    echo "2. On your PC, run this and leave it open (close Tally there first if it uses port $PORT):"
    echo -e "     ${GREEN}ssh -L $PORT:localhost:$PORT $(id -un)@${address:-your-server}${NC}"
    echo "3. On your PC, open $PUBLIC_ORIGIN"
else
    echo "1. Google redirect URI: $PUBLIC_ORIGIN/auth/google/callback"
    echo "2. Open $PUBLIC_ORIGIN (your own https server must pass it to port $PORT)"
fi
echo
echo "Run these in $PWD:"
echo "  Logs:    $compose_command logs -f tally"
echo "  Stop:    $compose_command stop"
echo "  Update:  git pull && bash setup.sh"
echo "Backups are written to $PWD/backups. Copy them somewhere else too."
echo

[ "$tests_failed" = false ] || die "Tally is running, but the tests failed."
