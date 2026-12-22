import 'dart:async';

import 'package:flutter/widgets.dart';

import '../models/chibi.dart';
import '../services/chat_log.dart';
import '../services/pet_overlay_platform.dart';

enum PetOverlayStatus {
  /// Not available on this platform (iOS, web, desktop).
  unsupported,

  /// Checking the current state.
  unknown,

  /// "Display over other apps" has not been allowed yet.
  permissionRequired,

  /// Allowed, not showing.
  inactive,

  /// Asked the service to show it; waiting for confirmation.
  starting,

  /// The service confirmed the window is on screen.
  active,

  /// The last attempt failed; see [PetOverlayController.error].
  failed,
}

/// Tracks the Mobile Pet Overlay for the landing page. Reports [active] only
/// after the Android service confirmed the window is on screen.
///
/// When the user is sent to the permission screen from [show], the request is
/// remembered: coming back with the permission granted starts the overlay.
class PetOverlayController extends ChangeNotifier with WidgetsBindingObserver {
  PetOverlayController(this._platform, {this.startTimeout = const Duration(seconds: 6)});

  final PetOverlayPlatform _platform;
  final Duration startTimeout;

  /// What the companion looks like on screen: sent with every start, so
  /// showing it again after a Wardrobe change updates the overlay.
  ChibiLook look = ChibiLook.standard;
  StreamSubscription<({OverlayNativeState state, String? message})>? _sub;
  Completer<bool>? _starting;
  String? _pendingName;
  bool _disposed = false;

  PetOverlayStatus _status = PetOverlayStatus.unknown;
  String? _error;

  PetOverlayStatus get status => _status;
  String? get error => _error;
  bool get isActive => _status == PetOverlayStatus.active;
  bool get isBusy => _status == PetOverlayStatus.starting || _status == PetOverlayStatus.unknown;

  /// Starts listening to the service and to app resumes, and reads the state.
  Future<void> attach() async {
    if (!_platform.isSupported) {
      _set(PetOverlayStatus.unsupported);
      return;
    }
    WidgetsBinding.instance.addObserver(this);
    _sub = _platform.states.listen(_onNative);
    await refresh();
  }

  @override
  void dispose() {
    _disposed = true;
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_sub?.cancel());
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_onResumed());
  }

  Future<void> _onResumed() async {
    await refresh();
    final pending = _pendingName;
    if (pending == null) return;
    // One chance: back from the permission screen. Allowed → show it now;
    // not allowed → forget the request (no surprise appearance later).
    _pendingName = null;
    if (_status == PetOverlayStatus.inactive) await show(name: pending);
  }

  /// Re-reads permission and whether the window is up (e.g. back from the
  /// system settings, or the permission was revoked meanwhile).
  Future<void> refresh() async {
    if (!_platform.isSupported || _status == PetOverlayStatus.starting) return;
    try {
      if (await _platform.isRunning()) {
        _set(PetOverlayStatus.active);
      } else if (await _platform.hasPermission()) {
        if (_status != PetOverlayStatus.failed) _set(PetOverlayStatus.inactive);
      } else {
        _set(PetOverlayStatus.permissionRequired);
      }
    } on Object catch (e) {
      chatLog('overlay_refresh_failed', {'error': e.runtimeType.toString()});
    }
  }

  /// Shows the companion over other apps. Returns the resulting status:
  /// [PetOverlayStatus.permissionRequired] means the UI should explain and
  /// offer [openPermissionSettings].
  Future<PetOverlayStatus> show({required String name}) async {
    if (!_platform.isSupported) return _set(PetOverlayStatus.unsupported);
    if (_status == PetOverlayStatus.starting) return _status;
    if (!await _platform.hasPermission()) {
      _pendingName = name;
      return _set(PetOverlayStatus.permissionRequired);
    }
    _error = null;
    _set(PetOverlayStatus.starting);
    final confirmation = _starting = Completer<bool>();
    try {
      // Idempotent on the native side: a running overlay just updates.
      await _platform.start(name: name, sprite: look.layers);
      final ok = await confirmation.future.timeout(startTimeout, onTimeout: () => false);
      if (ok) return _set(PetOverlayStatus.active);
      if (await _platform.isRunning()) return _set(PetOverlayStatus.active);
      _error ??= 'Your companion did not appear. Please try again.';
      return _set(PetOverlayStatus.failed);
    } on PetOverlayException catch (e) {
      _error = e.code == 'PERMISSION_REQUIRED' ? null : e.message;
      return _set(e.code == 'PERMISSION_REQUIRED' ? PetOverlayStatus.permissionRequired : PetOverlayStatus.failed);
    } finally {
      _starting = null;
    }
  }

  /// A new look was saved. The companion on screen, if any, changes too.
  Future<void> updateLook(ChibiLook look, {required String? name}) async {
    if (look == this.look) return;
    this.look = look;
    if (isActive && name != null) await show(name: name);
  }

  /// Puts the companion away.
  Future<void> hide() async {
    _pendingName = null;
    if (!_platform.isSupported) return;
    await _platform.stop();
    _set(await _platform.hasPermission() ? PetOverlayStatus.inactive : PetOverlayStatus.permissionRequired);
  }

  /// Sends the user to "Display over other apps"; [name] is shown on return
  /// if they allow it.
  Future<void> openPermissionSettings({required String name}) async {
    _pendingName = name;
    await _platform.openPermissionSettings();
  }

  /// The user declined in our explanation dialog.
  void cancelPermissionRequest() => _pendingName = null;

  void _onNative(({OverlayNativeState state, String? message}) event) {
    switch (event.state) {
      case OverlayNativeState.active:
        _starting?.complete(true);
        if (_starting == null) _set(PetOverlayStatus.active);
      case OverlayNativeState.failed:
        _error = event.message ?? 'Your companion could not be shown.';
        if (_starting != null) {
          _starting!.complete(false);
        } else {
          _set(PetOverlayStatus.failed);
        }
      case OverlayNativeState.inactive:
        // Hidden from the pet's × or the notification.
        if (_starting == null) _set(PetOverlayStatus.inactive);
    }
  }

  PetOverlayStatus _set(PetOverlayStatus status) {
    if (_disposed) return status;
    _status = status;
    notifyListeners();
    return status;
  }
}
