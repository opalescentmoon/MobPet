import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import '../models/chibi.dart';

/// What the native side reports about the overlay window.
enum OverlayNativeState { active, inactive, failed }

/// The device side of the Mobile Pet Overlay: the companion floating above
/// other apps. Android only (a foreground service + an overlay window, see
/// android/.../overlay/PetOverlayService.kt). Other platforms get
/// [UnsupportedPetOverlay]; iOS does not allow drawing over other apps.
abstract interface class PetOverlayPlatform {
  bool get isSupported;

  /// "Display over other apps" is allowed for MobPet.
  Future<bool> hasPermission();

  /// Opens the system screen where the user can allow it.
  Future<void> openPermissionSettings();

  /// True only while the overlay window is on screen.
  Future<bool> isRunning();

  /// Asks the service to show [name], drawn from the [sprite] layers (back to
  /// front). Returns once the request was accepted; the window being on
  /// screen is confirmed later through [states].
  /// Throws [PetOverlayException] when it cannot even be requested.
  Future<void> start({required String name, required List<ChibiLayer> sprite});

  Future<void> stop();

  /// State changes reported by the native service (also when the user hides
  /// the pet from its × or from the notification).
  Stream<({OverlayNativeState state, String? message})> get states;
}

class PetOverlayException implements Exception {
  const PetOverlayException(this.code, this.message);
  final String code;
  final String message;
  @override
  String toString() => 'PetOverlayException($code): $message';
}

class UnsupportedPetOverlay implements PetOverlayPlatform {
  const UnsupportedPetOverlay();

  @override
  bool get isSupported => false;
  @override
  Future<bool> hasPermission() async => false;
  @override
  Future<void> openPermissionSettings() async {}
  @override
  Future<bool> isRunning() async => false;
  @override
  Future<void> start({required String name, required List<ChibiLayer> sprite}) async =>
      throw const PetOverlayException('UNSUPPORTED', 'Not available on this device.');
  @override
  Future<void> stop() async {}
  @override
  Stream<({OverlayNativeState state, String? message})> get states => const Stream.empty();
}

/// MethodChannel bridge to MainActivity.kt.
class AndroidPetOverlay implements PetOverlayPlatform {
  AndroidPetOverlay({MethodChannel? channel}) : _channel = channel ?? const MethodChannel('mobpet/pet_overlay') {
    _channel.setMethodCallHandler((call) async {
      if (call.method != 'onStateChanged') return;
      final args = (call.arguments as Map?) ?? const {};
      final state = switch (args['state']) {
        'active' => OverlayNativeState.active,
        'failed' => OverlayNativeState.failed,
        _ => OverlayNativeState.inactive,
      };
      _states.add((state: state, message: args['message'] as String?));
    });
  }

  /// The right implementation for this platform.
  static PetOverlayPlatform forCurrentPlatform() =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android ? AndroidPetOverlay() : const UnsupportedPetOverlay();

  final MethodChannel _channel;
  final _states = StreamController<({OverlayNativeState state, String? message})>.broadcast();

  @override
  bool get isSupported => true;

  @override
  Future<bool> hasPermission() async => await _channel.invokeMethod<bool>('hasPermission') ?? false;

  @override
  Future<void> openPermissionSettings() => _channel.invokeMethod<void>('openPermissionSettings');

  @override
  Future<bool> isRunning() async => await _channel.invokeMethod<bool>('isRunning') ?? false;

  @override
  Future<void> start({required String name, required List<ChibiLayer> sprite}) async {
    try {
      await _channel.invokeMethod<void>('start', {
        'name': name,
        'sprite': [for (final layer in sprite) layer.toJson()],
      });
    } on PlatformException catch (e) {
      throw PetOverlayException(e.code, e.message ?? 'Could not start.');
    }
  }

  @override
  Future<void> stop() => _channel.invokeMethod<void>('stop');

  @override
  Stream<({OverlayNativeState state, String? message})> get states => _states.stream;
}
