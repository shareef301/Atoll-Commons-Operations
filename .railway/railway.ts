import { defineRailway, github, project, service } from 'railway/iac';

export default defineRailway(() => {
  const operations = service('Atoll-Commons-Operations', {
    source: github('shareef301/Atoll-Commons-Operations', { branch: 'main', checkSuites: false }),
    build: { builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' },
    replicas: { 'us-west2': 1 },
    deploy: {
      healthcheckPath: '/api/health',
      healthcheckTimeout: 120,
      restartPolicyType: 'ON_FAILURE',
      restartPolicyMaxRetries: 5,
    },
    networking: {
      customDomains: { 'ops.atollcommons.org': { port: 8080 } },
      privateNetworkEndpoint: 'atoll-commons-operations',
    },
  });

  return project('Atoll Commons Operations', {
    resources: [operations],
    // Keep existing and future credentials in Railway's environment settings.
    variables: { managed: false },
  });
});
