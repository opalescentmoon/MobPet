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
    assert.deepEqual(Object.keys(spec.paths).sort(), [
      '/api/account/delete',
      '/api/account/email',
      '/api/account/password',
      '/api/auth/login',
      '/api/auth/logout',
      '/api/auth/register',
      '/api/chat',
      '/api/me',
      '/api/me/character',
      '/api/me/character/appearance',
      '/api/me/character/messages',
      '/api/me/push-token',
      '/api/me/settings',
      '/health',
    ]);

    const healthOp = spec.paths['/health']?.get;
    assert.ok(healthOp);
    assert.equal(healthOp.operationId, 'getHealth');

    const chatOp = spec.paths['/api/chat']?.post as {
      operationId: string;
      security?: unknown[];
      parameters: Array<{ name: string; in: string; required?: boolean }>;
      requestBody: { required: boolean; content: Record<string, { schema: { $ref: string } }> };
      responses: Record<string, unknown>;
    };
    assert.ok(chatOp);
    assert.equal(chatOp.operationId, 'sendChatMessage');
    assert.deepEqual(chatOp.security, [{ bearerAuth: [] }]);
    assert.equal(chatOp.requestBody.required, true);
    assert.equal(chatOp.requestBody.content['application/json']?.schema.$ref, '#/components/schemas/ChatRequest');
    assert.ok(
      chatOp.parameters.some((p) => p.name === 'Idempotency-Key' && p.in === 'header' && p.required === false),
      'Idempotency-Key header parameter should be documented',
    );
    assert.deepEqual(
      Object.keys(chatOp.responses).sort(),
      ['200', '400', '401', '409', '413', '429', '500', '502', '503', '504'],
    );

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

  it('documents the account, Bot Profile and User Settings endpoints, even without a database', async () => {
    const res = await makeApp().request('/openapi.json');
    const spec = (await res.json()) as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
      components: { schemas: Record<string, unknown>; securitySchemes: Record<string, { scheme?: string }> };
    };
    type Op = {
      operationId: string;
      security?: unknown[];
      requestBody?: { content: Record<string, { schema: { $ref?: string } }> };
      responses: Record<string, unknown>;
    };
    const op = (path: string, method: string) => spec.paths[path]?.[method] as Op;

    const expected: Array<[string, string, string, boolean]> = [
      ['/api/auth/register', 'post', 'register', false],
      ['/api/auth/login', 'post', 'login', false],
      ['/api/auth/logout', 'post', 'logout', true],
      ['/api/me', 'get', 'getMe', true],
      ['/api/me/character', 'get', 'getBotProfile', true],
      ['/api/me/character', 'patch', 'updateBotProfile', true],
      ['/api/me/character/appearance', 'get', 'getAppearance', true],
      ['/api/me/character/appearance', 'put', 'updateAppearance', true],
      ['/api/me/character/messages', 'get', 'getChatHistory', true],
      ['/api/me/settings', 'get', 'getSettings', true],
      ['/api/me/settings', 'patch', 'updateSettings', true],
      ['/api/me/push-token', 'put', 'registerPushToken', true],
      ['/api/me/push-token', 'delete', 'removePushToken', true],
      ['/api/account/email', 'post', 'changeEmail', true],
      ['/api/account/password', 'post', 'changePassword', true],
      ['/api/account/delete', 'post', 'deleteAccount', true],
    ];
    for (const [path, method, operationId, signedIn] of expected) {
      const o = op(path, method);
      assert.ok(o, `${method.toUpperCase()} ${path} should be documented`);
      assert.equal(o.operationId, operationId);
      assert.equal(Boolean(o.security?.length), signedIn, `${operationId}: bearer auth documented iff required`);
      assert.ok(o.responses['503'], `${operationId}: 503 without a database is documented`);
    }

    // Request bodies come from the validators themselves.
    assert.equal(
      op('/api/me/character', 'patch').requestBody?.content['application/json']?.schema.$ref,
      '#/components/schemas/BotProfileUpdate',
    );
    assert.equal(
      op('/api/me/character/appearance', 'put').requestBody?.content['application/json']?.schema.$ref,
      '#/components/schemas/AppearanceUpdate',
    );
    assert.equal(
      op('/api/account/delete', 'post').requestBody?.content['application/json']?.schema.$ref,
      '#/components/schemas/DeleteAccountRequest',
    );
    for (const name of ['Session', 'BotProfile', 'UserSettings', 'UserSettingsUpdate', 'RegisterRequest', 'LoginRequest', 'Appearance', 'ChatHistory']) {
      assert.ok(spec.components.schemas[name], `missing component schema: ${name}`);
    }
    assert.equal(spec.components.securitySchemes.bearerAuth?.scheme, 'bearer');

    // Documented, but still unavailable without a database.
    const login = await makeApp().request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'bun', password: 'x' }),
    });
    assert.equal(login.status, 503);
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
