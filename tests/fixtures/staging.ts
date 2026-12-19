// Two independent observations, a catalog entry and a confirmed release.
// Synthetic inputs for the display rule only, never a deployment report.
export function notesWithProduction(
  template = "https://{module}.gamma.example",
) {
  const identity = {
    organization: "gamma",
    module: "notes",
    registration: "notes-repository-generation-1",
  };
  return {
    template,
    target: { ...identity, application: true, trial: false },
    production: { ...identity, validUntil: Date.now() + 60_000 },
  };
}
