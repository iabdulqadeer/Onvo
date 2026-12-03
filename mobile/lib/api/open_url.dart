import 'package:url_launcher/url_launcher.dart';

/// Opens a partner checkout or identity-check page in the system browser.
/// Returns false if no browser could take it.
Future<bool> openExternal(String url) async {
  final uri = Uri.tryParse(url);
  if (uri == null || !(uri.scheme == 'https' || uri.scheme == 'http')) return false;
  return launchUrl(uri, mode: LaunchMode.externalApplication);
}
