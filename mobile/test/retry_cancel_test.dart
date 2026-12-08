import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/controllers/chat_controller.dart';
import 'package:mobile/models/character.dart';
import 'package:mobile/models/chat_message.dart';
import 'package:mobile/pages/chat.dart';
import 'package:mobile/services/api_chat_service.dart';
import 'package:mobile/services/cancel_signal.dart';
import 'package:mobile/services/chat_service.dart';
import 'package:mobile/services/message_filter.dart';
import 'package:mobile/services/retry_policy.dart';
import 'package:mobile/services/retrying_chat_service.dart';
import 'package:mobile/widgets/chat_input.dart';

import 'support/fakes.dart';

/// Timers that only fire when the test says so, and remember their delay.
class ManualTimers {
  final timers = <FakeTimer>[];

  Timer create(Duration duration, void Function() run) {
    final timer = FakeTimer(duration, run);
    timers.add(timer);
    return timer;
  }

  List<Duration> get delays => [for (final t in timers) t.duration];
  FakeTimer get last => timers.last;
}

class FakeTimer implements Timer {
  FakeTimer(this.duration, this._run);
  final Duration duration;
  final void Function() _run;
  bool cancelled = false;
  bool fired = false;

  void fire() {
    fired = true;
    _run();
  }

  @override
  void cancel() => cancelled = true;
  @override
  bool get isActive => !cancelled && !fired;
  @override
  int get tick => fired ? 1 : 0;
}

/// A service whose every attempt is completed by the test.
class StubService implements ChatService {
  final attempts = <Completer<ChatReply>>[];
  final requestIds = <String?>[];
  final signals = <CancelSignal?>[];

  @override
  Future<ChatReply> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
    String? requestId,
    CancelSignal? cancel,
    void Function(RetryEvent event)? onRetry,
  }) {
    requestIds.add(requestId);
    signals.add(cancel);
    final c = Completer<ChatReply>();
    attempts.add(c);
    return c.future;
  }

  void succeed(int i, [String reply = 'Hi!']) =>
      attempts[i].complete(ChatReply(reply: reply));
  void fail(int i, ChatServiceException e) => attempts[i].completeError(e);
}

const timeout = ChatServiceException(ChatErrorKind.timeout);
const offline = ChatServiceException(ChatErrorKind.network);
ChatServiceException http(int status, {Duration? retryAfter}) =>
    ChatServiceException(ChatErrorKind.server,
        statusCode: status, retryAfter: retryAfter);

Future<void> pump() => pumpEventQueue();

void main() {
  late StubService stub;
  late ManualTimers timers;
  late RetryingChatService service;

  setUp(() {
    stub = StubService();
    timers = ManualTimers();
    service = RetryingChatService(stub, timerFactory: timers.create);
  });

  Future<ChatReply> send(CancelSignal signal, {List<RetryEvent>? events}) =>
      service.sendMessage(
        character: testCharacter,
        message: 'hi',
        history: const [],
        requestId: 'req_1',
        cancel: signal,
        onRetry: events?.add,
      );

  /// Captures the outcome without leaving an unhandled error.
  Future<Object> outcome(Future<ChatReply> f) =>
      f.then<Object>((r) => r, onError: (Object e) => e);

  group('retry', () {
    test('1. succeeds on the first attempt without retrying', () async {
      final f = send(CancelSignal());
      stub.succeed(0);
      expect((await f).reply, 'Hi!');
      expect(stub.attempts, hasLength(1));
      expect(timers.timers, isEmpty);
    });

    test('2. timeout then success, with the same request id', () async {
      final events = <RetryEvent>[];
      final f = send(CancelSignal(), events: events);
      stub.fail(0, timeout);
      await pump();
      expect(timers.delays, [const Duration(seconds: 2)]);
      expect(events.single.retryNumber, 1);
      timers.last.fire();
      await pump();
      stub.succeed(1, 'Back!');
      expect((await f).reply, 'Back!');
      expect(stub.requestIds, ['req_1', 'req_1']);
    });

    test('3. many timeouts back off 2,4,8,16,30,30 then succeed', () async {
      final f = send(CancelSignal());
      for (var i = 0; i < 6; i++) {
        stub.fail(i, i.isEven ? timeout : offline);
        await pump();
        timers.last.fire();
        await pump();
      }
      stub.succeed(6);
      expect((await f).reply, 'Hi!');
      expect(timers.delays.map((d) => d.inSeconds), [2, 4, 8, 16, 30, 30]);
      expect(stub.requestIds.toSet(), {'req_1'});
    });

    test('retries every transient HTTP status', () async {
      for (final status in [408, 429, 500, 502, 503, 504]) {
        expect(const RetryPolicy().shouldRetry(http(status)), isTrue,
            reason: '$status');
      }
    });

    test('4. permanent errors stop retries', () async {
      for (final status in [400, 401, 403]) {
        final fresh = StubService();
        final svc = RetryingChatService(fresh, timerFactory: timers.create);
        final f = outcome(svc.sendMessage(
            character: testCharacter, message: 'hi', history: const []));
        fresh.fail(0, http(status));
        final error = await f as ChatServiceException;
        expect(error.statusCode, status);
        expect(fresh.attempts, hasLength(1));
      }
      expect(timers.timers, isEmpty);
    });

    test('5. HTTP 429 respects Retry-After', () async {
      final f = send(CancelSignal());
      stub.fail(0, http(429, retryAfter: const Duration(seconds: 7)));
      await pump();
      expect(timers.delays, [const Duration(seconds: 7)]);
      timers.last.fire();
      await pump();
      stub.succeed(1);
      await f;
    });
  });

  group('cancellation', () {
    test('6. cancel during the initial request', () async {
      final signal = CancelSignal();
      final f = outcome(send(signal));
      await pump();
      signal.cancel();
      final error = await f as ChatServiceException;
      expect(error.kind, ChatErrorKind.cancelled);
      expect(stub.attempts, hasLength(1));
      expect(timers.timers, isEmpty);
    });

    test('7. cancel while waiting between retries; 9. no more requests',
        () async {
      final signal = CancelSignal();
      final f = outcome(send(signal));
      stub.fail(0, timeout);
      await pump();
      expect(timers.last.isActive, isTrue);
      signal.cancel();
      final error = await f as ChatServiceException;
      expect(error.kind, ChatErrorKind.cancelled);
      expect(timers.last.cancelled, isTrue);
      timers.last.fire(); // Even a timer that still fires does nothing.
      await pump();
      expect(stub.attempts, hasLength(1));
    });

    test('8. cancel while a retry is in progress; 10. late reply ignored',
        () async {
      final signal = CancelSignal();
      final f = outcome(send(signal));
      stub.fail(0, offline);
      await pump();
      timers.last.fire();
      await pump();
      expect(stub.attempts, hasLength(2));
      signal.cancel();
      final error = await f as ChatServiceException;
      expect(error.kind, ChatErrorKind.cancelled);
      stub.succeed(1, 'too late'); // Can't be cancelled underneath.
      await pump();
      expect(stub.attempts, hasLength(2));
      expect(timers.timers, hasLength(1));
    });

    test('13. each submission has its own cancel signal', () async {
      final a = CancelSignal();
      final b = CancelSignal();
      final fa = outcome(send(a));
      final fb = send(b);
      a.cancel();
      expect(((await fa) as ChatServiceException).kind,
          ChatErrorKind.cancelled);
      expect(b.isCancelled, isFalse);
      stub.succeed(1, 'for b');
      expect((await fb).reply, 'for b');
    });
  });

  group('ApiChatService transport', () {
    late FakeAdapter adapter;
    late ApiChatService api;

    setUp(() {
      adapter = FakeAdapter((_) async => FakeAdapter.json(backendSuccess('ok')));
      api = ApiChatService(
        baseUrl: 'http://backend.test',
        dio: Dio()..httpClientAdapter = adapter,
      );
    });

    test('Retry-After header is parsed; same Idempotency-Key on retries',
        () async {
      var calls = 0;
      adapter.handler = (_) async {
        calls++;
        if (calls == 1) {
          return ResponseBody.fromString(
            '{"ok":false,"error":{"code":"AI_PROVIDER_ERROR","message":"x"}}',
            429,
            headers: {
              'retry-after': ['7'],
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }
        return FakeAdapter.json(backendSuccess('ok'));
      };
      final retrying = RetryingChatService(api, timerFactory: timers.create);
      final f = retrying.sendMessage(
          character: testCharacter,
          message: 'hi',
          history: const [],
          requestId: 'req_abc');
      await pump();
      expect(timers.delays, [const Duration(seconds: 7)]);
      timers.last.fire();
      expect((await f).reply, 'ok');
      final keys = [
        for (final r in adapter.requests)
          r.options.headers[ApiChatService.idempotencyHeader]
      ];
      expect(keys, ['req_abc', 'req_abc']);
    });

    test('cancelling aborts the in-flight HTTP request', () async {
      final hang = Completer<ResponseBody>();
      adapter.handler = (_) => hang.future;
      final signal = CancelSignal();
      final f = api
          .sendMessage(
              character: testCharacter,
              message: 'hi',
              history: const [],
              cancel: signal)
          .then<Object>((r) => r, onError: (Object e) => e);
      await pump();
      signal.cancel();
      expect(((await f) as ChatServiceException).kind, ChatErrorKind.cancelled);
    });

    test('a response that lands after cancel is dropped', () async {
      final late = Completer<ResponseBody>();
      adapter.handler = (_) => late.future; // Adapter ignores cancellation.
      final signal = CancelSignal();
      final f = api
          .sendMessage(
              character: testCharacter,
              message: 'hi',
              history: const [],
              cancel: signal)
          .then<Object>((r) => r, onError: (Object e) => e);
      await pump();
      signal.cancel();
      late.complete(FakeAdapter.json(backendSuccess('late')));
      expect(((await f) as ChatServiceException).kind, ChatErrorKind.cancelled);
    });
  });

  group('ChatController', () {
    late ChatController controller;

    setUp(() {
      controller = ChatController(
        character: testCharacter,
        chatService: service,
        messageFilter: const InputValidationFilter(),
      );
    });
    tearDown(() => controller.dispose());

    int count(ChatRole role) =>
        controller.messages.where((m) => m.role == role).length;

    test('12. repeated retries add one user message and one reply', () async {
      await controller.send('hello');
      for (var i = 0; i < 3; i++) {
        stub.fail(i, timeout);
        await pump();
        expect(controller.statusText, 'Connection lost. Retrying...');
        expect(controller.isTyping, isTrue);
        timers.last.fire();
        await pump();
      }
      stub.succeed(3, 'finally');
      await pump();
      expect(count(ChatRole.user), 1);
      expect(count(ChatRole.assistant), 1);
      expect(count(ChatRole.notice), 0);
      expect(controller.isTyping, isFalse);
      expect(controller.statusText, isNull);
      expect(stub.requestIds.toSet(), hasLength(1));
    });

    test('cancel stops everything and keeps the user message', () async {
      await controller.send('hello');
      stub.fail(0, offline);
      await pump();
      expect(controller.canCancel, isTrue);

      controller.cancelRequest();
      await pump();
      expect(controller.canCancel, isFalse);
      expect(controller.isTyping, isFalse);
      expect(controller.isBusy, isFalse);
      expect(controller.statusText, 'Retry stopped');
      expect(timers.last.cancelled, isTrue);
      expect(count(ChatRole.user), 1);
      expect(count(ChatRole.notice), 0); // Not a server error.
      expect(stub.attempts, hasLength(1));
    });

    test('cancel during the first request says "Request cancelled"',
        () async {
      await controller.send('hello');
      controller.cancelRequest();
      await pump();
      expect(controller.statusText, 'Request cancelled');
      stub.succeed(0, 'late'); // 10. Late reply must not appear.
      await pump();
      expect(count(ChatRole.assistant), 0);
      expect(count(ChatRole.user), 1);
    });

    test('11 + 13. a new message after cancel is a fresh lifecycle',
        () async {
      await controller.send('first');
      controller.cancelRequest();
      await pump();

      expect(await controller.send('second'), SendOutcome.accepted);
      await pump();
      expect(stub.attempts, hasLength(2));
      expect(stub.requestIds[0], isNot(stub.requestIds[1]));
      expect(stub.signals[0]!.isCancelled, isTrue);
      expect(stub.signals[1]!.isCancelled, isFalse);
      expect(controller.statusText, isNull);

      // The cancelled submission's reply arrives first: ignored.
      stub.succeed(0, 'for first');
      await pump();
      expect(count(ChatRole.assistant), 0);
      expect(controller.isTyping, isTrue);

      // The second one completes normally, retries included.
      stub.fail(1, http(503));
      await pump();
      timers.last.fire();
      await pump();
      stub.succeed(2, 'for second');
      await pump();
      final replies = controller.messages.where((m) => m.isAssistant);
      expect(replies.map((m) => m.text), ['for second']);
      expect(count(ChatRole.user), 2);
    });

    test('permanent error shows an error and restores input', () async {
      await controller.send('hello');
      stub.fail(0, http(403));
      await pump();
      expect(timers.timers, isEmpty);
      expect(controller.canCancel, isFalse);
      expect(controller.isBusy, isFalse);
      expect(count(ChatRole.notice), 1);
    });

    test('disposing cancels the request and timers without updates',
        () async {
      final own = ChatController(
        character: testCharacter,
        chatService: service,
        messageFilter: const InputValidationFilter(),
      );
      await own.send('hello');
      stub.fail(0, timeout);
      await pump();
      own.dispose();
      await pump();
      expect(timers.last.cancelled, isTrue);
      expect(stub.signals.single!.isCancelled, isTrue);
    });
  });

  group('Cancel button', () {
    testWidgets('replaces Send while active and stops the request',
        (tester) async {
      await tester.pumpWidget(MaterialApp(
        home: ChatPage(
          character: testCharacter,
          chatService: service,
        ),
      ));
      await tester.enterText(find.byType(TextField), 'hello');
      await tester.pump();
      await tester.tap(find.byType(SendButton));
      await tester.pump();

      expect(find.byType(CancelButton), findsOneWidget);
      expect(find.byType(SendButton), findsNothing);
      expect(find.bySemanticsLabel('Cancel request'), findsOneWidget);

      stub.fail(0, timeout);
      await tester.pump();
      await tester.pump();
      expect(find.text('Connection lost. Retrying...'), findsOneWidget);

      await tester.tap(find.byType(CancelButton));
      await tester.pump();
      expect(find.byType(SendButton), findsOneWidget);
      expect(find.byType(CancelButton), findsNothing);
      expect(find.text('Retry stopped'), findsOneWidget);
      expect(find.text('hello'), findsOneWidget); // Message kept once.
    });
  });
}
