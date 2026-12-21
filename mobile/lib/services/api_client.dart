import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';

/// A failed call to the MobPet backend, with a message that is safe to show.
class ApiException implements Exception {
  const ApiException({
    required this.statusCode,
    required this.code,
    required this.message,
    this.fieldErrors = const {},
    this.retryAfter,
  });

  const ApiException.network()
      : this(
          statusCode: 0,
          code: 'NETWORK',
          message:
              "Can't reach MobPet right now. Check your connection and try again.",
        );

  /// 0 when the server could not be reached.
  final int statusCode;

  /// Backend `error.code`, e.g. `EMAIL_TAKEN`, or `NETWORK`.
  final String code;
  final String message;

  /// Field name -> first problem, from a 400 `INVALID_REQUEST`.
  final Map<String, String> fieldErrors;
  final Duration? retryAfter;

  bool get isNetwork => statusCode == 0;
  bool get isUnauthorized => statusCode == 401;

  @override
  String toString() => 'ApiException($statusCode, $code): $message';
}

/// JSON calls to the backend's account, profile and settings routes.
///
/// Adds `Authorization: Bearer <token>` from [tokenProvider], unwraps the
/// `{ ok, data }` envelope, and turns every failure into an [ApiException].
/// A 401 on an authenticated call also fires [onUnauthorized], so the app
/// can drop an expired or revoked session in one place.
class ApiClient {
  ApiClient({
    required String baseUrl,
    required this.tokenProvider,
    this.onUnauthorized,
    Dio? dio,
  }) : _dio = dio ??
            Dio(BaseOptions(
              connectTimeout: const Duration(seconds: 10),
              sendTimeout: const Duration(seconds: 10),
              receiveTimeout: const Duration(seconds: 20),
            )) {
    _dio.options
      ..baseUrl = baseUrl
      ..responseType = ResponseType.plain
      ..validateStatus = ((_) => true)
      ..contentType = Headers.jsonContentType;
  }

  final Dio _dio;
  final String? Function() tokenProvider;
  void Function()? onUnauthorized;

  Future<Object?> get(String path) => _send('GET', path);
  Future<Object?> post(String path, [Object? body]) =>
      _send('POST', path, body);
  Future<Object?> patch(String path, Object body) =>
      _send('PATCH', path, body);
  Future<Object?> put(String path, Object body) => _send('PUT', path, body);
  Future<Object?> delete(String path, [Object? body]) =>
      _send('DELETE', path, body);

  Future<Object?> _send(String method, String path, [Object? body]) async {
    final token = tokenProvider();
    final Response<String> response;
    try {
      response = await _dio.request<String>(
        path,
        data: body == null ? null : jsonEncode(body),
        options: Options(
          method: method,
          headers: {if (token != null) 'Authorization': 'Bearer $token'},
        ),
      );
    } on DioException {
      throw const ApiException.network();
    }

    final status = response.statusCode ?? 0;
    Object? json;
    try {
      json = response.data == null || response.data!.isEmpty
          ? null
          : jsonDecode(response.data!);
    } on FormatException {
      json = null;
    }

    if (status >= 200 && status < 300 && json is Map && json['ok'] == true) {
      return json['data'];
    }

    final error = json is Map ? json['error'] : null;
    final fieldErrors = <String, String>{};
    if (error is Map && error['details'] is List) {
      for (final d in error['details'] as List) {
        if (d is Map && d['path'] is String && d['message'] is String) {
          fieldErrors.putIfAbsent(d['path'] as String, () => d['message'] as String);
        }
      }
    }
    final retryAfterS = int.tryParse(response.headers.value('retry-after') ?? '');
    final exception = ApiException(
      statusCode: status == 0 ? 500 : status,
      code: error is Map ? (error['code'] as String? ?? 'UNKNOWN') : 'UNKNOWN',
      message: error is Map && error['message'] is String
          ? error['message'] as String
          : 'Something went wrong. Please try again.',
      fieldErrors: fieldErrors,
      retryAfter: retryAfterS == null ? null : Duration(seconds: retryAfterS),
    );
    if (status == 401 && token != null) onUnauthorized?.call();
    throw exception;
  }
}
