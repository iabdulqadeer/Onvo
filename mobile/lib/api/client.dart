import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'token_store.dart';
import '../brand.dart';

/// Base URL of the Onvo API. Override with `--dart-define=API_URL=https://…`.
/// The Android emulator reaches the host machine at 10.0.2.2.
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://localhost:4000');

class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);
  final int status;
  final String code;
  final String message;

  @override
  String toString() => message;
}

/// Human-readable message for any error thrown by the API layer.
String errorText(Object? e) => switch (e) {
      ApiException(:final message) => message,
      TimeoutException() => 'The server took too long to answer. Try again.',
      _ => 'Could not reach $brandName. Check your connection and try again.',
    };

typedef Json = Map<String, dynamic>;

/// JSON-over-HTTP client for the customer API, with token refresh on 401.
class ApiClient {
  ApiClient({required this.tokens, http.Client? httpClient, this.baseUrl = apiUrl}) : _http = httpClient ?? http.Client();

  final TokenStore tokens;
  final String baseUrl;
  final http.Client _http;
  Future<bool>? _refreshing;

  /// The selected profile (personal when null), sent as x-profile-id.
  String? profileId;

  /// Called when the session ends (refresh failed or sign-out).
  void Function()? onSignedOut;

  Future<Json> get(String path, {bool auth = true}) => _send('GET', path, auth: auth);
  Future<Json> post(String path, [Object? body, bool auth = true]) => _send('POST', path, body: body ?? const {}, auth: auth);
  Future<Json> patch(String path, Object body) => _send('PATCH', path, body: body);
  Future<Json> delete(String path) => _send('DELETE', path);

  Future<Json> _send(String method, String path, {Object? body, bool auth = true, bool retried = false}) async {
    final t = auth ? await tokens.read() : null;
    final req = http.Request(method, Uri.parse('$baseUrl$path'))
      ..headers['accept'] = 'application/json'
      ..headers['x-device-name'] = 'Onvo mobile app';
    if (body != null) {
      req.headers['content-type'] = 'application/json';
      req.body = jsonEncode(body);
    }
    if (t != null) req.headers['authorization'] = 'Bearer ${t.accessToken}';
    if (t != null && profileId != null) req.headers['x-profile-id'] = profileId!;
    final res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(seconds: 20)));

    if (res.statusCode == 401 && t != null && !retried && await _refresh()) {
      return _send(method, path, body: body, auth: auth, retried: true);
    }
    final Json data = res.body.isEmpty ? {} : (jsonDecode(res.body) as Map).cast<String, dynamic>();
    if (res.statusCode >= 400) {
      final err = (data['error'] as Map?)?.cast<String, dynamic>() ?? data;
      throw ApiException(res.statusCode, '${err['code'] ?? 'error'}', '${err['message'] ?? 'Something went wrong.'}');
    }
    return data;
  }

  Future<bool> _refresh() => _refreshing ??= () async {
        try {
          final t = await tokens.read();
          if (t == null) return false;
          final res = await _http.post(
            Uri.parse('$baseUrl/v1/auth/refresh'),
            headers: {'content-type': 'application/json'},
            body: jsonEncode({'refreshToken': t.refreshToken}),
          );
          if (res.statusCode != 200) {
            await tokens.clear();
            onSignedOut?.call();
            return false;
          }
          final j = jsonDecode(res.body) as Map;
          await tokens.write(Tokens('${j['accessToken']}', '${j['refreshToken']}'));
          return true;
        } catch (_) {
          return false;
        } finally {
          scheduleMicrotask(() => _refreshing = null);
        }
      }();
}
