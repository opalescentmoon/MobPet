import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';

/// The wardrobe. A placeholder for now: dressing the companion will build on
/// the existing ClothingItem / Outfit / OutfitItem / EquippedOutfit tables,
/// with this sheet as its entry point.
Future<void> showWardrobeSheet(BuildContext context, {String? companionName}) =>
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true, // Swipe down or tap outside to close.
      builder: (context) => WardrobeSheet(companionName: companionName),
    );

class WardrobeSheet extends StatelessWidget {
  const WardrobeSheet({super.key, this.companionName});

  final String? companionName;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(28, 0, 28, 20),
        child: Column(
          key: const ValueKey('wardrobe-sheet'),
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.checkroom_rounded, size: 44, color: p.profileAccent),
            const SizedBox(height: 10),
            Semantics(
              header: true,
              child: Text('Wardrobe',
                  style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: p.profileAccent)),
            ),
            const SizedBox(height: 8),
            Text(
              'Character customization is coming soon!',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 15, height: 1.4, color: p.fieldText),
            ),
            if (companionName != null) ...[
              const SizedBox(height: 4),
              Text(
                'Soon you can pick outfits for $companionName here.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 13, color: p.textSecondary),
              ),
            ],
            const SizedBox(height: 18),
            TextButton(
              key: const ValueKey('wardrobe-close'),
              onPressed: () => Navigator.pop(context),
              child: const Text('Close'),
            ),
          ],
        ),
      ),
    );
  }
}
