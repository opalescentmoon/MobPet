import 'dart:async';
import 'dart:convert';
import 'dart:io' show HandshakeException, HttpDate, SocketException;

import 'package:dio/dio.dart';

import '../models/character.dart';
import '../models/chat_message.dart';
import '../models/safety_info.dart';
import 'cancel_signal.dart';
import 'chat_log.dart';
import 'chat_service.dart';

/// [ChatService] backed by the Hono backend (`POST /api/chat`).
///
/// Contract (see backend/README.md):
///
/// request:  { message, character: {name, ...}, history: [{role, content}], locale }
/// success:  { ok: true,  data: { reply, safety: SafetyInfo } }
/// error:    { ok: false, error: { code, message }, supportFallback? }
///
/// No API key lives in the app: the backend holds the Gemma credentials.
class ApiChatService implements ChatService {
  ApiChatService({
    required String baseUrl,
    this.locale = 'id',
    this.historyLimit = 40,
    this.authToken,
    this.onUnauthorized,
    Dio? dio,
    Duration connectTimeout = const Duration(seconds: 10),
    // A bit longer than the backend's own AI timeout (30s), so the backend's
    // friendlier AI_TIMEOUT error normally arrives first.
    Duration receiveTimeout = const Duration(seconds: 45),
  }) : _dio = dio ??
            Dio(BaseOptions(
              baseUrl: baseUrl,
              connectTimeout: connectTimeout,
              sendTimeout: connectTimeout,
              receiveTimeout: receiveTimeout,
            )) {
    if (dio != null) _dio.options.baseUrl = baseUrl;
    // Read the body ourselves so malformed JSON and any status code are
    // handled in one place below.
    _dio.options
      ..responseType = ResponseType.plain
      ..validateStatus = ((_) => true)
      ..contentType = Headers.jsonContentType;
  }

  final Dio _dio;

  /// Picks the region for crisis contacts on the backend.
  final String locale;

  /// Most recent turns sent as history (the backend trims further).
  final int historyLimit;

  /// The signed-in session, if any. With a session the backend ignores the
  /// `character` in the body and uses the saved Bot Profile instead.
  final String? Function()? authToken;

  /// Called when a signed-in request is refused with 401 (session ended).
  final void Function()? onUnauthorized;

  static const _path = '/api/chat';

  /// Header the backend uses to deduplicate retries of one submission.
  static const idempotencyHeader = 'Idempotency-Key';

  /// The exact JSON body for a request. Exposed for tests.
  Map<String, dynamic> buildRequestBody({
    required Character character,
    required String message,
    required List<ChatMessage> history,
  }) {
    final turns = history.where((m) => m.isConversationTurn).toList();
    final recent = turns.length > historyLimit
        ? turns.sublist(turns.length - historyLimit)
        : turns;
    return {
      'message': message, // Unchanged: no trimming or rewriting.
      'character': character.toProfileJson(),
      'history': [
        for (final m in recent)
          {'role': m.isUser ? 'user' : 'assistant', 'content': m.text},
      ],
      'locale': locale,
    };
  }

  /// A single attempt. Retrying is [RetryingChatService]'s job.
  @override
  Future<ChatReply> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
    String? requestId,
    CancelSignal? cancel,
    void Function(RetryEvent event)? onRetry,
  }) async {
    const cancelled = ChatServiceException.cancelled();
    if (cancel?.isCancelled ?? false) throw cancelled;

    // Bridge our signal to Dio so the in-flight HTTP request is aborted.
    final token = CancelToken();
    unawaited(cancel?.whenCancelled.then((_) {
      if (!token.isCancelled) token.cancel('cancelled by user');
    }));

    final clock = Stopwatch()..start();
    final host = _dio.options.baseUrl;
    final session = authToken?.call();
    chatLog('http_started', {'requestId': requestId, 'baseUrl': host});
    final Response<String> response;
    try {
      response = await _dio.post<String>(
        _path,
        data: jsonEncode(buildRequestBody(
          character: character,
          message: message,
          history: history,
        )),
        cancelToken: token,
        options: Options(headers: {
          idempotencyHeader: ?requestId,
          if (session != null) 'Authorization': 'Bearer $session',
        }),
      );
    } on DioException catch (e) {
      if (cancel?.isCancelled ?? false) throw cancelled;
      chatLog('http_failed', {
        'requestId': requestId,
        'type': e.type.name,
        'ms': clock.elapsedMilliseconds,
        'baseUrl': host,
        ...describeTransportError(e),
      });
      throw _fromDioException(e);
    }
    // Even if the transport couldn't abort, a cancelled result is dropped.
    if (cancel?.isCancelled ?? false) throw cancelled;

    final status = response.statusCode ?? 0;
    if (status == 401 && session != null) onUnauthorized?.call();
    chatLog('http_response', {
      'requestId': requestId,
      'status': status,
      'ms': clock.elapsedMilliseconds,
      'bytes': response.data?.length,
    });
    final retryAfter = _parseRetryAfter(response.headers.value('retry-after'));
    final json = _decode(response.data, status, retryAfter);

    try {
      if (status >= 200 && status < 300 && json['ok'] == true) {
        return _parseSuccess(json);
      }
      throw _parseError(json, status, retryAfter);
    } on ChatServiceException catch (e) {
      chatLog('response_error', {
        'requestId': requestId,
        'kind': e.kind.name,
        'code': e.code,
        'status': status,
      });
      rethrow;
    }
  }

  /// Debug aid: `GET /health`, logged as `chat.health_ok` or
  /// `chat.health_failed` with the transport reason. Never throws.
  Future<bool> checkHealth() async {
    final clock = Stopwatch()..start();
    try {
      final response = await _dio.get<String>('/health');
      final ok = response.statusCode == 200;
      chatLog(ok ? 'health_ok' : 'health_failed', {
        'baseUrl': _dio.options.baseUrl,
        'status': response.statusCode,
        'ms': clock.elapsedMilliseconds,
      });
      return ok;
    } on DioException catch (e) {
      chatLog('health_failed', {
        'baseUrl': _dio.options.baseUrl,
        'type': e.type.name,
        'ms': clock.elapsedMilliseconds,
        ...describeTransportError(e),
      });
      return false;
    }
  }

  /// Log fields explaining a transport failure: a short `reason`, the
  /// underlying exception, OS error and the address that was dialled.
  /// Contains no headers, body or credentials.
  static Map<String, Object?> describeTransportError(DioException e) {
    final inner = e.error;
    final fields = <String, Object?>{
      'cause': inner?.runtimeType ?? 'none',
    };
    String reason;
    if (inner is SocketException) {
      final os = inner.osError;
      final code = os?.errorCode;
      final text = '${inner.message} ${os?.message ?? ''}'.toLowerCase();
      fields['osError'] = os == null ? null : '"${os.message}" (errno $code)';
      fields['address'] = inner.address?.address;
      fields['port'] = inner.port;
      // errno: Linux/Android 111 refused, 101 net unreachable, 113 host
      // unreachable; macOS/iOS 61, 51, 65.
      if (code == 111 || code == 61 || text.contains('refused')) {
        reason = 'connection_refused';
      } else if (code == 101 || code == 113 || code == 51 || code == 65 ||
          text.contains('unreachable')) {
        reason = 'host_unreachable';
      } else if (text.contains('host lookup') ||
          text.contains('nodename nor servname')) {
        reason = 'dns_failure';
      } else if (text.contains('timed out')) {
        reason = 'connect_timeout';
      } else {
        reason = 'socket_error';
      }
      fields['detail'] = '"${inner.message}"';
    } else if (inner is HandshakeException) {
      reason = 'tls_handshake_failed';
      fields['detail'] = '"${inner.message}"';
    } else {
      reason = switch (e.type) {
        DioExceptionType.connectionTimeout => 'connect_timeout',
        DioExceptionType.sendTimeout => 'send_timeout',
        DioExceptionType.receiveTimeout => 'receive_timeout',
        DioExceptionType.connectionError => 'connection_error',
        DioExceptionType.badCertificate => 'bad_certificate',
        _ => 'transport_error',
      };
      if (e.message != null) fields['detail'] = '"${e.message}"';
      if (inner != null) fields['detail'] = '"$inner"';
    }
    if (reason == 'connect_timeout') {
      fields['hint'] = '"No TCP connection within the connect timeout: is the '
          'backend running and listening on this host/port? 10.0.2.2 works '
          'only from the Android emulator."';
    }
    return {'reason': reason, ...fields};
  }

  /// `Retry-After` as delta-seconds or an HTTP date.
  static Duration? _parseRetryAfter(String? value) {
    if (value == null) return null;
    final trimmed = value.trim();
    final seconds = int.tryParse(trimmed);
    if (seconds != null) return Duration(seconds: seconds < 0 ? 0 : seconds);
    try {
      final diff = HttpDate.parse(trimmed).difference(DateTime.now().toUtc());
      return diff.isNegative ? Duration.zero : diff;
    } on Object {
      return null;
    }
  }

  ChatReply _parseSuccess(Map<String, dynamic> json) {
    try {
      final data = json['data'] as Map<String, dynamic>;
      final reply = data['reply'];
      if (reply is! String || reply.isEmpty) {
        throw const ContractException('data.reply missing');
      }
      return ChatReply(
        reply: reply,
        safety: SafetyInfo.fromJson(data['safety'] as Map<String, dynamic>),
      );
    } on Object catch (e) {
      throw ChatServiceException(
        ChatErrorKind.invalidResponse,
        message: 'Unexpected response from the server: $e',
      );
    }
  }

  ChatServiceException _parseError(
      Map<String, dynamic> json, int status, Duration? retryAfter) {
    final error = json['error'];
    final code = error is Map ? error['code'] as String? : null;
    final message = error is Map ? error['message'] as String? : null;

    SupportFallback? fallback;
    final rawFallback = json['supportFallback'];
    if (rawFallback is Map<String, dynamic>) {
      try {
        fallback = SupportFallback.fromJson(rawFallback);
      } on Object {
        fallback = null; // A broken fallback must not hide the real error.
      }
    }

    if (json['ok'] != false || code == null) {
      return ChatServiceException(
        ChatErrorKind.invalidResponse,
        message: 'Unexpected response (HTTP $status).',
        statusCode: status,
        supportFallback: fallback,
        retryAfter: retryAfter,
      );
    }

    return ChatServiceException(
      code == 'AI_TIMEOUT' ? ChatErrorKind.timeout : ChatErrorKind.server,
      message: message ?? 'Server error.',
      code: code,
      statusCode: status,
      supportFallback: fallback,
      retryAfter: retryAfter,
    );
  }

  Map<String, dynamic> _decode(
      String? body, int status, Duration? retryAfter) {
    try {
      final decoded = jsonDecode(body ?? '');
      if (decoded is Map<String, dynamic>) return decoded;
    } on FormatException {
      // Fall through.
    }
    throw ChatServiceException(
      ChatErrorKind.invalidResponse,
      message: 'Response was not valid JSON (HTTP $status).',
      statusCode: status,
      retryAfter: retryAfter,
    );
  }

  ChatServiceException _fromDioException(DioException e) => switch (e.type) {
        DioExceptionType.cancel => const ChatServiceException.cancelled(),
        DioExceptionType.connectionTimeout ||
        DioExceptionType.sendTimeout ||
        DioExceptionType.receiveTimeout =>
          ChatServiceException(ChatErrorKind.timeout,
              message: 'The request timed out (${e.type.name}).'),
        _ => ChatServiceException(ChatErrorKind.network,
            message: 'Network error: ${e.type.name}'),
      };
}
