import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import type { AIService } from '../src/services/ai/ai.service.js';
import { PlaceholderMessageClassifier } from '../src/services/message-classifier.service.js';

const ai: AIService = { generateReply: async () => 'ok' };

function makeApp() {
  return createApp({
    ai,
    classifier: new PlaceholderMessageClassifier(),
    historyLimit: 20,
    classifierTimeoutMs: 200,
    crisisDefaultLocale: 'id',
    includeUnverifiedCrisisContacts: true,
  });
}

describe('OpenAPI specification & docs', () => {
  it('GET /openapi.json serves an OpenAPI 3.1 document with all routes and schemas', async () => {
    const app = makeApp();
    const res = await app.request('/openapi.json');

    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type')?.includes('application/json'));
    assert.ok(res.headers.get('x-request-id'));

    const spec = (await res.json()) as {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, Record<string, Record<string, unknown>>>;
      components: { schemas: Record<string, Record<string, unknown>> };
    };

    assert.equal(spec.openapi, '3.1.0');
    assert.equal(spec.info.title, 'MobPet Backend API');
    assert.equal(spec.info.version, '1.0.0');

    // Only API paths are documented; documentation endpoints are excluded.
    assert.deepEqual(Object.keys(spec.paths).sort(), ['/api/chat', '/health']);

    const healthOp = spec.paths['/health']?.get;
    assert.ok(healthOp);
    assert.equal(healthOp.operationId, 'getHealth');

    const chatOp = spec.paths['/api/chat']?.post as {
      operationId: string;
      parameters: Array<{ name: string; in: string; required?: boolean }>;
      requestBody: { required: boolean; content: Record<string, { schema: { $ref: string } }> };
      responses: Record<string, unknown>;
    };
    assert.ok(chatOp);
    assert.equal(chatOp.operationId, 'sendChatMessage');
    assert.equal(chatOp.requestBody.required, true);
    assert.equal(chatOp.requestBody.content['application/json']?.schema.$ref, '#/components/schemas/ChatRequest');
    assert.ok(
      chatOp.parameters.some((p) => p.name === 'Idempotency-Key' && p.in === 'header' && p.required === false),
      'Idempotency-Key header parameter should be documented',
    );
    assert.deepEqual(Object.keys(chatOp.responses).sort(), ['200', '400', '409', '500', '502', '504']);

    for (const schemaName of [
      'HealthResponse',
      'ChatRequest',
      'CharacterProfile',
      'ChatTurn',
      'ChatSuccessResponse',
      'SafetyInfo',
      'MessageCategory',
      'CrisisResources',
      'CrisisContact',
      'ChatErrorResponse',
      'ErrorCode',
      'ValidationErrorDetail',
      'SupportFallback',
    ]) {
      assert.ok(spec.components.schemas[schemaName], `missing component schema: ${schemaName}`);
    }

    // Verify styleRules transform preserves input union (string | string[]) in OpenAPI.
    const characterProps = spec.components.schemas.CharacterProfile.properties as Record<
      string,
      { anyOf?: Array<{ type?: string }> }
    >;
    const styleRuleTypes = (characterProps.styleRules?.anyOf ?? []).map((entry) => entry.type).sort();
    assert.deepEqual(styleRuleTypes, ['array', 'string']);
  });

  it('GET /docs serves the Scalar API reference HTML pointing to /openapi.json', async () => {
    const app = makeApp();
    const res = await app.request('/docs');

    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type')?.includes('text/html'));
    assert.ok(res.headers.get('x-request-id'));

    const html = await res.text();
    assert.ok(html.includes('MobPet Backend API Docs'));
    assert.ok(html.includes('/openapi.json'));
  });
});
