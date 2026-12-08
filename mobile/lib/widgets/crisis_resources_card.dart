import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/safety_info.dart';
import '../theme/app_colors.dart';

/// Opens the dialer. Injectable for tests. Returns false if it couldn't.
typedef PhoneLauncher = Future<bool> Function(Uri telUri);

Future<bool> defaultPhoneLauncher(Uri telUri) async {
  try {
    return await launchUrl(telUri);
  } on Object {
    return false;
  }
}

/// Support card shown in the conversation when the backend's safety metadata
/// says crisis resources are relevant. Tapping a number opens the dialer;
/// long-pressing copies it.
class CrisisResourcesCard extends StatelessWidget {
  const CrisisResourcesCard({
    super.key,
    required this.intro,
    required this.resources,
    this.launchPhone = defaultPhoneLauncher,
  });

  final String intro;
  final CrisisResources resources;
  final PhoneLauncher launchPhone;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Container(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.88,
        ),
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
        decoration: BoxDecoration(
          color: AppColors.inputField,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: AppColors.userBubble, width: 1.5),
          boxShadow: const [
            BoxShadow(
                color: AppColors.shadow, blurRadius: 6, offset: Offset(0, 1.5)),
          ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.favorite_rounded,
                    size: 18, color: AppColors.sendButton),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    intro,
                    style: const TextStyle(
                      fontSize: 14,
                      height: 1.35,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
              ],
            ),
            if (resources.contacts.isNotEmpty) const SizedBox(height: 10),
            for (final contact in resources.contacts)
              _ContactTile(contact: contact, launchPhone: launchPhone),
            const SizedBox(height: 8),
            Text(
              resources.emergencyGuidance,
              style: const TextStyle(
                fontSize: 12.5,
                height: 1.35,
                color: AppColors.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ContactTile extends StatelessWidget {
  const _ContactTile({required this.contact, required this.launchPhone});

  final CrisisContact contact;
  final PhoneLauncher launchPhone;

  Future<void> _call(BuildContext context) async {
    final ok = await launchPhone(contact.telUri);
    if (!ok && context.mounted) await _copy(context);
  }

  Future<void> _copy(BuildContext context) async {
    await Clipboard.setData(ClipboardData(text: contact.value));
    if (!context.mounted) return;
    ScaffoldMessenger.maybeOf(context)?.showSnackBar(
      SnackBar(content: Text('Copied ${contact.value}')),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Semantics(
        button: true,
        label: 'Call ${contact.label}, ${contact.value}',
        excludeSemantics: true,
        child: Material(
          color: AppColors.chatBackground,
          borderRadius: BorderRadius.circular(14),
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: () => _call(context),
            onLongPress: () => _copy(context),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: const BoxDecoration(
                      color: AppColors.sendButton,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      contact.kind == CrisisContactKind.emergency
                          ? Icons.local_hospital_rounded
                          : Icons.call_rounded,
                      size: 18,
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          contact.label,
                          style: const TextStyle(
                            fontSize: 12.5,
                            color: AppColors.textSecondary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          contact.value,
                          style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                            color: AppColors.textPrimary,
                            letterSpacing: 0.3,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
