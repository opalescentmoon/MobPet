import 'dart:convert';

import 'package:dio/dio.dart';

import '../models/character.dart';
import '../models/chat_message.dart';
import '../models/safety_info.dart';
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

  static const _path = '/api/chat';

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

  @override
  Future<ChatReply> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
  }) async {
    final Response<String> response;
    try {
      response = await _dio.post<String>(
        _path,
        data: jsonEncode(buildRequestBody(
          character: character,
          message: message,
          history: history,
        )),
      );
    } on DioException catch (e) {
      throw _fromDioException(e);
    }

    final status = response.statusCode ?? 0;
    final json = _decode(response.data, status);

    if (status >= 200 && status < 300 && json['ok'] == true) {
      return _parseSuccess(json);
    }
    throw _parseError(json, status);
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

  ChatServiceException _parseError(Map<String, dynamic> json, int status) {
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
      );
    }

    return ChatServiceException(
      code == 'AI_TIMEOUT' ? ChatErrorKind.timeout : ChatErrorKind.server,
      message: message ?? 'Server error.',
      code: code,
      statusCode: status,
      supportFallback: fallback,
    );
  }

  Map<String, dynamic> _decode(String? body, int status) {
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
    );
  }

  ChatServiceException _fromDioException(DioException e) => switch (e.type) {
        DioExceptionType.connectionTimeout ||
        DioExceptionType.sendTimeout ||
        DioExceptionType.receiveTimeout =>
          const ChatServiceException(ChatErrorKind.timeout,
              message: 'The request timed out.'),
        _ => ChatServiceException(ChatErrorKind.network,
            message: 'Network error: ${e.type.name}'),
      };
}
