/** The standard names by which a process is told its way out and whom to
 * trust on it (#479): the HTTP(S) proxy (`http_proxy`, `https_proxy`,
 * `all_proxy`, `no_proxy`, in either case) and the certificate authorities
 * an intercepting proxy needs — OpenSSL's and Go's (`SSL_CERT_FILE`,
 * `SSL_CERT_DIR`: git on Linux, gh, curl, uv), Bun's and Node's
 * (`NODE_EXTRA_CA_CERTS`), git's own (`GIT_SSL_CAINFO`, `GIT_SSL_CAPATH`),
 * curl's (`CURL_CA_BUNDLE`) and Python's requests (`REQUESTS_CA_BUNDLE`). */
const networkNames =
  /^(?:(?:http|https|all|no)_proxy|(?:HTTP|HTTPS|ALL|NO)_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|GIT_SSL_CAINFO|GIT_SSL_CAPATH|CURL_CA_BUNDLE|REQUESTS_CA_BUNDLE)$/;

/** The proxy and certificate variables of a process environment, exactly as
 * that process has them: a child started with a closed environment reaches
 * the network the way this process does (#479). Only names that are set;
 * nothing is composed, so without them this is empty and a child's
 * environment is what it was. A proxy URL may carry the operator's own
 * credentials: it goes only to the operator's own processes, never into
 * output. The anonymous clone (`anonymousGitEnvironment`) takes none of
 * it. */
export function networkEnvironmentOf(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const value: Record<string, string> = {};
  for (const [name, entry] of Object.entries(env))
    if (entry !== undefined && networkNames.test(name)) value[name] = entry;
  return value;
}
