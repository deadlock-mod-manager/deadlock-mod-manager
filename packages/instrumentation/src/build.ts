export function getServiceBuild(app: string, version: string) {
  const sha = process.env.COMMIT_SHA;
  const revision = sha && /^[a-f0-9]{40}$/.test(sha) ? sha : undefined;
  const release = `${app}@${version}`;
  return {
    build: { version, revision },
    sentryRelease: {
      release: revision ? `${release}+${revision.slice(0, 12)}` : release,
      ...(revision && { initialScope: { tags: { revision } } }),
    },
  };
}
