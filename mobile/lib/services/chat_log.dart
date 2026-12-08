import 'package:flutter/foundation.dart';

/// Diagnostic log line: ISO timestamp, event and key=value fields.
/// Never pass message text, history or credentials.
void chatLog(String event, Map<String, Object?> fields) {
  final data = fields.entries
      .where((e) => e.value != null)
      .map((e) => '${e.key}=${e.value}')
      .join(' ');
  debugPrint('${DateTime.now().toIso8601String()} chat.$event $data');
}
