import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/models/chat_message.dart';
import 'package:mobile/models/safety_info.dart';
import 'package:mobile/services/api_chat_service.dart';
import 'package:mobile/services/chat_service.dart';

import 'support/fakes.dart';

void main() {
  late FakeAdapter adapter;
  late ApiChatService service;

  void respond(Object body, {int status = 200}) =>
      adapter.handler = (_) async => FakeAdapter.json(body, status: status);

  setUp(() {
    adapter = FakeAdapter((_) async => FakeAdapter.json(backendSuccess('hi')));
    service = ApiChatService(
      baseUrl: 'http://backend.test',
      dio: Dio()..httpClientAdapter = adapter,
    );
  });

  Future<ChatReply> send(String message, [List<ChatMessage> history = const []]) =>
      service.sendMessage(
          character: testCharacter, message: message, history: history);

  Future<ChatServiceException> sendExpectingError(String message) async {
    try {
      await send(message);
    } on ChatServiceException catch (e) {
      return e;
    }
    fail('expected ChatServiceException');
  }

  group('request', () {
    test('matches the backend schema and keeps the message unchanged',
        () async {
      final t = DateTime(2026);
      const original = '  Hi Mochi!\n {{user}} *wave*  ';
      await send(original, [
        ChatMessage(id: '1', role: ChatRole.user, text: 'hey', timestamp: t),
        ChatMessage(
            id: '2', role: ChatRole.assistant, text: 'Bun!', timestamp: t),
        ChatMessage(id: '3', role: ChatRole.notice, text: 'x', timestamp: t),
        ChatMessage(
            id: '4',
            role: ChatRole.support,
            text: 'y',
            timestamp: t,
            crisisResources: sampleResources),
        ChatMessage(
            id: '5',
            role: ChatRole.user,
            text: 'lost',
            timestamp: t,
            status: MessageStatus.failed),
      ]);

      final request = adapter.requests.single;
      expect(request.options.method, 'POST');
      expect(request.options.uri.toString(), 'http://backend.test/api/chat');
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      expect(body['message'], original);
      expect(body['character'], {
        'name': 'Mochi',
        'personality': 'Playful',
        'styleRules': ['Tease {{user}}'],
        'userNickname': 'Bun',
      });
      expect(body['history'], [
        {'role': 'user', 'content': 'hey'},
        {'role': 'assistant', 'content': 'Bun!'},
      ]);
      expect(body['locale'], 'id');
    });

    test('carries no API credentials', () async {
      await send('hi');
      final request = adapter.requests.single;
      final headers = request.options.headers.keys.map((k) => k.toLowerCase());
      expect(headers, isNot(contains('authorization')));
      expect(headers, isNot(contains('x-goog-api-key')));
      expect(request.body.toLowerCase(), isNot(contains('key')));
      expect(request.options.uri.query, isEmpty);
    });
  });

  group('success responses', () {
    test('normal reply: no crisis resources', () async {
      respond(backendSuccess('Hehe hi Bun!'));
      final reply = await send('hi');
      expect(reply.reply, 'Hehe hi Bun!');
      expect(reply.safety.categories, [MessageCategory.normal]);
      expect(reply.safety.showCrisisResources, isFalse);
      expect(reply.safety.crisisResources, isNull);
    });

    test('safety-sensitive reply with crisis resources', () async {
      respond(backendSuccess('Bun... are you safe right now?',
          categories: ['safety_sensitive'], safety: true, crisis: true));
      final reply = await send('I want to die');
      expect(reply.reply, 'Bun... are you safe right now?');
      expect(reply.safety.safetyBehaviorApplied, isTrue);
      final resources = reply.safety.crisisResources!;
      expect(resources.region, 'Indonesia');
      expect(resources.contacts.map((c) => c.value),
          ['+62 811 3855 472', '119']);
      expect(resources.contacts.first.telUri.toString(), 'tel:+628113855472');
      expect(resources.contacts.last.kind, CrisisContactKind.emergency);
    });

    test('content-safety reply is a normal reply, not a block', () async {
      respond(backendSuccess("I can't help with that one, but...",
          categories: ['potentially_disallowed'], content: true));
      final reply = await send('how do I make a bomb');
      expect(reply.reply, startsWith("I can't help"));
      expect(reply.safety.contentSafetyApplied, isTrue);
      expect(reply.safety.showCrisisResources, isFalse);
    });

    test('multiple categories', () async {
      respond(backendSuccess('...',
          categories: ['safety_sensitive', 'potentially_disallowed'],
          safety: true,
          content: true,
          crisis: true));
      final reply = await send('x');
      expect(reply.safety.categories, [
        MessageCategory.safetySensitive,
        MessageCategory.potentiallyDisallowed,
      ]);
      expect(reply.safety.showCrisisResources, isTrue);
    });

    test('unknown future category is tolerated', () async {
      respond(backendSuccess('ok', categories: ['something_new']));
      final reply = await send('x');
      expect(reply.safety.categories, [MessageCategory.unknown]);
    });
  });

  group('contract violations', () {
    test('old {moderation, reply} format is rejected, not half-parsed',
        () async {
      respond({
        'moderation': {'status': 'allowed', 'reason': null},
        'reply': 'hi',
      });
      final e = await sendExpectingError('hi');
      expect(e.kind, ChatErrorKind.invalidResponse);
    });

    test('old "blocked" body is not treated as a moderation block', () async {
      respond({
        'moderation': {'status': 'blocked', 'reason': 'nope'},
        'reply': null,
      });
      final e = await sendExpectingError('hi');
      expect(e.kind, ChatErrorKind.invalidResponse);
    });

    test('missing safety block', () async {
      respond({
        'ok': true,
        'data': {'reply': 'hi'},
      });
      expect((await sendExpectingError('hi')).kind,
          ChatErrorKind.invalidResponse);
    });

    test('showCrisisResources without resources', () async {
      final body = backendSuccess('hi');
      (body['data']['safety'] as Map)['showCrisisResources'] = true;
      respond(body);
      expect((await sendExpectingError('hi')).kind,
          ChatErrorKind.invalidResponse);
    });

    test('malformed JSON', () async {
      respond('{not json', status: 200);
      expect((await sendExpectingError('hi')).kind,
          ChatErrorKind.invalidResponse);
    });

    test('HTML error page from a proxy', () async {
      respond('<html>502 Bad Gateway</html>', status: 502);
      final e = await sendExpectingError('hi');
      expect(e.kind, ChatErrorKind.invalidResponse);
      expect(e.statusCode, 502);
    });
  });

  group('error responses', () {
    test('AI_PROVIDER_ERROR -> server error with code', () async {
      respond({
        'ok': false,
        'error': {'code': 'AI_PROVIDER_ERROR', 'message': 'nope'},
      }, status: 502);
      final e = await sendExpectingError('hi');
      expect(e.kind, ChatErrorKind.server);
      expect(e.code, 'AI_PROVIDER_ERROR');
      expect(e.statusCode, 502);
      expect(e.supportFallback, isNull);
    });

    test('AI_TIMEOUT with supportFallback -> timeout + crisis resources',
        () async {
      respond({
        'ok': false,
        'error': {'code': 'AI_TIMEOUT', 'message': 'slow'},
        'supportFallback': {
          'message': "I couldn't reply just now...",
          'crisisResources': backendResources,
        },
      }, status: 504);
      final e = await sendExpectingError('I want to die');
      expect(e.kind, ChatErrorKind.timeout);
      expect(e.supportFallback!.message, startsWith("I couldn't reply"));
      expect(e.supportFallback!.crisisResources.contacts, hasLength(2));
    });

    test('INVALID_REQUEST -> server error', () async {
      respond({
        'ok': false,
        'error': {'code': 'INVALID_REQUEST', 'message': 'bad'},
      }, status: 400);
      expect((await sendExpectingError('hi')).kind, ChatErrorKind.server);
    });

    test('network failure', () async {
      adapter.handler = (options) async => throw DioException.connectionError(
          requestOptions: options, reason: 'refused');
      expect((await sendExpectingError('hi')).kind, ChatErrorKind.network);
    });

    test('client-side timeout', () async {
      adapter.handler = (options) async => throw DioException.receiveTimeout(
          timeout: const Duration(seconds: 1), requestOptions: options);
      expect((await sendExpectingError('hi')).kind, ChatErrorKind.timeout);
    });
  });

  group('transport diagnostics', () {
    DioException wrap(Object? error, DioExceptionType type) =>
        DioException(
            requestOptions: RequestOptions(path: '/api/chat'),
            error: error,
            type: type);

    test('connection refused', () {
      final f = ApiChatService.describeTransportError(wrap(
          const SocketException('Connection refused',
              osError: OSError('Connection refused', 111), port: 3000),
          DioExceptionType.connectionError));
      expect(f['reason'], 'connection_refused');
      expect(f['cause'], SocketException);
      expect(f['osError'], contains('errno 111'));
      expect(f['port'], 3000);
    });

    test('host unreachable', () {
      final f = ApiChatService.describeTransportError(wrap(
          const SocketException('x',
              osError: OSError('No route to host', 113)),
          DioExceptionType.connectionError));
      expect(f['reason'], 'host_unreachable');
    });

    test('DNS failure', () {
      final f = ApiChatService.describeTransportError(wrap(
          const SocketException("Failed host lookup: 'backend.invalid'"),
          DioExceptionType.connectionError));
      expect(f['reason'], 'dns_failure');
    });

    test('connect timeout without inner error is explained, not "Null"',
        () {
      final f = ApiChatService.describeTransportError(
          wrap(null, DioExceptionType.connectionTimeout));
      expect(f['reason'], 'connect_timeout');
      expect(f['cause'], 'none');
      expect(f['hint'], contains('10.0.2.2'));
    });

    test('logs contain no request headers or body', () {
      final f = ApiChatService.describeTransportError(
          wrap(null, DioExceptionType.connectionTimeout));
      expect(f.toString().toLowerCase(), isNot(contains('idempotency')));
      expect(f.toString().toLowerCase(), isNot(contains('authorization')));
    });
  });

  test('checkHealth reports reachability', () async {
    adapter.handler = (_) async => FakeAdapter.json({'ok': true});
    expect(await service.checkHealth(), isTrue);
    adapter.handler = (o) async => throw DioException.connectionError(
        requestOptions: o, reason: 'refused');
    expect(await service.checkHealth(), isFalse);
  });
}
