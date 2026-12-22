import 'package:flutter/foundation.dart';

import '../models/chibi.dart';
import '../models/wardrobe.dart';
import '../services/api_client.dart';
import '../services/chat_log.dart';

/// One visit to the Wardrobe.
///
/// [saved] is the look as last stored; [draft] is what the preview shows
/// while the user tries things on. Choosing an option only changes the
/// draft. [save] stores the draft and makes it the saved look; [discard]
/// puts the saved look back. A failed save keeps the draft.
class WardrobeController extends ChangeNotifier {
  WardrobeController({required ChibiLook saved, required Future<ChibiLook> Function(ChibiLook) save})
    : _saved = saved,
      _draft = saved,
      _store = save;

  final Future<ChibiLook> Function(ChibiLook) _store;

  ChibiLook _saved;
  ChibiLook _draft;
  WardrobeCategory _category = WardrobeCategory.frontHair;
  bool _saving = false;
  String? _error;
  bool _disposed = false;

  ChibiLook get saved => _saved;
  ChibiLook get draft => _draft;
  WardrobeCategory get category => _category;
  bool get saving => _saving;

  /// Why the last save failed.
  String? get error => _error;

  /// The draft differs from the saved look.
  bool get hasChanges => _draft != _saved;

  void selectCategory(WardrobeCategory category) {
    if (category == _category) return;
    _category = category;
    notifyListeners();
  }

  /// Tries [option] on. Ignored while saving, so what is stored is what was
  /// on screen when Save was pressed.
  void choose(WardrobeOption option) {
    if (_saving) return;
    final next = option.apply(_draft);
    if (next == _draft && _error == null) return;
    _draft = next;
    _error = null;
    notifyListeners();
  }

  void discard() {
    if (_saving) return;
    _draft = _saved;
    _error = null;
    notifyListeners();
  }

  /// Stores the draft. True when it is saved (or there was nothing to save:
  /// no request is made then); false when it failed or a save is already
  /// running.
  Future<bool> save() async {
    if (_saving) return false;
    if (!hasChanges) return true;
    final draft = _draft;
    _saving = true;
    _error = null;
    notifyListeners();
    try {
      final stored = await _store(draft);
      _saved = stored;
      _draft = stored;
      return true;
    } on ApiException catch (e) {
      chatLog('appearance_save_failed', {'code': e.code});
      _error = "Couldn't save. ${e.message}";
      return false;
    } on Object catch (e) {
      chatLog('appearance_save_failed', {'error': e.runtimeType.toString()});
      _error = "Couldn't save. Please try again.";
      return false;
    } finally {
      _saving = false;
      if (!_disposed) notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
