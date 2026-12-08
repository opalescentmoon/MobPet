import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:mobile/models/character.dart';
import 'package:mobile/models/chat_message.dart';
import 'package:mobile/models/safety_info.dart';
import 'package:mobile/services/cancel_signal.dart';
import 'package:mobile/services/chat_service.dart';

const testCharacter = Character(
  id: 'test',
  name: 'Mochi',
  avatarAsset: 'assets/characters/does_not_exist.png',
  personality: 'Playful',
  styleRules: ['Tease {{user}}'],
  userNickname: 'Bun',
);

const sampleResources = CrisisResources(
  locale: 'id',
  region: 'Indonesia',
  contacts: [
    CrisisContact(
      id: 'id-lisa',
      label: 'LISA Suicide Prevention Helpline (Bahasa Indonesia)',
      value: '+62 811 3855 472',
      dial: '+628113855472',
      kind: CrisisContactKind.crisisLine,
    ),
  ],
  emergencyGuidance: 'If you are in immediate danger, call 119.',
);

const crisisSafety = SafetyInfo(
  categories: [MessageCategory.safetySensitive],
  safetyBehaviorApplied: true,
  contentSafetyApplied: false,
  showCrisisResources: true,
  crisisResources: sampleResources,
);

/// Scripted [ChatService] that records what it was sent.
class ScriptedChatService implements ChatService {
  ScriptedChatService(this.respond);

  ChatReply Function(String message) respond;
  final sent = <String>[];
  final histories = <List<ChatMessage>>[];

  @override
  Future<ChatReply> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
    String? requestId,
    CancelSignal? cancel,
    void Function(RetryEvent event)? onRetry,
  }) async {
    sent.add(message);
    histories.add(history);
    await Future<void>.delayed(const Duration(milliseconds: 10));
    return respond(message);
  }
}

/// A dio adapter that answers from a handler and records requests.
class FakeAdapter implements HttpClientAdapter {
  FakeAdapter(this.handler);

  Future<ResponseBody> Function(RequestOptions options) handler;
  final requests = <({RequestOptions options, String body})>[];

  static ResponseBody json(Object body, {int status = 200}) =>
      ResponseBody.fromString(
        body is String ? body : jsonEncode(body),
        status,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      );

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final bytes = requestStream == null
        ? <int>[]
        : await requestStream.expand((chunk) => chunk).toList();
    requests.add((options: options, body: utf8.decode(bytes)));
    return handler(options);
  }

  @override
  void close({bool force = false}) {}
}

/// JSON exactly as the backend returns it (see backend/README.md).
Map<String, dynamic> backendSuccess(
  String reply, {
  List<String> categories = const ['normal'],
  bool safety = false,
  bool content = false,
  bool crisis = false,
}) =>
    {
      'ok': true,
      'data': {
        'reply': reply,
        'safety': {
          'categories': categories,
          'safetyBehaviorApplied': safety,
          'contentSafetyApplied': content,
          'showCrisisResources': crisis,
          'crisisResources': crisis ? backendResources : null,
        },
      },
    };

const backendResources = {
  'locale': 'id',
  'region': 'Indonesia',
  'contacts': [
    {
      'id': 'id-lisa',
      'label': 'LISA Suicide Prevention Helpline (Bahasa Indonesia)',
      'value': '+62 811 3855 472',
      'dial': '+628113855472',
      'kind': 'crisis_line',
    },
    {
      'id': 'id-119',
      'label': 'Medical emergency / ambulance',
      'value': '119',
      'dial': '119',
      'kind': 'emergency',
    },
  ],
  'emergencyGuidance': 'If you are in immediate danger, call 119.',
};
