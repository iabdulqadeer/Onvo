import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class Tokens {
  const Tokens(this.accessToken, this.refreshToken);
  final String accessToken;
  final String refreshToken;
}

/// Where the session tokens live between app launches.
abstract class TokenStore {
  Future<Tokens?> read();
  Future<void> write(Tokens t);
  Future<void> clear();
}

/// Keychain (iOS) / Keystore-backed storage (Android).
class SecureTokenStore implements TokenStore {
  static const _storage = FlutterSecureStorage();
  Tokens? _cache;

  @override
  Future<Tokens?> read() async {
    if (_cache != null) return _cache;
    final a = await _storage.read(key: 'onvo.access');
    final r = await _storage.read(key: 'onvo.refresh');
    return _cache = (a != null && r != null) ? Tokens(a, r) : null;
  }

  @override
  Future<void> write(Tokens t) async {
    _cache = t;
    await _storage.write(key: 'onvo.access', value: t.accessToken);
    await _storage.write(key: 'onvo.refresh', value: t.refreshToken);
  }

  @override
  Future<void> clear() async {
    _cache = null;
    await _storage.delete(key: 'onvo.access');
    await _storage.delete(key: 'onvo.refresh');
  }
}

/// In-memory store for tests.
class MemoryTokenStore implements TokenStore {
  MemoryTokenStore([this._t]);
  Tokens? _t;
  @override
  Future<Tokens?> read() async => _t;
  @override
  Future<void> write(Tokens t) async => _t = t;
  @override
  Future<void> clear() async => _t = null;
}
