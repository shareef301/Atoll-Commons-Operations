import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import test from 'node:test';
import { createRailwayContext, project } from 'railway/iac';
import configure from '../.railway/railway.ts';

await test('Railway builds the operations site and keeps runtime variables outside Git', async () => {
  const config = await configure(createRailwayContext({ environment: 'production' }), project);
  assert.equal(config.variables?.managed, false);
  const operations = config.resources?.flat().find(item => item.name === 'Atoll-Commons-Operations');
  assert.ok(operations?.type === 'service');
  assert.equal(operations.variables, undefined);
  assert.equal(operations.configFile, undefined);
  assert.equal(operations.source?.branch, 'main');
  assert.equal(operations.build?.builder, 'DOCKERFILE');
  assert.equal(operations.build.dockerfilePath, 'Dockerfile');
  await access(operations.build.dockerfilePath);
  assert.equal(operations.deploy?.healthcheckPath, '/api/health');
  await access(`app${operations.deploy.healthcheckPath}/route.ts`);
  assert.equal(operations.deploy.healthcheckTimeout, 120);
  assert.equal(operations.deploy.restartPolicyType, 'ON_FAILURE');
  assert.equal(operations.deploy.restartPolicyMaxRetries, 5);
  assert.deepEqual(operations.deploy.multiRegionConfig, { 'us-west2': { numReplicas: 1 } });
  assert.equal(operations.networking?.customDomains?.['ops.atollcommons.org']?.port, 8080);
});
