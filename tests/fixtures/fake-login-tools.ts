import { chmod, mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Fake gh, composio and wacli that behave like their documented sign-in
// output (decision F19): the device-flow lines of gh without a terminal, the
// `--no-wait` instructions and `--poll` JSON of composio, and wacli's NDJSON
// `--events` on stderr with rotating QR codes. Each waits for the file
// `$HOME/approve` as the operator's action in the browser or on the phone.
// gh also keeps the account's SSH keys (`ssh-key add|delete`, `api
// user/keys`), its token scopes (`--scopes`, `auth refresh`) and answers `api
// meta` and `api user` (the account's id and profile name); a fake `ssh`
// greets the account whose key is registered, as GitHub's `ssh -T` does.
// composio answers as 0.4.3 does without a terminal (read on the CLI with an
// invalid key, 2027-01-01): `$HOME/composio.refused` is a stored key Composio
// refuses, `$HOME/composio.offline` a CLI that does not reach Composio.
// Nothing here reaches a vendor or the network.

export const fakeCodes = Object.freeze({
  gh: "WXYZ-9876",
  composioKey: "PENDINGKEY0123456789abcdef",
  qrFirst: "2@firstref,AAAAnoisekey=,BBBBidentity=,CCCCadv=",
  qrSecond: "2@secondref,AAAAnoisekey=,BBBBidentity=,CCCCadv=",
  pair: "ABCD-EFGH",
});

/** GitHub's published SSH host keys (`https://api.github.com/meta`,
 * `ssh_keys`, read 2026-09-28): public data, the answer of the fake `gh api
 * meta`. */
export const githubHostKeys = Object.freeze([
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl",
  "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEmKSENjQEezOmxkZMy7opKgwFB9nkt5YRrYMjNuG5N87uRgg6CLrbo5wAdT/y6v0mKV0U2w0WZ2YB/++Tpockg=",
  "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQCj7ndNxQowgcQnjshcLrqPEiiphnt+VTTvDP6mHBL9j1aNUkY4Ue1gvwnGLVlOhGeYrnZaMgRK6+PKCUXaDbC7qtbW8gIkhL7aGCsOr/C56SJMy/BCZfxd1nWzAOxSDPgVsmerOBYfNqltV9/hWCqBywINIR+5dIg6JTJ72pcEpEjcYgXkE2YEFXV1JHnsKgbLWNlhScqb2UmyRkQyytRLtL+38TGxkxCflmO+5Z8CSSNY7GidjMIZ7Q4zMjA2n1nGrlTDkzwDCsw+wqFPGQA179cnfGWOWRVruj16z6XyvxvjJwbz0wQZ75XK5tKSb7FNyeIEs4TT4jk+S4dhPeAUC5y+bDYirYgM4GC7uEnztnZyaVWQ7B381AK4Qdrwt51ZqExKbQpTUNn+EjqoTwvqNj4kqx5QUCI0ThS/YkOxJCXmPUWZbhjpCg56i+2aB6CmK2JGhn57K5mj0MNdBXA4/WnwH6XoPWJzK5Nyu2zB3nAZp+S5hpQs+p1vN1/wsjk=",
]);

// A step that hangs while `$HOME/hang.<name>` exists: its helper's pid goes
// to `$HOME/hang.pid`, so a test can see that a cancel killed it (or end the
// hang by killing it: gh's `auth status --json` hangs after its answer). A step
// with `$HOME/slow.<name>` takes that many seconds and then goes on, as a
// slow network would (the Launchpad preview's linking that a person closes
// the dialog on).
const hang = `hang() {
  if [ -f "$HOME/hang.$1" ]; then
    sleep 300 &
    echo $! > "$HOME/hang.pid.tmp"
    mv "$HOME/hang.pid.tmp" "$HOME/hang.pid"
    wait
  fi
  if [ -f "$HOME/slow.$1" ]; then sleep "$(cat "$HOME/slow.$1")"; fi
  return 0
}
`;

// The system's own ssh-keygen, when this runner has one: it only generates
// and reads files under the temporary home it is given with `-f`, and it
// never uses the network.
const systemPath = "/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin";
export const realSshKeygen: string | null = Bun.which("ssh-keygen", {
  PATH: systemPath,
});

const scripts: Record<string, string> = {
  gh: `#!/bin/sh
echo "$@" >> "$HOME/gh.calls"
${hang}
tab=$(printf '\\t')
has() { want="$1"; shift; for a in "$@"; do [ "$a" = "$want" ] && return 0; done; return 1; }
after() { want="$1"; shift; prev=""; for a in "$@"; do if [ "$prev" = "$want" ]; then echo "$a"; return 0; fi; prev="$a"; done; return 1; }
scope() { [ -f "$HOME/gh.scopes" ] && for s in $(cat "$HOME/gh.scopes"); do [ "$s" = "$1" ] && return 0; done; return 1; }
if [ -f "$HOME/gh.broker" ]; then
  # The Organization's brokered gh of a Team Environment (the GitHub App
  # adapter's brokered-gh.mjs): of all \`gh auth\` commands it answers exactly
  # \`auth status --json hosts\`, as the App's bot; this fake refuses
  # everything else.
  [ "$*" = "--version" ] && { echo "gh version 2.97.0 (2026-07-01)"; exit 0; }
  if [ "$*" = "auth status --json hosts" ]; then
    echo '{"hosts":{"github.com":[{"state":"success","active":true,"host":"github.com","login":"lazurio-for-github[bot]","tokenSource":"lazurio-broker-live-proof","scopes":"","gitProtocol":"https"}]}}'
    exit 0
  fi
  echo "Error: this gh command is disabled in a hosted Team Workspace" >&2; exit 1
fi
case "$1" in
--version) echo "gh version 2.101.0 (2026-09-01)"; exit 0;;
auth)
  case "$2" in
  login|refresh)
    if [ -f "$HOME/gh.old" ] && has --clipboard=false "$@"; then echo "unknown flag: --clipboard" >&2; exit 1; fi
    if [ "$2" = refresh ] && [ ! -f "$HOME/gh.state" ]; then echo "not logged in to any hosts" >&2; exit 1; fi
    url="https://github.com/login/device"
    [ -f "$HOME/gh.url" ] && url=$(cat "$HOME/gh.url")
    sleep 300 &
    echo $! > "$HOME/gh.child.tmp"
    mv "$HOME/gh.child.tmp" "$HOME/gh.child"
    echo "! First copy your one-time code: ${fakeCodes.gh}" >&2
    echo "Open this URL to continue in your web browser: $url" >&2
    while [ ! -f "$HOME/approve" ]; do sleep 0.05; done
    rm -f "$HOME/approve"
    kill "$(cat "$HOME/gh.child")" 2>/dev/null
    [ -f "$HOME/gh.fail" ] && exit 1
    if [ "$2" = login ]; then echo octocat > "$HOME/gh.state"; scopes="gist read:org repo"; else scopes=$(cat "$HOME/gh.scopes" 2>/dev/null); fi
    # gh takes --scopes as a comma-separated list (shell only: PATH has no tr).
    # gh.noscopes: the flow completes, but the account grants none of them.
    if [ ! -f "$HOME/gh.noscopes" ] && extra=$(after --scopes "$@"); then old="$IFS"; IFS=,; for s in $extra; do scopes="$scopes $s"; done; IFS="$old"; fi
    echo "$scopes" > "$HOME/gh.scopes"
    echo "✓ Authentication complete." >&2
    exit 0;;
  status)
    # gh 2.81.0 added --json to auth status; $HOME/gh.nojson is an older gh.
    if [ "$3" = "--json" ]; then
      if [ -f "$HOME/gh.nojson" ]; then echo "unknown flag: --json" >&2; echo "Usage:  gh auth status [flags]" >&2; exit 1; fi
      [ "$*" = "auth status --json hosts" ] || { echo "Unknown JSON field" >&2; exit 1; }
      # $HOME/gh.limited: the account's rate limit is used up, and gh's check
      # of the token gets GitHub's 403 (#1223); $HOME/gh.unauthorized: the
      # token is revoked (401). gh calls both an invalid token.
      if [ -f "$HOME/gh.state" ] && [ -f "$HOME/gh.limited" ]; then
        printf '{"hosts":{"github.com":[{"state":"error","error":"HTTP 403: API rate limit exceeded for user ID 583231. If you reach out to GitHub Support for help, please include the request ID 82E2:159193:66F69F:6C4BD8:6AEB0B8A and timestamp 2026-11-23 21:05:00 UTC. (https://api.github.com/)","active":true,"host":"github.com","login":"%s","tokenSource":"keyring","gitProtocol":"ssh"}]}}\n' "$(cat "$HOME/gh.state")"
        exit 0
      fi
      # $HOME/gh.unreachable: gh's check of the token never reached GitHub.
      # The message goes in through %s: bash's printf (macOS /bin/sh) turns
      # a backslash-escaped quote in a format into a bare one, breaking the JSON.
      if [ -f "$HOME/gh.state" ] && [ -f "$HOME/gh.unreachable" ]; then
        printf '{"hosts":{"github.com":[{"state":"error","error":"%s","active":true,"host":"github.com","login":"%s","tokenSource":"keyring","gitProtocol":"ssh"}]}}\n' 'Get \\"https://api.github.com/\\": dial tcp: lookup api.github.com: no such host' "$(cat "$HOME/gh.state")"
        exit 0
      fi
      if [ -f "$HOME/gh.state" ] && [ -f "$HOME/gh.unauthorized" ]; then
        printf '{"hosts":{"github.com":[{"state":"error","error":"HTTP 401: Bad credentials (https://api.github.com/)","active":true,"host":"github.com","login":"%s","tokenSource":"keyring","gitProtocol":"ssh"}]}}\n' "$(cat "$HOME/gh.state")"
        exit 0
      fi
      if [ -f "$HOME/gh.state" ]; then
        scopes=""; for s in $(cat "$HOME/gh.scopes" 2>/dev/null); do scopes="$scopes, $s"; done
        printf '{"hosts":{"github.com":[{"state":"success","active":true,"host":"github.com","login":"%s","tokenSource":"keyring","scopes":"%s","gitProtocol":"ssh"}]}}\n' "$(cat "$HOME/gh.state")" "\${scopes#, }"
      else
        echo '{"hosts":{}}'
      fi
      # Answered as it was when asked, delivered only once it ends: a status
      # read that a sign-out overtakes.
      hang auth-status
      exit 0
    fi
    if [ -f "$HOME/gh.state" ] && [ -f "$HOME/gh.limited" ]; then
      echo "github.com"
      echo "  X Failed to log in to github.com account $(cat "$HOME/gh.state") (keyring)"
      echo "  - Active account: true"
      echo "  - The token in keyring is invalid."
      echo "HTTP 403: API rate limit exceeded for user ID 583231. (https://api.github.com/)" >&2
      exit 1
    fi
    if [ -f "$HOME/gh.state" ]; then
      echo "github.com"
      echo "  ✓ Logged in to github.com account $(cat "$HOME/gh.state") (keyring)"
      echo "  - Active account: true"
      echo "  - Git operations protocol: ssh"
      echo "  - Token: gho_************************************"
      line=""; for s in $(cat "$HOME/gh.scopes" 2>/dev/null); do line="$line, '$s'"; done
      echo "  - Token scopes: \${line#, }"
      exit 0
    fi
    echo "You are not logged into any GitHub hosts. To log in, run: gh auth login" >&2; exit 1;;
  logout) rm -f "$HOME/gh.state" "$HOME/gh.scopes"; echo "✓ Logged out of github.com account octocat" >&2; exit 0;;
  esac;;
api)
  # $HOME/gh.limited: GitHub answers only its rate limit, which it does not
  # count; its content is the reset (Unix seconds), empty for a secondary
  # limit that leaves core requests.
  if [ -f "$HOME/gh.limited" ]; then
    if [ "$2" = rate_limit ]; then
      reset=$(cat "$HOME/gh.limited")
      if [ -n "$reset" ]; then printf '{"resources":{"core":{"limit":5000,"used":5000,"remaining":0,"reset":%s}}}\n' "$reset"; else echo '{"resources":{"core":{"limit":5000,"used":12,"remaining":4988,"reset":1795000000}}}'; fi
      exit 0
    fi
    # gh prints the body of an API error on stdout, its line on stderr.
    echo '{"message":"API rate limit exceeded for user ID 583231.","documentation_url":"https://docs.github.com/rest/overview/resources-in-the-rest-api#rate-limiting","status":"403"}'
    echo "gh: API rate limit exceeded for user ID 583231. (HTTP 403)" >&2; exit 1
  fi
  case "$2" in
  meta)
    hang api-meta
    # $HOME/gh.meta.fail: GitHub's API cannot be reached.
    [ -f "$HOME/gh.meta.fail" ] && { echo "error connecting to api.github.com" >&2; exit 1; }
    if [ -f "$HOME/gh.meta" ]; then cat "$HOME/gh.meta"; else echo '${JSON.stringify(githubHostKeys)}'; fi
    exit 0;;
  user)
    # $HOME/gh.nouser: GitHub does not answer; $HOME/gh.user: its answer;
    # $HOME/gh.user.fill: appended to ~/.gitconfig while GitHub answers (the
    # person, or another process, sets git's identity meanwhile).
    [ -f "$HOME/gh.nouser" ] && { echo "HTTP 502: Bad Gateway (https://api.github.com/user)" >&2; exit 1; }
    [ -f "$HOME/gh.user.fill" ] && cat "$HOME/gh.user.fill" >> "$HOME/.gitconfig"
    if [ -f "$HOME/gh.user" ]; then cat "$HOME/gh.user"; else printf '{"login":"%s","id":583231,"name":"The Octocat"}\n' "$(cat "$HOME/gh.state")"; fi
    exit 0;;
  "user/keys?per_page=100")
    # $HOME/gh.keys.fail: GitHub does not answer the list.
    [ -f "$HOME/gh.keys.fail" ] && { echo "HTTP 502: Bad Gateway (https://api.github.com/user/keys)" >&2; exit 1; }
    scope admin:public_key || scope read:public_key || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
    printf '['; sep=""
    if [ -f "$HOME/gh.keys" ]; then
      while IFS="$tab" read -r id title key; do printf '%s{"id":%s,"key":"%s","title":"%s"}' "$sep" "$id" "$key" "$title"; sep=","; done < "$HOME/gh.keys"
    fi
    echo ']'; exit 0;;
  esac;;
ssh-key)
  case "$2" in
  add)
    hang ssh-key-add
    scope admin:public_key || scope write:public_key || { printf 'HTTP 404: Not Found (https://api.github.com/user/keys)\\nThis API operation needs the "admin:public_key" scope. To request it, run:  gh auth refresh -h github.com -s admin:public_key\\n' >&2; exit 1; }
    read -r t k rest < "$3"; key="$t $k"
    if [ -f "$HOME/gh.foreign" ] && grep -qxF "$key" "$HOME/gh.foreign"; then printf 'HTTP 422: Validation Failed (https://api.github.com/user/keys)\\nkey is already in use\\n' >&2; exit 1; fi
    if [ -f "$HOME/gh.keys" ] && cut -f3 "$HOME/gh.keys" | grep -qxF "$key"; then echo "✓ Public key already exists on your account" >&2; exit 0; fi
    title=$(after --title "$@")
    id=$(( $(cat "$HOME/gh.nextid" 2>/dev/null || echo 100) + 1 )); echo "$id" > "$HOME/gh.nextid"
    printf '%s\\t%s\\t%s\\n' "$id" "$title" "$key" >> "$HOME/gh.keys"
    echo "✓ Public key added to your account" >&2; exit 0;;
  delete)
    has --yes "$@" || { echo "--yes required when not running interactively" >&2; exit 1; }
    scope admin:public_key || { echo "HTTP 404: Not Found" >&2; exit 1; }
    grep -v "^$3$tab" "$HOME/gh.keys" > "$HOME/gh.keys.tmp"; mv "$HOME/gh.keys.tmp" "$HOME/gh.keys"; exit 0;;
  esac;;
esac
exit 1
`,
  // OpenSSH offers the default keys in the order rsa, ecdsa, ed25519; the
  // first registered one decides which account GitHub greets.
  ssh: `#!/bin/sh
echo "$@" >> "$HOME/ssh.calls"
${hang}
hang ssh
# $HOME/ssh.unreachable: no route to GitHub at all (a network without it).
[ -f "$HOME/ssh.unreachable" ] && { echo "ssh: connect to host github.com port 22: Network is unreachable" >&2; exit 255; }
grep -qF "${githubHostKeys[0]?.split(" ")[1]}" "$HOME/.ssh/known_hosts" 2>/dev/null || { echo "Host key verification failed." >&2; exit 255; }
# -v: the debug lines OpenSSH writes for each key it offers and the one the
# server accepts, with the key's fingerprint.
verbose=0
for arg in "$@"; do [ "$arg" = "-v" ] && verbose=1; done
# $HOME/ssh.refusals: GitHub in an incident refuses that many connections
# more with "Permission denied", whatever the key, then answers again.
refuse=0
if [ -f "$HOME/ssh.refusals" ]; then
  left=$(cat "$HOME/ssh.refusals")
  if [ "$left" -gt 0 ]; then echo $((left - 1)) > "$HOME/ssh.refusals"; refuse=1; fi
fi
for name in id_rsa id_ecdsa id_ed25519; do
  pub="$HOME/.ssh/$name.pub"
  [ -f "$pub" ] || continue
  # $HOME/ssh.unoffered: keys ssh does not offer (a private key it refuses
  # to load, a configuration that leaves it out), one name a line.
  [ -f "$HOME/ssh.unoffered" ] && grep -qxF "$name" "$HOME/ssh.unoffered" && continue
  read -r t k rest < "$pub"; key="$t $k"
  fingerprint=""
  [ "$verbose" = 1 ] && fingerprint=$("${realSshKeygen ?? "ssh-keygen"}" -lf "$pub" | cut -d' ' -f2)
  [ "$verbose" = 1 ] && echo "debug1: Offering public key: $HOME/.ssh/$name $t $fingerprint" >&2
  [ "$refuse" = 1 ] && continue
  if [ -f "$HOME/gh.foreign" ] && grep -qxF "$key" "$HOME/gh.foreign"; then echo "Hi someone-else! You've successfully authenticated, but GitHub does not provide shell access." >&2; exit 1; fi
  if [ ! -f "$HOME/ssh.fail" ] && [ -f "$HOME/gh.keys" ] && cut -f3 "$HOME/gh.keys" | grep -qxF "$key"; then
    [ "$verbose" = 1 ] && echo "debug1: Server accepts key: $HOME/.ssh/$name $t $fingerprint" >&2
    echo "Hi octocat! You've successfully authenticated, but GitHub does not provide shell access." >&2; exit 1
  fi
done
echo "git@github.com: Permission denied (publickey)." >&2
exit 255
`,
  composio: `#!/bin/sh
echo "$@" >> "$HOME/composio.calls"
case "$1" in
--version) echo "0.3.1"; exit 0;;
login)
  if [ "$2" = "--no-wait" ]; then
    if [ -f "$HOME/composio.hang" ]; then
      echo $$ > "$HOME/composio.first.tmp"
      mv "$HOME/composio.first.tmp" "$HOME/composio.first"
      while :; do sleep 0.05; done
    fi
    # With any key stored the CLI takes itself for signed in and, without a
    # terminal, says nothing at all.
    [ -f "$HOME/.composio/user" ] && exit 0
    url="https://dashboard.composio.dev/?cliKey=${fakeCodes.composioKey}"
    [ -f "$HOME/composio.url" ] && url=$(cat "$HOME/composio.url")
    mkdir -p "$HOME/.composio"
    echo "$url" > "$HOME/.composio/pending-login-session.json"
    printf 'Open this URL in your browser to log in:\\n\\n  %s\\n\\nThen run this command to complete login:\\n\\n  composio login --poll\\n' "$url"
    exit 0
  fi
  if [ "$2" = "--poll" ]; then
    while [ ! -f "$HOME/approve" ]; do sleep 0.05; done
    echo op@example.com > "$HOME/.composio/user"
    rm -f "$HOME/.composio/pending-login-session.json"
    echo '{"email":"op@example.com","current_org":{"id":"org_1","name":"First"},"organizations":[]}'
    exit 0
  fi;;
whoami)
  # No key: nothing without a terminal. A key Composio refuses and a CLI that
  # does not reach Composio answer the same, without an email.
  if [ -f "$HOME/.composio/user" ] && { [ -f "$HOME/composio.refused" ] || [ -f "$HOME/composio.offline" ]; }; then
    echo '{"account_type":"human","email":null,"current_org_name":null,"enhanced_controls_enabled":null}'
  elif [ -f "$HOME/.composio/user" ]; then
    org=First; [ -f "$HOME/.composio/org" ] && org=$(cat "$HOME/.composio/org")
    echo "{\\"account_type\\":\\"human\\",\\"email\\":\\"op@example.com\\",\\"current_org_name\\":\\"$org\\",\\"enhanced_controls_enabled\\":null}"
  fi
  exit 0;;
orgs)
  if [ "$2" = "list" ]; then
    [ -f "$HOME/.composio/user" ] || exit 0
    [ -f "$HOME/composio.offline" ] && { printf '💥  services/HttpServerError  • \\nCaused by: Unable to connect. Is the computer able to access the url? \\n' >&2; exit 1; }
    [ -f "$HOME/composio.refused" ] && { printf '💥  services/HttpServerError  • \\nCaused by: 401 {"error":{"message":"Invalid or revoked user API key","code":2113,"slug":"UserApiKey_Unauthorized","status":401}} \\n' >&2; exit 1; }
    cur=org_1; [ "$(cat "$HOME/.composio/org" 2>/dev/null)" = Second ] && cur=org_2
    if [ $cur = org_1 ]; then a=true; b=false; else a=false; b=true; fi
    echo "[{\\"id\\":\\"org_1\\",\\"name\\":\\"First\\",\\"is_selected_global_org\\":$a},{\\"id\\":\\"org_2\\",\\"name\\":\\"Second\\",\\"is_selected_global_org\\":$b}]"
    exit 0
  fi
  if [ "$2" = "switch" ] && [ "$3" = "--org-id" ]; then
    [ "$4" = org_2 ] && echo Second > "$HOME/.composio/org"
    [ "$4" = org_1 ] && echo First > "$HOME/.composio/org"
    echo "{\\"scope\\":\\"global\\",\\"org_id\\":\\"$4\\"}"
    exit 0
  fi;;
logout)
  # $HOME/composio.logout.fail: the CLI cannot remove what it stored.
  [ -f "$HOME/composio.logout.fail" ] && exit 1
  rm -f "$HOME/.composio/user" "$HOME/composio.refused"; exit 0;;
esac
exit 1
`,
  wacli: `#!/bin/sh
echo "$@" >> "$HOME/wacli.calls"
case "$1" in
--version) echo "wacli 0.19.0"; exit 0;;
auth)
  case "$2" in
  status)
    if [ -f "$HOME/.wacli/paired" ]; then echo '{"success":true,"data":{"authenticated":true,"linked_jid":"420123456789@s.whatsapp.net","phone":"420123456789"},"error":null}'
    else echo '{"success":true,"data":{"authenticated":false},"error":null}'; fi
    exit 0;;
  logout) rm -f "$HOME/.wacli/paired"; exit 0;;
  esac
  sleep 300 &
  echo $! > "$HOME/wacli.child.tmp"
  mv "$HOME/wacli.child.tmp" "$HOME/wacli.child"
  if [ "$5" = "--phone" ]; then
    echo '{"event":"auth_starting","ts":1}' >&2
    echo '{"event":"pair_code","data":{"phone":"420123456789","code":"${fakeCodes.pair}"},"ts":2}' >&2
  else
    echo '{"event":"auth_starting","ts":1}' >&2
    echo '{"event":"qr_code","data":{"code":"${fakeCodes.qrFirst}"},"ts":2}' >&2
    while [ ! -f "$HOME/rotate" ] && [ ! -f "$HOME/approve" ]; do sleep 0.05; done
    echo '{"event":"qr_code","data":{"code":"${fakeCodes.qrSecond}"},"ts":3}' >&2
  fi
  while [ ! -f "$HOME/approve" ]; do sleep 0.05; done
  mkdir -p "$HOME/.wacli"
  touch "$HOME/.wacli/paired"
  echo '{"event":"connected","ts":4}' >&2
  echo '{"event":"progress","data":{"messages_synced":12},"ts":5}' >&2
  while [ ! -f "$HOME/synced" ]; do sleep 0.05; done
  kill "$(cat "$HOME/wacli.child")" 2>/dev/null
  echo "Authenticated. Messages stored: 12"
  exit 0;;
esac
exit 1
`,
};

/** The system's own git, when this runner has one: behind the wrapper of
 * `fakeLoginTools(…, { git: true })` it reads and writes only the
 * configuration under the temporary home. */
export const realGit: string | null = Bun.which("git", { PATH: systemPath });

/** A private home with a bin directory holding the named fake tools, a fake
 * `ssh` and, when the system has one, `ssh-keygen` (the real one behind a
 * wrapper that records its calls and can hang). The PATH is that bin
 * directory and a private directory of linked utilities: no system
 * directory, so a runner's own gh or ssh is never found. With `git`, the
 * system's git behind a wrapper that records its calls in `git.calls`, takes
 * its system configuration from `$HOME/system.gitconfig` (never the
 * runner's) and, while `$HOME/git.readonly` exists, refuses every write
 * (or, when the file names a key, every write of that key). */
export async function fakeLoginTools(
  home: string,
  tools: readonly ("gh" | "composio" | "wacli")[] = ["gh", "composio", "wacli"],
  options: Readonly<{ git?: boolean }> = {},
): Promise<string> {
  const bin = join(home, ".local", "bin");
  await mkdir(bin, { recursive: true });
  for (const tool of [...tools, "ssh"]) {
    const script = join(bin, tool);
    await writeFile(script, scripts[tool] as string);
    await chmod(script, 0o755);
  }
  if (realSshKeygen !== null) {
    const wrapper = join(bin, "ssh-keygen");
    await writeFile(
      wrapper,
      `#!/bin/sh\necho "$@" >> "$HOME/ssh-keygen.calls"\n${hang}hang ssh-keygen\nexec "${realSshKeygen}" "$@"\n`,
    );
    await chmod(wrapper, 0o755);
  }
  if (options.git === true && realGit !== null) {
    const wrapper = join(bin, "git");
    await writeFile(
      wrapper,
      `#!/bin/sh\necho "$@" >> "$HOME/git.calls"\nexport GIT_CONFIG_SYSTEM="$HOME/system.gitconfig"\nrefuse() { echo "error: could not lock config file" >&2; exit 255; }\nif [ -f "$HOME/git.readonly" ]; then only=$(cat "$HOME/git.readonly"); case " $* " in *" --get "*) ;; *) [ -z "$only" ] && refuse; case " $* " in *" $only "*) refuse;; esac;; esac; fi\nexec "${realGit}" "$@"\n`,
    );
    await chmod(wrapper, 0o755);
  }
  const utilities = join(home, ".local", "utilities");
  await mkdir(utilities, { recursive: true });
  for (const name of [
    "cat",
    "cut",
    "grep",
    "mkdir",
    "mv",
    "rm",
    "sleep",
    "touch",
  ]) {
    const found = Bun.which(name, { PATH: systemPath });
    if (found) await symlink(found, join(utilities, name));
  }
  return [bin, utilities].join(":");
}
