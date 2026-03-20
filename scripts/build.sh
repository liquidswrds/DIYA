#!/usr/bin/env bash
# build.sh — Build, verify, and link the DIYA CLI application
#
# Usage:
#   ./scripts/build.sh              # Full build (lint + test + compile + link)
#   ./scripts/build.sh --quick      # Compile only, skip lint and tests
#   ./scripts/build.sh --skip-tests # Skip test suite
#   ./scripts/build.sh --skip-lint  # Skip type-checking
#   ./scripts/build.sh --clean      # Remove dist/ before building
#   ./scripts/build.sh --link-only  # Only verify/fix the npm link
#   ./scripts/build.sh --unlink     # Remove the global npm link
#   ./scripts/build.sh --help       # Show this help

set -euo pipefail

# ─── Configuration ───────────────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_DIR="${PROJECT_ROOT}/dist"
ENTRY_POINT="${DIST_DIR}/index.js"
PKG_JSON="${PROJECT_ROOT}/package.json"
SHEBANG="#!/usr/bin/env node"

# Flags
SKIP_LINT=0
SKIP_TESTS=0
CLEAN=0
LINK_ONLY=0
UNLINK=0
QUICK=0

# ─── Colors ──────────────────────────────────────────────────────────────────

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

# ─── Helpers ─────────────────────────────────────────────────────────────────

info()    { echo -e "${BLUE}[build]${NC} $1"; }
ok()      { echo -e "${GREEN}[build]${NC} $1"; }
warn()    { echo -e "${YELLOW}[build]${NC} $1"; }
err()     { echo -e "${RED}[build]${NC} $1" >&2; }
step()    { echo -e "${CYAN}[build]${NC} ${BOLD}$1${NC}"; }
divider() { echo -e "${DIM}────────────────────────────────────────────────────────${NC}"; }

die() {
    err "$1"
    exit "${2:-1}"
}

elapsed() {
    local start=$1
    local end
    end=$(date +%s)
    echo $(( end - start ))
}

# ─── Argument Parsing ────────────────────────────────────────────────────────

show_help() {
    cat <<'USAGE'
Usage: ./scripts/build.sh [OPTIONS]

Options:
  --quick        Compile only — skip lint and tests
  --skip-tests   Skip the test suite
  --skip-lint    Skip type-checking (tsc --noEmit)
  --clean        Remove dist/ before building
  --link-only    Only verify and fix the npm link (no build)
  --unlink       Remove the global npm link and exit
  -h, --help     Show this help message

Examples:
  ./scripts/build.sh                 # Full build pipeline
  ./scripts/build.sh --clean         # Clean build from scratch
  ./scripts/build.sh --quick         # Fast compile, no checks
  ./scripts/build.sh --link-only     # Just fix the symlink
USAGE
    exit 0
}

for arg in "$@"; do
    case "$arg" in
        --quick)       QUICK=1 ;;
        --skip-tests)  SKIP_TESTS=1 ;;
        --skip-lint)   SKIP_LINT=1 ;;
        --clean)       CLEAN=1 ;;
        --link-only)   LINK_ONLY=1 ;;
        --unlink)      UNLINK=1 ;;
        -h|--help)     show_help ;;
        *)
            die "Unknown option: $arg (use --help for usage)"
            ;;
    esac
done

if [[ $QUICK -eq 1 ]]; then
    SKIP_LINT=1
    SKIP_TESTS=1
fi

# ─── Preflight ───────────────────────────────────────────────────────────────

preflight() {
    step "Preflight checks"

    # Verify we're in the right project
    if [[ ! -f "$PKG_JSON" ]]; then
        die "package.json not found at $PKG_JSON — are you in the DIYA project root?"
    fi

    local pkg_name
    pkg_name=$(node -e "console.log(require('$PKG_JSON').name)" 2>/dev/null)
    if [[ "$pkg_name" != "diya" ]]; then
        die "Expected package name 'diya', got '$pkg_name'. Wrong project?"
    fi

    # Check required tools
    local missing=0
    for cmd in node npm npx; do
        if ! command -v "$cmd" &>/dev/null; then
            err "Required command not found: $cmd"
            missing=$((missing + 1))
        fi
    done
    [[ $missing -gt 0 ]] && die "Missing $missing required tool(s). Install Node.js and npm first."

    # Check minimum Node version (>=18)
    local node_major
    node_major=$(node -e "console.log(process.versions.node.split('.')[0])")
    if [[ "$node_major" -lt 18 ]]; then
        die "Node.js >= 18 required (found v${node_major}). Please upgrade."
    fi

    ok "Preflight passed (Node $(node -v), npm $(npm -v))"
}

# ─── Dependency Check ────────────────────────────────────────────────────────

check_deps() {
    step "Checking dependencies"

    if [[ ! -d "${PROJECT_ROOT}/node_modules" ]]; then
        warn "node_modules not found — installing dependencies..."
        (cd "$PROJECT_ROOT" && npm ci --prefer-offline 2>&1) || die "npm ci failed"
        ok "Dependencies installed"
    elif [[ "$PKG_JSON" -nt "${PROJECT_ROOT}/node_modules/.package-lock.json" ]] 2>/dev/null; then
        warn "package.json is newer than node_modules — running npm install..."
        (cd "$PROJECT_ROOT" && npm install 2>&1) || die "npm install failed"
        ok "Dependencies updated"
    else
        ok "Dependencies up to date"
    fi
}

# ─── Lint (Type-check) ──────────────────────────────────────────────────────

run_lint() {
    if [[ $SKIP_LINT -eq 1 ]]; then
        info "Skipping lint (--skip-lint)"
        return 0
    fi

    step "Type-checking (tsc --noEmit)"
    if (cd "$PROJECT_ROOT" && npx tsc --noEmit 2>&1); then
        ok "Type-check passed"
    else
        die "Type-check failed. Fix the errors above before building."
    fi
}

# ─── Tests ───────────────────────────────────────────────────────────────────

run_tests() {
    if [[ $SKIP_TESTS -eq 1 ]]; then
        info "Skipping tests (--skip-tests)"
        return 0
    fi

    step "Running tests"
    if (cd "$PROJECT_ROOT" && npm test -- --forceExit 2>&1); then
        ok "All tests passed"
    else
        die "Tests failed. Fix the failures before building."
    fi
}

# ─── Clean ───────────────────────────────────────────────────────────────────

clean_dist() {
    if [[ $CLEAN -eq 1 ]]; then
        step "Cleaning dist/"
        rm -rf "$DIST_DIR"
        ok "Removed $DIST_DIR"
    fi
}

# ─── Compile ─────────────────────────────────────────────────────────────────

compile() {
    step "Compiling TypeScript → dist/"

    local build_start
    build_start=$(date +%s)

    if (cd "$PROJECT_ROOT" && npx tsc 2>&1); then
        ok "Compiled successfully ($(elapsed "$build_start")s)"
    else
        die "Compilation failed. Fix the errors above."
    fi

    # Verify the entry point was produced
    if [[ ! -f "$ENTRY_POINT" ]]; then
        die "Entry point not found at $ENTRY_POINT after compilation."
    fi
}

# ─── Post-compile Fixups ─────────────────────────────────────────────────────

fixup_entry() {
    step "Post-compile verification"

    # Ensure shebang is present at the top of the entry point
    local first_line
    first_line=$(head -1 "$ENTRY_POINT")
    if [[ "$first_line" != "$SHEBANG" ]]; then
        warn "Shebang missing from $ENTRY_POINT — adding it"
        local tmp
        tmp=$(mktemp)
        echo "$SHEBANG" > "$tmp"
        cat "$ENTRY_POINT" >> "$tmp"
        mv "$tmp" "$ENTRY_POINT"
        ok "Shebang added"
    else
        ok "Shebang present"
    fi

    # Ensure the entry point is executable
    if [[ ! -x "$ENTRY_POINT" ]]; then
        chmod +x "$ENTRY_POINT"
        ok "Made $ENTRY_POINT executable"
    else
        ok "Entry point is executable"
    fi
}

# ─── Verify / Create npm Link ───────────────────────────────────────────────

verify_link() {
    step "Verifying npm link"

    local npm_prefix
    npm_prefix=$(npm prefix -g 2>/dev/null)
    local global_bin="${npm_prefix}/bin/diya"
    local global_lib="${npm_prefix}/lib/node_modules/diya"

    # Check if the global link exists
    if [[ -L "$global_bin" ]]; then
        # Resolve where the bin symlink ultimately points
        local link_target
        link_target=$(readlink -f "$global_bin" 2>/dev/null || realpath "$global_bin" 2>/dev/null || echo "")

        local expected_target
        expected_target=$(readlink -f "$ENTRY_POINT" 2>/dev/null || realpath "$ENTRY_POINT" 2>/dev/null || echo "")

        if [[ -n "$link_target" && "$link_target" == "$expected_target" ]]; then
            ok "Global link is correct: diya → $ENTRY_POINT"
            return 0
        else
            warn "Global link exists but points to wrong target"
            warn "  Current:  $link_target"
            warn "  Expected: $expected_target"
            info "Re-linking..."
        fi
    elif [[ -L "$global_lib" ]]; then
        # The lib link exists but the bin link is missing/broken — re-link
        warn "Library link exists but bin link is missing — re-linking"
    else
        info "No global link found — creating one"
    fi

    # Create or fix the link
    if (cd "$PROJECT_ROOT" && npm link 2>&1); then
        ok "npm link created successfully"
    else
        die "npm link failed. You may need to fix permissions on $(npm prefix -g)"
    fi

    # Final verification: can we actually run it?
    if command -v diya &>/dev/null; then
        local linked_version
        linked_version=$(diya --version 2>/dev/null || echo "unknown")
        local pkg_version
        pkg_version=$(node -e "console.log(require('$PKG_JSON').version)" 2>/dev/null)

        if [[ "$linked_version" == "$pkg_version" ]]; then
            ok "Verified: 'diya' command is available (v${pkg_version})"
        else
            ok "'diya' command is available (link version: ${linked_version}, package: ${pkg_version})"
        fi
    else
        warn "'diya' is linked but not found in PATH"
        warn "Add $(npm prefix -g)/bin to your PATH if needed"
    fi
}

unlink_global() {
    step "Removing global npm link"
    if (cd "$PROJECT_ROOT" && npm unlink -g 2>&1); then
        ok "Global link removed"
    else
        warn "npm unlink failed (may already be unlinked)"
    fi
    exit 0
}

# ─── Build Summary ───────────────────────────────────────────────────────────

build_summary() {
    local pkg_version
    pkg_version=$(node -e "console.log(require('$PKG_JSON').version)" 2>/dev/null)

    local file_count
    file_count=$(find "$DIST_DIR" -name '*.js' -not -name '*.map.js' | wc -l | tr -d ' ')

    local dist_size
    dist_size=$(du -sh "$DIST_DIR" 2>/dev/null | cut -f1 | tr -d ' ')

    echo ""
    divider
    echo -e "  ${BOLD}DIYA v${pkg_version} — Build Complete${NC}"
    divider
    echo -e "  Output:     ${CYAN}${DIST_DIR}${NC}"
    echo -e "  Files:      ${file_count} JS files"
    echo -e "  Size:       ${dist_size}"
    echo -e "  Entry:      ${CYAN}${ENTRY_POINT}${NC}"
    echo -e "  CLI:        ${GREEN}diya${NC} (globally linked)"
    divider
    echo ""
}

# ─── Main ────────────────────────────────────────────────────────────────────

main() {
    local total_start
    total_start=$(date +%s)

    echo ""
    echo -e "${BOLD}DIYA Build Script${NC}"
    divider

    # Handle --unlink early exit
    if [[ $UNLINK -eq 1 ]]; then
        unlink_global
    fi

    preflight

    # Handle --link-only early exit
    if [[ $LINK_ONLY -eq 1 ]]; then
        verify_link
        echo ""
        ok "Done ($(elapsed "$total_start")s)"
        exit 0
    fi

    check_deps
    run_lint
    run_tests
    clean_dist
    compile
    fixup_entry
    verify_link
    build_summary

    ok "Build finished in $(elapsed "$total_start")s"
}

main "$@"
