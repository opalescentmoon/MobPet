import 'dart:async';

import 'package:mobile/models/chibi.dart';
import 'package:mobile/services/pet_overlay_platform.dart';

/// Scriptable stand-in for the Android overlay service.
class FakePetOverlay implements PetOverlayPlatform {
  FakePetOverlay({this.permission = true, this.supported = true});

  bool permission;
  bool supported;
  bool running = false;

  /// What the "service" reports after start: active, failed, or nothing.
  OverlayNativeState? reply = OverlayNativeState.active;
  String? failMessage;
  final starts = <String>[];

  /// The sprite layers sent with the last start.
  List<ChibiLayer>? sprite;
  int stops = 0;
  int settingsOpened = 0;
  final _states = StreamController<({OverlayNativeState state, String? message})>.broadcast();

  /// Simulates the user hiding the pet from its × or the notification.
  void userHides() {
    running = false;
    _states.add((state: OverlayNativeState.inactive, message: null));
  }

  @override
  bool get isSupported => supported;
  @override
  Future<bool> hasPermission() async => permission;
  @override
  Future<void> openPermissionSettings() async => settingsOpened++;
  @override
  Future<bool> isRunning() async => running;

  @override
  Future<void> start({required String name, required List<ChibiLayer> sprite}) async {
    if (!permission) throw const PetOverlayException('PERMISSION_REQUIRED', 'no');
    starts.add(name);
    this.sprite = sprite;
    final r = reply;
    if (r == null) return;
    scheduleMicrotask(() {
      if (r == OverlayNativeState.active) running = true;
      _states.add((state: r, message: failMessage));
    });
  }

  @override
  Future<void> stop() async {
    stops++;
    final was = running;
    running = false;
    if (was) _states.add((state: OverlayNativeState.inactive, message: null));
  }

  @override
  Stream<({OverlayNativeState state, String? message})> get states => _states.stream;
}
