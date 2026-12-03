import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'client.dart';
import 'models.dart';
import 'realtime.dart';
import 'token_store.dart';

/// Signed-in state for the whole app: the API client, the live feed and the
/// current user. Screens read it with `Session.of(context)`.
class Session extends ChangeNotifier {
  Session({required this.api, Realtime? realtime}) : realtime = realtime ?? Realtime(api) {
    api.onSignedOut = _signedOut;
    _sub = this.realtime.on({'user.updated', 'profile.updated', 'features.updated'}).listen((e) {
      if (e.type == 'user.updated' && e.data is Map) {
        me = Me((e.data as Map).cast());
        notifyListeners();
      } else if (e.type == 'profile.updated') {
        loadProfiles();
      } else if (e.type == 'features.updated') {
        loadFeatures();
      }
    });
  }

  factory Session.secure() => Session(api: ApiClient(tokens: SecureTokenStore()));

  final ApiClient api;
  final Realtime realtime;
  late final StreamSubscription<RealtimeEvent> _sub;
  Me? me;
  bool get signedIn => me != null;

  /// Personal and (if any) business profile; the selected one scopes wallets, orders and swaps.
  List<Profile> profiles = [];
  String? get profileId => api.profileId;
  Profile? get profile => profiles.where((p) => p.id == api.profileId).firstOrNull ?? profiles.where((p) => !p.isBusiness).firstOrNull;
  CryptoFeatures features = CryptoFeatures(null);

  void selectProfile(String id) {
    final p = profiles.where((x) => x.id == id).firstOrNull;
    if (p == null) return;
    api.profileId = p.isBusiness ? p.id : null;
    notifyListeners();
  }

  Future<void> loadProfiles() async {
    if (!signedIn) return;
    try {
      final r = await api.get('/v1/profiles');
      profiles = [for (final p in r['profiles'] as List) Profile((p as Map).cast())];
      if (api.profileId != null && !profiles.any((p) => p.id == api.profileId)) api.profileId = null;
      notifyListeners();
    } catch (_) {}
  }

  Future<void> loadFeatures() async {
    try {
      features = CryptoFeatures(((await api.get('/v1/meta', auth: false))['crypto'] as Map?)?.cast());
      notifyListeners();
    } catch (_) {}
  }

  static Session of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<SessionScope>()!.notifier!;
  static Session read(BuildContext context) => context.getInheritedWidgetOfExactType<SessionScope>()!.notifier!;

  /// Loads the saved session at launch. Returns true when signed in.
  Future<bool> restore() async {
    if (await api.tokens.read() == null) {
      realtime.start();
      return false;
    }
    try {
      await reload();
    } on ApiException catch (e) {
      if (e.status == 401) await api.tokens.clear();
    } catch (_) {
      // Offline: keep the tokens and try again later.
    }
    realtime.start();
    return signedIn;
  }

  Future<void> reload() async {
    final r = await api.get('/v1/me');
    me = Me((r['user'] as Map).cast());
    notifyListeners();
    await Future.wait([loadProfiles(), loadFeatures()]);
  }

  Future<void> _adopt(Json r) async {
    await api.tokens.write(Tokens('${r['accessToken']}', '${r['refreshToken']}'));
    if (r['user'] is Map) me = Me((r['user'] as Map).cast());
    api.profileId = null;
    realtime.restart();
    notifyListeners();
    await Future.wait([loadProfiles(), loadFeatures()]);
  }

  /// Returns an MFA token when the account has 2FA on, else signs in.
  Future<String?> login(String email, String password) async {
    final r = await api.post('/v1/auth/login', {'email': email, 'password': password}, false);
    if (r['mfaRequired'] == true) return '${r['mfaToken']}';
    await _adopt(r);
    return null;
  }

  Future<void> loginTwoFactor(String mfaToken, {String? code, String? backupCode}) async {
    final r = await api.post('/v1/auth/login/2fa', {'mfaToken': mfaToken, 'code': ?code, 'backupCode': ?backupCode}, false);
    await _adopt(r);
  }

  /// Creates the account and signs in. Returns the dev email code in demo mode.
  Future<String?> signUp({required String email, required String password, required String country}) async {
    final r = await api.post('/v1/auth/signup', {'email': email, 'password': password, 'country': country, 'acceptTerms': true}, false);
    await _adopt(r);
    return r['devCode'] as String?;
  }

  Future<void> verifyEmail(String code) async {
    final r = await api.post('/v1/auth/verify-email', {'code': code});
    me = Me((r['user'] as Map).cast());
    notifyListeners();
  }

  Future<void> logout() async {
    try {
      await api.post('/v1/auth/logout');
    } catch (_) {}
    await api.tokens.clear();
    _signedOut();
  }

  void _signedOut() {
    me = null;
    profiles = [];
    api.profileId = null;
    realtime.restart();
    notifyListeners();
  }

  @override
  void dispose() {
    _sub.cancel();
    realtime.stop();
    super.dispose();
  }
}

class SessionScope extends InheritedNotifier<Session> {
  const SessionScope({super.key, required Session session, required super.child}) : super(notifier: session);
}
